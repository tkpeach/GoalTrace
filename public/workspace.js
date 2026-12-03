import { createHandbookUI } from './handbooks.js';
import { createFeedbackUI, feedbackActionFields } from './feedback.js';

const root = document.getElementById('gt-workspace');
const find = (selector) => root.querySelector(selector);
const token = document.querySelector('meta[name=goaltrace-token]').content;
const labels = { plan: '计划', doing: '执行', review: '总结', archive: '归档' };
const transitionHints = {
  plan: '写明调整原因，以及接下来的安排。',
  doing: '写明已经开始的工作，或已经具备的启动条件。',
  review: '写明已经取得的进展，以及需要总结的结果。',
  archive: '写明归档依据，以及是否还有后续安排。'
};
const kinds = { goal: '目标', plan: '具体计划' };
const parents = { plan: 'goal' };
const lanes = [...root.querySelectorAll('[data-lane]')];
const move = find('#gt-move');
const dateFilter = find('#gt-date-filter');
const editor = find('#gt-editor');
const editorForm = find('#gt-editor-form');
const editorFields = editorForm.elements;
const transitionDialog = find('#gt-transition');
const transitionForm = find('#gt-transition-form');
const reasonInput = find('#gt-reason');
const archiveResult = find('#gt-archive-result');
const archiveNext = find('#gt-archive-next');
const transitionSubmit = find('[data-transition-submit]');
const transitionCancel = find('[data-transition-cancel]');
const importer = find('#gt-import');
const importFile = find('#gt-import-file');
const importCommit = find('[data-import-commit]');
const goalArchiveDialog = find('#gt-goal-archive');
const goalArchiveForm = find('#gt-goal-archive-form');
const goalArchiveResult = find('#gt-goal-archive-result');
const goalArchiveReason = find('#gt-goal-archive-reason');
const goalArchiveError = find('[data-goal-archive-error]');
const goalArchiveCancel = find('[data-goal-archive-cancel]');
const archiveGoalBtn = find('[data-archive-goal]');
const reopenGoalBtn = find('[data-reopen-goal]');
const includeArchivedGoalsToggle = find('#gt-include-archived-goals');
const archivedGoalsToggleBox = find('#gt-archived-goals-toggle');
const inputs = { note: find('#gt-note'), result: find('#gt-result'), next: find('#gt-next-text') };
const unsaved = new Map();
let current;
let scope = null;
let overview = false;
let selectedId;
let dragged;
let editorContext;
let pendingImport;
let pendingTransition;
let busy = false;
let statusError = false;
const feedbackUI = createFeedbackUI({
  root, workspace: () => current?.workspace, revision: () => current?.revision,
  write, announce, make, button, formatTime: (at) => time(at).textContent,
  openRuleHistory: ref => handbookUI.historical(ref),
  goToAction(id) {
    if (!current?.workspace.actions.some((row) => row.id === id)) return;
    selectedId = id;
    dateFilter.value = 'all';
    setScope(null);
    find('#gt-detail-title').scrollIntoView({ block: 'nearest' });
  }
});

const handbookUI = createHandbookUI({ root, workspace: () => current?.workspace, revision: () => current?.revision,
  request, write, make, button, adopt: feedbackUI.adoptRule, async refresh() {
    current = await request('workspace');
    render();
  } });

function make(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(text, className, handler) {
  const element = make('button', text, className);
  element.type = 'button';
  element.addEventListener('click', handler);
  return element;
}

function announce(text = '', error = false) {
  const box = find('.gt-message');
  box.dataset.error = String(error);
  box.textContent = text;
  statusError = error;
}

async function request(path, data) {
  const headers = { 'X-GoalTrace-Token': token };
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch('/api/' + path, {
      headers, method: data === undefined ? 'GET' : 'POST', cache: 'no-store',
      body: data === undefined ? undefined : JSON.stringify(data)
    });
  } catch {
    throw new Error('连接不上本机工作区。请确认 GoalTrace 仍在运行，再重试。');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || '工作区返回了错误，请重新打开工作区后重试。');
    error.status = response.status;
    throw error;
  }
  if (!result || !Object.keys(result).length) throw new Error('没有收到有效的工作区响应，请重新打开工作区后重试。');
  return result;
}

async function write(command, after, expectedRevision = current?.revision) {
  if (!current) throw new Error('工作区尚未打开，请重新打开工作区。');
  if (busy) throw new Error('正在保存另一项修改，请稍等片刻再试。');
  busy = true;
  try {
    current = await request('change', { revision: expectedRevision, command });
    after?.(current.result);
    render();
    return true;
  } catch (error) {
    if (error.status === 409) {
      try {
        current = await request('workspace');
        render();
      } catch {
        throw new Error('暂时无法读取最新工作区，请刷新后重试。');
      }
    }
    throw error;
  } finally {
    busy = false;
  }
}

function detailFeedback(text, error = false, actionId = selectedId) {
  if (selectedId !== actionId) {
    announce(text, error);
    return;
  }
  const box = find('[data-detail-feedback]');
  box.dataset.actionId = actionId;
  box.dataset.error = String(error);
  box.textContent = text;
}

