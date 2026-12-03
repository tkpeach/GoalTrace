import { createHash, randomUUID } from 'node:crypto';

import { InputError } from './input-error.js';
export { InputError } from './input-error.js';
import { handbookCommands, changeHandbook } from './handbooks.js';
import { activeRules, bookFor } from '../public/handbook-data.js';

export const kinds = ['goal', 'plan'];
export const states = ['plan', 'doing', 'review', 'archive'];
export const workspaceSchemaVersion = 4;
const feedbackEffects = ['positive', 'partial', 'neutral', 'negative', 'unknown', 'deferred'];
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/;

function requireValue(condition, message) {
  if (!condition) throw new InputError(message);
}

function object(value, label) {
  requireValue(value && typeof value === 'object' && !Array.isArray(value), label + '格式无效。');
  return value;
}

function text(value, label, limit, optional = false) {
  if (optional && (value === undefined || value === null || value === '')) return '';
  requireValue(typeof value === 'string' && value.trim().length <= limit, label + '长度不能超过 ' + limit + ' 字。');
  const result = value.trim();
  requireValue(optional || result, '请填写' + label + '。');
  return result;
}

function id(value) {
  requireValue(typeof value === 'string' && idPattern.test(value), '记录 ID 格式无效。');
  return value;
}

function date(value) {
  if (value === undefined || value === null || value === '') return '';
  requireValue(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value), '日期须使用 YYYY-MM-DD。');
  const parsed = new Date(value);
  requireValue(!Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value, '日期无效。');
  return value;
}

function timestamp(value) {
  requireValue(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value), '进展和总结时间须包含时区。');
  date(value.slice(0, 10));
  const parsed = new Date(value);
  requireValue(!Number.isNaN(parsed.valueOf()), '时间无效。');
  return parsed.toISOString();
}

const now = () => new Date().toISOString();
const get = (rows, key) => rows.find((row) => row.id === key);
const nextVersion = (row) => Number(row.version || 0) + 1;

function parseNode(raw, key) {
  const { kind, parentId, title, description, archivedAt, archiveSummary } = object(raw, '目标或计划');
  requireValue(kinds.includes(kind), '目标层级无效。');
  requireValue(kind !== 'goal' || !parentId, '目标无需上级。');
  const node = { id: key, kind, parentId: kind === 'goal' ? null : id(parentId),
    title: text(title, '标题', 160), description: text(description, '说明', 10000, true),
    archivedAt: archivedAt ? timestamp(archivedAt) : null, version: 1 };
  if (archiveSummary && typeof archiveSummary === 'object') {
    node.archiveSummary = {
      at: timestamp(archiveSummary.at),
      result: text(archiveSummary.result, '实际结果', 10000, true),
      reason: text(archiveSummary.reason, '归档理由', 1000, true)
    };
  }
  return node;
}

function textList(value, label, limit, itemLength) {
  if (value === undefined) return [];
  requireValue(Array.isArray(value) && value.length <= limit, label + '最多 ' + limit + ' 项。');
  return [...new Set(value.map((item) => text(item, label, itemLength)))];
}

function parseTags(value) {
  const normalized = Array.isArray(value) ? value.map((item) => typeof item === 'string'
    ? item.normalize('NFKC').toLowerCase() : item) : value;
  return textList(normalized, '标签', 12, 40);
}

function parseAction(raw, key) {
  const { title, description, dueDate, links = [], state = 'plan' } = object(raw, '行动');
  requireValue(Array.isArray(links) && links.length <= 200, '关联目标格式无效或数量超过上限。');
  requireValue(states.includes(state), '行动状态无效。');
  return { id: key, title: text(title, '行动名称', 160), description: text(description, '说明', 10000, true),
    dueDate: date(dueDate), links: [...new Set(links.map(id))], state, progress: [], summary: null,
    tags: parseTags(raw.tags), steps: textList(raw.steps, '执行步骤', 60, 500),
    history: [], archivedAt: null, version: 1 };
}

function parseProgress(raw) {
  const { id: key, at, body } = object(raw, '进展');
  return { id: id(key), at: timestamp(at), body: text(body, '进展', 10000) };
}

function parseSummary(raw) {
  const { at, result, next } = object(raw, '总结');
  return { at: timestamp(at), result: text(result, '实际结果', 10000), next: text(next, '下一轮建议', 10000, true) };
}

