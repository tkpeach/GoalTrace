import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { InputError } from './model.js';
import { handbookRead } from './handbooks.js';
import { openWorkspace } from './store.js';

const maxBody = 2 * 1024 * 1024;
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/workspace.js': ['workspace.js', 'text/javascript; charset=utf-8'],
  '/match-terms.js': ['match-terms.js', 'text/javascript; charset=utf-8'],
  '/handbooks.js': ['handbooks.js', 'text/javascript; charset=utf-8'],
  '/handbook-data.js': ['handbook-data.js', 'text/javascript; charset=utf-8'],
  '/feedback.js': ['feedback.js', 'text/javascript; charset=utf-8']
};

async function requestJson(request) {
  if (request.headers['content-type']?.split(';')[0] !== 'application/json') {
    request.resume();
    throw new InputError('请求需要 JSON 数据。', 415);
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBody) {
      request.resume();
      throw new InputError('导入文件或请求不能超过 2 MiB。', 413);
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new InputError('JSON 格式无效。');
  }
}

function respond(response, status, body) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

export async function startWorkspace({ filename, port = 0 }) {
  const assets = new Map(await Promise.all(Object.entries(files).map(async ([path, [file, type]]) => [
    path, { type, data: await readFile(new URL('../public/' + file, import.meta.url), 'utf8') }
  ])));
  const token = randomBytes(32).toString('hex');
  const tokenBytes = Buffer.from(token);
  const store = openWorkspace(filename);
  let address;
  const server = createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    try {
      if (request.headers.host !== new URL(address).host ||
          (request.headers.origin && request.headers.origin !== address) ||
          request.headers['sec-fetch-site'] === 'cross-site') {
        throw new InputError('仅允许从此工作区直接访问。', 403);
      }
      const asset = assets.get(request.url);
      if (request.method === 'GET' && asset) {
        response.writeHead(200, { 'Content-Type': asset.type });
        response.end(request.url === '/' ? asset.data.replace('__GOALTRACE_TOKEN__', token) : asset.data);
        return;
      }
      if (!request.url?.startsWith('/api/')) throw new InputError('页面不存在。', 404);
      const supplied = Buffer.from(request.headers['x-goaltrace-token'] ?? '');
      if (supplied.length !== tokenBytes.length || !timingSafeEqual(supplied, tokenBytes)) {
        throw new InputError('工作区会话已失效，请刷新页面。', 403);
      }
      if (request.method === 'GET' && request.url === '/api/workspace') {
        respond(response, 200, store.read());
      } else if (request.method === 'POST' && request.url === '/api/handbook-read') {
        const query = await requestJson(request);
        respond(response, 200, { result: handbookRead(store.read().workspace, query) });
      } else if (request.method === 'POST' && request.url === '/api/import-preview') {
        respond(response, 200, store.preview(await requestJson(request)));
      } else if (request.method === 'POST' && request.url === '/api/change') {
        const body = await requestJson(request);
        if (!body || !Number.isSafeInteger(body.revision)) throw new InputError('工作区版本无效。');
        respond(response, 200, store.write(body.revision, body.command));
      } else {
        throw new InputError('操作不存在。', 404);
      }
    } catch (error) {
      if (response.destroyed) return;
      if (error instanceof InputError) respond(response, error.status, { error: error.message });
      else respond(response, 500, { error: '工作区操作失败。请确认数据文件可以读写，再重试。' });
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', resolve);
    });
  } catch (error) {
    store.close();
    throw error;
  }
  address = 'http://127.0.0.1:' + server.address().port;
  return {
    address,
    close: () => new Promise((resolve, reject) => server.close((error) => {
      store.close();
      if (error) reject(error);
      else resolve();
    }))
  };
}