function run(command, success, selectResult = () => {}) {
  if (!busy) detailFeedback('正在保存…', false, command.actionId);
  return write(command, (result) => {
    selectResult(result);
    detailFeedback(success, false, command.actionId);
  }).catch((error) => {
    detailFeedback(error.message, true, command.actionId);
    render();
    return false;
  });
}

function nodeFor(id) {
  return current.workspace.nodes.find((node) => node.id === id);
}

function nodePath(id) {
  const path = [];
  for (let node = nodeFor(id); node; node = nodeFor(node.parentId)) path.unshift(node);
  return path;
}

function pathName(id) {
  return nodePath(id).map((node) => node.title).join(' › ');
}

function matches(action) {
  if (scope) return action.links.some((id) => nodePath(id).some((node) => node.id === scope));
  if (includeArchivedGoalsToggle?.checked) return true;
  const paths = action.links.map(nodePath);
  if (!paths.length) return true;
  return paths.some((path) => path.every((node) => !node.archivedAt));
}

function setScope(id) {
  if (!current) return;
  scope = id;
  overview = false;
  if (statusError) announce();
  render();
}

function renderTree() {
  function buildNode(node) {
    const item = make('li');
    const target = button(undefined, '', () => {
      const focused = document.activeElement === target;
      setScope(node.id);
      if (focused) find('[data-tree] button[aria-pressed=true], [data-archived-tree] button[aria-pressed=true]')?.focus({ preventScroll: true });
    });
    target.setAttribute('aria-pressed', String(node.id === scope));
    target.dataset.kind = node.kind;
    const isNodeArchived = Boolean(node.archivedAt);
    if (isNodeArchived) target.dataset.archived = 'true';
    const badgeText = isNodeArchived ? (node.kind === 'goal' ? '已归档' : '计划·已归档') : kinds[node.kind];
    target.append(make('small', badgeText), make('span', node.title, 'gt-tree-title'));
    item.append(target);
    const children = current.workspace.nodes.filter((child) => child.parentId === node.id);
    if (children.length) {
      const list = make('ul');
      list.append(...children.map(buildNode));
      item.append(list);
    }
    return item;
  }

  const activeGoals = current.workspace.nodes.filter((node) => node.kind === 'goal' && !node.archivedAt);
  const archivedGoals = current.workspace.nodes.filter((node) => node.kind === 'goal' && Boolean(node.archivedAt));

  find('[data-plans]').setAttribute('aria-pressed', String(overview));
  find('[data-all]').setAttribute('aria-pressed', String(!overview && !scope));
  find('[data-tree]').replaceChildren(...activeGoals.map(buildNode));

  const archivedBox = find('[data-archived-tree-box]');
  if (archivedGoals.length) {
    archivedBox.hidden = false;
    find('[data-archived-goals-count]').textContent = archivedGoals.length;
    find('[data-archived-tree]').replaceChildren(...archivedGoals.map(buildNode));
    if (archivedGoals.some((g) => g.id === scope || current.workspace.nodes.some((n) => n.id === scope && n.parentId === g.id))) {
      archivedBox.open = true;
    }
  } else {
    archivedBox.hidden = true;
  }

  const active = nodeFor(scope);
  find('[data-view-label]').hidden = overview;
  find('[data-scope-title]').textContent = overview ? '计划总览' : (active?.title ?? '全部行动');
  setText('[data-breadcrumb]', active?.parentId ? pathName(active.parentId) : '');
  setText('[data-scope-description]', active?.description);
  find('[data-edit-node]').hidden = !active;
  find('[data-source-action]').hidden = !active?.sourceActionId;

  const isArchived = Boolean(active?.archivedAt);
  const label = active ? kinds[active.kind] : '';
  archiveGoalBtn.hidden = overview || !active || isArchived;
  reopenGoalBtn.hidden = overview || !active || !isArchived;
  if (active) {
    archiveGoalBtn.querySelector('span').textContent = '归档' + label;
    reopenGoalBtn.querySelector('span').textContent = '重开' + label;
  }

  const archivedBanner = find('[data-goal-archived-banner]');
  if (active && isArchived) {
    archivedBanner.hidden = false;
    const dateText = active.archivedAt ? active.archivedAt.slice(0, 10) : '';
    const summaryText = active.archiveSummary?.result ? ' · 总结：' + active.archiveSummary.result : '';
    archivedBanner.textContent = '此' + label + '已于 ' + dateText + ' 归档' + summaryText;
  } else {
    archivedBanner.hidden = true;
    archivedBanner.textContent = '';
  }

  const notes = active?.legacyMilestones ?? [];
  find('[data-legacy-notes]').hidden = !notes.length;
  find('[data-legacy-list]').replaceChildren(...notes.map(({ title, description }) => {
    const item = make('li', title);
    if (description) item.append(make('div', description, 'gt-line'));
    return item;
  }));
}

function clearDrag() {
  dragged = undefined;
  for (const lane of lanes) lane.classList.remove('gt-target', 'gt-over');
}

function highlightSelection() {
  const cards = root.querySelectorAll('[data-card-id]');
  for (const card of cards) card.setAttribute('aria-pressed', String(card.dataset.cardId === selectedId));
}

