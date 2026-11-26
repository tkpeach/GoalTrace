import { randomUUID } from 'node:crypto';
import { InputError } from './input-error.js';
import { activeRules, bookFor, directory, material, organizingQueue, reviewStamp, ruleEvaluations, sourceFor } from '../public/handbook-data.js';

export const handbookCommands = ['submitRuleProposal', 'reviewRuleProposal', 'resolveOrganizingItem', 'applyHandbookRule'];
const now = () => new Date().toISOString();
function check(ok, message) {
  if (!ok) throw new InputError(message);
}
function field(value, name, limit, optional = false) {
  if (optional && value == null) return '';
  check(typeof value === 'string' && value.trim().length <= limit && (optional || value.trim()), '请核对' + name + '。');
  return value.trim();
}

function target(workspace, context) {
  const found = context.bookId && bookFor(workspace, context.bookId);
  check(!context.bookId || found, '找不到手册。');
  check((found?.version?.id ?? null) === context.baseVersionId, '手册已更新，请重新读取材料并审阅。');
  const rule = found?.version?.rules.find(row => row.id === context.ruleId);
  check(!context.ruleId || rule, '找不到规则。');
  return { book: found?.book, previous: found?.version, rule };
}

function packetStamp(workspace, context, rule) {
  const versions = [...context.versions, ...(rule?.refs.map(ref => ref.versionId) ?? [])];
  return reviewStamp(workspace, versions, context.bookId, context.ruleId);
}

function checkContext(workspace, context) {
  check(context?.workspaceId === workspace.id, '材料来自其他工作区。');
  check(Array.isArray(context.versions) && context.versions.length > 0 && context.versions.length <= 60 &&
    context.versions.every(id => sourceFor(workspace, id)), '请选择有效来源材料（最多 60 项）。');
  const found = target(workspace, context);
  check(context.stamp === packetStamp(workspace, context, found.rule),
    '来源或评价已变化，请重新读取材料并审阅。');
  return found;
}

export function organizingPacket(workspace, { versions, bookId = null, ruleId = null }) {
  const context = { workspaceId: workspace.id, bookId, ruleId, versions,
    baseVersionId: bookId ? bookFor(workspace, bookId)?.version.id : null };
  check(Array.isArray(versions) && versions.length > 0 && versions.length <= 60 &&
    versions.every(id => sourceFor(workspace, id)), '请选择有效来源材料（最多 60 项）。');
  context.stamp = packetStamp(workspace, context, target(workspace, context).rule);
  const { previous, rule } = checkContext(workspace, context);
  const materials = versions.map(id => material(workspace, id));
  const first = materials[0];
  const draft = { title: previous?.title ?? first.title, scope: previous?.scope ?? first.scope,
    exclude: previous?.exclude ?? '', outcome: previous?.outcome ?? '', ruleTitle: rule?.title ?? first.title,
    condition: rule?.condition ?? first.scope, step: rule?.step ?? first.step, topic: rule?.topic ?? '',
    required: rule?.required ?? true, refs: rule?.refs ?? [{ versionId: first.versionId, role: 'support' }],
    ruleValidationIds: rule?.ruleValidationIds ?? [], reason: '', question: '', remove: false };
  return { instruction: '整理当前规则。保留 context 原值，返回 {context,draft}。refs 只能引用本包的 versionId，可附 validationId；role 为 support、counter 或 limit。填写变更理由，推测写入 question。remove=true 提议撤下原规则。',
    context, materials, existingRules: previous?.rules.map(({ id, title }) => ({ id, title })) ?? [],
    originalRule: rule ?? null, ruleEvaluations: ruleEvaluations(workspace, bookId, ruleId), draft };
}

function validateDraft(workspace, context, input) {
  check(input && typeof input === 'object', '缺少规则提案。');
  const reason = field(input.reason, '修改理由', 2000);
  const question = field(input.question, '待验证问题', 2000, true);
  check(typeof input.required === 'boolean' && typeof input.remove === 'boolean', '规则属性无效。');
  check(!input.remove || context.ruleId, '只能撤下已有规则。');
  const draft = { reason, question, remove: input.remove, required: input.required };
  for (const [key, label, limit, optional] of [
    ['title','手册名称',160], ['scope','适用任务',1000], ['exclude','排除条件',1000,true], ['outcome','预期产出',1000],
    ['ruleTitle','规则标题',160], ['condition','使用条件',1000], ['step','步骤',500], ['topic','专题',5000,true]
  ]) draft[key] = field(input[key], label, limit, optional);
  check(Array.isArray(input.refs) && input.refs.length > 0 && input.refs.length <= 60, '请提供规则证据。');
  draft.refs = input.refs.map(ref => {
    check(ref && context.versions.includes(ref.versionId) && ['support','counter','limit'].includes(ref.role), '证据引用无效。');
    if (ref.validationId) check(material(workspace, ref.versionId).evaluations.some(row => row.id === ref.validationId),
      '评价与来源版本不匹配。');
    return { versionId: ref.versionId, role: ref.role, ...(ref.validationId && { validationId: ref.validationId }) };
  });
  check(input.remove || draft.refs.some(ref => ref.role === 'support'), '请至少选择一条支持依据。');
  const ids = input.ruleValidationIds ?? [];
  const evaluations = ruleEvaluations(workspace, context.bookId, context.ruleId);
  check(Array.isArray(ids) && ids.length <= 60 && ids.every(id => evaluations.some(row => row.id === id)), '规则评价引用无效。');
  draft.ruleValidationIds = [...new Set(ids)];
  return draft;
}

