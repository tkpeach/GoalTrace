import { words } from './match-terms.js';
import { bookFor } from './handbook-data.js';
const effects = {
  positive: '有明显帮助', partial: '部分有效', neutral: '没有明显影响',
  negative: '产生负面影响', unknown: '无法判断', deferred: '稍后验证'
};

const tagsFor = (value) => [...new Set(value.split(/[,，、\n]+/u)
  .map((part) => part.normalize('NFKC').trim().toLowerCase()).filter(Boolean))];
const stepsFor = (value) => value.split(/\r?\n/u).map((part) => part.trim()).filter(Boolean);
function currentVersion(asset) {
  return asset.versions.find((version) => version.id === asset.currentVersionId);
}

export function feedbackRecommendations(workspace, action) {
  if (!workspace || !action || action.state === 'archive') return [];
  const titleWords = words(action.title);
  const tags = action.tags ?? [];
  const links = action.links ?? [];
  const used = new Set(workspace.feedback.applications.filter((entry) => entry.actionId === action.id).map((entry) => entry.versionId));
  return workspace.feedback.assets.flatMap((asset) => {
    const version = currentVersion(asset);
    if (asset.paused || !version || version.source.actionId === action.id || used.has(version.id) ||
        version.exclusions.some((tag) => tags.includes(tag))) return [];
    const matchingTags = version.tags.filter((tag) => tags.includes(tag));
    const sourceWords = words(version.source.actionTitle + ' ' + version.title);
    const terms = [...titleWords].filter((word) => sourceWords.has(word));
    if (!matchingTags.length && terms.length < 2) return [];
    const samePath = version.source.links.some((key) => links.includes(key));
    const applications = workspace.feedback.applications.filter((row) => row.versionId === version.id);
    const evidence = applications.map((row) => workspace.feedback.validations.findLast((item) =>
      item.applicationId === row.id && item.effect !== 'deferred')?.effect);
    const counts = {};
    for (const effect of evidence) {
      if (effect) counts[effect] = (counts[effect] ?? 0) + 1;
    }
    const negatives = counts.negative ?? 0;
    const positives = counts.positive ?? 0;
    const evidenceNote = Object.entries(effects).filter(([key]) => counts[key])
      .map(([key, label]) => label + ' ' + counts[key] + ' 次').join(' · ') || '尚无效果评价';
    return [{
      asset, version, evidenceNote,
      reason: matchingTags.length ? '匹配标签 ' + matchingTags.join('、') : '匹配关键词 ' + terms.join('、'),
      score: matchingTags.length * 5 + terms.length * 2 + Number(samePath) + Math.min(positives, 2) - Math.min(negatives * 2, 4)
    }];
  }).sort((a, b) => b.score - a.score || b.version.at.localeCompare(a.version.at) ||
    a.asset.id.localeCompare(b.asset.id)).slice(0, 3);
}

export function feedbackActionFields(form) {
  return { tags: tagsFor(form.elements.actionTags.value), steps: stepsFor(form.elements.actionSteps.value) };
}