function renderBoard(visible) {
  for (const lane of lanes) {
    const actions = visible.filter((action) => action.state === lane.dataset.lane);
    lane.querySelector('.gt-count').textContent = actions.length;
    const cards = lane.querySelector('[data-cards]');
    cards.replaceChildren();
    if (!actions.length) cards.append(make('p', '暂无行动', 'gt-small gt-empty'));
    for (const action of actions) {
      const card = button(undefined, 'gt-card', () => {
        selectedId = action.id;
        if (statusError) announce();
        renderDetail(action);
        highlightSelection();
      });
      card.draggable = true;
      card.dataset.cardId = action.id;
      card.append(make('span', action.title, 'gt-card-title'));
      const meta = make('div', undefined, 'gt-card-meta');
      meta.append(make('span', action.links.length + ' 条路径', 'gt-small gt-card-paths'));
      if (action.dueDate) {
        const today = new Date().toLocaleDateString('sv-SE');
        const isOverdue = action.dueDate < today && action.state !== 'archive';
        const isToday = action.dueDate === today;
        const dueSpan = make('span', action.dueDate, 'gt-small gt-card-date');
        if (isOverdue) dueSpan.dataset.due = 'overdue';
        else if (isToday) dueSpan.dataset.due = 'today';
        else dueSpan.dataset.due = 'future';
        meta.append(dueSpan);
      }
      const experience = feedbackUI.badge(action);
      if (experience) meta.append(make('span', experience, 'gt-feedback-badge'));
      card.append(meta);
      card.addEventListener('dragstart', (event) => {
        if (busy) {
          announce('正在保存修改，请稍等片刻再拖动。', true);
          event.preventDefault();
          return;
        }
        dragged = action;
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', action.id);
        for (const target of lanes) target.classList.toggle('gt-target', target.dataset.lane !== action.state);
      });
      card.addEventListener('dragend', clearDrag);
      cards.append(card);
    }
  }
  highlightSelection();
}

function setText(selector, value) {
  const element = find(selector);
  element.textContent = value ?? '';
  element.hidden = !value;
}

