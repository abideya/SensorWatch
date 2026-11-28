import { useEffect, useState } from 'react';
import { api } from './api.js';

/* ---------- helpers ---------- */
export const fmt = (iso) =>
  iso ? new Date(iso).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
const hm = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const num = (v, d = 1) => (v === null || v === undefined ? '-' : Number(v).toFixed(d));
export const initials = (n) => String(n).split(/[\s._-]+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

// OFFLINE / ALERT / ONLINE come from the API; an INACTIVE device is shown as disabled.
const displayState = (d) => (d.status === 'INACTIVE' ? 'disabled' : d.state.toLowerCase());

/* ---------- Sidebar ---------- */
export function Sidebar({ user, view, setView, openAlerts, onLogout }) {
  const items = [
    ['overview', 'Overview'],
    ['devices', 'Devices'],
    ['alerts', 'Alerts', openAlerts],
    ['technicians', 'Technicians'],
  ];
  return (
    <aside className="sidebar">
      <div className="logo">SensorWatch</div>
      <nav>
        {items.map(([id, label, count]) => (
          <button key={id} className={view === id ? 'nav on' : 'nav'} onClick={() => setView(id)}>
            {label}
            {count > 0 && <em>{count}</em>}
          </button>
        ))}
      </nav>
      <div className="usercard">
        <div className="avatar">{initials(user.user_id)}</div>
        <div className="uinfo">
          <strong>{user.user_id}</strong>
          <span className="role admin">{user.role}</span>
        </div>
        <button className="logout" onClick={onLogout}>Sign out</button>
      </div>
    </aside>
  );
}

/* ---------- Stats (GET /stats) ---------- */
export function Stats({ stats }) {
  if (!stats) return <div className="muted">Loading...</div>;
  const s = stats.states || {};
  const cards = [
    ['Devices', stats.devices_total, `${stats.active_devices} active`, 'blue'],
    ['Online', s.ONLINE ?? 0, 'Reporting normally', 'green'],
    ['Alert', s.ALERT ?? 0, `${stats.open_alerts} open alert${stats.open_alerts === 1 ? '' : 's'}`, 'red'],
    ['Offline', s.OFFLINE ?? 0, 'Silent or deactivated', 'orange'],
  ];
  const total = stats.devices_total || 1;
  const parts = [['online', s.ONLINE ?? 0], ['alert', s.ALERT ?? 0], ['offline', s.OFFLINE ?? 0]];
  const r = stats.daily_report;

  return (
    <>
      <div className="stats">
        {cards.map(([label, value, sub, color]) => (
          <div className={`card stat ${color}`} key={label}>
            <span className="muted">{label}</span>
            <strong>{value}</strong>
            <span className="small muted">{sub}</span>
          </div>
        ))}
      </div>

      <div className="card health">
        <div className="section-head">
          <h3>Fleet health</h3>
          <div className="legend">
            {parts.map(([k, n]) => <span key={k}><i className={`dot ${k}`} />{k} {n}</span>)}
          </div>
        </div>
        <div className="hbar">
          {parts.map(([k, n]) => n > 0 && <div key={k} className={`seg ${k}`} style={{ flex: n / total }} />)}
        </div>
      </div>

      <div className="card">
        <div className="section-head">
          <h3>Daily report</h3>
          <span className="muted small">{r ? r.day : 'Not generated yet'}</span>
        </div>
        {!r ? (
          <div className="muted small">The daily aggregation runs once a day. Statistics will appear after the first report.</div>
        ) : (
          <div className="report">
            <div><span className="muted small">Temperature avg / min / max</span>
              <strong>{num(r.temperature?.avg)} / {num(r.temperature?.min)} / {num(r.temperature?.max)} C</strong></div>
            <div><span className="muted small">Humidity avg / min / max</span>
              <strong>{num(r.humidity?.avg)} / {num(r.humidity?.min)} / {num(r.humidity?.max)} %</strong></div>
            <div><span className="muted small">Battery avg / min</span>
              <strong>{num(r.battery?.avg, 0)} / {num(r.battery?.min, 0)} %</strong></div>
            <div><span className="muted small">Measurements</span><strong>{r.measurements}</strong></div>
            <div><span className="muted small">Anomalies</span><strong>{r.anomalies}</strong></div>
            <div><span className="muted small">Devices reporting</span><strong>{r.devices_reporting} / {r.devices_total}</strong></div>
          </div>
        )}
      </div>
    </>
  );
}

/* ---------- Add device (POST /devices) ---------- */
function AddDevice({ onCreated, onCancel }) {
  const [f, setF] = useState({ device_id: '', location: '', type: 'temp-humidity' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await api.createDevice({ ...f, device_id: f.device_id.trim(), status: 'ACTIVE' });
      onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card addform" onSubmit={submit}>
      <h3>Register a device</h3>
      <div className="formrow">
        <label>Device id<input required value={f.device_id} onChange={set('device_id')} placeholder="TH-B2-014" /></label>
        <label>Location<input required value={f.location} onChange={set('location')} placeholder="Building B - Floor 2" /></label>
        <label>Type<input required value={f.type} onChange={set('type')} placeholder="temp-humidity" /></label>
      </div>
      <span className="muted small">Id: 1-64 characters, letters, digits, underscore, dash or dot.</span>
      {error && <div className="error">{error}</div>}
      <div className="formrow actions-left">
        <button className="primary sm" disabled={busy}>{busy ? 'Saving...' : 'Register'}</button>
        <button type="button" className="chip" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

/* ---------- Fleet ---------- */
export function Fleet({ devices, selectedId, onSelect, onToggle, onChanged }) {
  const [filter, setFilter] = useState('ALL');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);

  const shown = devices.filter((d) =>
    (filter === 'ALL' || d.state === filter) &&
    (`${d.device_id} ${d.location || ''}`).toLowerCase().includes(q.toLowerCase()));

  return (
    <section>
      <div className="section-head">
        <h2>Fleet</h2>
        <div className="filters">
          <input className="search" placeholder="Search device or location" value={q} onChange={(e) => setQ(e.target.value)} />
          {['ALL', 'ONLINE', 'OFFLINE', 'ALERT'].map((s) => (
            <button key={s} className={filter === s ? 'chip on' : 'chip'} onClick={() => setFilter(s)}>{s}</button>
          ))}
          <button className="chip add" onClick={() => setAdding(!adding)}>Add device</button>
        </div>
      </div>

      {adding && <AddDevice onCancel={() => setAdding(false)} onCreated={() => { setAdding(false); onChanged(); }} />}

      <div className="grid">
        {shown.map((d) => {
          const st = displayState(d);
          const v = d.last_values;
          const inactive = d.status === 'INACTIVE';
          return (
            <div key={d.device_id} className={`card device ${st} ${selectedId === d.device_id ? 'sel' : ''}`} onClick={() => onSelect(d.device_id)}>
              <div className="row">
                <strong>{d.device_id}</strong>
                <span className={`badge ${st}`}>{inactive ? 'DISABLED' : d.state}</span>
              </div>
              <span className="muted small">{d.location || 'No location'}{d.type ? ` - ${d.type}` : ''}</span>
              {v ? (
                <>
                  <div className="temp">{num(v.temperature)}<small>C</small><span className="hum">Humidity {num(v.humidity, 0)}%</span></div>
                  <div className="batt"><div className={v.battery < 15 ? 'low' : ''} style={{ width: `${Math.min(100, v.battery)}%` }} /></div>
                  <div className="row small muted"><span>Battery {num(v.battery, 0)}%</span><span>Seen {d.last_seen ? hm(d.last_seen) : '-'}</span></div>
                </>
              ) : (
                <div className="muted small nodata">No measurement received yet</div>
              )}
              {d.open_alerts > 0 && <span className="small alerttext">{d.open_alerts} open alert{d.open_alerts > 1 ? 's' : ''}</span>}
              <button className="mini" onClick={(e) => { e.stopPropagation(); onToggle(d); }}>
                {inactive ? 'Reactivate' : 'Deactivate'}
              </button>
            </div>
          );
        })}
        {shown.length === 0 && <div className="muted">No devices match.</div>}
      </div>
    </section>
  );
}

/* ---------- Chart (plain SVG) ---------- */
function Chart({ data, field, color, unit }) {
  const W = 600, H = 170, P = 30;
  const v = data.map((d) => Number(d[field]));
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  const x = (i) => P + (i * (W - 2 * P)) / (data.length - 1 || 1);
  const y = (n) => H - P - ((n - min) / span) * (H - 2 * P);
  const line = data.map((d, i) => `${x(i)},${y(Number(d[field]))}`).join(' ');
  const id = `g-${field}`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".35" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`${P},${H - P} ${line} ${W - P},${H - P}`} fill={`url(#${id})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
      <text x="4" y={P + 4} fill="#8b9bb8" fontSize="10">{max.toFixed(1)}{unit}</text>
      <text x="4" y={H - P} fill="#8b9bb8" fontSize="10">{min.toFixed(1)}{unit}</text>
      <text x={P} y={H - 8} fill="#8b9bb8" fontSize="10">{hm(data[0].timestamp)}</text>
      <text x={W - P - 28} y={H - 8} fill="#8b9bb8" fontSize="10">{hm(data[data.length - 1].timestamp)}</text>
    </svg>
  );
}

const PERIODS = [['1h', 1], ['24h', 24], ['7d', 168]];

/* ---------- Device detail (measurements + stats) ---------- */
export function Detail({ device, onClose }) {
  const [hours, setHours] = useState(24);
  const [data, setData] = useState(null);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let off = false;
    setData(null); setStats(null); setError('');
    Promise.all([api.getMeasurements(device.device_id, hours), api.getDeviceStats(device.device_id, hours)])
      .then(([m, s]) => { if (!off) { setData(m); setStats(s); } })
      .catch((e) => { if (!off) setError(e.message); });
    return () => { off = true; };
  }, [device.device_id, hours]);

  return (
    <section className="card detail">
      <div className="section-head">
        <h2>{device.device_id} <span className="muted small">- {device.location}</span></h2>
        <div className="filters">
          {PERIODS.map(([label, h]) => (
            <button key={label} className={hours === h ? 'chip on' : 'chip'} onClick={() => setHours(h)}>{label}</button>
          ))}
          <button className="chip" onClick={onClose}>Close</button>
        </div>
      </div>

      {error && <div className="error">{error}</div>}
      {!data && !error && <div className="muted">Loading history...</div>}
      {data && data.length === 0 && <div className="muted">No measurements in this period.</div>}

      {data && data.length > 0 && (
        <>
          {stats && (
            <div className="report">
              <div><span className="muted small">Temperature avg / min / max</span>
                <strong>{num(stats.temperature?.avg)} / {num(stats.temperature?.min)} / {num(stats.temperature?.max)} C</strong></div>
              <div><span className="muted small">Humidity avg / min / max</span>
                <strong>{num(stats.humidity?.avg)} / {num(stats.humidity?.min)} / {num(stats.humidity?.max)} %</strong></div>
              <div><span className="muted small">Battery min</span><strong>{num(stats.battery?.min, 0)} %</strong></div>
              <div><span className="muted small">Anomalies</span><strong>{stats.anomalies}</strong></div>
            </div>
          )}
          <div className="charts">
            <div><h3>Temperature</h3><Chart data={data} field="temperature" color="#fb923c" unit="C" /></div>
            <div><h3>Humidity</h3><Chart data={data} field="humidity" color="#38bdf8" unit="%" /></div>
            <div><h3>Battery</h3><Chart data={data} field="battery" color="#22c55e" unit="%" /></div>
          </div>
        </>
      )}
    </section>
  );
}

/* ---------- Alerts (GET /alerts, POST /alerts/{id}/ack, POST /alerts/{id}/assign) ---------- */
export function Alerts({ open, acknowledged, technicians, onAck, onAssign, limit }) {
  const [tab, setTab] = useState('OPEN');
  const [busy, setBusy] = useState(null);
  const source = tab === 'OPEN' ? open : acknowledged;
  const list = limit ? source.slice(0, limit) : source;
  const techName = (id) => technicians.find((t) => t.user_id === id)?.name || id;

  async function run(id, fn) {
    setBusy(id);
    try { await fn(); } finally { setBusy(null); }
  }

  return (
    <section>
      <div className="section-head">
        <h2>Alerts</h2>
        {!limit && (
          <div className="filters">
            <button className={tab === 'OPEN' ? 'chip on' : 'chip'} onClick={() => setTab('OPEN')}>Open ({open.length})</button>
            <button className={tab === 'ACKNOWLEDGED' ? 'chip on' : 'chip'} onClick={() => setTab('ACKNOWLEDGED')}>Acknowledged ({acknowledged.length})</button>
          </div>
        )}
      </div>
      <div className="card">
        {list.length === 0 && <div className="muted">No {tab === 'OPEN' ? 'open' : 'acknowledged'} alerts.</div>}
        {list.map((a) => (
          <div className={`alert-row sev-${String(a.severity).toLowerCase()}`} key={a.alert_id}>
            <span className={`badge sev-${String(a.severity).toLowerCase()}`}>{a.severity}</span>
            <div className="grow">
              <strong>{a.device_id}</strong> <span className="muted small">- {a.type}{a.metric ? ` (${a.metric})` : ''}</span>
              <div className="small">{a.reason}</div>
              <div className="muted small">
                {fmt(a.created_at)}
                {a.assigned_to && <> - assigned to {techName(a.assigned_to)}</>}
                {a.acknowledged_by && <> - acknowledged by {a.acknowledged_by}</>}
              </div>
            </div>
            {a.status === 'OPEN' ? (
              <div className="alert-actions">
                {!limit && (
                  <select
                    value=""
                    disabled={busy === a.alert_id || technicians.length === 0}
                    onChange={(e) => e.target.value && run(a.alert_id, () => onAssign(a.alert_id, e.target.value))}
                  >
                    <option value="">{technicians.length ? (a.assigned_to ? 'Reassign...' : 'Assign to...') : 'No technicians'}</option>
                    {technicians.map((t) => <option key={t.user_id} value={t.user_id}>{t.name || t.user_id}</option>)}
                  </select>
                )}
                <button className="primary sm" disabled={busy === a.alert_id} onClick={() => run(a.alert_id, () => onAck(a.alert_id))}>
                  Acknowledge
                </button>
              </div>
            ) : (
              <span className="badge disabled">Acknowledged</span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

/* ---------- Technicians (GET /technicians) ---------- */
export function Technicians({ technicians }) {
  return (
    <section className="stack">
      <div>
        <div className="section-head">
          <h2>Technicians</h2>
          <span className="muted small">{technicians.length} registered</span>
        </div>
        <div className="card table-wrap">
          <table>
            <thead><tr><th>User</th><th>User id</th><th>E-mail</th></tr></thead>
            <tbody>
              {technicians.map((t) => (
                <tr key={t.user_id}>
                  <td><div className="who"><div className="avatar sm">{initials(t.name || t.user_id)}</div>{t.name || '-'}</div></td>
                  <td className="muted">{t.user_id}</td>
                  <td className="muted">{t.email || '-'}</td>
                </tr>
              ))}
              {technicians.length === 0 && <tr><td colSpan="3" className="muted">No technicians yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h3>Adding a technician</h3>
        <p className="muted small">
          Technician accounts are created by an administrator with the backend script, then they can be assigned alerts
          and are notified by e-mail:
        </p>
        <pre className="code">python scripts/create_admin.py --user tech1 --password "..." --role TECHNICIAN --name "Karim" --email tech1@example.com</pre>
      </div>
    </section>
  );
}