export function createFeedbackUI({ root, workspace, revision, write, announce, goToAction, openRuleHistory, make, button, formatTime }) {
  const find = (selector) => root.querySelector(selector);
  const dialog = find('#gt-feedback-dialog');
  const body = find('[data-feedback-content]');
  const errorBox = find('[data-feedback-error]');
  const transitionFields = find('[data-feedback-archive-reviews]');
  const library = find('[data-feedback-library]');
  let pending;
  let submitting = false;

  const applicationsFor = (actionId) => workspace().feedback.applications.filter((row) => row.actionId === actionId);
  const checksFor = (applicationId) => workspace().feedback.validations.filter((row) => row.applicationId === applicationId);
  function versionFor(application) {
    if (application.rule) {
      const { bookId, bookVersionId, ruleId } = application.rule;
      const version = bookFor(workspace(), bookId, bookVersionId)?.version;
      const rule = version?.rules.find(item => item.id === ruleId);
      return rule && { title: version.title + ' · ' + rule.title, number: version.number };
    }
    return workspace().feedback.assets.find(asset => asset.id === application.feedbackId)
      ?.versions.find(version => version.id === application.versionId);
  }

  function group(parent, label, value) {
    if (!value) return;
    parent.append(make('h4', label), make('p', value, 'gt-line'));
  }

  function field(parent, label, name, value = '', { multiline = false, required = true, max = 2000 } = {}) {
    const wrapper = make('label', label);
    const input = make(multiline ? 'textarea' : 'input', undefined, 'gt-field');
    input.name = name;
    input.required = required;
    input.maxLength = max;
    input.value = value;
    if (multiline) input.rows = 2;
    wrapper.append(input);
    parent.append(wrapper);
    return input;
  }

  function reviewFields(parent, { optional = false, mayDefer = true } = {}) {
    const wrapper = make('label', '效果评价');
    const select = make('select', undefined, 'gt-field');
    select.name = 'effect';
    select.add(new Option(optional ? '跳过这条评价' : '请选择效果', ''));
    select.required = !optional;
    for (const [value, label] of Object.entries(effects)) {
      if (value !== 'deferred' || mayDefer) select.add(new Option(label, value));
    }
    wrapper.append(select);
    parent.append(wrapper);
    const evidence = field(parent, '评价依据', 'evidence', '', { multiline: true, required: false, max: 3000 });
    const update = () => {
      evidence.parentElement.hidden = !select.value;
      evidence.required = Boolean(select.value && select.value !== 'deferred');
      const wording = select.value === 'deferred' ? '延后说明（可选）' : '评价依据（必填）';
      evidence.parentElement.firstChild.nodeValue = wording;
    };
    select.addEventListener('change', update);
    update();
  }

  function reviewValue(container, applicationId) {
    const effect = container.querySelector('[name=effect]').value;
    return effect ? { applicationId, effect, evidence: container.querySelector('[name=evidence]').value } : null;
  }

  function open(title, command, content) {
    submitting = false;
    pending = command && { command, revision: revision(), operationId: crypto.randomUUID() };
    errorBox.textContent = '';
    find('#gt-feedback-title').textContent = title;
    body.replaceChildren(content);
    if (!dialog.open) dialog.showModal();
    (body.querySelector('input, textarea, select, button') ?? find('#gt-feedback-title')).focus();
  }

  function editor(title, label, base, populate) {
    if (submitting) return;
    const form = make('form');
    form.autocomplete = 'off';
    const read = populate(form);
    const footer = make('div', undefined, 'gt-controls');
    const submit = make('button', label, 'gt-action');
    submit.type = 'submit';
    footer.append(submit);
    form.append(footer);
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submitting) return;
      const { command, revision: expected, operationId } = pending;
      const fields = read(new FormData(form));
      submitting = true;
      submit.disabled = true;
      errorBox.textContent = '';
      try {
        await write({ ...command, ...fields, operationId }, () => {
          dialog.close();
          announce('反馈已保存。');
        }, expected);
      } catch (error) {
        errorBox.textContent = error.status === 409
          ? '工作区已更新。请关闭窗口，核对最新行动或经验后重新提交。' : error.message;
      } finally {
        submitting = false;
        submit.disabled = false;
      }
    });
    open(title, base, form);
  }

  function viewAsset(asset, version = currentVersion(asset)) {
    if (submitting || !version) return;
    const content = make('div');
    group(content, '核心建议', version.suggestion);
    group(content, '适用条件', version.applicability);
    group(content, '建议执行步骤', version.step);
    group(content, '匹配标签', version.tags.join('、'));
    group(content, '排除标签', version.exclusions.join('、'));
    group(content, '来源行动', version.source.actionTitle);
    group(content, '来源事实快照', version.source.summary.result);
    content.append(button('查看来源行动', 'gt-secondary', () => {
      dialog.close();
      goToAction(version.source.actionId);
    }));
    if (asset.versions.length > 1) {
      const versions = make('div', undefined, 'gt-controls');
      for (const item of asset.versions) {
        if (item.id !== version.id) versions.append(button('查看 V' + item.number, 'gt-path', () => viewAsset(asset, item)));
      }
      content.append(versions);
    }
    if (version.id === asset.currentVersionId) {
      const controls = make('div', undefined, 'gt-controls');
      controls.append(button('修订经验', 'gt-secondary', () => editFeedback({
        type: 'reviseFeedback', feedbackId: asset.id, versionId: version.id
      }, version.source.summary.result, version)));
      const label = asset.paused ? '恢复推荐' : '暂停推荐';
      controls.append(button(label, 'gt-secondary', () => editor(label, label, {
        type: 'setFeedbackPaused', feedbackId: asset.id, versionId: version.id, paused: !asset.paused
      }, (form) => {
        group(form, version.title, asset.paused ? '恢复后，符合条件的行动可再次看到这条经验。' : '暂停后，新的推荐将隐藏这条经验，历史采用仍可回查。');
        return () => ({});
      })));
      content.append(controls);
    }
    const uses = make('div');
    for (const book of workspace().handbooks.books) {
      const published = book.versions.at(-1);
      for (const rule of published.rules.filter(row => row.refs.some(ref => ref.versionId === version.id))) {
        uses.append(button(published.title + ' · ' + rule.title, 'gt-path', () => {
          dialog.close();
          openRuleHistory({ bookId: book.id, bookVersionId: published.id, ruleId: rule.id });
        }));
      }
    }
    if (uses.childElementCount) content.append(make('h4', '引用此版本的手册规则'), uses);
    const history = make('div', undefined, 'gt-feedback-list');
    history.append(make('h4', '采用及验证历史'));
    const entries = workspace().feedback.applications.filter((row) => row.versionId === version.id);
    for (const row of entries) {
      const entry = make('article', undefined, 'gt-feedback-entry');
      entry.append(make('strong', row.context.actionTitle));
      group(entry, '实际用法', row.method);
      group(entry, '采用时的步骤', row.after.join('\n'));
      for (const check of checksFor(row.id)) {
        entry.append(make('p', formatTime(check.at) + ' · ' + effects[check.effect] +
          (check.evidence ? ' · ' + check.evidence : ''), 'gt-line gt-small'));
      }
      if (!checksFor(row.id).length) entry.append(make('p', '待验证', 'gt-small'));
      entry.append(button('查看采用行动', 'gt-secondary', () => {
        dialog.close();
        goToAction(row.actionId);
      }));
      history.append(entry);
    }
    if (!entries.length) history.append(make('p', '尚无采用记录。', 'gt-small'));
    content.append(history);
    open(version.title + ' · V' + version.number, null, content);
  }

  function create(action) {
    editFeedback({ type: 'createFeedback', actionId: action.id }, action.summary.result,
      { suggestion: action.summary.next, tags: action.tags });
  }

  function editFeedback(command, sourceResult, initial) {
    const revising = command.type === 'reviseFeedback';
    editor(revising ? '修订经验' : '从归档提炼经验', revising ? '保存新版本' : '保存经验', command, (form) => {
      group(form, '来源事实', sourceResult);
      field(form, '经验标题', 'title', initial.title, { max: 160 });
      field(form, '核心建议', 'suggestion', initial.suggestion, { multiline: true });
      field(form, '适用条件', 'applicability', initial.applicability, { max: 1000 });
      field(form, '建议执行步骤', 'step', initial.step, { max: 500 });
      field(form, '匹配标签（用逗号分隔，可选）', 'tags', (initial.tags ?? []).join('，'), { required: false, max: 500 });
      field(form, '排除标签（匹配时隐藏，可选）', 'exclusions', (initial.exclusions ?? []).join('，'), { required: false, max: 500 });
      return (values) => ({ record: {
        title: values.get('title'), suggestion: values.get('suggestion'), applicability: values.get('applicability'),
        step: values.get('step'), tags: tagsFor(values.get('tags')), exclusions: tagsFor(values.get('exclusions'))
      } });
    });
  }

  function adopt(action, asset, version) {
    editor('确认采用经验', '采用并更新行动', { type: 'applyFeedback', actionId: action.id, feedbackId: asset.id,
      versionId: version.id }, (form) => {
      group(form, '经验 · V' + version.number, version.title);
      group(form, '当前执行步骤', (action.steps ?? []).join('\n') || '暂无步骤');
      form.append(make('p', '确认后将以下步骤追加到行动，并保存采用时的经验版本及前后步骤。', 'gt-small'));
      field(form, '本次执行步骤', 'step', version.step, { max: 500 });
      field(form, '本次采用方式', 'method', version.suggestion, { multiline: true });
      return (values) => ({ step: values.get('step'), method: values.get('method') });
    });
  }

  function adoptRule(action, book, rule) {
    editor('确认采用手册规则', '采用并更新行动', { type: 'applyHandbookRule', actionId: action.id,
      bookId: book.bookId, bookVersionId: book.versionId, ruleId: rule.id }, (form) => {
      group(form, book.title + ' · V' + book.number, rule.title);
      group(form, '使用条件', rule.condition);
      field(form, '本次执行步骤', 'step', rule.step, { max: 500 });
      field(form, '本次采用方式', 'method', rule.step, { multiline: true });
      return values => ({ step: values.get('step'), method: values.get('method') });
    });
  }

  function review(action, application) {
    editor('记录采用效果', '保存评价', { type: 'validateFeedback', actionId: action.id }, (form) => {
      group(form, '采用的经验', versionFor(application).title);
      reviewFields(form, { mayDefer: !checksFor(application.id).some((row) => row.effect !== 'deferred') });
      return () => reviewValue(form, application.id);
    });
  }

  function renderAction(action) {
    const area = find('[data-action-experience]');
    area.replaceChildren();
    const entries = applicationsFor(action.id);
    const archived = action.state === 'archive';
    const eligible = Boolean(action.links.length);
    const recommendations = eligible ? feedbackRecommendations(workspace(), action) : [];
    const steps = action.steps ?? [];
    area.hidden = !steps.length && !entries.length && !recommendations.length && (!archived || !eligible);
    if (area.hidden) return;

    if (steps.length) {
      const list = make('ol', undefined, 'gt-history');
      for (const step of steps) list.append(make('li', step));
      area.append(make('h3', '执行步骤'), list);
    }
    if (entries.length) {
      area.append(make('h3', '已采用经验'));
      for (const entry of entries) {
        const version = versionFor(entry);
        if (!version) continue;
        const item = make('article', undefined, 'gt-feedback-entry');
        const checks = checksFor(entry.id);
        item.append(button(version.title + ' · V' + version.number, 'gt-path', () => {
          if (entry.rule) openRuleHistory(entry.rule);
          else viewAsset(workspace().feedback.assets.find((asset) => asset.id === entry.feedbackId), version);
        }));
        item.append(make('p', entry.method, 'gt-line gt-small'));
        const latest = checks.at(-1);
        item.append(make('p', latest ? effects[latest.effect] : '待验证', 'gt-small'));
        if (archived && eligible) item.append(button(latest && latest.effect !== 'deferred' ? '补充评价' : '评价效果',
          'gt-secondary', () => review(action, entry)));
        area.append(item);
      }
    }
    if (recommendations.length) {
      area.append(make('h3', '相关经验'));
      for (const { asset, version, reason, evidenceNote } of recommendations) {
        const item = make('article', undefined, 'gt-feedback-entry');
        item.append(button(version.title, 'gt-path', () => viewAsset(asset, version)));
        item.append(make('p', reason + ' · ' + evidenceNote, 'gt-small'));
        item.append(make('p', version.applicability, 'gt-line gt-small'));
        item.append(button('采用此经验', 'gt-secondary', () => adopt(action, asset, version)));
        area.append(item);
      }
    }
    if (archived && eligible) area.append(button('从归档提炼经验', 'gt-secondary', () => create(action)));
  }

  function badge(action) {
    const entries = applicationsFor(action.id);
    if (!entries.length) return null;
    const pendingCount = entries.filter((entry) => !checksFor(entry.id).some((check) => check.effect !== 'deferred')).length;
    return '经验 ' + entries.length + (pendingCount ? ' · 待验证 ' + pendingCount : '');
  }

  function renderEditorPreview(form, active, id) {
    const box = find('[data-feedback-editor-preview]');
    box.replaceChildren();
    if (!active || !workspace()) {
      box.hidden = true;
      return;
    }
    const input = new FormData(form);
    const matches = feedbackRecommendations(workspace(), { id, title: form.elements.title.value,
      tags: tagsFor(form.elements.actionTags.value), links: input.getAll('links') });
    box.hidden = !matches.length;
    if (!matches.length) return;
    box.append(make('strong', '相关经验'));
    const list = make('ul', undefined, 'gt-history');
    for (const match of matches) list.append(make('li', match.version.title + ' · ' + match.reason));
    box.append(list, make('p', '保存行动后，可在详情中预览并确认采用。', 'gt-small'));
  }

  function prepareArchive(action, destination) {
    transitionFields.replaceChildren();
    const entries = destination === 'archive' ? applicationsFor(action.id).filter((entry) =>
      !checksFor(entry.id).some((check) => check.effect !== 'deferred')) : [];
    transitionFields.hidden = !entries.length;
    transitionFields.open = false;
    if (!entries.length) return;
    transitionFields.append(make('summary', '评价已采用的经验（可选）'), make('p', '可跳过，归档后仍能补评。', 'gt-small'));
    for (const entry of entries) {
      const fieldset = make('fieldset');
      fieldset.dataset.applicationId = entry.id;
      fieldset.append(make('legend', versionFor(entry).title));
      reviewFields(fieldset, { optional: true });
      transitionFields.append(fieldset);
    }
  }

  function archiveReviews() {
    return [...transitionFields.querySelectorAll('[data-application-id]')]
      .map((fieldset) => reviewValue(fieldset, fieldset.dataset.applicationId)).filter(Boolean);
  }

  library.addEventListener('click', () => {
    if (!workspace()) return;
    const content = make('div', undefined, 'gt-feedback-list');
    for (const asset of [...workspace().feedback.assets].reverse()) {
      const version = currentVersion(asset);
      const row = make('article', undefined, 'gt-feedback-entry');
      row.append(button(version.title + ' · V' + version.number, 'gt-path', () => viewAsset(asset, version)));
      row.append(make('p', '来自 ' + version.source.actionTitle + ' · ' + (asset.paused ? '已暂停推荐 · ' : '') + version.applicability, 'gt-small'));
      content.append(row);
    }
    if (!content.children.length) content.append(make('p', '归档行动后，可在行动详情中提炼第一条经验。'));
    open('经验库', null, content);
  });
  find('[data-feedback-close]').addEventListener('click', () => { if (!submitting) dialog.close(); });
  dialog.addEventListener('cancel', (event) => { if (submitting) event.preventDefault(); });
  return { adoptRule, renderAction, badge, renderEditorPreview, prepareArchive, archiveReviews };
}
