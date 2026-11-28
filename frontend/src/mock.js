/*
  Demo data used when no API URL is configured.
  It returns exactly the same shapes as the real API, so switching is only a config change.
  Demo login: admin@sensorwatch.com / admin123 (the API user_id can be any string, including an e-mail).
*/
const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const rnd = (a, b) => Math.random() * (b - a) + a;
const ago = (min) => new Date(Date.now() - min * 60000).toISOString();

const fail = (status, code, message) => {
  const e = new Error(message);
  e.status = status; e.code = code;
  return e;
};

const fakeJwt = (claims) => {
  const enc = (o) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc({ ...claims, exp: Math.floor(Date.now() / 1000) + 8 * 3600 })}.demo`;
};

const USERS = {
  'admin@sensorwatch.com': { password: 'admin123', role: 'ADMIN' },
  admin: { password: 'admin123', role: 'ADMIN' },
  tech1: { password: 'tech12345', role: 'TECHNICIAN' },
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
  { alert_id: '01J9XK', device_id: devices[3].device_id, type: 'THRESHOLD', metric: 'temperature', value: 79, severity: 'HIGH', status: 'OPEN', created_at: ago(3), reason: 'Temperature 79.0 above max threshold 45.0' },
  { alert_id: '01J9XL', device_id: devices[7].device_id, type: 'LOW_BATTERY', metric: 'battery', value: 12, severity: 'MEDIUM', status: 'OPEN', created_at: ago(14), reason: 'Battery 12% below 15%' },
  { alert_id: '01J9XM', device_id: devices[10].device_id, type: 'DEVICE_OFFLINE', metric: 'last_seen', value: 0, severity: 'HIGH', status: 'ACKNOWLEDGED', created_at: ago(22), reason: 'No measurement received for more than 5 minutes' },
];

const technicians = [
  { user_id: 'tech1', name: 'Karim Technician', email: 'tech1@example.com' },
  { user_id: 'tech2', name: 'Lina Technician', email: 'tech2@example.com' },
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

export const mock = {
  async login(userId, password) {
    await wait();
    const u = USERS[userId.toLowerCase()];
    if (!u || u.password !== password) throw fail(401, 'INVALID_CREDENTIALS', 'Invalid user or password');
    return { token: fakeJwt({ sub: userId, role: u.role }), user: { user_id: userId, role: u.role } };
  },

  async getStats() {
    await wait(150);
    const states = { ONLINE: 0, OFFLINE: 0, ALERT: 0 };
    devices.forEach((d) => { states[d.status === 'INACTIVE' ? 'OFFLINE' : d.state] += 1; });
    const t = devices.map((d) => d.last_values.temperature);
    const h = devices.map((d) => d.last_values.humidity);
    const b = devices.map((d) => d.last_values.battery);
    return {
      devices_total: devices.length,
      active_devices: devices.filter((d) => d.status !== 'INACTIVE').length,
      states,
      open_alerts: alerts.filter((a) => a.status === 'OPEN').length,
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
    devices.forEach((d) => {
      if (d.state === 'ONLINE' && d.status === 'ACTIVE') {
        d.last_values.temperature = +(d.last_values.temperature + rnd(-0.4, 0.4)).toFixed(1);
        d.last_values.timestamp = ago(0.1);
        d.last_seen = ago(0.1);
      }
    });
    return devices.map((d) => ({ ...d, last_values: { ...d.last_values } }));
  },

  async createDevice(body) {
    await wait();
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
    return d;
  },

  async setDeviceStatus(id, status) {
    await wait(150);
    const d = devices.find((x) => x.device_id === id);
    if (!d) throw fail(404, 'NOT_FOUND', `Device '${id}' not found`);
    d.status = status;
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

  async listAlerts(status = 'OPEN') {
    await wait(200);
    return alerts.filter((a) => a.status === status).map((a) => ({ ...a }));
  },

  async ackAlert(id) {
    await wait(150);
    const a = alerts.find((x) => x.alert_id === id);
    if (!a) throw fail(404, 'NOT_FOUND', `Alert '${id}' not found`);
    if (a.status !== 'OPEN') throw fail(409, 'CONFLICT', `Alert '${id}' is already ${a.status}`);
    a.status = 'ACKNOWLEDGED';
    a.acknowledged_at = new Date().toISOString();
    const d = devices.find((x) => x.device_id === a.device_id);
    if (d && d.open_alerts > 0) {
      d.open_alerts -= 1;
      if (d.open_alerts === 0 && d.state === 'ALERT') d.state = 'ONLINE';
    }
    return a;
  },

  async assignAlert(id, technicianId) {
    await wait(200);
    const a = alerts.find((x) => x.alert_id === id);
    if (!a) throw fail(404, 'NOT_FOUND', `Alert '${id}' not found`);
    if (!technicians.some((t) => t.user_id === technicianId)) throw fail(404, 'NOT_FOUND', `Technician '${technicianId}' not found`);
    a.assigned_to = technicianId;
    a.assigned_at = new Date().toISOString();
    return { alert: a, notified: true };
  },

  async listTechnicians() { await wait(150); return technicians.map((t) => ({ ...t })); },
};
