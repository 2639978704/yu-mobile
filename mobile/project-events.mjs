// The gateway emits positive numeric ids and JSON, not arbitrary EventSource data.
const MAX_FRAME = 2 * 1024 * 1024;

async function* frames(body, signal) {
  const reader = body.getReader();
  const cancel = () => reader.cancel().catch(() => {});
  signal?.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, line = '', afterCR = false;
  let frame = { data: [] };
  try {
    while (!signal?.aborted) {
      const { done, value } = await reader.read();
      if (done || signal?.aborted) return; // EOF never commits a partial event.
      let start = 0;
      for (let i = 0; i < value.length; i++) {
        const byte = value[i];
        if (afterCR) {
          afterCR = false;
          if (byte === 10) { start = i + 1; continue; }
        }
        if (++bytes > MAX_FRAME) throw new Error('SSE_FRAME_TOO_LARGE');
        if (byte !== 10 && byte !== 13) continue;
        afterCR = byte === 13;
        line += decoder.decode(value.subarray(start, i));
        start = i + 1;
        if (!line) {
          if (frame.data.length || frame.retry) yield frame;
          if (signal?.aborted) return;
          frame = { data: [] };
          bytes = 0;
        } else {
          const colon = line.indexOf(':');
          const field = colon < 0 ? line : line.slice(0, colon);
          const text = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
          if (field === 'data') frame.data.push(text);
          else if (field === 'event' || field === 'id' || field === 'retry') frame[field] = text;
        }
        line = '';
      }
      line += decoder.decode(value.subarray(start), { stream: true });
    }
  } finally {
    signal?.removeEventListener('abort', cancel);
    await cancel();
    reader.releaseLock();
  }
}

// One instance per project and pairing. Reuse it on reconnect; discard on unpair.
export function projectEvents(projectId, fetcher = globalThis.fetch, after = 0) {
  if (typeof projectId !== 'string' || !projectId.trim()) throw new TypeError('PROJECT_REQUIRED');
  if (!Number.isSafeInteger(after) || after < 0) throw new TypeError('INVALID_EVENT_CURSOR');
  const url = `/api/events?${new URLSearchParams({ projectId })}`;
  // Start at the session list snapshot. Reconnects reuse this project's reader.
  let cursor = after, retryMs = 2000, reading = false;
  return {
    get lastEventId() { return cursor; },
    get retryMs() { return retryMs; },
    async read({ token, signal, onEvent }) {
      if (reading) throw new Error('SSE_ALREADY_READING');
      if (typeof token !== 'string' || !token.trim() || typeof onEvent !== 'function') {
        throw new TypeError('SSE_INVALID_OPTIONS');
      }
      signal?.throwIfAborted();
      reading = true;
      try {
        const response = await fetcher(url, {
          signal, cache: 'no-store', credentials: 'omit', redirect: 'error', mode: 'same-origin',
          headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}`, 'Last-Event-ID': String(cursor) },
        });
        const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
        if (response.status !== 200 || mime !== 'text/event-stream' || !response.body) {
          await response.body?.cancel().catch(() => {});
          throw new Error(response.status === 200 ? 'SSE_INVALID_RESPONSE' : `SSE_HTTP_${response.status}`);
        }
        for await (const frame of frames(response.body, signal)) {
          signal?.throwIfAborted();
          if (/^\d+$/.test(frame.retry)) retryMs = Math.max(1000, Math.min(60000, Number(frame.retry)));
          if (!frame.data.length) continue;
          const id = Number(frame.id);
          if (!/^[1-9]\d*$/.test(frame.id) || !Number.isSafeInteger(id) || !frame.event) throw new Error('SSE_INVALID_FRAME');
          if (id <= cursor) continue;
          let data;
          try { data = JSON.parse(frame.data.join('\n')); } catch { throw new Error('SSE_INVALID_JSON'); }
          if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('SSE_INVALID_DATA');
          // Host/device broadcasts have no project; never put them into a project view.
          if (data.projectId === projectId) await onEvent({ id, type: frame.event, data }, signal);
          cursor = id; // Failed application must remain replayable.
        }
        signal?.throwIfAborted();
        return cursor;
      } finally {
        reading = false;
      }
    },
  };
}
