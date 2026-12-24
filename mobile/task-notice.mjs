export function completionNotice(type, data, projectId, sessions) {
  if (!['task.completed', 'task.failed'].includes(type) || data?.projectId !== projectId) return null;
  if (!data.sessionId || !sessions.some(session => session.id === data.sessionId)) return null;
  return { sessionId: data.sessionId, text: type === 'task.completed' ? '任务已完成' : '任务失败' };
}
