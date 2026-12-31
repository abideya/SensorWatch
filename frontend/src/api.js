
import { mock } from './mock.js';
import { getPhoto, savePhoto as store_ } from './avatar.jsx';

// Only write when the photo changed, so the 5 s refresh does not redraw every avatar.
const savePhoto = (id, data) => { if (getPhoto(id) !== data) store_(id, data); };

/*
  API client for the SensorWatch REST API.

  Routes:
    POST  /auth/login                 { email, password }
    POST  /auth/signup                { user_id, password, role, name, email, invite_code? }
    GET   /devices
    POST  /devices
    PATCH /devices/{id}
    GET   /devices/{id}/measurements
    GET   /devices/{id}/stats
    GET   /alerts
    POST  /alerts/{id}/ack
    POST  /alerts/{id}/assign
    POST  /alerts/{id}/outcome
    GET   /technicians
    GET   /stats

  Errors:
    { error: { code, message, field? } }
*/

const API_URL = (
  window.SENSORWATCH_CONFIG?.API_URL ||
  import.meta.env.VITE_API_URL ||
  ''
).replace(/\/+$/, '');

export const USE_MOCK = !API_URL;
console.log("API_URL =", API_URL);
console.log("USE_MOCK =", USE_MOCK);
const TOKEN_KEY = 'sw_token';
const USER_KEY = 'sw_user';

/* ---------- JWT helpers ---------- */

function decodeJwt(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');

    return JSON.parse(
      atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))
    );
  } catch {
    return null;
  }
}

/* ---------- Session helpers ---------- */

// sessionStorage: the token is removed when the tab is closed (safer on shared computers).
const store = window.sessionStorage;

// Remove tokens left in localStorage by the previous version.
localStorage.removeItem(TOKEN_KEY);
localStorage.removeItem(USER_KEY);

export const session = {
  save(token, user) {
    store.setItem(TOKEN_KEY, token);
    store.setItem(USER_KEY, JSON.stringify(user));
  },

  clear() {
    store.removeItem(TOKEN_KEY);
    store.removeItem(USER_KEY);
  },

  token: () => store.getItem(TOKEN_KEY),

  // Expiry time of the current token in milliseconds, or null.
  expiresAt() {
    const exp = decodeJwt(session.token() || '')?.exp;
    return exp ? exp * 1000 : null;
  },

  user() {
    const token = session.token();
    const claims = token && decodeJwt(token);

    if (!claims || (claims.exp && claims.exp * 1000 <= Date.now())) {
      session.clear();
      return null;
    }

    try {
      return JSON.parse(store.getItem(USER_KEY));
    } catch {
      return null;
    }
  },
};

/* ---------- HTTP errors ---------- */

export class ApiError extends Error {
  constructor(status, code, message, field) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
  }
}

let onUnauthorized = () => {};

export const setUnauthorizedHandler = (fn) => {
  onUnauthorized = fn;
};

/* ---------- HTTP client ---------- */

async function http(path, { method = 'GET', body, auth = true } = {}) {
  const headers = {
    'Content-Type': 'application/json',
  };

  const token = session.token();

  if (auth && token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res;

  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      'NETWORK',
      'Cannot reach the API. Check the API URL in config.js and your connection.'
    );
  }

  const text = await res.text();

  let data = null;

  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    // Response is not JSON.
  }

  if (!res.ok) {
    const err = data?.error;

    const message =
      err?.message ||
      data?.message ||
      res.statusText ||
      'Request failed';

    if (res.status === 401 && auth) {
      onUnauthorized();
    }

    throw new ApiError(
      res.status,
      err?.code || `HTTP_${res.status}`,
      message,
      err?.field
    );
  }

  return data;
}

/* ---------- Query parameters ---------- */

const q = (params) => {
  const s = new URLSearchParams(
    Object.entries(params).filter(
      ([, value]) => value !== undefined && value !== ''
    )
  );

  return s.toString() ? `?${s}` : '';
};

/* ---------- Real API ---------- */

const real = {
  // Login using email only.
  async login(email, password) {
    const normalizedEmail = email.trim().toLowerCase();

    const res = await http('/auth/login', {
      method: 'POST',
      auth: false,
      body: {
        email: normalizedEmail,
        password,
      },
    });

    const claims = decodeJwt(res.token) || {};
    const id = claims.sub;

    if (!res.token || !id) {
      throw new ApiError(
        500,
        'INVALID_RESPONSE',
        'The server returned an invalid authentication response.'
      );
    }

    if (res.photo) savePhoto(normalizedEmail, res.photo);

    return {
      token: res.token,
      user: {
        user_id: id,
        email: normalizedEmail,
        role: res.role || claims.role,
        name: res.name || id,
      },
    };
  },

  // Account creation.
  async signup(form) {
    const normalizedForm = {
      ...form,
      email: form.email.trim().toLowerCase(),
    };

    // Sent through /auth/login: it is the only API Gateway route open without a token.
    const res = await http('/auth/login', {
      method: 'POST',
      auth: false,
      body: { ...normalizedForm, action: 'signup' },
    });

    const claims = decodeJwt(res.token) || {};
    const id = claims.sub || normalizedForm.user_id;

    return {
      token: res.token,
      user: {
        user_id: id,
        email: normalizedForm.email,
        role: res.role || claims.role || normalizedForm.role,
        name: res.name || normalizedForm.name || id,
      },
    };
  },

  // Dashboard statistics.
  getStats: () => http('/stats'),

  // Devices.
  listDevices: () =>
    http('/devices').then((res) => res.items),

  createDevice: (device) =>
    http('/devices', {
      method: 'POST',
      body: device,
    }),

  setDeviceStatus: (id, status) =>
    http(`/devices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { status },
    }),

  getMeasurements: (id, hours) =>
    http(
      `/devices/${encodeURIComponent(id)}/measurements${q({ hours })}`
    ).then((res) => res.items),

  getDeviceStats: (id, hours) =>
    http(
      `/devices/${encodeURIComponent(id)}/stats${q({ hours })}`
    ),

  // Alerts.
  listAlerts: (status) =>
    http(`/alerts${q({ status, limit: 200 })}`).then((res) => res.items),

  ackAlert: (id) =>
    http(`/alerts/${encodeURIComponent(id)}/ack`, {
      method: 'POST',
    }),

  createTechnician: (form) =>
    http('/technicians', { method: 'POST', body: form }),

  assignAlert: (id, technicianId, dueMinutes, message) =>
    http(`/alerts/${encodeURIComponent(id)}/assign`, {
      method: 'POST',
      body: {
        technician_id: technicianId,
        due_minutes: dueMinutes,
        message,
      },
    }),

  setOutcome: (id, outcome, note) =>
    http(`/alerts/${encodeURIComponent(id)}/outcome`, {
      method: 'POST',
      body: {
        outcome,
        note,
      },
    }),

  // Technicians.
  listTechnicians: () =>
    http('/technicians').then((res) => res.items.map((t) => {
      if (t.photo) savePhoto(t.email || t.user_id, t.photo);
      return t;
    })),
};

/* ---------- Export API ---------- */

export const api = USE_MOCK ? mock : real;