function time(at) {
  const element = make('time', new Date(at).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' }));
  element.dateTime = at;
  return element;
}

function draftInput(element, action, field, value, readOnly = false) {
  const key = action.id + ':' + field;
  element.value = readOnly ? value : (unsaved.get(key) ?? value);
  element.readOnly = readOnly;
  element.oninput = () => {
    if (element.value === value) unsaved.delete(key);
    else unsaved.set(key, element.value);
  };
}

function selected() {
  return current?.workspace.actions.find((row) => row.id === selectedId);
}

function linkedDrafts(action) {
  return current.workspace.drafts.filter((row) => row.sourceActionId === action.id);
}

function canAppendSummary(action) {
  return Boolean(action.summary && action.history.some(({ from }) => from === 'archive'));
}

function renderDetail(action) {
  find('.gt-detail').hidden = !action;
  if (!action) return;
  const archived = action.state === 'archive';
  const needsGoal = !action.links.length;
  const feedback = find('[data-detail-feedback]');
  if (feedback.dataset.actionId !== action.id) feedback.textContent = '';
  find('[data-archived-hint]').hidden = !archived || needsGoal;
  const appendSummary = !archived && !needsGoal && canAppendSummary(action);
  const summaryVisible = action.state === 'review' || archived || appendSummary;
  find('#gt-detail-title').textContent = action.title;
  const status = find('[data-detail-status]');
  status.textContent = labels[action.state];
  status.dataset.status = action.state;
  move.value = action.state;
  move.disabled = needsGoal;
  const editAction = find('[data-edit-action]');
  editAction.hidden = archived && !needsGoal;
  editAction.textContent = needsGoal ? '补关联目标' : '编辑行动';
  setText('[data-description]', action.description);
  setText('[data-date]', action.dueDate ? '计划日期 ' + action.dueDate : '');
  const paths = action.links.map((id) => button(pathName(id), 'gt-path', () => setScope(id)));
  find('[data-paths]').replaceChildren(...(paths.length ? paths : [make('p', '请为这条历史行动补关联目标。', 'gt-small')]));
  feedbackUI.renderAction(action);
  handbookUI.renderAction(find('[data-action-experience]'), action);
  find('[data-progress]').replaceChildren(...action.progress.map(({ at, body }) => {
    const entry = make('li');
    entry.append(time(at), make('div', body, 'gt-line'));
    return entry;
  }));
  find('[data-history-box]').hidden = !action.history.length;
  find('[data-status-history]').replaceChildren(...action.history.map(({ at, from, to, reason }) => {
    const entry = make('li');
    entry.append(time(at), document.createTextNode(' · ' + labels[from] + ' → ' + labels[to]));
    entry.append(make('div', reason || '旧记录未填写变更理由。', 'gt-line'));
    return entry;
  }));
  find('[data-note-box]').hidden = archived || needsGoal;
  find('[data-summary-box]').hidden = !summaryVisible;
  const saveSummary = find('[data-save-summary]');
  saveSummary.hidden = archived || needsGoal;
  saveSummary.textContent = appendSummary ? '保存补充' : '保存总结';
  find('[data-saved-summary]').hidden = !appendSummary;
  setText('[data-saved-result]', appendSummary ? '实际结果 · ' + action.summary.result : '');
  setText('[data-saved-next]', appendSummary && action.summary.next ? '下一轮经验 · ' + action.summary.next : '');
  find('[data-result-label]').textContent = appendSummary ? '补充实际结果' : '实际结果';
  find('[data-next-label]').textContent = appendSummary ? '补充下一轮经验' : '下一轮建议';
  draftInput(inputs.note, action, 'note', '');
  draftInput(inputs.result, action, 'result', appendSummary ? '' : (action.summary?.result ?? ''), archived || needsGoal);
  draftInput(inputs.next, action, 'next', appendSummary ? '' : (action.summary?.next ?? ''), archived || needsGoal);
  const drafts = linkedDrafts(action);
  const pending = drafts.find((draft) => !draft.planId);
  const confirmed = drafts.findLast((draft) => draft.planId);
  const next = find('[data-next]');
  next.hidden = needsGoal || (!archived && !pending);
  next.textContent = pending ? '编辑下一轮计划草稿' : '生成下一轮计划草稿';
  const open = find('[data-open-plan]');
  open.hidden = !confirmed;
  open.onclick = confirmed ? () => setScope(confirmed.planId) : null;
}

function renderPlans() {
  const plans = current.workspace.nodes.filter((node) => node.kind === 'plan');
  const counts = new Map(plans.map((plan) => [plan.id, { plan: 0, doing: 0, review: 0, archive: 0 }]));
  for (const action of current.workspace.actions) {
    for (const id of new Set(action.links)) {
      const planCounts = counts.get(id);
      if (planCounts) planCounts[action.state]++;
    }
  }
  const goals = new Map(current.workspace.nodes.filter((node) => node.kind === 'goal').map((node) => [
    node.id,
    node.title + (node.archivedAt ? ' (已归档)' : '')
  ]));
  find('[data-plan-empty]').hidden = Boolean(plans.length);
  find('[data-plan-sheet]').hidden = !plans.length;
  find('[data-plan-rows]').replaceChildren(...plans.map((plan) => {
    const row = make('tr');
    const title = make('th');
    title.scope = 'row';
    const open = button(plan.title, 'gt-plan-link', () => {
      dateFilter.value = 'all';
      setScope(plan.id);
      find('[data-scope-title]').focus();
    });
    title.append(open);
    const planCounts = counts.get(plan.id);
    row.append(title, make('td', goals.get(plan.parentId), 'gt-plan-goal'));
    const stateKeys = ['plan', 'doing', 'review', 'archive'];
    for (const state of stateKeys) {
      const amount = planCounts[state];
      const cell = make('td', String(amount), amount ? 'gt-plan-number' : 'gt-plan-number gt-plan-zero');
      cell.dataset.status = state;
      row.append(cell);
    }
    const total = stateKeys.reduce((sum, state) => sum + planCounts[state], 0);
    row.append(make('td', String(total), 'gt-plan-number gt-plan-total'));
    return row;
  }));
}

function render() {
  if (!current) return;
  find('[data-plan-view]').hidden = !overview;
  find('[data-action-view]').hidden = overview;
  renderTree();
  if (overview) {
    renderPlans();
    return;
  }
  const hasArchivedGoals = current.workspace.nodes.some((n) => n.kind === 'goal' && n.archivedAt);
  archivedGoalsToggleBox.hidden = overview || Boolean(scope) || !hasArchivedGoals;
  const today = new Date().toLocaleDateString('sv-SE');
  const scoped = current.workspace.actions.filter((action) => action.links.length && matches(action));
  const visible = scoped.filter((action) => {
    if (dateFilter.value === 'today') return action.dueDate === today;
    if (dateFilter.value === 'overdue') return Boolean(action.dueDate && action.dueDate < today && action.state !== 'archive');
    return true;
  });
  find('[data-empty-filter]').hidden = dateFilter.value === 'all' || !scoped.length || Boolean(visible.length);
  const needsGoal = scope ? [] : current.workspace.actions.filter((action) => !action.links.length);
  find('[data-repair]').hidden = !needsGoal.length;
  find('[data-repair-actions]').replaceChildren(...needsGoal.map((action) =>
    button(action.title, 'gt-secondary', () => {
      selectedId = action.id;
      renderDetail(action);
      highlightSelection();
      find('[data-edit-action]').focus();
    })));
  if (![...visible, ...needsGoal].some((action) => action.id === selectedId)) {
    selectedId = visible[0]?.id ?? needsGoal[0]?.id;
  }
  renderBoard(visible);
  renderDetail(selected());
}

function requestStateChange(action, state) {
  move.value = selected()?.state ?? '';
  if (transitionDialog.open || action.state === state) return;
  if (busy) {
    announce('正在保存修改，请稍等片刻再移动。', true);
    return;
  }
  const resultDraft = unsaved.get(action.id + ':result');
  const nextDraft = unsaved.get(action.id + ':next');
  const appendSummary = state === 'archive' && canAppendSummary(action);
  const needsSummary = state === 'archive' &&
    (appendSummary || !action.summary || resultDraft !== undefined || nextDraft !== undefined);
  pendingTransition = { id: action.id, from: action.state, to: state,
    revision: current.revision, actionVersion: action.version, needsSummary, appendSummary };
  transitionForm.reset();
  find('[data-archive-summary]').hidden = !needsSummary;
  archiveResult.required = needsSummary;
  find('[data-archive-append-hint]').hidden = !appendSummary;
  find('[data-archive-result-label]').textContent = appendSummary ? '补充实际结果（必填）' : '实际结果（必填）';
  find('[data-archive-next-label]').textContent = appendSummary ? '补充下一轮经验（可选）' : '下一轮建议';
  if (needsSummary) {
    archiveResult.value = resultDraft ?? (appendSummary ? '' : (action.summary?.result ?? ''));
    archiveNext.value = nextDraft ?? (appendSummary ? '' : (action.summary?.next ?? ''));
  }
  transitionSubmit.textContent = state === 'archive' ? '确认归档' : '确认移动';
  transitionSubmit.disabled = false;
  find('[data-transition-error]').textContent = '';
  find('[data-transition-action]').textContent = action.title;
  find('[data-transition-route]').textContent = labels[action.state] + ' → ' + labels[state];
  find('#gt-transition-hint').textContent = action.state === 'archive'
    ? '写明重开原因和接下来要处理的事项。' : transitionHints[state];
  feedbackUI.prepareArchive(action, state);
  transitionDialog.showModal();
  (archiveResult.required ? archiveResult : reasonInput).focus();
}

transitionForm.addEventListener('invalid', (event) => {
  if (event.target.name === 'evidence') {
    find('[data-transition-error]').textContent = '请填写所选经验的评价依据，或选择跳过。';
    return;
  }
  const resultMissing = archiveResult.required && !archiveResult.value.trim();
  const resultMessage = pendingTransition?.appendSummary ? '请补充本次实际结果后再归档。' : '请填写实际结果后再归档。';
  find('[data-transition-error]').textContent = resultMissing ? resultMessage : '请填写进展变化或变更理由。';
}, true);
transitionCancel.addEventListener('click', () => transitionDialog.close());
transitionDialog.addEventListener('cancel', (event) => {
  if (busy) event.preventDefault();
});
transitionForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!pendingTransition || busy) return;
  const transition = pendingTransition;
  const reason = reasonInput.value.trim();
  const errorBox = find('[data-transition-error]');
  if (!reason) {
    errorBox.textContent = '请填写进展变化或变更理由。';
    reasonInput.focus();
    return;
  }

  const summary = transition.needsSummary ? { result: archiveResult.value.trim(), next: archiveNext.value.trim() } : undefined;
  if (summary && !summary.result) {
    errorBox.textContent = transition.appendSummary ? '请补充本次实际结果后再归档。' : '请填写实际结果后再归档。';
    archiveResult.focus();
    return;
  }

  const reviews = feedbackUI.archiveReviews();
  if (reviews.some((row) => row.effect !== 'deferred' && !row.evidence.trim())) {
    errorBox.textContent = '请填写所选经验的评价依据，或选择跳过。';
    return;
  }
  const reviewControls = [...find('[data-feedback-archive-reviews]').querySelectorAll('select, textarea')];
  for (const control of reviewControls) control.disabled = true;
  transitionSubmit.disabled = true;
  transitionCancel.disabled = true;
  reasonInput.readOnly = true;
  archiveResult.readOnly = true;
  archiveNext.readOnly = true;
  let stale = false;
  try {
    const command = { type: 'move', actionId: transition.id, state: transition.to, reason, summary };
    if (reviews.length) {
      transition.operationId ??= crypto.randomUUID();
      command.feedbackReviews = reviews;
      command.operationId = transition.operationId;
    }
    const saved = await write(command, () => {
      if (transition.needsSummary) {
        unsaved.delete(transition.id + ':result');
        unsaved.delete(transition.id + ':next');
      }
      selectedId = transition.id;
      const filteredArchive = transition.to === 'archive' && dateFilter.value === 'overdue';
      const hint = filteredArchive ? ' 当前仅显示逾期行动。切换到「全部日期」可查看归档。' : '';
      announce('已移到「' + labels[transition.to] + '」，理由已写入状态历史。' + hint);
      transitionDialog.close();
    }, transition.revision);
    if (saved) {
      find('[data-history-box]').open = true;
      const card = [...root.querySelectorAll('[data-card-id]')].find((item) => item.dataset.cardId === transition.id);
      if (card) card.focus({ preventScroll: true });
      else move.focus({ preventScroll: true });
    }
  } catch (error) {
    if (error.status === 409) {
      const latest = current.workspace.actions.find((action) => action.id === transition.id);
      stale = latest?.state !== transition.from || !latest?.links.length ||
        ((summary || reviews.length) && latest.version !== transition.actionVersion);
      if (stale) errorBox.textContent = '行动已更新。请关闭对话框，核对最新内容后重新发起移动。';
      else {
        transition.revision = current.revision;
        errorBox.textContent = '工作区已更新。请核对后再次确认，已填写的理由会保留。';
      }
    } else errorBox.textContent = error.message;
  } finally {
    transitionSubmit.disabled = stale;
    transitionCancel.disabled = false;
    reasonInput.readOnly = false;
    archiveResult.readOnly = false;
    archiveNext.readOnly = false;
    for (const control of reviewControls) control.disabled = false;
  }
});