export function handbookRead(workspace, query) {
  check(query && typeof query === 'object', '请求格式无效。');
  if (query.level === 'queue') return organizingQueue(workspace);
  if (query.level === 'packet') return organizingPacket(workspace, query);
  if (query.level === 'evidence') {
    const result = material(workspace, query.versionId);
    check(result, '来源版本不存在。');
    const source = workspace.actions.find(row => row.id === result.source.actionId);
    const at = result.source.archivedAt;
    return { ...result, progress: source?.progress.filter(row => row.at <= at) ?? [],
      history: source?.history.filter(row => row.at <= at) ?? [] };
  }
  const action = query.actionId && workspace.actions.find(row => row.id === query.actionId);
  check(!query.actionId || action, '行动不存在。');
  if (query.level === 'directory') {
    const search = field(query.search, '目录关键词', 200, true);
    const offset = query.offset ?? 0;
    const limit = query.limit ?? (action ? 3 : 12);
    check(Number.isSafeInteger(offset) && offset >= 0 && Number.isInteger(limit) && limit > 0 && limit <= 50, '目录分页参数无效。');
    return directory(workspace, action, { search, browse: query.browse === true, limit, offset });
  }
  const found = bookFor(workspace, query.bookId, query.versionId);
  check(found && found.book.versions.at(-1).id === found.version.id, '请从当前目录重新打开手册。');
  const rules = activeRules(workspace, found.version, action);
  check(rules.length, '手册当前暂停提供。');
  if (query.level === 'body') return rules.map(({ id, title, condition, step, topic }) =>
    ({ id, title, condition, step, hasTopic: !!topic }));
  const rule = rules.find(row => row.id === query.ruleId);
  check(query.level === 'topic' && rule, '专题不存在。');
  return { topic: rule.topic, refs: rule.refs, ruleEvaluations: ruleEvaluations(workspace, found.book.id, rule.id)
    .filter(row => rule.ruleValidationIds.includes(row.id)) };
}

export function changeHandbook(workspace, command) {
  const data = workspace.handbooks;
  if (command.type === 'resolveOrganizingItem') {
    const item = organizingQueue(workspace).find(row => row.key === command.key && row.stamp === command.stamp);
    check(item && ['保持独立','等待证据'].includes(command.decision), '事项已变化，请重新打开。');
    data.decisions.push({ key: item.key, stamp: item.stamp, versions: item.versions, decision: command.decision, at: now() });
    return item.key;
  }
  if (command.type === 'submitRuleProposal') {
    checkContext(workspace, command.context);
    const { workspaceId, bookId, ruleId, baseVersionId, versions, stamp } = command.context;
    const context = { workspaceId, bookId, ruleId, baseVersionId, versions, stamp };
    const draft = validateDraft(workspace, context, command.draft);
    check(['human','model'].includes(command.author), '提案来源无效。');
    const proposal = { id: randomUUID(), context, draft, author: command.author, state: 'pending', at: now() };
    data.proposals.push(proposal);
    return proposal.id;
  }
  const p = data.proposals.find(row => row.id === command.proposalId);
  check(p && ['pending','deferred'].includes(p.state), '提案已处理或不存在。');
  check(['accepted','rejected','deferred'].includes(command.decision), '审阅决定无效。');
  if (command.decision === 'accepted') {
    const { book, previous, rule } = checkContext(workspace, p.context);
    const draft = validateDraft(workspace, p.context, command.draft ?? p.draft);
    const { title, scope, exclude, outcome } = draft;
    const bookId = book?.id ?? randomUUID();
    const ruleId = rule?.id ?? randomUUID();
    const refs = draft.refs;
    if (!draft.remove) check(refs.filter(ref => ref.role === 'support').every(ref => {
      const { asset } = sourceFor(workspace, ref.versionId);
      return !asset.paused && asset.currentVersionId === ref.versionId;
    }), '支持依据已暂停或已修订，请重新选择当前有效版本。');
    const nextRule = { id: ruleId, title: draft.ruleTitle, condition: draft.condition, step: draft.step,
      topic: draft.topic, required: draft.required, refs, ruleValidationIds: draft.ruleValidationIds, proposalId: p.id,
      stamp: reviewStamp(workspace, refs.map(ref => ref.versionId), bookId, ruleId) };
    const rules = [...(previous?.rules ?? [])];
    if (rule) rules.splice(rules.indexOf(rule), 1, ...(draft.remove ? [] : [nextRule]));
    else rules.push(nextRule);
    const version = { id: randomUUID(), number: (previous?.number ?? 0) + 1, at: now(), title, scope, exclude, outcome, rules };
    if (book) book.versions.push(version);
    else data.books.push({ id: bookId, versions: [version] });
    p.publication = { bookId, versionId: version.id, ruleId };
    p.acceptedDraft = draft;
  }
  p.state = command.decision;
  p.reviewedAt = now();
  return p.id;
}
