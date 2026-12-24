import test from 'node:test';
import assert from 'node:assert/strict';
import { projectEvents } from '../mobile/project-events.mjs';

const headers = { 'content-type': 'text/event-stream; charset=utf-8' };
const event = (id, projectId = 'A') => `id: ${id}\nevent: message.delta\ndata: ${JSON.stringify({ projectId, text: '你好🌊' })}\n\n`;
const opts = { token: 'synthetic', onEvent: () => assert.fail('unexpected delivery') };
const stream = (...chunks) => new Response(new ReadableStream({ start(c) {
  for (const chunk of chunks) c.enqueue(chunk);
  c.close();
} }), { headers });

test('UTF-8, BOM, heartbeat, retry, multiline JSON and split CRLF, byte by byte', async () => {
  for (const separator of ['\r\n', '\r', '\n']) {
    const text = '\ufeffretry: 3500\n\n: heartbeat\n\n' + event(1).replace(',"text"', ',\ndata: "text"') + event(2);
    const bytes = new TextEncoder().encode(text.replaceAll('\n', separator));
    const feed = projectEvents('A', () => stream(...Array.from(bytes, b => Uint8Array.of(b))));
    const received = [];
    await feed.read({ ...opts, onEvent: e => received.push([e.id, e.data.text]) });
    assert.deepEqual(received, [[1, '你好🌊'], [2, '你好🌊']]);
    assert.equal(feed.retryMs, 3500);
  }
});

test('partial EOF reconnects after complete event only; no duplicate or cross-project deliveries', async () => {
  const payloads = [event(1) + event(2).slice(0, -1), event(1) + event(2) + event(3, 'B') + event(4, null) + event(6)];
  const cursors = [], ids = [];
  const feed = projectEvents('A', (url, init) => {
    assert.equal(url, '/api/events?projectId=A');
    assert.equal(init.headers.Authorization, 'Bearer synthetic');
    assert.equal(init.redirect, 'error');
    cursors.push(init.headers['Last-Event-ID']);
    return new Response(payloads.shift(), { headers });
  });
  const read = () => feed.read({ ...opts, onEvent: e => ids.push(e.id) });
  assert.equal(await read(), 1);
  assert.equal(await read(), 6);
  assert.deepEqual(cursors, ['0', '1']);
  assert.deepEqual(ids, [1, 2, 6]);
});

test('application failure leaves the rejected event replayable', async () => {
  const feed = projectEvents('A', () => new Response(event(1) + event(2), { headers }));
  await assert.rejects(feed.read({ ...opts, async onEvent(e) { if (e.id === 2) throw Error('not applied'); } }), /not applied/);
  assert.equal(feed.lastEventId, 1);
  const ids = [];
  await feed.read({ ...opts, onEvent: e => ids.push(e.id) });
  assert.deepEqual(ids, [2]);
});

test('abort stops buffered deliveries and cancels reader', async () => {
  const ac = new AbortController();
  let cancelled = false;
  const feed = projectEvents('A', () => new Response(new ReadableStream({
    start(c) { c.enqueue(new TextEncoder().encode(event(1) + event(2))); },
    cancel() { cancelled = true; },
  }), { headers }));
  const ids = [];
  const pending = feed.read({ ...opts, signal: ac.signal, onEvent(e) { ids.push(e.id); ac.abort(); } });
  await assert.rejects(feed.read(opts), /ALREADY_READING/);
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(ids, [1]);
  assert.equal(cancelled, true);
});

test('fails closed for missing project, invalid responses, malformed and oversized frames', async () => {
  assert.throws(() => projectEvents(' '), /PROJECT_REQUIRED/);
  for (const [response, reason] of [
    [new Response('private', { status: 401 }), /^Error: SSE_HTTP_401$/],
    [new Response('<html>'), /INVALID_RESPONSE/],
    [new Response(event(0), { headers }), /INVALID_FRAME/],
    [new Response(event('9007199254740992'), { headers }), /INVALID_FRAME/],
    [new Response('id: 1\nevent: x\ndata: {private\n\n', { headers }), /^Error: SSE_INVALID_JSON$/],
    [new Response('x'.repeat(2 * 1024 * 1024 + 1), { headers }), /FRAME_TOO_LARGE/],
    [stream(Uint8Array.of(0xc3, 10)), TypeError],
  ]) {
    const feed = projectEvents('A', () => response);
    await assert.rejects(feed.read(opts), reason);
    assert.equal(feed.lastEventId, 0);
  }
});