function hasReopenedSummary(action) {
  return Boolean(action.summary && action.history.some(({ from }) => from === 'archive'));
}

function updateSummary(action, fields, at, requireResult = false) {
  if (!hasReopenedSummary(action)) {
    return parseSummary({ ...fields, at });
  }
  const result = text(fields.result ?? '', '补充的实际结果', 10000, !requireResult);
  const next = text(fields.next, '补充的下一轮经验', 10000, true);
  requireValue(result || next, '请至少填写一项总结补充。');
  const append = (previous, addition) => [previous, addition].filter(Boolean).join('\n\n');
  return {
    at,
    result: text(append(action.summary.result, result), '追加后的实际结果', 10000),
    next: text(append(action.summary.next, next), '追加后的下一轮经验', 10000, true)
  };
}

function emptyFeedback() {
  return { assets: [], applications: [], validations: [], events: [], receipts: [] };
}

function emptyHandbooks() {
  return { books: [], proposals: [], decisions: [] };
}

export function emptyWorkspace() {
  return { schemaVersion: workspaceSchemaVersion, id: randomUUID(), nodes: [], actions: [], drafts: [], handbooks: emptyHandbooks(), feedback: emptyFeedback() };
}

function validateNode(node, nodes) {
  if (node.kind === 'goal') return;
  const parent = get(nodes, node.parentId);
  requireValue(parent?.kind === 'goal', '具体计划必须关联一个目标。');
}

function validateAction(action, nodes) {
  requireValue(action.links.length > 0, '行动必须至少关联一个目标。也可以关联该目标下的具体计划。');
  for (const key of action.links) {
    const node = get(nodes, key);
    requireValue(node, '关联的目标或计划不存在：' + key);
    requireValue(node.kind === 'goal' || get(nodes, node.parentId)?.kind === 'goal', '所选计划必须隶属于一个目标。');
  }
  requireValue(action.state !== 'archive' || action.summary, '归档前请保存总结。');
}

function replace(rows, row, existing) {
  if (existing) rows[rows.indexOf(existing)] = row;
  else rows.push(row);
}

function unique(rows, label) {
  requireValue(new Set(rows.map((row) => row.id)).size === rows.length, label + '中有重复 ID。');
}

function legacyRedirects(nodes) {
  return new Map(nodes.filter((row) => row.kind === 'goal').flatMap((row) =>
    (row.legacyMilestones ?? []).map((milestone) => [milestone.id, row.id])));
}

function flattenLegacy(nodes, existing = []) {
  const redirects = legacyRedirects(existing);
  const effectiveNodes = new Map([...nodes, ...existing].map((row) => [row.id, row]));
  const notes = new Map();
  for (const row of nodes) {
    if (row.kind !== 'milestone') continue;
    const parentId = id(row.parentId);
    requireValue(effectiveNodes.get(parentId)?.kind === 'goal', '旧阶段目标缺少上级目标：' + row.id);
    requireValue(!redirects.has(row.id) || redirects.get(row.id) === parentId, '旧阶段目标的上级与已有记录冲突：' + row.id);
    requireValue(effectiveNodes.get(row.id)?.kind === 'milestone', '旧阶段目标 ID 与已有记录冲突：' + row.id);
    redirects.set(row.id, parentId);
    const note = { id: row.id, title: text(row.title, '阶段目标标题', 160),
      description: text(row.description, '阶段目标说明', 10000, true) };
    if (!notes.has(parentId)) notes.set(parentId, []);
    notes.get(parentId).push(note);
  }
  const flattened = nodes.filter((row) => row.kind !== 'milestone').map((row) => {
    if (row.kind !== 'plan' || !redirects.has(row.parentId)) return row;
    return { ...row, parentId: redirects.get(row.parentId) };
  });
  return { nodes: flattened, redirects, notes };
}

function remapLinks(links, redirects) {
  return Array.isArray(links) ? [...new Set(links.map((key) => redirects.get(key) ?? key))] : links;
}

