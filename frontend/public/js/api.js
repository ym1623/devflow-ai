let csrfToken = '';

export function setCsrfToken(token) {
  csrfToken = token || '';
}

export function getCsrfToken() {
  return csrfToken;
}

async function request(path, options = {}) {
  const method = options.method || 'GET';
  const init = { method, headers: {}, credentials: 'same-origin' };
  if (options.body instanceof FormData) {
    init.body = options.body;
  } else if (options.body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && csrfToken) {
    init.headers['X-CSRF-Token'] = csrfToken;
  }
  const response = await fetch(path, init);
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!response.ok) {
    const error = new Error(data?.message || `请求失败（${response.status}）`);
    error.status = response.status;
    error.payload = data;
    if (response.status === 401 && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new CustomEvent('devflow:unauthorized'));
    }
    throw error;
  }
  return data;
}

export const api = {
  me: () => request('/api/auth/me'),
  login: (username, password) => request('/api/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),
  changePassword: (currentPassword, newPassword) => request('/api/auth/password', { method: 'POST', body: { currentPassword, newPassword } }),
  listUsers: () => request('/api/users'),
  createUser: (body) => request('/api/users', { method: 'POST', body }),
  updateUser: (id, body) => request(`/api/users/${id}`, { method: 'PATCH', body }),
  deleteUser: (id) => request(`/api/users/${id}`, { method: 'DELETE' }),
  bootstrap: () => request('/api/bootstrap'),
  health: () => request('/api/health'),
  projects: (query = '') => request(`/api/projects${query}`),
  batch: (body) => request('/api/batch', { method: 'POST', body }),
  project: (id) => request(`/api/projects/${id}`),
  createProject: (body) => request('/api/projects', { method: 'POST', body }),
  updateProject: (id, patch) => request(`/api/projects/${id}`, { method: 'PATCH', body: patch }),
  deleteProject: (id) => request(`/api/projects/${id}`, { method: 'DELETE' }),
  duplicateProject: (id) => request(`/api/projects/${id}/duplicate`, { method: 'POST' }),
  runQc: (id) => request(`/api/projects/${id}/qc`, { method: 'POST' }),
  illustrations: (id, body) => request(`/api/projects/${id}/illustrations`, { method: 'POST', body }),
  uploadShotIllustration: (id, shotId, form) => request(`/api/projects/${id}/shots/${shotId}/illustration`, { method: 'POST', body: form }),
  illustrationScenes: () => request('/api/illustrations'),
  carousel: (id) => request(`/api/projects/${id}/carousel`, { method: 'POST' }),
  confirmCost: (id) => request(`/api/projects/${id}/confirm`, { method: 'POST' }),
  renderProject: (id) => request(`/api/projects/${id}/render`, { method: 'POST' }),
  angles: (body) => request('/api/ai/angles', { method: 'POST', body }),
  script: (body) => request('/api/ai/script', { method: 'POST', body }),
  rewrite: (body) => request('/api/ai/rewrite', { method: 'POST', body }),
  publish: (body) => request('/api/ai/publish', { method: 'POST', body }),
  jobs: () => request('/api/jobs'),
  cancelJob: (id) => request(`/api/jobs/${id}/cancel`, { method: 'POST' }),
  retryJob: (id) => request(`/api/jobs/${id}/retry`, { method: 'POST' }),
  saveSettings: (settings) => request('/api/settings', { method: 'PUT', body: settings }),
  testLlm: () => request('/api/ai/test', { method: 'POST' }),
  testDriver: () => request('/api/driver/test', { method: 'POST' }),
  tts: (body) => request('/api/tts', { method: 'POST', body }),
  realtimeStatus: () => request('/api/realtime/status'),
  realtimeSession: (body) => request('/api/realtime/session', { method: 'POST', body }),
  realtimeStreamUrl: (id) => `/api/realtime/stream?id=${encodeURIComponent(id)}`,
  uploadAvatar: (formData) => request('/api/avatars', { method: 'POST', body: formData }),
  deleteAvatar: (id) => request(`/api/avatars/${id}`, { method: 'DELETE' }),
  previewAvatar: (id) => request(`/api/avatars/${id}/preview`, { method: 'POST' }),
  accounts: () => request('/api/accounts'),
  createAccount: (body) => request('/api/accounts', { method: 'POST', body }),
  updateAccount: (id, body) => request(`/api/accounts/${id}`, { method: 'PATCH', body }),
  deleteAccount: (id) => request(`/api/accounts/${id}`, { method: 'DELETE' }),
  plans: (query = '') => request(`/api/plans${query}`),
  createPlan: (body) => request('/api/plans', { method: 'POST', body }),
  updatePlan: (id, body) => request(`/api/plans/${id}`, { method: 'PATCH', body }),
  deletePlan: (id) => request(`/api/plans/${id}`, { method: 'DELETE' }),
  publishPlan: (id, body = {}) => request(`/api/plans/${id}/publish`, { method: 'POST', body }),
  saveMetrics: (id, body) => request(`/api/plans/${id}/metrics`, { method: 'POST', body }),
  analytics: (days = 30) => request(`/api/analytics?days=${days}`),
  exportPlanUrl: (id) => `/api/plans/${id}/export`,
};

export function connectEvents(onEvent) {
  let source = null;
  let retry = 0;
  let retryTimer = null;
  let stopped = false;
  const connect = () => {
    if (stopped) return;
    source = new EventSource('/api/events');
    source.addEventListener('message', (event) => {
      try {
        onEvent(JSON.parse(event.data));
      } catch {
        /* ignore malformed event */
      }
    });
    source.onopen = () => {
      retry = 0;
    };
    source.onerror = () => {
      source?.close();
      source = null;
      if (stopped) return;
      retry += 1;
      retryTimer = setTimeout(connect, Math.min(8000, 800 * retry));
    };
  };
  const close = () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    if (source) {
      source.close();
      source = null;
    }
  };
  // Full reloads/navigations keep SSE sockets alive in the back-forward cache
  // otherwise, eventually exhausting the browser's per-origin connection
  // pool and stalling API calls. Close on pagehide, reopen if restored.
  const onPageHide = () => close();
  const onBeforeUnload = () => close();
  const onPageShow = (event) => {
    if (!event.persisted || !stopped) return;
    stopped = false;
    retry = 0;
    connect();
  };
  window.addEventListener('beforeunload', onBeforeUnload);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  connect();
  return () => {
    close();
    window.removeEventListener('beforeunload', onBeforeUnload);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
  };
}
