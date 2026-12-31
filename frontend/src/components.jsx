import { useEffect, useMemo, useState } from 'react';
import { api } from './api.js';
import { Avatar, PhotoPicker, getPhoto, savePhoto } from './avatar.jsx';

/* ---------- helpers ---------- */
export const fmt = (iso) =>
  iso ? new Date(iso).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
const hm = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const num = (v, d = 1) => (v === null || v === undefined ? '-' : Number(v).toFixed(d));
export const initials = (n) => String(n).split(/[\s._-]+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export function ago(iso) {
  if (!iso) return '-';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmt(iso);
}

// OFFLINE / ALERT / ONLINE come from the API; an INACTIVE device is shown as deactivated.
const displayState = (d) => (d.status === 'INACTIVE' ? 'disabled' : d.state.toLowerCase());
export function Due({ a }) {
  if (!a.due_at || a.status === 'RESOLVED') return null;
  const m = Math.round((new Date(a.due_at) - Date.now()) / 60000);
  const t = (x) => (x >= 120 ? `${Math.round(x / 60)} h` : `${x} min`);
  return <span className={`due ${m < 0 ? 'late' : ''}`}>{m < 0 ? `Overdue by ${t(-m)}` : `${t(m)} left to fix`}</span>;
}
const STATE_LABEL = { online: 'Online', alert: 'Alert', offline: 'Offline', disabled: 'Deactivated' };
const TYPE_LABEL = {
  THRESHOLD: 'Value out of range', LOW_BATTERY: 'Low battery', DEVICE_OFFLINE: 'Sensor not responding',
  STATISTICAL: 'Unusual reading', VARIATION: 'Sudden change',
};
const isHigh = (a) => a.severity === 'HIGH' || a.severity === 'CRITICAL';
const isActive = (a) => ['OPEN', 'IN_PROGRESS', 'UNRESOLVED'].includes(a.status);
const sameDay = (iso) => new Date(iso).toDateString() === new Date().toDateString();
const groupOf = (d) => String(d.location || 'Other').split(/\s+[-–]\s+/)[0].trim() || 'Other';

const NAV_PATHS = {
  buildings: 'M4 21V4h10v17M14 9h6v12M2 21h20M8 8h2M8 12h2M8 16h2',
  overview: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  devices: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4',
  alerts: 'M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8M10.3 21a2 2 0 003.4 0',
  simulation: 'M4 19V5M4 19h16M7 15l4-5 3 3 5-7',
  technicians: 'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M16 4a4 4 0 010 7M18 14a6 6 0 014 6',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  history: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18',
  profile: 'M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0',
};
function NavIcon({ name }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={NAV_PATHS[name]} /></svg>
  );
}

/* ---------- Sidebar ---------- */
export function Sidebar({ user, view, setView, openAlerts, onLogout, items: custom }) {
  const items = custom || [
    ['buildings', 'Buildings'],
    ['overview', 'Dashboard'],
    ['devices', 'Devices'],
    ['alerts', 'Alerts', openAlerts],
    ['simulation', 'Simulation'],
    ['technicians', 'Technicians'],
    ...(user.role === 'ADMIN' ? [['settings', 'Settings']] : []),
  ];
  return (
    <aside className="sidebar">
      <div className="logo">SensorWatch</div>
      <nav>
        {items.map(([id, label, count]) => (
          <button key={id} aria-current={view === id ? 'page' : undefined} className={view === id ? 'nav on' : 'nav'} onClick={() => setView(id)}>
            <span className="nav-glyph"><NavIcon name={id} /></span>
            <span>{label}</span>
            {count > 0 && <em>{count}</em>}
          </button>
        ))}
      </nav>
      <div className="usercard">
        <Avatar id={user.email || user.user_id} name={user.name || user.user_id} role={user.role} />
        <div className="uinfo">
          <strong>{user.name || user.user_id}</strong>
          <span className="role admin">{user.role === 'ADMIN' ? 'Administrator' : 'Technician'}</span>
        </div>
        <button className="logout" onClick={onLogout}>Sign out</button>
      </div>
    </aside>
  );
}

