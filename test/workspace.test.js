import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { startWorkspace } from '../app/server.js';
import { openWorkspace } from '../app/store.js';

const example = JSON.parse(await readFile(new URL('../examples/import.json', import.meta.url), 'utf8'));

async function temporaryFile(t) {
  const directory = await mkdtemp(join(tmpdir(), 'goaltrace-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, 'workspace.goaltrace');
}

test('导入、多目标、执行、总结、归档及下一轮计划能持久保存', async (t) => {
  const file = await temporaryFile(t);
  const store = openWorkspace(file);
  let revision = 0;
  const write = (command) => {
    const result = store.write(revision, command);
    revision = result.revision;
    return result;
  };
  try {
    assert.equal(store.preview(example).newActions.length, 3);
    assert.equal(store.read().revision, 0);
    write({ type: 'import', data: example });
    assert.equal(store.preview(example).skipped.length, 7);
    const actionId = 'a-feedback';
    assert.throws(() => write({ type: 'move', actionId, state: 'archive' }), /归档前/);
    assert.throws(() => write({ type: 'move', actionId, state: 'doing' }), /状态变更理由/);
    assert.throws(() => write({ type: 'move', actionId, state: 'doing', reason: '  ' }), /状态变更理由/);
    assert.equal(store.read().workspace.actions.find((row) => row.id === actionId).history.length, 0);
    write({ type: 'move', actionId, state: 'doing', reason: ' 已约好访谈时间，开始访谈。 ' });
    write({ type: 'addProgress', actionId, body: '已完成两次访谈。' });
    write({ type: 'move', actionId, state: 'review', reason: '两次访谈已完成，可以汇总。' });
    write({ type: 'saveSummary', actionId, result: '已整理反馈。', next: '整理下轮访谈提纲。' });
    write({ type: 'move', actionId, state: 'archive', reason: '反馈与下一轮提纲已记录。' });
    assert.throws(() => write({ type: 'addProgress', actionId, body: '归档后编辑' }), /重新打开/);
    const draftId = write({ type: 'createDraft', actionId }).result;
    assert.equal(write({ type: 'createDraft', actionId }).result, draftId);
    const planId = write({ type: 'confirmDraft', draftId,
      record: { id: 'p-guide', title: '第二轮访谈', parentId: 'g-onboarding' } }).result;
    assert.notEqual(planId, 'p-guide');
    write({ type: 'saveNode', record: { id: planId, kind: 'plan', title: '第二轮访谈 B', parentId: 'g-onboarding' } });
    assert.throws(() => write({ type: 'confirmDraft', draftId, record: {} }), /已确认/);
  } finally {
    store.close();
  }

  const reopened = openWorkspace(file);
  try {
    const { workspace } = reopened.read();
    const action = workspace.actions.find((row) => row.id === 'a-feedback');
    assert.deepEqual(action.links, ['p-guide', 'p-faq']);
    assert.equal(action.state, 'archive');
    assert.equal(action.progress[0].body, '已完成两次访谈。');
    assert.deepEqual(action.history.map(({ to }) => to), ['doing', 'review', 'archive']);
    assert.equal(action.history[0].reason, '已约好访谈时间，开始访谈。');
    assert.equal(action.history[2].reason, '反馈与下一轮提纲已记录。');
    const plan = workspace.nodes.find((row) => row.id === workspace.drafts[0].planId);
    assert.equal(plan.sourceActionId, action.id);
    assert.equal(plan.sourceSummary.next, '整理下轮访谈提纲。');
  } finally {
    reopened.close();
  }
});

test('多个连接通过版本校验拒绝覆盖，导入校验失败时整笔取消', async (t) => {
  const file = await temporaryFile(t);
  const first = openWorkspace(file);
  const second = openWorkspace(file);
  try {
    const bad = structuredClone(example);
    bad.actions[0].links.push('missing');
    assert.throws(() => first.write(0, { type: 'import', data: bad }), /关联.*不存在/);
    assert.equal(first.read().workspace.nodes.length, 0);
    first.write(0, { type: 'import', data: example });
    assert.throws(() => second.write(0, { type: 'import', data: example }), { status: 409 });
    assert.equal(second.read().workspace.actions.length, 3);
  } finally {
    second.close();
    first.close();
  }
});

test('本机入口和 API 读取、导入预览、版本写入与来源校验', async (t) => {
  const filename = await temporaryFile(t);
  const app = await startWorkspace({ filename });
  try {
    const page = await fetch(app.address);
    const html = await page.text();
    const token = html.match(/name="goaltrace-token" content="([\da-f]{64})"/)[1];
    assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(app.address + '/api/workspace')).status, 403);
    const headers = { 'X-GoalTrace-Token': token, 'Content-Type': 'application/json' };
    const post = (path, value) => fetch(app.address + '/api/' + path, {
      method: 'POST', headers, body: JSON.stringify(value)
    });
    const external = await fetch(app.address + '/api/workspace', { headers: { ...headers, Origin: 'https://example.org' } });
    assert.equal(external.status, 403);
    const preview = await post('import-preview', example);
    assert.equal(preview.status, 200);
    assert.equal((await preview.json()).newActions.length, 3);
    const data = { revision: 0, command: { type: 'import', data: example } };
    assert.equal((await post('change', data)).status, 200);
    assert.equal((await post('change', data)).status, 409);
    const result = await fetch(app.address + '/api/workspace', { headers });
    assert.equal((await result.json()).workspace.actions.length, 3);
  } finally {
    await app.close();
  }
});

