import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completionNotice } from '../mobile/task-notice.mjs';

test('completion and failure notices point to the matching original session', () => {
  const sessions = [{ id: 's1' }, { id: 's2' }];
  assert.deepEqual(completionNotice('task.completed', { projectId: 'p1', sessionId: 's2' }, 'p1', sessions), {
    sessionId: 's2', text: '任务已完成',
  });
  assert.deepEqual(completionNotice('task.failed', { projectId: 'p1', sessionId: 's1' }, 'p1', sessions), {
    sessionId: 's1', text: '任务失败',
  });
});

test('unrelated project, unknown session, and non-terminal events do not create notices', () => {
  const sessions = [{ id: 's1' }];
  assert.equal(completionNotice('task.completed', { projectId: 'p2', sessionId: 's1' }, 'p1', sessions), null);
  assert.equal(completionNotice('task.completed', { projectId: 'p1', sessionId: 's9' }, 'p1', sessions), null);
  assert.equal(completionNotice('task.stopping', { projectId: 'p1', sessionId: 's1' }, 'p1', sessions), null);
});