export function migrateWorkspace(workspace) {
  if (workspace.schemaVersion === workspaceSchemaVersion) return workspace;
  if (workspace.schemaVersion === 3) return { ...workspace, schemaVersion: workspaceSchemaVersion, handbooks: emptyHandbooks() };
  if (workspace.schemaVersion === 2) return { ...workspace, schemaVersion: workspaceSchemaVersion, handbooks: emptyHandbooks(), feedback: emptyFeedback() };
  requireValue(workspace.schemaVersion === 1, '工作区版本不受支持。');
  const { nodes, redirects, notes } = flattenLegacy(workspace.nodes);
  return {
    ...workspace,
    schemaVersion: workspaceSchemaVersion,
    handbooks: emptyHandbooks(), feedback: emptyFeedback(),
    nodes: nodes.map((node) => notes.has(node.id) ? { ...node, legacyMilestones: notes.get(node.id) } : node),
    actions: workspace.actions.map((action) => ({ ...action, links: remapLinks(action.links, redirects) }))
  };
}

export function previewImport(workspace, input) {
  object(input, '导入文件');
  requireValue([1, 2].includes(input.schemaVersion), '导入文件须使用 schemaVersion 1 或 2。');
  const { nodes = [], actions = [] } = input;
  requireValue(Array.isArray(nodes) && Array.isArray(actions) && nodes.length + actions.length <= 2000, '导入记录格式无效或超过 2000 条。');
  for (const row of nodes) id(row?.id);
  unique(nodes, '目标和计划');
  const normalized = input.schemaVersion === 1 ? flattenLegacy(nodes, workspace.nodes) : { nodes, redirects: new Map(), notes: new Map() };
  const parsedNodes = normalized.nodes.map((row) => parseNode(row, row.id));
  const parsedActions = actions.map((row) => {
    const links = input.schemaVersion === 1 ? remapLinks(row?.links, normalized.redirects) : row?.links;
    const action = parseAction({ ...row, links }, id(row?.id));
    const progress = row.progress ?? [];
    requireValue(Array.isArray(progress) && progress.length <= 2000, '进展格式无效或超过 2000 条。');
    action.progress = progress.map(parseProgress).sort((a, b) => a.at.localeCompare(b.at));
    unique(action.progress, '进展');
    action.summary = row.summary == null ? null : parseSummary(row.summary);
    action.archivedAt = action.state === 'archive' ? timestamp(row.archivedAt ?? action.summary?.at) : null;
    return action;
  });
  unique(parsedActions, '行动');

  const newNodes = parsedNodes.filter((row) => !get(workspace.nodes, row.id));
  const newActions = parsedActions.filter((row) => !get(workspace.actions, row.id));
  const updatedGoals = [];
  for (const node of [...workspace.nodes, ...newNodes]) {
    if (node.kind !== 'goal') continue;
    const currentNotes = node.legacyMilestones ?? [];
    const added = (normalized.notes.get(node.id) ?? []).filter((note) => !get(currentNotes, note.id));
    if (!added.length) continue;
    const legacyMilestones = [...currentNotes, ...added];
    if (newNodes.includes(node)) node.legacyMilestones = legacyMilestones;
    else updatedGoals.push({ ...node, legacyMilestones, version: nextVersion(node) });
  }
  const allNodes = [...workspace.nodes, ...newNodes];
  for (const node of newNodes) validateNode(node, allNodes);
  for (const action of newActions) validateAction(action, allNodes);

  const skipped = [
    ...parsedNodes.filter((row) => get(workspace.nodes, row.id)),
    ...parsedActions.filter((row) => get(workspace.actions, row.id))
  ];
  return { newNodes, newActions, skipped, updatedGoals };
}

function feedbackEvent(workspace, type, aggregateId, refs, operationId) {
  workspace.feedback.events.push({ id: randomUUID(), type, at: now(), aggregateId, refs, operationId });
}

export function feedbackOperation(command) {
  if (!handbookCommands.includes(command?.type) && !['createFeedback', 'reviseFeedback', 'setFeedbackPaused', 'applyFeedback', 'validateFeedback'].includes(command?.type) &&
      !(command?.type === 'move' && command.feedbackReviews !== undefined)) return null;
  const operationId = id(command.operationId);
  return { id: operationId, hash: createHash('sha256').update(JSON.stringify(command)).digest('hex') };
}

function feedbackVersion(input, source, number) {
  const record = object(input, '反馈');
  const tags = parseTags(record.tags);
  const exclusions = parseTags(record.exclusions);
  requireValue(!tags.some((tag) => exclusions.includes(tag)), '匹配标签与排除标签不能相同。');
  return {
    id: randomUUID(), number, at: now(), title: text(record.title, '经验标题', 160),
    suggestion: text(record.suggestion, '核心建议', 2000), applicability: text(record.applicability, '适用条件', 1000),
    step: text(record.step, '建议执行步骤', 500), tags, exclusions, source
  };
}