/* ---------- Small building blocks ---------- */
export function Kpi({ value, label, caption, tone = 'blue', edge }) {
  return (
    <div className={`card kpi ${tone} ${edge ? 'edge' : ''}`}>
      <strong>{value}</strong>
      <span className="muted">{label}</span>
      {caption && <span className="cap">{caption}</span>}
    </div>
  );
}

export function lastDays(alerts) {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (6 - i));
    const list = alerts.filter((a) => new Date(a.created_at).toDateString() === d.toDateString());
    const tone = !list.length ? 'none' : list.some(isHigh) ? 'red' : list.some((a) => a.severity === 'MEDIUM') ? 'orange' : 'blue';
    return { label: names[d.getDay()], count: list.length, tone };
  });
}

export function Bars({ data }) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <div className="bars">
      {data.map((d, i) => {
        const p = d.count ? Math.max(0.06, d.count / max) : 0.03;
        return (
          <div className="bar-col" key={i} title={`${d.count} alert${d.count === 1 ? '' : 's'}`}>
            <div className="bar-wrap"><i className="sp" style={{ flexGrow: 1 - p }} /><i className={`bar ${d.tone}`} style={{ flexGrow: p }} /></div>
            <span className="bar-lbl">{d.label}</span>
            <span className="bar-n">{d.count}</span>
          </div>
        );
      })}
    </div>
  );
}

function Donut({ parts, pct }) {
  const R = 54, C = 2 * Math.PI * R;
  const total = parts.reduce((s, p) => s + p.n, 0);
  let off = 0;
  return (
    <svg viewBox="0 0 140 140" className="donut" role="img" aria-label={`${pct}% of devices online`}>
      <circle cx="70" cy="70" r={R} fill="none" stroke="#EEF2F8" strokeWidth="16" />
      {total > 0 && parts.filter((p) => p.n > 0).map((p) => {
        const len = (p.n / total) * C;
        const el = (
          <circle key={p.k} cx="70" cy="70" r={R} fill="none" stroke={p.color} strokeWidth="16"
            strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" />
        );
        off += len;
        return el;
      })}
      <text x="70" y="69" textAnchor="middle" fontSize="22" fontWeight="700" fill="#101828">{pct}%</text>
      <text x="70" y="86" textAnchor="middle" fontSize="10" fill="#6B7A90">online</text>
    </svg>
  );
}

function Hrow({ label, value, pct, tone }) {
  return (
    <div className="hrow">
      <div className="row"><span className="muted small">{label}</span><strong>{value}</strong></div>
      <div className={`prog ${tone}`}><i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></div>
    </div>
  );
}

/* ---------- Today's report (GET /stats daily_report) ---------- */
function Report({ r }) {
  if (!r) return <p className="muted small">The daily report is generated once a day. Figures will appear after the first one.</p>;
  const rep = r.devices_total ? Math.round((r.devices_reporting / r.devices_total) * 100) : 0;
  const bat = Math.round(r.battery?.avg ?? 0);
  return (
    <div className="health">
      <Hrow label="Sensors reporting" value={`${r.devices_reporting} / ${r.devices_total}`} pct={rep} tone="green" />
      <Hrow label="Battery (average / lowest)" value={`${num(r.battery?.avg, 0)} / ${num(r.battery?.min, 0)} %`} pct={bat} tone={bat < 20 ? 'red' : bat < 50 ? 'orange' : 'green'} />
      <Hrow label="Humidity (average / lowest / highest)" value={`${num(r.humidity?.avg)} / ${num(r.humidity?.min)} / ${num(r.humidity?.max)} %`} pct={Math.round(r.humidity?.avg ?? 0)} tone="blue" />
      <div className="hline"><span className="muted small">Temperature (average / lowest / highest)</span><strong>{num(r.temperature?.avg)} / {num(r.temperature?.min)} / {num(r.temperature?.max)} °C</strong></div>
      <div className="hline"><span className="muted small">Measurements</span><strong>{r.measurements}</strong></div>
      <div className="hline"><span className="muted small">Anomalies</span><strong>{r.anomalies}</strong></div>
    </div>
  );
}