for (const lane of lanes) {
  lane.addEventListener('dragover', (event) => {
    if (!dragged || dragged.state === lane.dataset.lane) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    lane.classList.add('gt-over');
  });
  lane.addEventListener('dragleave', (event) => {
    if (!lane.contains(event.relatedTarget)) lane.classList.remove('gt-over');
  });
  lane.addEventListener('drop', (event) => {
    if (!dragged) return;
    event.preventDefault();
    const action = dragged;
    clearDrag();
    requestStateChange(action, lane.dataset.lane);
  });
}

for (const [state, label] of Object.entries(labels)) move.add(new Option(label, state));
move.addEventListener('change', () => {
  const action = selected();
  if (action) requestStateChange(action, move.value);
});
find('[data-plans]').addEventListener('click', () => {
  if (!current) return;
  scope = null;
  overview = true;
  if (statusError) announce();
  render();
});
find('[data-all]').addEventListener('click', () => setScope(null));
find('[data-source-action]').addEventListener('click', () => {
  selectedId = nodeFor(scope)?.sourceActionId;
  dateFilter.value = 'all';
  setScope(null);
  find('#gt-detail-title').scrollIntoView({ block: 'nearest' });
});
dateFilter.addEventListener('change', render);

find('[data-save-note]').addEventListener('click', () => {
  const action = selected();
  const body = inputs.note.value;
  if (!body.trim()) {
    detailFeedback('请先填写进展，再点击「添加进展」。', true);
    inputs.note.focus();
    return;
  }
  void run({ type: 'addProgress', actionId: action.id, body }, '进展已添加。', () => {
    const key = action.id + ':note';
    if (unsaved.get(key) === body) unsaved.delete(key);
  });
});
find('[data-save-summary]').addEventListener('click', () => {
  const action = selected();
  const result = inputs.result.value;
  const next = inputs.next.value;
  const appendSummary = canAppendSummary(action);
  if (!result.trim() && (!appendSummary || !next.trim())) {
    detailFeedback(appendSummary ? '请至少填写一项补充，再点击「保存补充」。' : '请先填写实际结果，再点击「保存总结」。', true);
    inputs.result.focus();
    return;
  }
  void run({ type: 'saveSummary', actionId: action.id, result, next }, appendSummary ? '补充内容已保存。' : '总结已保存。', () => {
    for (const [field, value] of Object.entries({ result, next })) {
      const key = action.id + ':' + field;
      if (unsaved.get(key) === value) unsaved.delete(key);
    }
  });
});

