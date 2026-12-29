import { mock } from './mock.js';

/*
  API client for the SensorWatch REST API (backend/devices_query/app.py).

  Routes used (* = added, needs a backend change):
    POST  /auth/login                 { user_id, password } -> { token, role, name?, expires_in }
    POST  /auth/signup *              { user_id, password, role, name, email, invite_code? } -> same as login
    GET   /devices                    -> { count, items[] }
    POST  /devices                    { device_id, location, type, status }
    PATCH /devices/{id}               { location?, type?, status? }  status = ACTIVE | INACTIVE
    GET   /devices/{id}/measurements  ?hours=24 -> { items[] }
    GET   /devices/{id}/stats         ?hours=24
    GET   /alerts                     ?status=OPEN|ACKNOWLEDGED|IN_PROGRESS|RESOLVED|UNRESOLVED (status optional * = all)
                                      ADMIN sees every alert, TECHNICIAN only the alerts assigned to them *
    POST  /alerts/{id}/ack
    POST  /alerts/{id}/assign         { technician_id }
    POST  /alerts/{id}/outcome *      { outcome: IN_PROGRESS | RESOLVED | UNRESOLVED, note? }  (TECHNICIAN, own alerts)
    GET   /technicians
    GET   /stats

  Errors always look like { error: { code, message, field? } }.
*/

const API_URL = (
  window.SENSORWATCH_CONFIG?.API_URL ||
  import.meta.env.VITE_API_URL ||
  ''
).replace(/\/+$/, '');

export const USE_MOCK = !API_URL;

const TOKEN_KEY = 'sw_token';
const USER_KEY = 'sw_user';

/* ---------- session helpers ---------- */
function decodeJwt(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')));
  } catch {
    return null;
  }
}

export const session = {
  save(token, user) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
  },
  token: () => localStorage.getItem(TOKEN_KEY),
  // Returns the stored user only while the token is still valid.
  user() {
    const token = session.token();
    const claims = token && decodeJwt(token);
    if (!claims || (claims.exp && claims.exp * 1000 <= Date.now())) {
      session.clear();
      return null;
    }
    try {
      return JSON.parse(localStorage.getItem(USER_KEY));
    } catch {
      return null;
    }
  },
};

/* ---------- http ---------- */
export class ApiError extends Error {
  constructor(status, code, message, field) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

async function http(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = session.token();
  if (auth && token) headers.Authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the API. Check the API URL in config.js and your connection.');
  }

  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }

  if (!res.ok) {
    // API Gateway answers 401/403 itself with { message }, Lambdas answer { error: {...} }.
    const err = data?.error;
    const message = err?.message || data?.message || res.statusText || 'Request failed';
    if (res.status === 401 && auth) onUnauthorized();
    throw new ApiError(res.status, err?.code || `HTTP_${res.status}`, message, err?.field);
  }
  return data;
}

const q = (params) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''));
  return s.toString() ? `?${s}` : '';
};

/* ---------- real API ---------- */
const real = {
  async login(userId, password) {
    const res = await http('/auth/login', { method: 'POST', auth: false, body: { user_id: userId, password } });
    const claims = decodeJwt(res.token) || {};
    const id = claims.sub || userId;
    return { token: res.token, user: { user_id: id, role: res.role || claims.role, name: res.name || id } };
  },
  async signup(form) {
    const res = await http('/auth/signup', { method: 'POST', auth: false, body: form });
    const claims = decodeJwt(res.token) || {};
    const id = claims.sub || form.user_id;
    return { token: res.token, user: { user_id: id, role: res.role || claims.role, name: res.name || form.name || id } };
  },
  getStats: () => http('/stats'),
  listDevices: () => http('/devices').then((r) => r.items),
  createDevice: (device) => http('/devices', { method: 'POST', body: device }),
  setDeviceStatus: (id, status) => http(`/devices/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } }),
  getMeasurements: (id, hours) =>
    http(`/devices/${encodeURIComponent(id)}/measurements${q({ hours })}`).then((r) => r.items),
  getDeviceStats: (id, hours) => http(`/devices/${encodeURIComponent(id)}/stats${q({ hours })}`),
  listAlerts: (status) => http(`/alerts${q({ status, limit: 200 })}`).then((r) => r.items),
  ackAlert: (id) => http(`/alerts/${encodeURIComponent(id)}/ack`, { method: 'POST' }),
  assignAlert: (id, technicianId) =>
    http(`/alerts/${encodeURIComponent(id)}/assign`, { method: 'POST', body: { technician_id: technicianId } }),
  setOutcome: (id, outcome, note) =>
    http(`/alerts/${encodeURIComponent(id)}/outcome`, { method: 'POST', body: { outcome, note } }),
  listTechnicians: () => http('/technicians').then((r) => r.items),
};

export const api = USE_MOCK ? mock : real;