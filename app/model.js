import { randomUUID } from 'node:crypto';

export const kinds = ['goal', 'plan'];
export const states = ['plan', 'doing', 'review', 'archive'];
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/;

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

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
  const { kind, parentId, title, description } = object(raw, '目标或计划');
  requireValue(kinds.includes(kind), '目标层级无效。');
  requireValue(kind !== 'goal' || !parentId, '目标无需上级。');
  return { id: key, kind, parentId: kind === 'goal' ? null : id(parentId),
    title: text(title, '标题', 160), description: text(description, '说明', 10000, true), version: 1 };
}

function parseAction(raw, key) {
  const { title, description, dueDate, links = [], state = 'plan' } = object(raw, '行动');
  requireValue(Array.isArray(links) && links.length <= 200, '关联目标格式无效或数量超过上限。');
  requireValue(states.includes(state), '行动状态无效。');
  return { id: key, title: text(title, '行动名称', 160), description: text(description, '说明', 10000, true),
    dueDate: date(dueDate), links: [...new Set(links.map(id))], state, progress: [], summary: null,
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

export function emptyWorkspace() {
  return { schemaVersion: 2, id: randomUUID(), nodes: [], actions: [], drafts: [] };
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
  if (workspace.schemaVersion === 2) return workspace;
  requireValue(workspace.schemaVersion === 1, '工作区版本不受支持。');
  const { nodes, redirects, notes } = flattenLegacy(workspace.nodes);
  return {
    ...workspace,
    schemaVersion: 2,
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

export function mutate(workspace, command) {
  object(command, '操作');
  const { type, record } = command;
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
    node.version = nextVersion(existing ?? {});
    replace(workspace.nodes, node, existing);
    return node.id;
  }

  if (type === 'saveAction') {
    const existing = record?.id ? get(workspace.actions, id(record.id)) : null;
    requireValue(!record?.id || existing, '行动不存在。');
    requireValue(existing?.state !== 'archive' || !existing.links.length, '请先重新打开已归档行动。');
    const fields = existing?.state === 'archive' ? { ...existing, links: record.links } : record;
    const action = parseAction({ ...fields, state: existing?.state ?? 'plan' }, existing?.id ?? randomUUID());
    if (existing) {
      action.progress = existing.progress;
      action.summary = existing.summary;
      action.history = existing.history;
      action.archivedAt = existing.archivedAt;
      action.version = nextVersion(existing);
    }
    validateAction(action, workspace.nodes);
    replace(workspace.actions, action, existing);
    return action.id;
  }

  if (type === 'import') {
    const { newNodes, newActions, skipped, updatedGoals } = previewImport(workspace, command.data);
    for (const node of updatedGoals) replace(workspace.nodes, node, get(workspace.nodes, node.id));
    workspace.nodes.push(...newNodes);
    workspace.actions.push(...newActions);
    return { nodes: newNodes.length, actions: newActions.length, skipped: skipped.length, updatedGoals: updatedGoals.length };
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
  if (type === 'move') {
    const { state } = command;
    requireValue(states.includes(state), '行动状态无效。');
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
  return action.id;
}