function createFeedback(workspace, action, command) {
  requireValue(action.state === 'archive' && action.summary, '归档后才能提炼反馈。');
  const key = randomUUID();
  const version = feedbackVersion(command.record, {
    actionId: action.id, actionTitle: action.title, actionVersion: action.version, archivedAt: action.archivedAt,
    links: [...action.links], summary: { ...action.summary }
  }, 1);
  const versionId = version.id;
  workspace.feedback.assets.push({ id: key, currentVersionId: versionId, versions: [version] });
  feedbackEvent(workspace, 'FeedbackConfirmed', key, { actionId: action.id, versionId }, command.operationId);
  return key;
}

function applyFeedback(workspace, action, command) {
  requireValue(action.state !== 'archive', '请先重新打开行动，再采用经验。');
  const applications = workspace.feedback.applications;
  let origin;
  if (command.type === 'applyHandbookRule') {
    const found = bookFor(workspace, command.bookId);
    requireValue(found && found.version.id === command.bookVersionId, '手册已更新，请重新打开。');
    const rule = activeRules(workspace, found.version, action).find(row => row.id === command.ruleId);
    requireValue(rule, '这条规则当前不可用于该行动。');
    requireValue(!applications.some(row => row.actionId === action.id && row.rule?.ruleId === rule.id &&
      row.rule.bookVersionId === found.version.id), '该行动已采用这条规则。');
    origin = { rule: { bookId: found.book.id, bookVersionId: found.version.id, ruleId: rule.id } };
  } else {
    const asset = get(workspace.feedback.assets, id(command.feedbackId));
    const version = asset && get(asset.versions, id(command.versionId));
    requireValue(version && asset.currentVersionId === version.id, '经验版本已变化，请从详情重新打开。');
    requireValue(!asset.paused, '这条经验已暂停推荐。');
    requireValue(version.source.actionId !== action.id, '请选择另一项行动采用这条经验。');
    requireValue(!version.exclusions.some((tag) => action.tags?.includes(tag)), '该行动的标签命中此经验的排除条件。');
    requireValue(!applications.some(row => row.actionId === action.id && row.versionId === version.id), '当前行动已采用这个版本。');
    origin = { feedbackId: asset.id, versionId: version.id };
  }
  const step = text(command.step, '本次执行步骤', 500);
  const before = action.steps ?? [];
  requireValue(!before.includes(step), '行动已有相同的执行步骤，请写明本次要增加或调整的具体做法。');
  const after = textList([...before, step], '执行步骤', 60, 500);
  const application = {
    id: randomUUID(), at: now(), actionId: action.id, ...origin,
    context: { actionTitle: action.title, links: [...action.links], tags: [...(action.tags ?? [])] },
    method: text(command.method, '采用方式', 2000), before, after
  };
  action.steps = after;
  action.version = nextVersion(action);
  workspace.feedback.applications.push(application);
  feedbackEvent(workspace, 'FeedbackApplied', application.id,
    { actionId: action.id, ...origin }, command.operationId);
  return application.id;
}

function validateFeedback(workspace, action, record, operationId) {
  requireValue(action.state === 'archive', '归档后可以记录本次采用的效果。');
  object(record, '效果验证');
  const application = get(workspace.feedback.applications, id(record.applicationId));
  requireValue(application?.actionId === action.id, '这条采用记录不属于当前行动。');
  requireValue(feedbackEffects.includes(record.effect), '请选择有效的效果评价。');
  const deferred = record.effect === 'deferred';
  const validation = {
    id: randomUUID(), applicationId: application.id, at: now(), effect: record.effect,
    evidence: text(record.evidence ?? '', deferred ? '延后说明' : '评价依据', 3000, deferred),
    actionVersion: action.version, archiveAt: action.archivedAt
  };
  if (deferred) {
    requireValue(!workspace.feedback.validations.some((row) => row.applicationId === application.id && row.effect !== 'deferred'),
      '已经有评价，可以补充新证据或保留已有记录。');
  }
  workspace.feedback.validations.push(validation);
  feedbackEvent(workspace, deferred ? 'FeedbackValidationDeferred' : 'FeedbackValidated',
    validation.id, { applicationId: application.id, actionId: action.id, versionId: application.versionId }, operationId);
  return validation.id;
}