test('行动保存和导入要求有效目标，计划可以提供其所属目标', async (t) => {
  const file = await temporaryFile(t);
  const store = openWorkspace(file);
  try {
    assert.throws(() => store.write(0, { type: 'saveAction', record: { title: '孤立行动' } }), /至少关联一个目标/);
    const bad = structuredClone(example);
    bad.actions[0].links = [];
    assert.throws(() => store.preview(bad), /至少关联一个目标/);
    assert.throws(() => store.write(0, { type: 'import', data: bad }), /至少关联一个目标/);
    assert.equal(store.read().revision, 0);
    store.write(0, { type: 'import', data: example });
    const { result, workspace } = store.write(1, {
      type: 'saveAction', record: { title: '只关联计划', links: ['p-guide'] }
    });
    assert.deepEqual(workspace.actions.find((row) => row.id === result).links, ['p-guide']);
    assert.throws(() => store.write(2, {
      type: 'saveAction', record: { id: result, title: '清空关联', links: [] }
    }), /至少关联一个目标/);
  } finally {
    store.close();
  }
});

function legacyExample() {
  const data = structuredClone(example);
  data.schemaVersion = 1;
  data.nodes.push({ id: 'legacy-stage', kind: 'milestone', parentId: 'g-onboarding', title: '过去的阶段目标', description: '验收标准' });
  data.nodes.find((row) => row.id === 'p-guide').parentId = 'legacy-stage';
  data.actions[0].links = ['g-onboarding', 'legacy-stage', 'p-faq'];
  return data;
}

test('旧工作区合并阶段，保留摘要、归档和旧文件重开幂等性', async (t) => {
  const file = await temporaryFile(t);
  const store = openWorkspace(file);
  store.close();
  const old = legacyExample();
  const archivedAt = '2026-11-25T09:10:00.000Z';
  old.actions = old.actions.map((action) => ({ description: '', dueDate: '', version: 1, history: [],
    progress: [], summary: null, archivedAt: null, ...action }));
  old.actions[2].links = [];
  old.actions[2].state = 'archive';
  old.actions[2].archivedAt = archivedAt;
  old.drafts = [];
  const db = new DatabaseSync(file);
  db.prepare('UPDATE goaltrace_workspace SET revision = 4, payload = ?').run(JSON.stringify(old));
  db.close();

  const migrated = openWorkspace(file);
  try {
    const { revision, workspace } = migrated.read();
    assert.equal(revision, 5);
    assert.equal(workspace.schemaVersion, 2);
    assert.equal(workspace.nodes.find((node) => node.id === 'p-guide').parentId, 'g-onboarding');
    assert.equal(workspace.nodes.find((node) => node.id === 'g-onboarding').legacyMilestones[0].description, '验收标准');
    assert.deepEqual(workspace.actions[0].links, ['g-onboarding', 'p-faq']);
    assert.throws(() => migrated.write(5, { type: 'move', actionId: 'a-questions', state: 'doing' }), /历史行动补关联/);
    const repaired = migrated.write(5, {
      type: 'saveAction', record: { id: 'a-questions', links: ['g-support'] }
    }).workspace.actions[2];
    assert.equal(repaired.state, 'archive');
    assert.equal(repaired.archivedAt, archivedAt);
    assert.equal(repaired.summary.next, old.actions[2].summary.next);
  } finally {
    migrated.close();
  }
  const reopened = openWorkspace(file);
  try { assert.equal(reopened.read().revision, 6); }
  finally { reopened.close(); }
});