function refreshParents(preferred) {
  const kind = editorFields.kind.value;
  const required = Boolean(parents[kind]);
  find('#gt-parent-box').hidden = !required;
  editorFields.parentId.disabled = !required;
  editorFields.parentId.required = required;
  const available = current.workspace.nodes.filter((row) => row.kind === parents[kind]);
  setText('#gt-parent-hint', required && !available.length ? '当前还没有目标。请先在「层级」选择「目标」，创建后再添加具体计划。' : '');
  editorFields.parentId.replaceChildren(new Option(required ? '请选择所属目标' : '', ''));
  for (const node of available) {
    editorFields.parentId.add(new Option(pathName(node.id), node.id));
  }
  editorFields.parentId.value = [...editorFields.parentId.options].some((option) => option.value === preferred) ? preferred : '';
}

function openEditor(mode, record) {
  if (!current) return;
  if (busy) {
    announce('正在保存修改，请稍等片刻再打开编辑窗口。', true);
    return;
  }
  editorContext = { mode, record, revision: current.revision };
  editorForm.reset();
  const isAction = mode === 'action';
  const isDraft = mode === 'draft';
  const active = nodeFor(scope);
  find('#gt-editor-title').textContent = isAction ? (record ? '编辑行动' : '新建行动') :
    isDraft ? '下一轮计划草稿' : (record ? '编辑目标或计划' : '新建目标或计划');
  find('[data-editor-submit]').textContent = isDraft ? '确认创建计划' : '保存';
  find('[data-editor-error]').textContent = '';
  const source = (isDraft || record?.sourceActionId) &&
    current.workspace.actions.find((item) => item.id === record.sourceActionId);
  setText('[data-editor-source]', source ? '来源：' + source.title : '');
  find('#gt-kind-box').hidden = isAction || isDraft;
  find('#gt-due-box').hidden = !isAction;
  find('#gt-links-box').hidden = !isAction;
  editorFields.kind.disabled = Boolean(record) || isAction;
  editorFields.kind.value = isDraft ? 'plan' : record?.kind ??
    (active ? 'plan' : 'goal');
  const sourceGoal = isDraft && source ? source.links
    .map(nodePath).flat().find((node) => node.kind === 'goal')?.id : '';
  refreshParents(record?.parentId ?? (isDraft ? sourceGoal : active?.kind === 'plan' ? active.parentId : active?.id));
  if (isAction) {
    find('#gt-parent-box').hidden = true;
    editorFields.parentId.disabled = true;
    editorFields.parentId.required = false;
    const links = record?.links ?? (scope ? [scope] : []);
    const choices = current.workspace.nodes.map((node) => {
      const label = make('label', undefined, 'gt-choice');
      const input = make('input');
      input.type = 'checkbox';
      input.value = node.id;
      input.name = 'links';
      input.checked = links.includes(node.id);
      label.append(input, document.createTextNode(pathName(node.id)));
      return label;
    });
    find('[data-link-options]').replaceChildren(...(choices.length ? choices : [make('p', '请先创建一个目标，再新建行动。', 'gt-small')]));
  }
  const repairingArchive = isAction && record?.state === 'archive';
  editorFields.title.readOnly = repairingArchive;
  editorFields.description.readOnly = repairingArchive;
  editorFields.dueDate.readOnly = repairingArchive;
  editorFields.title.value = record?.title ?? '';
  editorFields.description.value = record?.description ?? '';
  editorFields.dueDate.value = record?.dueDate ?? '';
  find('[data-action-context]').hidden = !isAction || repairingArchive;
  editorFields.actionTags.value = (record?.tags ?? []).join('，');
  editorFields.actionSteps.value = (record?.steps ?? []).join('\n');
  feedbackUI.renderEditorPreview(editorForm, isAction && !repairingArchive, record?.id);
  editor.showModal();
  editorFields.title.focus();
}

