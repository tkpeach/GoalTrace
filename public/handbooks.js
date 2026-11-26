import { bookFor, material, organizingQueue, ruleEvaluations, sourceFor } from './handbook-data.js';

const labels = { title: '手册名称', scope: '适用任务', exclude: '排除条件', outcome: '预期产出',
  ruleTitle: '规则名称', condition: '使用条件', step: '执行步骤', topic: '按需展开的专题',
  reason: '修改理由', question: '待验证问题' };
const roles = { support: '支持', limit: '限定条件', counter: '反例' };
const states = { pending: '待审阅', deferred: '暂缓', rejected: '已驳回', accepted: '已发布' };

export function createHandbookUI({ root, workspace, revision, request, write, make, button, adopt, refresh }) {
  const dialog = root.querySelector('#gt-handbooks');
  const body = dialog.querySelector('[data-body]');
  const error = dialog.querySelector('[role=alert]');
  const latest = () => workspace().handbooks;
  const read = async query => (await request('handbook-read', query)).result;
  const act = (parent, label, fn) => parent.append(button(label, 'gt-secondary', async event => {
    const control = event.currentTarget;
    control.disabled = true;
    error.textContent = '';
    try { await fn(); } catch (e) { error.textContent = e.message; }
    finally { control.disabled = false; }
  }));
  function page(title, back) {
    dialog.querySelector('h2').textContent = title;
    body.replaceChildren();
    error.textContent = '';
    if (back) act(body, '返回', back);
    if (!dialog.open) dialog.showModal();
  }
  function field(parent, label, value = '', multiline = false) {
    const wrap = make('label', label);
    const input = make(multiline ? 'textarea' : 'input', undefined, 'gt-field');
    input.value = value;
    if (multiline) input.rows = 3;
    wrap.append(input);
    parent.append(wrap);
    return input;
  }
  function choice(parent, label, selected) {
    const wrap = make('label', undefined, 'gt-choice');
    const input = make('input');
    input.type = 'checkbox';
    input.checked = selected;
    wrap.append(input, document.createTextNode(label));
    parent.append(wrap);
    return input;
  }
  function select(parent, label, options, value) {
    const wrap = make('label', label);
    const input = make('select', undefined, 'gt-field');
    for (const [key, name] of options) input.add(new Option(name, key));
    input.value = value;
    wrap.append(input);
    parent.append(wrap);
    return input;
  }
  function transfer(parent, label, value) {
    const details = make('details');
    details.append(make('summary', label));
    const input = field(details, '可复制内容', JSON.stringify(value, null, 2), true);
    input.readOnly = true;
    act(details, '复制', async () => {
      input.select();
      if (navigator.clipboard) await navigator.clipboard.writeText(input.value);
      else if (!document.execCommand('copy')) throw Error('请复制已选中的内容。');
    });
    parent.append(details);
  }
  async function save(command, expected, after = home) {
    await write({ ...command, operationId: crypto.randomUUID() }, undefined, expected);
    await after();
  }
  function section(parent, title) {
    const box = make('section', undefined, 'gt-feedback-entry');
    box.append(make('h3', title));
    parent.append(box);
    return box;
  }

  function home() {
    if (!workspace()) return;
    page('方法手册与整理');
    act(body, '选择经验，编写提案', () => choose());
    const queue = section(body, '待整理');
    const items = organizingQueue(workspace());
    if (!items.length) queue.append(make('p', '当前没有待整理事项。'));
    const expected = revision();
    for (const item of items) {
      const row = section(queue, item.title);
      row.append(make('p', item.reason));
      act(row, '整理这项材料', () => choose(item));
      for (const decision of ['保持独立','等待证据']) act(row, decision, () =>
        save({ type: 'resolveOrganizingItem', key: item.key, stamp: item.stamp, decision }, expected));
    }
    const proposals = section(body, '整理提案');
    if (!latest().proposals.length) proposals.append(make('p', '尚无提案。'));
    for (const p of [...latest().proposals].reverse()) {
      act(proposals, states[p.state] + ' · ' + p.draft.ruleTitle, () => showProposal(p));
    }
    const books = section(body, '已发布手册');
    if (!latest().books.length) books.append(make('p', '发布第一条规则后会在这里出现。'));
    for (const book of latest().books) {
      const version = book.versions.at(-1);
      const row = section(books, version.title);
      row.append(make('p', version.scope));
      act(row, '查阅与维护', () => manage(book.id));
    }
    act(books, '查看当前可用目录', () => catalog());
  }

  function manage(bookId) {
    const { book, version } = bookFor(workspace(), bookId);
    page(version.title, home);
    act(body, '增加规则', () => choose({ bookId }));
    for (const rule of version.rules) {
      const box = section(body, rule.title);
      box.append(make('p', rule.step));
      act(box, '整理规则', () => choose({ bookId, ruleId: rule.id, versions: rule.refs.map(ref => ref.versionId) }));
    }
    for (const v of book.versions) act(body, '回查 V' + v.number, () => historical({ bookId, bookVersionId: v.id }));
  }

  function choose(item = {}) {
    page('选择整理材料', home);
    const bookSelect = select(body, '目标手册', [['','创建新手册'], ...latest().books.map(book =>
      [book.id, book.versions.at(-1).title])], item.bookId ?? '');
    bookSelect.onchange = () => choose({ versions: item.versions, bookId: bookSelect.value });
    const version = item.bookId && bookFor(workspace(), item.bookId).version;
    const ruleSelect = select(body, '目标规则', [['','新增规则'], ...(version?.rules ?? []).map(rule =>
      [rule.id, rule.title])], item.ruleId ?? '');
    ruleSelect.onchange = () => {
      const rule = version?.rules.find(row => row.id === ruleSelect.value);
      choose({ bookId: bookSelect.value, ruleId: ruleSelect.value, versions: rule?.refs.map(ref => ref.versionId) ?? item.versions });
    };
    const checks = [];
    for (const asset of workspace().feedback.assets) {
      for (const v of asset.versions) {
        if (asset.currentVersionId !== v.id && !item.versions?.includes(v.id)) continue;
        const input = choice(body, v.title + ' · V' + v.number + (asset.paused ? '（已暂停）' : ''), item.versions?.includes(v.id));
        checks.push([input, v.id]);
      }
    }
    if (!checks.length) body.append(make('p', '先从归档行动提炼一条经验。'));
    else act(body, '读取所选材料', async () => {
      const versions = checks.filter(([input]) => input.checked).map(([, id]) => id);
      const packet = await read({ level: 'packet', versions, bookId: bookSelect.value || null, ruleId: ruleSelect.value || null });
      compose(packet);
    });
  }

  function compose(packet) {
    page('整理规则提案', home);
    const expected = revision();
    const exchange = section(body, '交给模型整理');
    transfer(exchange, '预览并复制本次材料', packet);
    const response = field(exchange, '粘贴模型返回的 JSON', '', true);
    act(exchange, '保存为待审阅提案', async () => {
      let result;
      try { result = JSON.parse(response.value); } catch { throw Error('请输入完整的 JSON 对象。'); }
      const c = result?.context;
      if (!c || ['workspaceId','bookId','baseVersionId','ruleId','stamp'].some(key => c[key] !== packet.context[key]) ||
        JSON.stringify(c.versions) !== JSON.stringify(packet.context.versions)) throw Error('返回内容与本次材料不一致。');
      await save({ type: 'submitRuleProposal', author: 'model', context: packet.context, draft: result.draft }, expected);
    });
    const manual = section(body, '手工整理');
    const getDraft = fields(manual, packet.draft, packet.materials, packet.context, packet.ruleEvaluations);
    act(manual, '提交人工提案', () => save({ type: 'submitRuleProposal', author: 'human',
      context: packet.context, draft: getDraft() }, expected));
  }

  function fields(parent, draft, materials, context, evaluations) {
    const inputs = Object.entries(labels).map(([key, label]) =>
      [key, field(parent, label, draft[key], ['topic','reason','question'].includes(key))]);
    const required = choice(parent, '必要规则（不可用时整份手册退出当前目录）', draft.required);
    const remove = context.ruleId && choice(parent, '提议撤下此规则', draft.remove);
    const refs = [];
    const evidence = section(parent, '依据与反例');
    for (const m of materials) {
      const candidates = [{ label: m.title }, ...m.evaluations.map(row =>
        ({ id: row.id, label: row.action + ' · ' + row.effect + ' · ' + row.evidence }))];
      for (const c of candidates) {
        const old = draft.refs.find(ref => ref.versionId === m.versionId && ref.validationId === c.id);
        const input = select(evidence, c.label, [['','不引用'], ...Object.entries(roles)], old?.role ?? '');
        refs.push(() => input.value && { role: input.value, versionId: m.versionId, ...(c.id && { validationId: c.id }) });
      }
    }
    const ruleChecks = evaluations.map(row => [row.id, choice(evidence,
      '引用规则评价 · ' + row.effect + ' · ' + row.evidence, draft.ruleValidationIds?.includes(row.id))]);
    return () => ({ ...Object.fromEntries(inputs.map(([key, input]) => [key, input.value])),
      refs: refs.map(get => get()).filter(Boolean), required: required.checked, remove: !!remove?.checked,
      ruleValidationIds: ruleChecks.filter(([, input]) => input.checked).map(([id]) => id) });
  }

  function showProposal(p) {
    page(p.draft.ruleTitle, home);
    const expected = revision();
    const { context } = p;
    const prior = context.bookId && bookFor(workspace(), context.bookId, context.baseVersionId)?.version;
    const rule = prior?.rules.find(row => row.id === context.ruleId);
    body.append(make('p', (p.author === 'model' ? '模型提案' : '人工提案') + ' · ' + states[p.state]));
    if (prior) {
      const before = section(body, '修改前 · V' + prior.number);
      before.append(make('p', [prior.title, prior.scope, prior.exclude, prior.outcome, rule?.title, rule?.condition, rule?.step,
        rule?.topic].filter(Boolean).join('\n'), 'gt-line'));
      if (rule) transfer(before, '原规则及引用', rule);
    }
    if (['accepted','rejected'].includes(p.state)) {
      transfer(body, '查看原提案', p.draft);
      if (p.publication) act(body, '查看发布版本', () => historical({ bookId: p.publication.bookId,
        bookVersionId: p.publication.versionId, ruleId: p.publication.ruleId }));
      return;
    }
    const materials = context.versions.map(id => material(workspace(), id));
    const getDraft = fields(section(body, '拟议内容'), p.draft, materials, context,
      ruleEvaluationsFor(context));
    for (const [decision, label] of [['accepted','确认发布'],['deferred','暂缓'],['rejected','驳回']]) {
      act(body, label, () => save({ type: 'reviewRuleProposal', proposalId: p.id, decision,
        ...(decision === 'accepted' && { draft: getDraft() }) }, expected));
    }
    act(body, '按最新材料重新起草', () => choose(context));
  }
  function ruleEvaluationsFor(context) {
    return ruleEvaluations(workspace(), context.bookId, context.ruleId);
  }

  async function catalog(action, search = '', offset = 0, browse = false) {
    const limit = action && !browse ? 3 : 12;
    const entries = await read({ level: 'directory', actionId: action?.id, search, offset, browse, limit });
    page('可用手册', home);
    const filter = field(body, '目录关键词', search);
    act(body, '查找', () => catalog(action, filter.value, 0, true));
    if (action && !browse) act(body, '浏览全部可用手册', () => catalog(action, '', 0, true));
    if (offset) act(body, '上一页', () => catalog(action, search, Math.max(0, offset - limit), browse));
    if (entries.length === limit) act(body, '下一页', () => catalog(action, search, offset + limit, browse));
    transfer(body, '复制目录给模型', entries);
    if (!entries.length) body.append(make('p', '当前没有可用手册。'));
    for (const entry of entries) {
      const box = section(body, entry.title);
      box.append(make('p', [entry.scope, entry.exclude && '排除：' + entry.exclude, '预期产出：' + entry.outcome].filter(Boolean).join('\n'), 'gt-line'));
      act(box, '打开正文', () => readBody(entry, action));
    }
  }
  async function readBody(entry, action) {
    const query = { bookId: entry.bookId, versionId: entry.versionId, actionId: action?.id };
    const rules = await read({ ...query, level: 'body' });
    page(entry.title + ' · V' + entry.number, () => catalog(action));
    transfer(body, '复制核心步骤', rules);
    for (const rule of rules) {
      const box = section(body, rule.title);
      box.append(make('p', rule.condition), make('p', rule.step));
      act(box, '读取专题与依据', async () => {
        const detail = await read({ ...query, level: 'topic', ruleId: rule.id });
        page(rule.title, () => readBody(entry, action));
        body.append(make('p', detail.topic, 'gt-line'));
        transfer(body, '复制专题与引用', detail);
        for (const ref of detail.refs) {
          const version = sourceFor(workspace(), ref.versionId).version;
          act(body, roles[ref.role] + ' · ' + version.title, async () => {
            const source = await read({ level: 'evidence', versionId: ref.versionId });
            const evidence = section(body, source.title);
            evidence.append(make('p', source.source.summary.result, 'gt-line'));
            transfer(evidence, '查看及复制来源证据', source);
          });
        }
      });
      if (action) act(box, '采用此规则', () => {
        dialog.close();
        adopt(action, entry, rule);
      });
    }
  }
  function historical(ref) {
    const found = bookFor(workspace(), ref.bookId, ref.bookVersionId);
    page(found.version.title + ' · 历史 V' + found.version.number, home);
    for (const rule of found.version.rules.filter(rule => !ref.ruleId || rule.id === ref.ruleId)) {
      const box = section(body, rule.title);
      box.append(make('p', rule.condition), make('p', rule.step), make('p', rule.topic));
      for (const evidence of rule.refs) transfer(box, roles[evidence.role] + ' · 来源版本',
        { ref: evidence, source: material(workspace(), evidence.versionId) });
    }
  }
  root.querySelector('[data-handbook-library]').onclick = async () => {
    page('方法手册与整理');
    try { await refresh(); home(); } catch (e) { error.textContent = e.message; }
  };
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  return { historical, renderAction(parent, action) {
    if (action.state !== 'archive' && action.links.length && latest().books.length) {
      parent.hidden = false;
      act(parent, '查阅方法手册', () => catalog(action));
    }
  } };
}
