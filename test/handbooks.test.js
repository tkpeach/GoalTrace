import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { openWorkspace } from '../app/store.js';
import { handbookRead } from '../app/handbooks.js';

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'goaltrace-handbook-'));
  const file = join(dir, 'test.goaltrace');
  const store = openWorkspace(file);
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  const state = () => store.read().workspace;
  const write = command => store.write(store.read().revision, { operationId: randomUUID(), ...command }).result;
  const read = (level, options) => handbookRead(state(), { ...options, level });
  const goal = write({ type: 'saveNode', record: { kind: 'goal', title: '源码阅读' } });
  const action = title => write({ type: 'saveAction', record: { title, links: [goal], tags: ['阅读'] } });
  const archive = (actionId, feedbackReviews = []) => write({ type: 'move', actionId, state: 'archive',
    reason: '结束阅读', summary: { result: '已定位入口' }, feedbackReviews });
  const experience = title => {
    const actionId = action(title);
    archive(actionId);
    const id = write({ type: 'createFeedback', actionId, record: {
      title, applicability: '陌生模块', suggestion: '定位入口', step: '画出最短调用链', tags: ['阅读']
    } });
    return state().feedback.assets.find(row => row.id === id);
  };
  const submit = (packet, edits = {}) => write({ type: 'submitRuleProposal', author: 'human', context: packet.context,
    draft: { ...packet.draft, outcome: '可复现的调用路径', reason: '根据阅读记录整理', ...edits } });
  const accept = proposalId => write({ type: 'reviewRuleProposal', proposalId, decision: 'accepted' });
  return { file, state, write, read, action, archive, experience, submit, accept };
}

test('规则采用及反例推动下一轮修订，逐层读取可回查当时版本', async t => {
  const { state, write, read, action, archive, experience, submit, accept } = await setup(t);
  const asset = experience('定位渲染链路');
  const versions = [asset.currentVersionId];
  const p = submit(read('packet', { versions }), { topic: '异步回调详解' });
  assert.deepEqual(read('directory'), []);
  accept(p);
  const [entry] = read('directory');
  assert.ok(!JSON.stringify(entry).includes('异步回调详解'));
  const [rule] = read('body', entry);
  assert.ok(!JSON.stringify(rule).includes('异步回调详解'));
  assert.equal(read('topic', { ...entry, ruleId: rule.id }).topic, '异步回调详解');
  assert.deepEqual(read('directory', { search: '不存在的任务' }), []);
  assert.deepEqual(read('queue'), []);
  const actionId = action('阅读渲染流程');
  const applicationId = write({ type: 'applyHandbookRule', actionId, bookId: entry.bookId, bookVersionId: entry.versionId,
    ruleId: rule.id, method: '先用最短路径', step: rule.step });
  archive(actionId, [{ applicationId, effect: 'negative', evidence: '已知入口时重复画图增加耗时' }]);
  const [item] = read('queue');
  assert.deepEqual(read('queue'), [item]);
  assert.equal(item.ruleId, rule.id);
  const packet = read('packet', item);
  const check = packet.ruleEvaluations[0];
  assert.equal(check.effect, 'negative');
  const v2 = submit(packet, { condition: '仅在尚未定位入口时', ruleValidationIds: [check.id] });
  accept(v2);
  assert.deepEqual(read('queue'), []);
  const [updated] = read('directory');
  assert.equal(updated.number, 2);
  assert.equal(read('body', updated)[0].condition, '仅在尚未定位入口时');
  assert.equal(read('topic', { ...updated, ruleId: rule.id }).ruleEvaluations[0].id, check.id);
  assert.throws(() => read('body', entry), /重新打开/);
  const applied = state().feedback.applications.find(row => row.id === applicationId);
  assert.equal(applied.rule.bookVersionId, entry.versionId);
  assert.equal(state().handbooks.books[0].versions[0].rules[0].condition, '陌生模块');
});

