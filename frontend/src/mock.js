/*
  Demo data used when no API URL is configured.
  It returns exactly the same shapes as the real API, so switching is only a config change.
  Demo logins: admin@sensorwatch.com / admin123 (ADMIN), tech1 / tech12345 and tech2 / tech12345 (TECHNICIAN).
  Admin invite code for sign-up: SENSOR-ADMIN
  Added: the demo state is shared between browser tabs (localStorage), so you can open one tab as admin
  and one as technician and watch changes travel in real time. A new alert appears about every 45 s.
*/
const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => Math.random() * (b - a) + a;
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const ADMIN_INVITE = 'SENSOR-ADMIN';
const ACTIVE = ['OPEN', 'IN_PROGRESS', 'UNRESOLVED'];

const fail = (status, code, message, field) => {
  const e = new Error(message);
  e.status = status; e.code = code; e.field = field;
  return e;
};

const fakeJwt = (claims) => {
  const enc = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ ...claims, exp: Math.floor(Date.now() / 1000) + 8 * 3600 })}.demo`;
};
const decodeToken = (t) => {
  try { return JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch { return null; }
};

const USERS = {
  'admin@sensorwatch.com': { password: 'admin123', role: 'ADMIN', name: 'Admin' },
  admin: { password: 'admin123', role: 'ADMIN', name: 'Admin' },
  tech1: { password: 'tech12345', role: 'TECHNICIAN', name: 'Karim Technician', email: 'tech1@example.com' },
  tech2: { password: 'tech12345', role: 'TECHNICIAN', name: 'Lina Technician', email: 'tech2@example.com' },
};

const devices = Array.from({ length: 12 }, (_, i) => ({
  device_id: `TH-B${(i % 3) + 1}-${String(i + 1).padStart(3, '0')}`,
  location: `Building ${'ABC'[i % 3]} - Floor ${(i % 4) + 1}`,
  type: 'temp-humidity',
  status: 'ACTIVE',
  source: 'admin',
  created_at: ago(10000),
  last_seen: i === 10 ? ago(25) : ago(0.3),
  state: i === 3 || i === 7 ? 'ALERT' : i === 10 ? 'OFFLINE' : 'ONLINE',
  open_alerts: i === 3 || i === 7 ? 1 : 0,
  last_values: {
    temperature: i === 3 ? 79 : +rnd(21, 26).toFixed(1),
    humidity: +rnd(40, 55).toFixed(1),
    battery: i === 7 ? 12 : Math.round(rnd(40, 100)),
    timestamp: ago(0.3),
  },
}));

const alerts = [
  { alert_id: '01J9XK', device_id: devices[3].device_id, location: devices[3].location, type: 'THRESHOLD', metric: 'temperature', value: 79, severity: 'HIGH', status: 'OPEN', created_at: ago(3), updated_at: ago(3), reason: 'Temperature 79.0 above max threshold 45.0' },
  { alert_id: '01J9XL', device_id: devices[7].device_id, location: devices[7].location, type: 'LOW_BATTERY', metric: 'battery', value: 12, severity: 'MEDIUM', status: 'OPEN', created_at: ago(14), updated_at: ago(14), reason: 'Battery 12% below 15%', assigned_to: 'tech1' },
  { alert_id: '01J9XM', device_id: devices[10].device_id, location: devices[10].location, type: 'DEVICE_OFFLINE', metric: 'last_seen', value: 0, severity: 'HIGH', status: 'ACKNOWLEDGED', created_at: ago(22), updated_at: ago(22), reason: 'No measurement received for more than 5 minutes' },
  // Past work, so the technician pages have a history in the demo.
  { alert_id: '01J9H1', device_id: devices[1].device_id, location: devices[1].location, type: 'LOW_BATTERY', metric: 'battery', value: 9, severity: 'MEDIUM', status: 'RESOLVED', created_at: ago(60 * 30), updated_at: ago(60 * 29), reason: 'Battery 9% below 15%', assigned_to: 'tech1', outcome_by: 'tech1', outcome_note: 'Replaced the battery' },
  { alert_id: '01J9H2', device_id: devices[4].device_id, location: devices[4].location, type: 'THRESHOLD', metric: 'temperature', value: 61, severity: 'HIGH', status: 'RESOLVED', created_at: ago(60 * 52), updated_at: ago(60 * 51.5), reason: 'Temperature 61.0 above max threshold 45.0', assigned_to: 'tech1', outcome_by: 'tech1', outcome_note: 'Sensor was next to a heater, moved it' },
  { alert_id: '01J9H3', device_id: devices[8].device_id, location: devices[8].location, type: 'THRESHOLD', metric: 'temperature', value: 55, severity: 'HIGH', status: 'RESOLVED', created_at: ago(60 * 80), updated_at: ago(60 * 79), reason: 'Temperature 55.0 above max threshold 45.0', assigned_to: 'tech2', outcome_by: 'tech2', outcome_note: 'Cooling restarted' },
];

const summarize = (values) => ({
  count: values.length,
  avg: +(values.reduce((s, v) => s + v, 0) / values.length).toFixed(2),
  min: +Math.min(...values).toFixed(2),
  max: +Math.max(...values).toFixed(2),
});

function series(hours) {
  const [n, step] = hours <= 1 ? [30, 2] : hours <= 24 ? [48, 30] : [84, 120];
  return Array.from({ length: n }, (_, i) => ({
    timestamp: ago((n - 1 - i) * step),
    temperature: +(22 + 3 * Math.sin(i / 6) + rnd(-0.6, 0.6)).toFixed(1),
    humidity: +(48 + 5 * Math.cos(i / 8) + rnd(-1, 1)).toFixed(1),
    battery: Math.max(5, Math.round(95 - i * 0.2)),
  }));
}

/* ---------- shared state between tabs (added) ---------- */
const STORE = 'sw_mock_shared_v2';
let lastGen = Date.now();
let seq = 100;

const persist = () => localStorage.setItem(STORE, JSON.stringify({ USERS, devices, alerts, lastGen, seq }));
function sync() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (!s) { persist(); return; }
    Object.keys(USERS).forEach((k) => delete USERS[k]);
    Object.assign(USERS, s.USERS);
    devices.splice(0, devices.length, ...s.devices);
    alerts.splice(0, alerts.length, ...s.alerts);
    lastGen = s.lastGen; seq = s.seq;
  } catch { /* keep in-memory data */ }
}

function syncDevice(id) {
  const d = devices.find((x) => x.device_id === id);
  if (!d) return;
  d.open_alerts = alerts.filter((a) => a.device_id === id && ACTIVE.includes(a.status)).length;
  if (d.state === 'ALERT' && !d.open_alerts) d.state = 'ONLINE';
  if (d.state === 'ONLINE' && d.open_alerts) d.state = 'ALERT';
}

// Keeps the demo alive: now and then a sensor raises a new alert.
function maybeGenerate() {
  if (Date.now() - lastGen < 45000) return;
  lastGen = Date.now();
  const pool = devices.filter((d) => d.status === 'ACTIVE' && d.state === 'ONLINE');
  if (pool.length) {
    const d = pool[Math.floor(Math.random() * pool.length)];
    const hot = Math.random() < 0.6;
    const v = hot ? +rnd(50, 85).toFixed(1) : Math.round(rnd(4, 14));
    alerts.unshift({
      alert_id: `A${++seq}`, device_id: d.device_id, location: d.location,
      type: hot ? 'THRESHOLD' : 'LOW_BATTERY', metric: hot ? 'temperature' : 'battery', value: v,
      severity: hot ? 'HIGH' : 'MEDIUM', status: 'OPEN', created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      reason: hot ? `Temperature ${v} above max threshold 45.0` : `Battery ${v}% below 15%`,
    });
    syncDevice(d.device_id);
  }
  persist();
}

const enter = () => { sync(); maybeGenerate(); };
const me = () => {
  const c = decodeToken(sessionStorage.getItem('sw_token') || '');
  const id = c && String(c.sub).toLowerCase();
  return id && USERS[id] ? { id, ...USERS[id] } : null;
};
const need = (role) => {
  const u = me();
  if (!u) throw fail(401, 'UNAUTHORIZED', 'Please sign in again');
  if (role && u.role !== role) throw fail(403, 'FORBIDDEN', 'Your role cannot do this');
  return u;
};
const sessionOf = (id, u) => ({
  token: fakeJwt({ sub: id, role: u.role }),
  user: { user_id: id, role: u.role, name: u.name || id },
});

export const mock = {
  async login(userId, password) {
    await wait();
    sync();
    const id = userId.toLowerCase();
    const u = USERS[id];
    if (!u || u.password !== password) throw fail(401, 'INVALID_CREDENTIALS', 'Invalid user or password');
    return sessionOf(id, u);
  },

  async signup(f) {
    await wait(300);
    sync();
    const id = String(f.user_id || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9_.@-]{2,63}$/.test(id)) throw fail(400, 'VALIDATION_ERROR', "'user_id' must be 3-64 characters (letters, digits, '@', '.', '_' or '-')", 'user_id');
    if ((f.password || '').length < 8) throw fail(400, 'VALIDATION_ERROR', 'Password must have at least 8 characters', 'password');
    if (!['ADMIN', 'TECHNICIAN'].includes(f.role)) throw fail(400, 'VALIDATION_ERROR', 'Choose a role', 'role');
    if (f.role === 'ADMIN' && f.invite_code !== ADMIN_INVITE) throw fail(403, 'INVALID_INVITE', 'The administrator invite code is not correct', 'invite_code');
    if (USERS[id]) throw fail(409, 'CONFLICT', 'An account with this email or user id already exists', 'user_id');
    USERS[id] = { password: f.password, role: f.role, name: (f.name || '').trim() || id, email: f.email || id };
    persist();
    return sessionOf(id, USERS[id]);
  },

  async getStats() {
    await wait(150);
    enter();
    const states = { ONLINE: 0, OFFLINE: 0, ALERT: 0 };
    devices.forEach((d) => { states[d.status === 'INACTIVE' ? 'OFFLINE' : d.state] += 1; });
    const t = devices.map((d) => d.last_values.temperature);
    const h = devices.map((d) => d.last_values.humidity);
    const b = devices.map((d) => d.last_values.battery);
    return {
      devices_total: devices.length,
      active_devices: devices.filter((d) => d.status !== 'INACTIVE').length,
      states,
      open_alerts: alerts.filter((a) => ACTIVE.includes(a.status)).length,
      daily_report: {
        day: new Date().toISOString().slice(0, 10),
        devices_total: devices.length,
        devices_reporting: devices.length - 1,
        measurements: 1520,
        anomalies: 3,
        temperature: summarize(t),
        humidity: summarize(h),
        battery: summarize(b),
      },
    };
  },

  async listDevices() {
    await wait(200);
    enter();
    devices.forEach((d) => {
      if (d.state === 'ONLINE' && d.status === 'ACTIVE') {
        d.last_values.temperature = +(d.last_values.temperature + rnd(-0.4, 0.4)).toFixed(1);
        d.last_values.timestamp = ago(0.1);
        d.last_seen = ago(0.1);
      }
    });
    persist();
    return devices.map((d) => ({ ...d, last_values: { ...d.last_values } }));
  },

  async createDevice(body) {
    await wait();
    sync();
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(body.device_id || ''))
      throw fail(400, 'VALIDATION_ERROR', "'device_id' must be 1-64 characters (letters, digits, '_', '-' or '.')");
    if (devices.some((d) => d.device_id === body.device_id))
      throw fail(409, 'CONFLICT', `Device '${body.device_id}' already exists`);
    const d = {
      device_id: body.device_id, location: body.location, type: body.type, status: body.status || 'ACTIVE',
      source: 'admin', created_at: new Date().toISOString(), last_seen: null,
      state: 'OFFLINE', open_alerts: 0, last_values: null,
    };
    devices.push(d);
    persist();
    return d;
  },

  async setDeviceStatus(id, status) {
    await wait(150);
    sync();
    const d = devices.find((x) => x.device_id === id);
    if (!d) throw fail(404, 'NOT_FOUND', `Device '${id}' not found`);
    d.status = status;
    persist();
    return d;
  },

  async getMeasurements(id, hours = 24) { await wait(250); return series(hours); },

  async getDeviceStats(id, hours = 24) {
    await wait(150);
    const s = series(hours);
    return {
      device_id: id,
      anomalies: alerts.filter((a) => a.device_id === id).length,
      temperature: summarize(s.map((x) => x.temperature)),
      humidity: summarize(s.map((x) => x.humidity)),
      battery: summarize(s.map((x) => x.battery)),
    };
  },

  // status is optional: without it every alert is returned. A technician only gets their own alerts.
  async listAlerts(status) {
    await wait(150);
    enter();
    const u = me();
    return alerts
      .filter((a) => (!status || a.status === status) && (u?.role !== 'TECHNICIAN' || a.assigned_to === u.id))
      .map((a) => ({ ...a }));
  },

  async ackAlert(id) {
    await wait(150);
    sync();
    const u = need('ADMIN');
    const a = alerts.find((x) => x.alert_id === id);
    if (!a) throw fail(404, 'NOT_FOUND', `Alert '${id}' not found`);
    if (!['OPEN', 'UNRESOLVED'].includes(a.status)) throw fail(409, 'CONFLICT', `Alert '${id}' is already ${a.status}`);
    a.status = 'ACKNOWLEDGED';
    a.acknowledged_at = new Date().toISOString();
    a.acknowledged_by = u.id;
    a.updated_at = a.acknowledged_at;
    syncDevice(a.device_id);
    persist();
    return a;
  },

  async assignAlert(id, technicianId) {
    await wait(200);
    sync();
    need('ADMIN');
    const a = alerts.find((x) => x.alert_id === id);
    if (!a) throw fail(404, 'NOT_FOUND', `Alert '${id}' not found`);
    const t = USERS[String(technicianId).toLowerCase()];
    if (!t || t.role !== 'TECHNICIAN') throw fail(404, 'NOT_FOUND', `Technician '${technicianId}' not found`);
    if (!ACTIVE.includes(a.status)) throw fail(409, 'CONFLICT', `Alert '${id}' is already ${a.status}`);
    a.assigned_to = String(technicianId).toLowerCase();
    a.assigned_at = new Date().toISOString();
    a.status = 'OPEN'; // goes back to the technician's "To do" list
    a.outcome_note = '';
    a.updated_at = a.assigned_at;
    syncDevice(a.device_id);
    persist();
    return { alert: a, notified: true };
  },

  // Technician reports progress: IN_PROGRESS, RESOLVED (fixed) or UNRESOLVED (could not fix).
  async setOutcome(id, outcome, note = '') {
    await wait(200);
    sync();
    const u = need('TECHNICIAN');
    const a = alerts.find((x) => x.alert_id === id);
    if (!a || a.assigned_to !== u.id) throw fail(404, 'NOT_FOUND', `Alert '${id}' not found`);
    if (!['IN_PROGRESS', 'RESOLVED', 'UNRESOLVED'].includes(outcome)) throw fail(400, 'VALIDATION_ERROR', "'outcome' is not valid", 'outcome');
    if (outcome === 'UNRESOLVED' && String(note).trim().length < 3) throw fail(400, 'VALIDATION_ERROR', 'Tell the administrator why it could not be fixed', 'note');
    if (!['OPEN', 'IN_PROGRESS'].includes(a.status)) throw fail(409, 'CONFLICT', `Alert '${id}' is already ${a.status}`);
    a.status = outcome;
    a.outcome_by = u.id;
    a.outcome_note = String(note).trim() || a.outcome_note || '';
    a.updated_at = new Date().toISOString();
    syncDevice(a.device_id);
    persist();
    return a;
  },

  async listTechnicians() {
    await wait(150);
    sync();
    return Object.entries(USERS)
      .filter(([, u]) => u.role === 'TECHNICIAN')
      .map(([user_id, u]) => ({ user_id, name: u.name, email: u.email }));
  },
};