find('[data-create]').addEventListener('click', () => openEditor('action'));
find('[data-node]').addEventListener('click', () => openEditor('node'));
find('[data-edit-node]').addEventListener('click', () => openEditor('node', nodeFor(scope)));
find('[data-edit-action]').addEventListener('click', () => openEditor('action', selected()));
find('[data-editor-cancel]').addEventListener('click', () => editor.close());
editorFields.kind.addEventListener('change', () => refreshParents(scope));
editorForm.addEventListener('input', (event) => {
  if (editorContext.mode === 'action' && editorContext.record?.state !== 'archive' &&
      ['title', 'actionTags', 'links'].includes(event.target.name)) {
    feedbackUI.renderEditorPreview(editorForm, true, editorContext.record?.id);
  }
});
editorForm.addEventListener('invalid', (event) => {
  if (event.target === editorFields.parentId) {
    find('[data-editor-error]').textContent = find('#gt-parent-hint').textContent || '请选择具体计划所属的目标。';
  } else if (event.target === editorFields.title) {
    find('[data-editor-error]').textContent = '请填写标题。';
  }
}, true);
editorForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const { mode, record, revision } = editorContext;
  const value = { title: editorFields.title.value.trim(), description: editorFields.description.value };
  if (!value.title) {
    find('[data-editor-error]').textContent = '请填写标题。';
    editorFields.title.focus();
    return;
  }
  let command;
  if (mode === 'action') {
    const fields = new FormData(editorForm);
    const links = fields.getAll('links');
    if (!links.length) {
      find('[data-editor-error]').textContent = '请至少选择一个目标，或者选择其下的具体计划。';
      find('#gt-links-box input')?.focus();
      return;
    }
    command = { type: 'saveAction', record: { ...value, id: record?.id, dueDate: editorFields.dueDate.value, links, ...feedbackActionFields(editorForm) } };
  } else {
    const node = { ...value, kind: editorFields.kind.value, parentId: editorFields.parentId.value };
    command = mode === 'draft' ? { type: 'confirmDraft', draftId: record.id, record: node } :
      { type: 'saveNode', record: { ...node, id: record?.id } };
  }
  const submit = find('[data-editor-submit]');
  submit.disabled = true;
  try {
    await write(command, (id) => {
      overview = false;
      if (mode === 'action') {
        selectedId = id;
        dateFilter.value = 'all';
        if (scope && !matches(selected())) scope = null;
      } else scope = id;
      announce(mode === 'draft' ? '下一轮计划已创建。' : '已保存。');
      editor.close();
    }, revision);
  } catch (error) {
    find('[data-editor-error]').textContent = error.status === 409 ?
      '工作区已更新。请关闭此窗口，重新打开编辑并核对内容。' : error.message;
  } finally {
    submit.disabled = false;
  }
});

find('[data-next]').addEventListener('click', async () => {
  const action = selected();
  const pending = linkedDrafts(action).find((row) => !row.planId);
  if (pending) {
    openEditor('draft', pending);
    return;
  }
  let draftId;
  const saved = await run({ type: 'createDraft', actionId: action.id }, '计划草稿已保存。', (id) => { draftId = id; });
  if (saved) openEditor('draft', current.workspace.drafts.find((row) => row.id === draftId));
});

function resetImport() {
  pendingImport = undefined;
  importCommit.disabled = true;
  find('[data-import-count]').textContent = '';
  find('[data-import-error]').textContent = '';
  find('[data-import-items]').replaceChildren();
  find('[data-import-items]').hidden = true;
}