export function mutate(workspace, command) {
  object(command, '操作');
  const { type, record } = command;
  if (handbookCommands.includes(type) && type !== 'applyHandbookRule') return changeHandbook(workspace, command);
  if (type === 'saveNode') {
    const existing = record?.id ? get(workspace.nodes, id(record.id)) : null;
    requireValue(!record?.id || existing, '目标或计划不存在。');
    const node = parseNode(record, existing?.id ?? randomUUID());
    requireValue(!existing || node.kind === existing.kind, '已创建记录的层级固定。');
    validateNode(node, workspace.nodes);
    if (existing?.legacyMilestones) node.legacyMilestones = existing.legacyMilestones;
    if (existing?.sourceActionId) {
      node.sourceActionId = existing.sourceActionId;
      node.sourceSummary = existing.sourceSummary;
    }
    if (existing?.archivedAt) {
      node.archivedAt = existing.archivedAt;
      node.archiveSummary = existing.archiveSummary;
    }
    node.version = nextVersion(existing ?? {});
    replace(workspace.nodes, node, existing);
    return node.id;
  }

  if (type === 'archiveNode') {
    const node = get(workspace.nodes, id(command.nodeId));
    requireValue(node, '目标或计划不存在。');
    requireValue(kinds.includes(node.kind), '记录类型无效。');
    const label = node.kind === 'goal' ? '目标' : '计划';
    requireValue(!node.archivedAt, '该' + label + '已处于归档状态。');
    const at = now();
    const summary = command.summary ? {
      at,
      result: text(command.summary.result, '实际结果', 10000, true),
      reason: text(command.summary.reason, '归档理由', 1000, true)
    } : null;
    node.archivedAt = at;
    if (summary) node.archiveSummary = summary;
    node.version = nextVersion(node);
    return node.id;
  }

  if (type === 'reopenNode') {
    const node = get(workspace.nodes, id(command.nodeId));
    requireValue(node, '目标或计划不存在。');
    requireValue(kinds.includes(node.kind), '记录类型无效。');
    const label = node.kind === 'goal' ? '目标' : '计划';
    requireValue(node.archivedAt, '该' + label + '当前处于活跃状态，无需重开。');
    node.archivedAt = null;
    node.version = nextVersion(node);
    return node.id;
  }

  if (type === 'saveAction') {
    const existing = record?.id ? get(workspace.actions, id(record.id)) : null;
    requireValue(!record?.id || existing, '行动不存在。');
    requireValue(existing?.state !== 'archive' || !existing.links.length, '请先重新打开已归档行动。');
    const fields = existing?.state === 'archive' ? { ...existing, links: record.links } : record;
    const action = parseAction({ ...fields, state: existing?.state ?? 'plan' }, existing?.id ?? randomUUID());
    if (existing) {
      if (fields?.tags === undefined) action.tags = existing.tags ?? [];
      if (fields?.steps === undefined) action.steps = existing.steps ?? [];
      action.progress = existing.progress;
      action.summary = existing.summary;
      action.history = existing.history;
      action.archivedAt = existing.archivedAt;
      action.version = nextVersion(existing);
    }
    validateAction(action, workspace.nodes);
    replace(workspace.actions, action, existing);
    if (!existing) feedbackEvent(workspace, 'ActionCreated', action.id, {});
    return action.id;
  }

  if (type === 'import') {
    const { newNodes, newActions, skipped, updatedGoals } = previewImport(workspace, command.data);
    for (const node of updatedGoals) replace(workspace.nodes, node, get(workspace.nodes, node.id));
    workspace.nodes.push(...newNodes);
    workspace.actions.push(...newActions);
    return { nodes: newNodes.length, actions: newActions.length, skipped: skipped.length, updatedGoals: updatedGoals.length };
  }

  if (type === 'reviseFeedback' || type === 'setFeedbackPaused') {
    const asset = get(workspace.feedback.assets, id(command.feedbackId));
    const previous = asset && get(asset.versions, id(command.versionId));
    requireValue(previous && previous.id === asset.currentVersionId, '经验版本已变化，请从详情重新打开。');
    if (type === 'reviseFeedback') {
      const version = feedbackVersion(command.record, previous.source, previous.number + 1);
      asset.versions.push(version);
      asset.currentVersionId = version.id;
      feedbackEvent(workspace, 'FeedbackRevised', asset.id,
        { previousVersionId: previous.id, versionId: version.id }, command.operationId);
    } else {
      requireValue(typeof command.paused === 'boolean', '请选择推荐状态。');
      asset.paused = command.paused;
      feedbackEvent(workspace, asset.paused ? 'FeedbackPaused' : 'FeedbackResumed', asset.id,
        { versionId: previous.id }, command.operationId);
    }
    return asset.id;
  }

  if (type === 'confirmDraft') {
    const draft = get(workspace.drafts, id(command.draftId));
    requireValue(draft && !draft.planId, '计划草稿不存在或已确认。');
    const planId = mutate(workspace, { type: 'saveNode', record: { title: record?.title, description: record?.description, parentId: record?.parentId, kind: 'plan' } });
    const plan = get(workspace.nodes, planId);
    plan.sourceActionId = draft.sourceActionId;
    plan.sourceSummary = draft.sourceSummary;
    draft.planId = planId;
    draft.version = nextVersion(draft);
    return planId;
  }

  const action = get(workspace.actions, id(command.actionId));
  requireValue(action, '行动不存在。');
  requireValue(action.links.length > 0, '请先为这条历史行动补关联目标。');
  if (type === 'createFeedback') return createFeedback(workspace, action, command);
  if (type === 'applyFeedback' || type === 'applyHandbookRule') return applyFeedback(workspace, action, command);
  if (type === 'validateFeedback') return validateFeedback(workspace, action, command, command.operationId);
  if (type === 'move') {
    const { state } = command;
    requireValue(states.includes(state), '行动状态无效。');
    const reviews = command.feedbackReviews ?? [];
    requireValue(Array.isArray(reviews) && reviews.length <= 60, '归档验证记录格式无效。');
    requireValue(!reviews.length || (state === 'archive' && action.state !== 'archive'), '请在本次归档时提交反馈评价。');
    if (action.state === state) return action.id;
    const at = now();
    let summary = action.summary;
    if (state === 'archive') {
      if (command.summary !== undefined || hasReopenedSummary(action)) {
        const fields = command.summary === undefined ? {} : object(command.summary, '总结');
        summary = updateSummary(action, fields, at, true);
      }
      requireValue(summary, '归档前请填写实际结果。');
    }
    const reason = text(command.reason ?? '', '状态变更理由', 1000);
    action.history.push({ from: action.state, to: state, at, reason });
    action.state = state;
    action.summary = summary;
    action.archivedAt = state === 'archive' ? at : null;
    action.version = nextVersion(action);
    if (state === 'archive') {
      feedbackEvent(workspace, 'ActionArchived', action.id, { actionVersion: action.version }, command.operationId);
      requireValue(new Set(reviews.map((entry) => entry?.applicationId)).size === reviews.length, '同一次采用只能提交一条归档评价。');
      for (const review of reviews) validateFeedback(workspace, action, review, command.operationId);
    } else if (state === 'doing') feedbackEvent(workspace, 'ActionStarted', action.id, { actionVersion: action.version });
    return action.id;
  }

  if (type === 'createDraft') {
    requireValue(action.state === 'archive' && action.summary, '归档后才能生成下一轮计划草稿。');
    const existing = workspace.drafts.find((row) => row.sourceActionId === action.id && !row.planId);
    if (existing) return existing.id;
    const draft = {
      id: randomUUID(), sourceActionId: action.id, sourceSummary: action.summary,
      title: action.title.slice(0, 154) + ' · 下一轮', description: action.summary.next || action.summary.result,
      createdAt: now(), planId: null, version: 1
    };
    workspace.drafts.push(draft);
    return draft.id;
  }

  requireValue(action.state !== 'archive', '请先重新打开已归档行动。');
  if (type === 'addProgress') action.progress.push(parseProgress({ id: randomUUID(), at: now(), body: command.body }));
  else if (type === 'saveSummary') action.summary = updateSummary(action, command, now());
  else throw new InputError('未知操作。');
  action.version = nextVersion(action);
  if (type === 'saveSummary') feedbackEvent(workspace, 'ActionReviewed', action.id, { actionVersion: action.version });
  return action.id;
}