test('旧版导入展开链接，阶段说明可合并至已有目标且不会重复添加', async (t) => {
  const file = await temporaryFile(t);
  const store = openWorkspace(file);
  try {
    store.write(0, { type: 'import', data: { schemaVersion: 2, nodes: [example.nodes[0]] } });
    const old = legacyExample();
    const preview = store.preview(old);
    assert.equal(preview.updatedGoals.length, 1);
    assert.deepEqual(preview.newActions[0].links, ['g-onboarding', 'p-faq']);
    store.write(1, { type: 'import', data: old });
    assert.equal(store.preview(old).updatedGoals.length, 0);
  } finally {
    store.close();
  }
});

test('可在归档时同时提交总结，校验失败时整笔取消', async (t) => {
  const file = await temporaryFile(t);
  const store = openWorkspace(file);
  try {
    store.write(0, { type: 'import', data: example });
    const move = { type: 'move', actionId: 'a-feedback', state: 'archive' };
    assert.throws(() => store.write(1, { ...move, reason: '工作已完成' }), /实际结果/);
    assert.throws(() => store.write(1, { ...move, reason: '工作已完成', summary: { result: '  ' } }), /实际结果/);
    assert.throws(() => store.write(1, { ...move, summary: { result: '完成工作' } }), /状态变更理由/);
    assert.equal(store.read().revision, 1);
    assert.equal(store.read().workspace.actions[0].summary, null);

    const { workspace, revision } = store.write(1, {
      ...move, reason: '访谈结论已交付', summary: { result: '完成两次访谈', next: '更新指引' }
    });
    const action = workspace.actions[0];
    assert.equal(revision, 2);
    assert.equal(action.state, 'archive');
    assert.equal(action.summary.result, '完成两次访谈');
    assert.equal(action.summary.next, '更新指引');
    assert.deepEqual(action.history, [
      { from: 'plan', to: 'archive', at: action.archivedAt, reason: '访谈结论已交付' }
    ]);
    assert.equal(action.summary.at, action.archivedAt);
  } finally {
    store.close();
  }
});

test('桌面启动时区分无效工作区文件和不存在的目录', async (t) => {
  const filename = await temporaryFile(t);
  await writeFile(filename, '非数据库文件');
  const cli = fileURLToPath(new URL('../app/cli.js', import.meta.url));
  const launch = (path) => spawnSync(process.execPath, [cli, path], {
    env: { ...process.env, GOALTRACE_PARENT_PIPE: '1' }, encoding: 'utf8'
  });
  const invalid = launch(filename);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stdout, /^ERROR 所选文件不是可读取的 GoalTrace 工作区/);
  const missing = launch(join(filename + '-missing', 'workspace.goaltrace'));
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, /^ERROR 工作区的目录不存在/);
});

test('重开后再次归档必须追加实际结果，下一轮经验可独立补充', async (t) => {
  const file = await temporaryFile(t);
  const store = openWorkspace(file);
  let revision = 0;
  const write = (command) => {
    const outcome = store.write(revision, command);
    revision = outcome.revision;
    return outcome;
  };
  try {
    write({ type: 'import', data: example });
    const actionId = 'a-questions';
    const move = (state, summary) => write({ type: 'move', actionId, state, reason: '复核结果', summary })
      .workspace.actions.find((item) => item.id === actionId);
    const first = move('archive').summary;
    move('doing');
    assert.throws(() => move('archive'), /补充的实际结果/);
    assert.throws(() => move('archive', { result: '  ', next: '仅填写经验' }), /补充的实际结果/);
    const active = store.read().workspace.actions.find((item) => item.id === actionId);
    assert.equal(active.state, 'doing');
    assert.deepEqual(active.summary, first);
    const second = move('archive', { result: '完成第一次复查。' }).summary;
    assert.equal(second.result, first.result + '\n\n完成第一次复查。');
    assert.equal(second.next, first.next);

    move('doing');
    const afterNext = write({ type: 'saveSummary', actionId, next: '复用权限申请模板。' })
      .workspace.actions.find((item) => item.id === actionId).summary;
    assert.equal(afterNext.result, second.result);
    assert.equal(afterNext.next, first.next + '\n\n复用权限申请模板。');
    const archived = move('archive', { result: '补完了复核工作。', next: '增加一轮抽样。' });
    assert.equal(archived.summary.result, second.result + '\n\n补完了复核工作。');
    assert.equal(archived.summary.next, afterNext.next + '\n\n增加一轮抽样。');
    const draft = write({ type: 'createDraft', actionId }).workspace.drafts[0];
    assert.equal(draft.description, archived.summary.next);
  } finally {
    store.close();
  }
});