/* ---------- Devices table (used on the dashboard and on the Devices page) ---------- */
export function DeviceTable({ devices, selectedId, onSelect, onToggle, compact }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Device</th>
            {compact && <th>Type</th>}
            <th>Location</th>
            <th>Status</th>
            {!compact && <><th>Temperature</th><th>Humidity</th></>}
            <th>Battery</th>
            <th>Last seen</th>
            {!compact && <th />}
          </tr>
        </thead>
        <tbody>
          {devices.map((d) => {
            const st = displayState(d);
            const v = d.last_values;
            const inactive = d.status === 'INACTIVE';
            return (
              <tr key={d.device_id} className={`click ${selectedId === d.device_id ? 'sel' : ''}`} tabIndex={0} onClick={() => onSelect(d.device_id)}
                onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onSelect(d.device_id); }}>
                <td><strong>{d.device_id}</strong>{d.open_alerts > 0 && <span className="alerttext small"> {d.open_alerts} alert{d.open_alerts > 1 ? 's' : ''}</span>}</td>
                {compact && <td className="muted">{d.type || '-'}</td>}
                <td className="muted">{d.location || '-'}</td>
                <td><span className={`st ${st}`}><i />{STATE_LABEL[st]}</span></td>
                {!compact && <><td>{v ? `${num(v.temperature)} °C` : '-'}</td><td>{v ? `${num(v.humidity, 0)} %` : '-'}</td></>}
                <td className={v && v.battery < 15 ? 'low-text' : ''}>{v ? `${num(v.battery, 0)} %` : '-'}</td>
                <td className="muted">{d.last_seen ? ago(d.last_seen) : '-'}</td>
                {!compact && (
                  <td className="right">
                    <button className="mini" onClick={(e) => { e.stopPropagation(); onToggle(d); }}>{inactive ? 'Reactivate' : 'Deactivate'}</button>
                  </td>
                )}
              </tr>
            );
          })}
          {devices.length === 0 && <tr><td colSpan="8" className="muted">No devices match.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/* ---------- Dashboard ---------- */
export function Dashboard({ stats, devices, alerts, selectedId, onSelect, onToggle, go, detail }) {
  const cnt = { online: 0, alert: 0, offline: 0, disabled: 0 };
  devices.forEach((d) => { cnt[displayState(d)] += 1; });
  const total = devices.length;
  const pct = total ? Math.round((cnt.online / total) * 100) : 0;
  const active = alerts.filter(isActive);
  const high = active.filter(isHigh).length;
  const fixedToday = alerts.filter((a) => a.status === 'RESOLVED' && sameDay(a.updated_at || a.created_at)).length;
  const recent = [...alerts].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 4);
  const rank = { alert: 0, offline: 1, online: 2, disabled: 3 };
  const table = [...devices].sort((a, b) => rank[displayState(a)] - rank[displayState(b)]).slice(0, 6);
  const parts = [
    { k: 'online', n: cnt.online, color: '#52C41A' }, { k: 'alert', n: cnt.alert, color: '#FF4D4F' },
    { k: 'offline', n: cnt.offline, color: '#98A6BA' }, { k: 'disabled', n: cnt.disabled, color: '#D5DDEA' },
  ];

  return (
    <>
      <div className="kpis">
        <Kpi value={total} label="Total devices" caption={`${stats ? stats.active_devices : total - cnt.disabled} active`} tone="blue" />
        <Kpi value={`${pct}%`} label="Online rate" caption={`${cnt.online} of ${total} online`} tone="green" />
        <Kpi value={active.length} label="Active alerts" caption={`${high} high, ${active.length - high} other`} tone={active.length ? 'red' : 'green'} />
        <Kpi value={fixedToday} label="Fixed today" caption="reported by technicians" tone="green" />
      </div>

      <div className="dash2">
        <section className="card">
          <div className="panel-title"><h2>Alerts, last 7 days</h2></div>
          <Bars data={lastDays(alerts)} />
          <div className="legend tiny">
            <span><i className="dot red" />High</span><span><i className="dot orange" />Medium</span><span><i className="dot blue" />Low</span>
          </div>
        </section>

        <section className="card">
          <div className="panel-title"><h2>Device status</h2></div>
          <Donut parts={parts} pct={pct} />
          <div className="legend-list">
            {parts.map((p) => (
              <div key={p.k} className="row"><span><i className="dot" style={{ background: p.color }} />{STATE_LABEL[p.k]}</span><strong>{p.n}</strong></div>
            ))}
          </div>
        </section>

        <section className="card">
          <div className="panel-title"><h2>Recent alerts</h2><button className="link" onClick={() => go('alerts')}>View all</button></div>
          {recent.length === 0 && <p className="muted small">No alerts yet.</p>}
          {recent.map((a) => (
            <button key={a.alert_id} className={`malert sev-${String(a.severity).toLowerCase()}`} onClick={() => go('alerts')}>
              <span className={`badge sev-${String(a.severity).toLowerCase()}`}>{a.severity}</span>
              <span className="grow"><strong>{TYPE_LABEL[a.type] || a.type}</strong><span className="muted small">{a.device_id}</span></span>
              <span className="muted small">{ago(a.created_at)}</span>
            </button>
          ))}
        </section>
      </div>

      {detail}

      <div className="dash3">
        <section className="card flush">
          <div className="panel-title pad"><h2>Active devices</h2><button className="link" onClick={() => go('devices')}>View all</button></div>
          <DeviceTable devices={table} selectedId={selectedId} onSelect={onSelect} onToggle={onToggle} compact />
        </section>
        <section className="card">
          <div className="panel-title"><h2>Today’s report</h2><span className="muted small">{stats?.daily_report ? stats.daily_report.day : ''}</span></div>
          <Report r={stats?.daily_report} />
        </section>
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

/* ---------- Devices page: building groups + table ---------- */
const FILTERS = [['ALL', 'All'], ['ONLINE', 'Online'], ['ALERT', 'Alert'], ['OFFLINE', 'Offline']];

export function Fleet({ devices, selectedId, onSelect, onToggle, onChanged, detail }) {
  const [filter, setFilter] = useState('ALL');
  const [group, setGroup] = useState(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);

  const groups = useMemo(() => {
    const m = new Map();
    devices.forEach((d) => { const g = groupOf(d); m.set(g, [...(m.get(g) || []), d]); });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [devices]);

  const shown = devices.filter((d) =>
    (!group || groupOf(d) === group) &&
    (filter === 'ALL' || d.state === filter) &&
    (`${d.device_id} ${d.location || ''}`).toLowerCase().includes(q.toLowerCase()));

  return (
    <section className="stack">
      <div className="section-head">
        <div>
          <h2>Device groups</h2>
          <span className="muted small">Devices are grouped by building. Choose a group to see only its devices.</span>
        </div>
        <button className="chip add" onClick={() => setAdding(!adding)}>Add device</button>
      </div>

      {adding && <AddDevice onCancel={() => setAdding(false)} onCreated={() => { setAdding(false); onChanged(); }} />}

      <div className="groups">
        {groups.map(([name, list], i) => {
          const on = list.filter((d) => d.status !== 'INACTIVE' && d.state === 'ONLINE').length;
          const p = Math.round((on / list.length) * 100);
          const types = [...new Set(list.map((d) => d.type).filter(Boolean))].slice(0, 2);
          return (
            <div key={name} className={`card gcard t${i % 6} ${group === name ? 'on' : ''}`}>
              <div className="gcard-head">{name}</div>
              <div className="gcard-body">
                <span className="muted small">{list.length} device{list.length === 1 ? '' : 's'} in this building</span>
                <div className="tags">{types.map((t) => <span key={t} className="tag">{t}</span>)}</div>
                <div className="row"><strong>{on}/{list.length}</strong><span className="muted small">online ({p}%)</span></div>
                <div className="prog gp"><i style={{ width: `${p}%` }} /></div>
                <button className="gbtn" onClick={() => setGroup(group === name ? null : name)}>
                  {group === name ? 'Show all' : 'Manage'}
                </button>
              </div>
            </div>
          );
        })}
        {groups.length === 0 && <p className="muted">No devices yet. Use Add device to register the first one.</p>}
      </div>

      {detail}

      <div className="card flush">
        <div className="section-head pad">
          <h2>{group ? `Devices in ${group}` : 'All devices'} <span className="muted small">({shown.length})</span></h2>
          <div className="filters">
            <input className="search" placeholder="Search device or location" value={q} onChange={(e) => setQ(e.target.value)} />
            {FILTERS.map(([k, label]) => (
              <button key={k} className={filter === k ? 'chip on' : 'chip'} onClick={() => setFilter(k)}>{label}</button>
            ))}
          </div>
        </div>
        <DeviceTable devices={shown} selectedId={selectedId} onSelect={onSelect} onToggle={onToggle} />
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
          <stop offset="0" stopColor={color} stopOpacity=".3" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`${P},${H - P} ${line} ${W - P},${H - P}`} fill={`url(#${id})`} />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" />
      <text x="4" y={P + 4} fill="#6B7A90" fontSize="10">{max.toFixed(1)}{unit}</text>
      <text x="4" y={H - P} fill="#6B7A90" fontSize="10">{min.toFixed(1)}{unit}</text>
      <text x={P} y={H - 8} fill="#6B7A90" fontSize="10">{hm(data[0].timestamp)}</text>
      <text x={W - P - 28} y={H - 8} fill="#6B7A90" fontSize="10">{hm(data[data.length - 1].timestamp)}</text>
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

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <section className="card detail" role="dialog" aria-label={`Details of ${device.device_id}`}>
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
                <strong>{num(stats.temperature?.avg)} / {num(stats.temperature?.min)} / {num(stats.temperature?.max)} °C</strong></div>
              <div><span className="muted small">Humidity avg / min / max</span>
                <strong>{num(stats.humidity?.avg)} / {num(stats.humidity?.min)} / {num(stats.humidity?.max)} %</strong></div>
              <div><span className="muted small">Battery min</span><strong>{num(stats.battery?.min, 0)} %</strong></div>
              <div><span className="muted small">Anomalies</span><strong>{stats.anomalies}</strong></div>
            </div>
          )}
          <div className="charts">
            <div><h3>Temperature</h3><Chart data={data} field="temperature" color="#FA8C16" unit="°C" /></div>
            <div><h3>Humidity</h3><Chart data={data} field="humidity" color="#1677FF" unit="%" /></div>
            <div><h3>Battery</h3><Chart data={data} field="battery" color="#52C41A" unit="%" /></div>
          </div>
        </>
      )}
    </section>
  );
}

