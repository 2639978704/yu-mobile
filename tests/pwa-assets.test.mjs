import { test } from 'node:test';
import assert from 'node:assert/strict';
import { servePwaAsset } from '../host/pwa-assets.cjs';

const assets = { 'app.js': 'console.log("合成");', 'app.css': 'body { color: blue }', 'task-notice.mjs': 'export function completionNotice() {}' };
const read = (_, name) => Buffer.from(assets[name]);
function request(url, reader = read) {
  const reply = {};
  const handled = servePwaAsset('fixture', 'GET', url, {
    writeHead(status, headers) {
      reply.status = status;
      reply.headers = headers;
      reply.mime = headers['content-type'].split(';')[0];
    },
    end(body) { reply.body = body.toString('utf8'); },
  }, reader);
  return handled ? reply : null;
}

for (const [url, type] of [['/app.js', 'text/javascript'], ['/app.css', 'text/css'], ['/task-notice.mjs', 'text/javascript']]) {
  test(`${url} returns UTF-8 bytes with the declared type`, () => {
    const result = request(url);
    assert.equal(result.status, 200);
    assert.equal(result.body, assets[url.slice(1)]);
    assert.equal(result.headers['content-type'], `${type}; charset=utf-8`);
    assert.equal(result.headers['content-length'], Buffer.byteLength(result.body));
    assert.equal(result.headers['x-content-type-options'], 'nosniff');
  });
}

test('other routes and methods leave the response and reader untouched', () => {
  for (const [method, url] of [['GET', '/'], ['GET', '/api/status'], ['GET', '/app.js.map'], ['POST', '/app.css']]) {
    let reads = 0;
    assert.equal(servePwaAsset('fixture', method, url, {}, () => { reads++; }), false);
    assert.equal(reads, 0);
  }
});

test('missing files and read errors have distinct statuses and generic bodies', () => {
  for (const [code, status] of [['ENOENT', 404], ['EIO', 500]]) {
    const result = request('/app.js', () => { throw Object.assign(Error('fixture detail'), { code }); });
    assert.equal(result.status, status);
    assert.equal(result.mime, 'text/plain');
    assert.equal(result.body, 'Asset unavailable');
  }
  assert.equal(request('/app.css', () => Buffer.alloc(0)).status, 500);
});