find('[data-import]').addEventListener('click', () => {
  if (!current) return;
  if (busy) {
    announce('正在保存修改，请稍等片刻再导入。', true);
    return;
  }
  importFile.value = '';
  resetImport();
  importer.showModal();
});
find('[data-import-cancel]').addEventListener('click', () => importer.close());
importFile.addEventListener('change', async () => {
  resetImport();
  const file = importFile.files[0];
  if (!file) return;
  find('[data-import-count]').textContent = '正在校验文件…';
  const revision = current.revision;
  try {
    if (file.size > 2 * 1024 * 1024) throw new Error('导入文件不能超过 2 MiB。');
    const data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    const { newNodes, newActions, skipped, updatedGoals } = await request('import-preview', data);
    if (file !== importFile.files[0] || !importer.open) return;
    pendingImport = { data, revision };
    find('[data-import-count]').textContent =
      '新增 ' + newNodes.length + ' 个目标或计划、' + newActions.length + ' 项行动，跳过 ' + skipped.length + ' 条已有记录。' +
      (updatedGoals.length ? ' 合并旧阶段说明至 ' + updatedGoals.length + ' 个已有目标。' : '');
    const list = find('[data-import-items]');
    list.replaceChildren(...[
      ...newNodes.map((row) => make('li', kinds[row.kind] + ' · ' + row.title)),
      ...newActions.map((row) => make('li', '行动 · ' + row.title)),
      ...updatedGoals.map((row) => make('li', '合并阶段说明 · ' + row.title))
    ]);
    list.hidden = !list.childElementCount;
    importCommit.disabled = list.hidden;
    if (list.hidden) {
      find('[data-import-count]').textContent = skipped.length
        ? '没有可新增的记录。已跳过 ' + skipped.length + ' 条同 ID 的记录。'
        : '文件没有可导入的记录。请确认 JSON 中包含目标、计划或行动。';
    }
  } catch (error) {
    if (file === importFile.files[0] && importer.open) {
      find('[data-import-count]').textContent = '';
      find('[data-import-error]').textContent = error instanceof SyntaxError ? 'JSON 格式无效。请修正文件后重新选择。' : error.message;
    }
  }
});
importCommit.addEventListener('click', async () => {
  if (!pendingImport) return;
  importCommit.disabled = true;
  try {
    await write({ type: 'import', data: pendingImport.data }, (result) => {
      scope = null;
      dateFilter.value = 'all';
      const merged = result.updatedGoals ? '已合并 ' + result.updatedGoals + ' 个目标的阶段说明。' : '';
      announce('已导入 ' + (result.nodes + result.actions) + ' 条记录。' + merged);
      importer.close();
    }, pendingImport.revision);
  } catch (error) {
    if (error.status === 409) {
      importFile.value = '';
      resetImport();
    } else importCommit.disabled = false;
    find('[data-import-error]').textContent = error.status === 409 ? '请重新选择文件并预览。' : error.message;
  }
});

archiveGoalBtn.addEventListener('click', () => {
  const active = nodeFor(scope);
  if (!active) return;
  const label = kinds[active.kind];
  find('#gt-goal-archive-title').textContent = '归档' + label;
  find('[data-goal-archive-submit]').textContent = '确认归档' + label;
  find('[data-goal-archive-name]').textContent = active.title;
  find('[data-goal-archive-result-label]').textContent = label + '达成总结（可选）';
  goalArchiveResult.value = active.archiveSummary?.result ?? '';
  goalArchiveReason.value = active.archiveSummary?.reason ?? '';
  goalArchiveError.textContent = '';
  const nodeActions = current.workspace.actions.filter((a) =>
    a.links.some((id) => nodePath(id).some((n) => n.id === active.id))
  );
  const doneCount = nodeActions.filter((a) => a.state === 'archive').length;
  const totalCount = nodeActions.length;
  find('[data-goal-archive-stats]').textContent =
    `包含 ${totalCount} 项行动，其中 ${doneCount} 项已归档。`;
  goalArchiveDialog.showModal();
  goalArchiveResult.focus();
});

goalArchiveCancel.addEventListener('click', () => goalArchiveDialog.close());

goalArchiveForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const active = nodeFor(scope);
  if (!active) return;
  const label = kinds[active.kind];
  const submitBtn = find('[data-goal-archive-submit]');
  submitBtn.disabled = true;
  goalArchiveError.textContent = '';
  const result = goalArchiveResult.value.trim();
  const reason = goalArchiveReason.value.trim();
  const summary = (result || reason) ? { result, reason } : null;
  try {
    await write({ type: 'archiveNode', nodeId: active.id, summary }, () => {
      announce(label + '「' + active.title + '」已归档。');
      goalArchiveDialog.close();
    });
  } catch (error) {
    goalArchiveError.textContent = error.message;
  } finally {
    submitBtn.disabled = false;
  }
});

reopenGoalBtn.addEventListener('click', async () => {
  const active = nodeFor(scope);
  if (!active) return;
  const label = kinds[active.kind];
  reopenGoalBtn.disabled = true;
  try {
    await write({ type: 'reopenNode', nodeId: active.id }, () => {
      announce(label + '「' + active.title + '」已重新激活。');
    });
  } catch (error) {
    announce(error.message, true);
  } finally {
    reopenGoalBtn.disabled = false;
  }
});

includeArchivedGoalsToggle.addEventListener('change', () => render());

try {
  current = await request('workspace');
  announce(current.workspace.nodes.length || current.workspace.actions.length ? '' : '新建目标或行动，或导入示例数据开始。');
  render();
} catch (error) {
  announce('无法读取工作区：' + error.message, true);
}
