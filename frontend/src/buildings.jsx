import { useState } from 'react';
import { api } from './api.js';
import { Alerts } from './components.jsx';
import { PhotoPicker } from './avatar.jsx';

const buildingOf = (id) => Number(/^TH-B(\d+)-/.exec(id)?.[1] || 0);
const METRICS = {
  state: ['Status'],
  temperature: ['Temperature', '°C', 15, 35, 12],
  humidity: ['Humidity', '%', 20, 80, 205],
  battery: ['Battery', '%', 0, 100, 130],
};
const value = (d, m) => d?.last_values?.[m];
const average = (list, m) => {
  const v = list.map((d) => value(d, m)).filter((x) => x !== undefined && x !== null).map(Number);
  return v.length ? (v.reduce((s, x) => s + x, 0) / v.length).toFixed(1) : '–';
};

function cellStyle(d, metric) {
  if (metric === 'state' || value(d, metric) === undefined) return undefined;
  const [, , low, high, hue] = METRICS[metric];
  const k = Math.min(1, Math.max(0, (value(d, metric) - low) / (high - low)));
  return { background: `hsl(${hue} 75% ${82 - k * 48}%)` };
}

export function Buildings({ devices, alerts, technicians, onSelect, onAck, onAssign }) {
  const [metric, setMetric] = useState('state');
  const [open, setOpen] = useState(1);
  const groups = Array.from({ length: 16 }, () => []);
  devices.forEach((d) => groups[buildingOf(d.device_id) - 1]?.push(d));
  const sensors = groups[open - 1];
  const mine = alerts.filter((a) => buildingOf(a.device_id) === open);
  const by = (s) => mine.filter((a) => a.status === s);

  return (
    <section className="stack">
      <div className="metric-switch" role="group" aria-label="Colour the sensors by">
        {Object.entries(METRICS).map(([id, [label]]) => (
          <button key={id} className="chip" aria-pressed={metric === id} onClick={() => setMetric(id)}>{label}</button>
        ))}
        <span className="muted small">{devices.filter((d) => buildingOf(d.device_id)).length} of 1600 sensors reporting</span>
      </div>
      <div className="buildings">
        {groups.map((list, i) => {
          const count = alerts.filter((a) => buildingOf(a.device_id) === i + 1 && !['RESOLVED', 'ACKNOWLEDGED'].includes(a.status)).length;
          const byId = new Map(list.map((d) => [d.device_id, d]));
          return (
            <button key={i} className="building" aria-pressed={open === i + 1} onClick={() => setOpen(i + 1)}>
              <span className="row"><strong>Building {i + 1}</strong>{count > 0 && <em>{count} alert{count > 1 ? 's' : ''}</em>}</span>
              <span className="windows">
                {Array.from({ length: 100 }, (_, n) => {
                  const d = byId.get(`TH-B${i + 1}-${String(n + 1).padStart(3, '0')}`);
                  return <i key={n} className={d ? `w-${d.state.toLowerCase()}` : ''} style={d && cellStyle(d, metric)} />;
                })}
              </span>
              <span className="readings">
                <span>{average(list, 'temperature')} °C</span>
                <span>{average(list, 'humidity')} % RH</span>
                <span>{average(list, 'battery')} % batt.</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="card flush">
        <div className="section-head pad"><h2>Building {open}: sensors</h2><span className="muted small">{sensors.length} of 100</span></div>
        <div className="table-wrap sensor-table">
          <table>
            <thead><tr><th>Sensor</th><th>Temperature</th><th>Humidity</th><th>Battery</th><th>Status</th></tr></thead>
            <tbody>
              {sensors.map((d) => (
                <tr key={d.device_id}>
                  <td><button className="link" onClick={() => onSelect(d.device_id)}>{d.device_id}</button></td>
                  <td>{value(d, 'temperature') ?? '–'} °C</td>
                  <td>{value(d, 'humidity') ?? '–'} %</td>
                  <td>{value(d, 'battery') ?? '–'} %</td>
                  <td><span className={`dot w-${d.state.toLowerCase()}`} />{d.state.toLowerCase()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!sensors.length && <p className="muted pad">No data for this building. Start the simulator to fill it.</p>}
        </div>
      </div>

      <h2>Building {open}: alerts</h2>
      <Alerts key={open} open={[...by('OPEN'), ...by('UNRESOLVED')]} inProgress={by('IN_PROGRESS')} resolved={by('RESOLVED')}
        acknowledged={by('ACKNOWLEDGED')} technicians={technicians} onAck={onAck} onAssign={onAssign} />
    </section>
  );
}

export function AssignDialog({ name, onSend, onClose }) {
  const [minutes, setMinutes] = useState(120);
  const [message, setMessage] = useState('');
  return (
    <div className="veil" onClick={onClose}>
      <div className="card assign" role="dialog" aria-modal="true" aria-label="Send alert" onClick={(e) => e.stopPropagation()}>
        <h2>Send this alert to {name}</h2>
        <label>Time to fix it
          <select value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {[[30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [1440, '1 day'], [4320, '3 days']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label>Instructions (optional)
          <textarea rows="3" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} />
        </label>
        <div className="row">
          <button className="chip" onClick={onClose}>Cancel</button>
          <button className="primary sm" onClick={() => { onSend(minutes, message); onClose(); }}>Send alert</button>
        </div>
      </div>
    </div>
  );
}

const EMPTY = { name: '', email: '', password: '', phone: '', speciality: '', photo: '' };
const FIELDS = [['name', 'Full name', 'text', true], ['email', 'Email', 'email', true], ['password', 'Temporary password', 'password', true],
  ['phone', 'Phone', 'tel'], ['speciality', 'Speciality', 'text']];

export function NewTechnician({ onCreated }) {
  const [f, setF] = useState(EMPTY);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (v) => setF((old) => ({ ...old, [k]: v }));
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const res = await api.createTechnician(f);
      setMsg({ ok: true, text: `Account created for ${f.name}.${res.email_subscription ? ' They must confirm the AWS e-mail to receive alerts by e-mail.' : ' E-mail alerts could not be set up.'}` });
      setF(EMPTY); onCreated();
    } catch (err) { setMsg({ text: err.message }); } finally { setBusy(false); }
  }
  return (
    <form className="card new-tech" onSubmit={submit}>
      <h2>Create a technician account</h2>
      <PhotoPicker value={f.photo} onChange={set('photo')} name={f.name} role="TECHNICIAN" hint="Optional. Visible to you and the technician." />
      <div className="fields">
        {FIELDS.map(([k, label, type, required]) => (
          <label key={k}>{label}
            <input type={type} required={required} minLength={k === 'password' ? 8 : undefined} autoComplete={k === 'password' ? 'new-password' : 'off'}
              value={f[k]} onChange={(e) => set(k)(e.target.value)} />
          </label>
        ))}
      </div>
      {msg && <div className={msg.ok ? 'notice' : 'error'} role="status">{msg.text}</div>}
      <button className="primary sm" disabled={busy}>{busy ? 'Creating...' : 'Create account'}</button>
    </form>
  );
}