/* ---------- Alerts page ---------- */
const STATUS_BADGE = {
  IN_PROGRESS: ['progress', 'In progress'],
  RESOLVED: ['fixed', 'Fixed'],
  UNRESOLVED: ['failed', 'Could not fix'],
  ACKNOWLEDGED: ['disabled', 'Acknowledged'],
};

export function Alerts({ open, acknowledged, inProgress = [], resolved = [], technicians, onAck, onAssign, limit }) {
  const [tab, setTab] = useState('OPEN');
  const [busy, setBusy] = useState(null);
  const [q, setQ] = useState('');
  const sources = { OPEN: open, IN_PROGRESS: inProgress, RESOLVED: resolved, ACKNOWLEDGED: acknowledged };
  const source = sources[tab];
  const needle = q.trim().toLowerCase();
  const found = source.filter((a) => `${a.device_id} ${a.location || ''} ${a.reason}`.toLowerCase().includes(needle));
  const list = limit ? found.slice(0, limit) : found;
  const techName = (id) => technicians.find((t) => t.user_id === id)?.name || id;
  const tabLabel = { OPEN: 'open', IN_PROGRESS: 'in progress', RESOLVED: 'fixed', ACKNOWLEDGED: 'acknowledged' }[tab];

  const all = [...open, ...inProgress, ...resolved, ...acknowledged];
  const active = [...open, ...inProgress];
  const nHigh = active.filter(isHigh).length;
  const nMed = active.filter((a) => a.severity === 'MEDIUM').length;
  const nLow = active.length - nHigh - nMed;
  const fixed24 = resolved.filter((a) => Date.now() - new Date(a.updated_at || a.created_at).getTime() < 86400000).length;
  const times = resolved.map((a) => (new Date(a.updated_at) - new Date(a.created_at)) / 60000).filter((m) => m >= 0);
  const mttr = times.length ? times.reduce((s, m) => s + m, 0) / times.length : null;
  const pct = (n) => (active.length ? Math.round((n / active.length) * 100) : 0);

  async function run(id, fn) {
    setBusy(id);
    try { await fn(); } finally { setBusy(null); }
  }

  const rows = (
    <>
      {list.length === 0 && <div className="muted pad">{needle ? 'No alerts match your search.' : `No ${tabLabel} alerts.`}</div>}
      {list.map((a) => {
        const canAct = a.status === 'OPEN' || a.status === 'UNRESOLVED';
        const badge = STATUS_BADGE[a.status];
        const fresh = Date.now() - new Date(a.updated_at || a.created_at).getTime() < 20000;
        return (
          <div className={`alert-row sev-${String(a.severity).toLowerCase()}${fresh ? ' fresh' : ''}`} key={a.alert_id}>
            <span className={`badge sev-${String(a.severity).toLowerCase()}`}>{a.severity}</span>
            <div className="grow">
              <strong>{a.device_id}</strong> <span className="muted small">- {TYPE_LABEL[a.type] || a.type}{a.metric ? ` (${a.metric})` : ''}</span>
              <div className="small">{a.reason}</div>
              <div className="muted small">
                {fmt(a.created_at)}
                {a.assigned_to && <> - assigned to {techName(a.assigned_to)}</>}
                <Due a={a} />
                {a.acknowledged_by && <> - acknowledged by {a.acknowledged_by}</>}
              </div>
              {a.outcome_note && (
                <div className={`note ${a.status === 'UNRESOLVED' ? 'bad' : ''}`}>
                  {techName(a.outcome_by)}: {a.outcome_note}
                </div>
              )}
            </div>
            <span className="muted small when">{ago(a.created_at)}</span>
            {canAct ? (
              <div className="alert-actions">
                {a.status === 'UNRESOLVED' && <span className={`badge ${badge[0]}`}>{badge[1]}</span>}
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
                  Dismiss
                </button>
              </div>
            ) : (
              <span className={`badge ${badge ? badge[0] : 'disabled'}`}>{badge ? badge[1] : a.status}</span>
            )}
          </div>
        );
      })}
    </>
  );

  if (limit) return <section className="card flush">{rows}</section>;

  const dist = [['High', nHigh, 'red'], ['Medium', nMed, 'orange'], ['Low', nLow, 'blue']];
  return (
    <section className="stack">
      <div className="kpis">
        <Kpi value={nHigh} label="High" tone="red" edge />
        <Kpi value={nMed} label="Medium" tone="orange" edge />
        <Kpi value={nLow} label="Low" tone="blue" edge />
        <Kpi value={fixed24} label="Fixed (24h)" tone="green" edge />
      </div>

      <div className="alerts-layout">
        <div className="card flush">
          <div className="section-head pad">
            <h2>Alerts <span className="muted small">{active.length} active</span></h2>
            <div className="filters">
              <input className="search" type="search" aria-label="Search alerts" placeholder="Search device or problem" value={q} onChange={(e) => setQ(e.target.value)} />
              <button className={tab === 'OPEN' ? 'chip on' : 'chip'} onClick={() => setTab('OPEN')}>Open ({open.length})</button>
              <button className={tab === 'IN_PROGRESS' ? 'chip on' : 'chip'} onClick={() => setTab('IN_PROGRESS')}>In progress ({inProgress.length})</button>
              <button className={tab === 'RESOLVED' ? 'chip on' : 'chip'} onClick={() => setTab('RESOLVED')}>Fixed ({resolved.length})</button>
              <button className={tab === 'ACKNOWLEDGED' ? 'chip on' : 'chip'} onClick={() => setTab('ACKNOWLEDGED')}>Acknowledged ({acknowledged.length})</button>
            </div>
          </div>
          {rows}
        </div>

        <div className="side-col">
          <section className="card">
            <div className="panel-title"><h2>Alert volume (7 days)</h2></div>
            <Bars data={lastDays(all)} />
          </section>
          <section className="card">
            <div className="panel-title"><h2>Alert distribution</h2></div>
            <div className="dist">
              {dist.map(([name, n, tone]) => (
                <div key={name}>
                  <div className="row"><span><i className={`dot ${tone}`} />{name}</span><strong>{pct(n)}%</strong></div>
                  <div className={`prog ${tone}`}><i style={{ width: `${pct(n)}%` }} /></div>
                  <span className="muted small">{n} active</span>
                </div>
              ))}
            </div>
          </section>
          <section className="card">
            <h3>Mean time to resolve</h3>
            <div className="big-num">{mttr === null ? '-' : mttr >= 120 ? `${(mttr / 60).toFixed(1)} h` : `${mttr.toFixed(1)} min`}</div>
            <span className="muted small">{times.length ? `Average over ${times.length} fixed alert${times.length === 1 ? '' : 's'}` : 'Shown once a technician marks an alert as fixed'}</span>
          </section>
        </div>
      </div>
    </section>
  );
}

