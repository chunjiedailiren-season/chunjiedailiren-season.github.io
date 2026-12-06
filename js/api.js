/* HTTP 访问层：所有后端请求集中在这里，错误带 status 便于区分 409。 */

const apiParam = new URLSearchParams(location.search).get('api');
export const API_BASE = apiParam && /^\d+$/.test(apiParam)
  ? 'http://127.0.0.1:' + apiParam
  : (location.protocol === 'file:' ? 'http://127.0.0.1:8091' : '');

export class ApiError extends Error {
  constructor(message, status) {
    super(message || '请求失败');
    this.name = 'ApiError';
    this.status = status || 0;
  }
}

function timeoutSignal(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

async function readErrorDetail(res) {
  let detail = '';
  try {
    const data = await res.json();
    detail = data && (data.error || data.message) ? String(data.error || data.message) : '';
  } catch (err) { /* 忽略 */ }
  return detail || ('HTTP ' + res.status);
}

async function request(path, { method = 'GET', body = null, timeout = 30000 } = {}) {
  const init = {
    method,
    cache: 'no-store',
    headers: {}
  };
  if (body !== undefined && body !== null) {
    init.headers['Content-Type'] = 'application/json';
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  const signal = timeoutSignal(timeout);
  if (signal) init.signal = signal;
  let res;
  try {
    res = await fetch(API_BASE + path, init);
  } catch (err) {
    if (err && err.name === 'AbortError') throw new ApiError('请求超时', 0);
    if (err && err.name === 'TimeoutError') throw new ApiError('请求超时', 0);
    throw new ApiError('无法连接本地服务：' + (err && err.message ? err.message : err), 0);
  }
  if (!res.ok) {
    throw new ApiError(await readErrorDetail(res), res.status);
  }
  try {
    return await res.json();
  } catch (err) {
    throw new ApiError('服务返回的不是 JSON', res.status);
  }
}

/* ── state ── */

export async function fetchState() {
  const data = await request('/api/state', { timeout: 15000 });
  if (!data || !data.state) throw new ApiError('数据为空', 0);
  return data.state;
}

export async function pushState(state) {
  const data = await request('/api/state', { method: 'PUT', body: state, timeout: 20000 });
  return data && data.state ? data.state : null;
}

/* ── drafts ── */

export async function fetchDrafts() {
  const data = await request('/api/drafts', { timeout: 12000 });
  const drafts = data && data.drafts ? data.drafts : {};
  return {
    version: 1,
    tasks: drafts.tasks && typeof drafts.tasks === 'object' ? drafts.tasks : {},
    projects: drafts.projects && typeof drafts.projects === 'object' ? drafts.projects : {}
  };
}

export async function pushDrafts(drafts) {
  await request('/api/drafts', { method: 'PUT', body: drafts, timeout: 12000 });
}

export function beaconDrafts(drafts) {
  if (typeof navigator === 'undefined' || !navigator.sendBeacon) return false;
  try {
    const blob = new Blob([JSON.stringify(drafts)], { type: 'application/json' });
    return navigator.sendBeacon(API_BASE + '/api/drafts', blob);
  } catch (err) {
    return false;
  }
}

/* ── layout ── */

export async function fetchLayout() {
  const data = await request('/api/layout', { timeout: 12000 });
  return data && data.layout ? data.layout : {};
}

export async function pushLayout(layout) {
  await request('/api/layout', { method: 'PUT', body: layout, timeout: 12000 });
}

/* ── 运行 / 项目 ── */

export async function postRun(payload) {
  return request('/api/run', { method: 'POST', body: payload, timeout: 60000 });
}

export async function fetchProject(id) {
  return request('/api/projects/' + encodeURIComponent(id), { timeout: 15000 });
}

export async function postContinue(projectId, supplement) {
  return request('/api/projects/' + encodeURIComponent(projectId) + '/continue', {
    method: 'POST',
    body: { supplement: supplement || '' },
    timeout: 15 * 60 * 1000
  });
}

export async function postRerun(projectId, payload) {
  return request('/api/projects/' + encodeURIComponent(projectId) + '/rerun', {
    method: 'POST',
    body: payload,
    timeout: 15 * 60 * 1000
  });
}

export async function postStop(projectId) {
  return request('/api/projects/' + encodeURIComponent(projectId) + '/stop', {
    method: 'POST',
    timeout: 20000
  });
}

export async function renameProject(projectId, name) {
  return request('/api/projects/' + encodeURIComponent(projectId) + '/rename', {
    method: 'POST',
    body: { name },
    timeout: 15000
  });
}

export async function deleteProjectRequest(projectId) {
  return request('/api/projects/' + encodeURIComponent(projectId), {
    method: 'DELETE',
    timeout: 15000
  });
}

/* ── 任务组 / 编排包（§13.4；后端未落地时 UI 会安全报错） ── */

export async function fetchOrchestration(groupId) {
  return request('/api/task-groups/' + encodeURIComponent(groupId) + '/orchestration', {
    timeout: 30000
  });
}

/* ── 模型（供将来使用；本轮 UI 不暴露 AI 重写） ── */

export async function requestChat({ model, system, user, maxTokens }) {
  return request('/api/chat', {
    method: 'POST',
    body: { model, system, user, maxTokens },
    timeout: 240000
  });
}