test('必要与可选规则暂停、材料冲突、按证据去重和逐条审阅', async t => {
  const { state, write, read, action, experience, submit, accept } = await setup(t);
  const required = experience('核心路径');
  const optional = experience('回调专题');
  const [group] = read('queue');
  assert.equal(group.versions.length, 2);
  write({ type: 'resolveOrganizingItem', ...group, decision: '保持独立' });
  assert.deepEqual(read('queue'), []);
  const apply = action('尝试阅读');
  write({ type: 'applyFeedback', actionId: apply, feedbackId: required.id, versionId: required.currentVersionId,
    method: '定位', step: '寻找入口' });
  assert.ok(read('queue').some(row => row.key === group.key));
  const first = read('packet', { versions: [required.currentVersionId] });
  const proposal = submit(first);
  const toggle = (asset, paused) => write({ type: 'setFeedbackPaused', feedbackId: asset.id,
    versionId: asset.currentVersionId, paused });
  toggle(required, true);
  assert.throws(() => accept(proposal), /来源或评价/);
  toggle(required, false);
  assert.throws(() => submit(first), /来源或评价/);
  accept(submit(read('packet', { versions: [required.currentVersionId] })));
  const [{ bookId }] = read('directory');
  const packet = read('packet', { bookId, versions: [optional.currentVersionId] });
  assert.throws(() => submit(packet, { refs: [{ versionId: optional.currentVersionId, validationId: 'bad', role: 'limit' }] }), /评价与来源/);
  const other = submit(packet, { required: false });
  const pending = submit(packet);
  write({ type: 'reviewRuleProposal', proposalId: other, decision: 'deferred' });
  accept(other);
  assert.throws(() => accept(pending), /手册已更新/);
  write({ type: 'reviewRuleProposal', proposalId: pending, decision: 'rejected' });
  const [entry] = read('directory');
  const [, rule] = read('body', entry);
  toggle(optional, true);
  assert.equal(read('body', entry).length, 1);
  assert.throws(() => read('topic', { ...entry, ruleId: rule.id }), /专题不存在/);
  assert.throws(() => write({ type: 'applyHandbookRule', bookId, bookVersionId: entry.versionId, ruleId: rule.id,
    actionId: apply, method: '按专题操作', step: '打开回调' }), /不可用/);
  toggle(required, true);
  assert.deepEqual(read('directory'), []);
  assert.throws(() => read('body', entry), /暂停/);
  assert.equal(state().handbooks.books[0].versions.length, 2);
});

test('格式 3 升级保留经验，本地模型工具仅提交待审阅提案且可重试', async t => {
  const { file, state, experience } = await setup(t);
  const asset = experience('查找入口');
  const old = state();
  delete old.handbooks;
  old.schemaVersion = 3;
  const db = new DatabaseSync(file);
  db.prepare('UPDATE goaltrace_workspace SET payload=?').run(JSON.stringify(old));
  db.close();
  function tool(operation, input) {
    return spawnSync(process.execPath, [fileURLToPath(new URL('../app/handbook-tool.js', import.meta.url)), file, operation],
      { input: JSON.stringify(input), encoding: 'utf8' });
  }
  const result = tool('packet', { versions: [asset.currentVersionId] });
  assert.equal(result.status, 0, result.stderr);
  const { context, draft } = JSON.parse(result.stdout);
  assert.deepEqual(state().feedback, old.feedback);
  const payload = { context, draft: { ...draft, outcome: '找到入口', reason: '整理证据' }, operationId: 'model-proposal' };
  assert.equal(tool('propose', payload).status, 0);
  assert.equal(tool('propose', payload).status, 0);
  assert.equal(tool('accepted', payload).status, 1);
  assert.deepEqual(state().feedback.receipts.slice(0, -1), old.feedback.receipts);
  assert.equal(state().handbooks.proposals.length, 1);
  assert.equal(state().handbooks.proposals[0].author, 'model');
  assert.deepEqual(state().handbooks.books, []);
});
