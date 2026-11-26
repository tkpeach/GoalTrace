// Local tool for a model host. The only write it accepts is a pending proposal.
import { stat } from 'node:fs/promises';
import { handbookRead } from './handbooks.js';
import { openWorkspace } from './store.js';

let store;
try {
  const [file, operation] = process.argv.slice(2);
  if (!file || !['directory','body','topic','evidence','queue','packet','propose'].includes(operation)) {
    throw Error('用法：node app/handbook-tool.js 工作区文件 directory|body|topic|evidence|queue|packet|propose，从标准输入读取 JSON。');
  }
  if (!(await stat(file)).isFile()) throw Error('请选择已有工作区文件。');
  let size = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) throw Error('请求超过 2 MiB。');
    chunks.push(chunk);
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  store = openWorkspace(file);
  const { workspace, revision } = store.read();
  if (operation === 'propose') {
    const { context, draft, operationId } = input;
    const { result } = store.write(revision, { type: 'submitRuleProposal', author: 'model', context, draft, operationId });
    console.log(JSON.stringify({ proposalId: result }));
  } else {
    console.log(JSON.stringify(handbookRead(workspace, { ...input, level: operation })));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  store?.close();
}