/* ---------- Technicians (GET /technicians) ---------- */
export function Technicians({ technicians, alerts = [] }) {
  const count = (id, fn) => alerts.filter((a) => a.assigned_to === id && fn(a)).length;
  const handling = alerts.filter((a) => a.assigned_to && ['OPEN', 'IN_PROGRESS'].includes(a.status)).length;
  const fixed = alerts.filter((a) => a.status === 'RESOLVED').length;
  const stuck = alerts.filter((a) => a.status === 'UNRESOLVED').length;
  return (
    <section className="stack">
      <div className="kpis">
        <Kpi value={technicians.length} label="Technicians" tone="blue" edge />
        <Kpi value={handling} label="Alerts being handled" tone="orange" edge />
        <Kpi value={fixed} label="Fixed" tone="green" edge />
        <Kpi value={stuck} label="Could not fix" tone="red" edge />
      </div>
      <div className="card flush">
        <div className="section-head pad">
          <h2>Technicians</h2>
          <span className="muted small">{technicians.length} registered</span>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>User</th><th>User id</th><th>E-mail</th><th>Active alerts</th><th>Fixed</th></tr></thead>
            <tbody>
              {technicians.map((t) => (
                <tr key={t.user_id}>
                  <td><div className="who"><Avatar id={t.email || t.user_id} name={t.name || t.user_id} size="sm" />{t.name || '-'}</div></td>
                  <td className="muted">{t.user_id}</td>
                  <td className="muted">{t.email || '-'}</td>
                  <td>{count(t.user_id, (a) => ['OPEN', 'IN_PROGRESS'].includes(a.status))}</td>
                  <td>{count(t.user_id, (a) => a.status === 'RESOLVED')}</td>
                </tr>
              ))}
              {technicians.length === 0 && <tr><td colSpan="5" className="muted">No technicians yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card">
        <h3>Adding a technician</h3>
        <p className="muted small">
          Ask the technician to open the sign-in page, choose "Create an account" and select Technician.
          They appear in this list right away and can be assigned alerts.
        </p>
      </div>
    </section>
  );
}

/* ---------- Administrator settings ---------- */
export function Settings({ user, theme, setTheme }) {
  const [section, setSection] = useState('appearance');
  const [, setVersion] = useState(0); // redraws the picker after a photo change
  const sections = [
    ['appearance', 'Appearance', 'Personalize your workspace'],
    ['account', 'Account', 'Administrator identity'],
    ['platform', 'Platform', 'SensorWatch environment'],
  ];
  const email = user.email || 'Not provided by the account';
  return (
    <div className="settings-page">
      <div className="settings-intro">
        <div>
          <span className="eyebrow">CONTROL CENTER</span>
          <h2>Workspace settings</h2>
          <p className="muted">Manage the look and feel of your monitoring workspace.</p>
        </div>
        <span className="settings-secure"><span>●</span> Administrator access</span>
      </div>
      <div className="settings-layout">
        <aside className="settings-nav card">
          <span className="settings-nav-title">PREFERENCES</span>
          {sections.map(([id, label, hint]) => (
            <button key={id} className={section === id ? 'settings-nav-item active' : 'settings-nav-item'} onClick={() => setSection(id)}>
              <span className="settings-nav-icon">{id === 'appearance' ? '◐' : id === 'account' ? '♙' : '⌘'}</span>
              <span><strong>{label}</strong><small>{hint}</small></span>
              <b>›</b>
            </button>
          ))}
        </aside>
        <section className="settings-content card">
          {section === 'appearance' && <>
            <div className="settings-section-heading"><div><span className="eyebrow">PERSONALIZATION</span><h2>Appearance</h2><p className="muted">Choose the visual environment that works best for you.</p></div><span className="settings-icon-large">◐</span></div>
            <div className="theme-options">
              <button className={`theme-choice light-preview ${theme === 'light' ? 'selected' : ''}`} onClick={() => theme !== 'light' && setTheme('light')}>
                <span className="preview-window"><i/><i/><i/><b/><em/></span>
                <span className="theme-choice-copy"><strong>Light mode</strong><small>Bright, clear and focused</small></span>
                <span className="theme-radio">{theme === 'light' ? '✓' : ''}</span>
              </button>
              <button className={`theme-choice dark-preview ${theme === 'dark' ? 'selected' : ''}`} onClick={() => theme !== 'dark' && setTheme('dark')}>
                <span className="preview-window"><i/><i/><i/><b/><em/></span>
                <span className="theme-choice-copy"><strong>Dark mode</strong><small>Comfortable for low-light rooms</small></span>
                <span className="theme-radio">{theme === 'dark' ? '✓' : ''}</span>
              </button>
            </div>
            <div className="settings-note"><span>✦</span><div><strong>Your preference is saved automatically</strong><p className="muted small">The selected theme stays active when you refresh or reopen SensorWatch on this browser.</p></div></div>
          </>}
          {section === 'account' && <>
            <div className="settings-section-heading"><div><span className="eyebrow">IDENTITY</span><h2>Administrator account</h2><p className="muted">Account details for the current session.</p></div><span className="settings-icon-large">♙</span></div>
            <div className="account-profile"><Avatar id={user.email || user.user_id} name={user.name || user.user_id} role={user.role} size="lg" /><div><strong>{user.name || user.user_id}</strong><span className="muted small">Administrator</span></div><span className="badge fixed">Active session</span></div>
            <PhotoPicker value={getPhoto(user.email || user.user_id)} onChange={(v) => { savePhoto(user.email || user.user_id, v); setVersion((n) => n + 1); }} name={user.name || user.user_id} role={user.role} />
            <div className="settings-fields"><div><label>User ID</label><strong>{user.user_id}</strong></div><div><label>Email address</label><strong>{email}</strong></div><div><label>Role</label><strong>ADMIN</strong></div></div>
            
          </>}
          {section === 'platform' && <>
            <div className="settings-section-heading"><div><span className="eyebrow">SYSTEM</span><h2>Platform overview</h2><p className="muted">A quick view of the active SensorWatch workspace.</p></div><span className="settings-icon-large">⌘</span></div>
            <div className="platform-list"><div><span>Application</span><strong>SensorWatch</strong></div><div><span>Workspace</span><strong>IoT monitoring</strong></div><div><span>Access level</span><strong>Administrator</strong></div><div><span>Theme</span><strong>{theme === 'dark' ? 'Dark' : 'Light'}</strong></div><div><span>Environment</span><strong>Connected workspace</strong></div></div>
            <div className="settings-note"><span>✓</span><div></div></div>
          </>}
        </section>
      </div>
    </div>
  );
}
