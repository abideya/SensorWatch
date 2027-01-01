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


const BUILDING_COUNT = 3;
const SENSORS_PER_BUILDING = 8;

export function Buildings({
  devices,
  alerts,
  technicians,
  onSelect,
  onAck,
  onAssign
}) {
  const [metric, setMetric] = useState('state');
  const [open, setOpen] = useState(1);

  // Keep only the first 3 buildings and 8 sensors per building.
  const groups = Array.from(
    { length: BUILDING_COUNT },
    () => []
  );

  devices.forEach((d) => {
    const building = buildingOf(d.device_id);
    const sensorNumber = Number(d.device_id.split('-').pop());

    if (
      building >= 1 &&
      building <= BUILDING_COUNT &&
      sensorNumber >= 1 &&
      sensorNumber <= SENSORS_PER_BUILDING
    ) {
      groups[building - 1].push(d);
    }
  });

  const actualSensors = groups[open - 1] || [];

  // Always display 8 sensor positions per building.
  const byId = new Map(
    actualSensors.map((d) => [d.device_id, d])
  );

  const sensors = Array.from(
    { length: SENSORS_PER_BUILDING },
    (_, index) => {
      const id = `TH-B${open}-${String(index + 1).padStart(3, '0')}`;

      return byId.get(id) || {
        device_id: id,
        state: 'NO_DATA',
        last_values: {},
        missing: true
      };
    }
  );

  const mine = alerts.filter(
    (a) => buildingOf(a.device_id) === open
  );

  const by = (status) =>
    mine.filter((a) => a.status === status);

  const totalReporting = groups.reduce(
    (total, group) => total + group.length,
    0
  );

  return (
    <section className="stack">

      {/* Measurement filters */}
      <div className="metric-switch" role="group">
        {Object.entries(METRICS).map(([id, [label]]) => (
          <button
            key={id}
            className="chip"
            aria-pressed={metric === id}
            onClick={() => setMetric(id)}
          >
            {label}
          </button>
        ))}

        <span className="muted small">
          {totalReporting} of 24 sensors reporting
        </span>
      </div>

      {/* Three buildings */}
      <div className="buildings">
        {groups.map((list, i) => {
          const buildingNumber = i + 1;

          const count = alerts.filter(
            (a) =>
              buildingOf(a.device_id) === buildingNumber &&
              !['RESOLVED', 'ACKNOWLEDGED'].includes(a.status)
          ).length;

          const sensorMap = new Map(
            list.map((d) => [d.device_id, d])
          );

          const eightSensors = Array.from(
            { length: SENSORS_PER_BUILDING },
            (_, n) =>
              sensorMap.get(
                `TH-B${buildingNumber}-${String(n + 1).padStart(3, '0')}`
              )
          );

          return (
            <button
              key={buildingNumber}
              className="building"
              aria-pressed={open === buildingNumber}
              onClick={() => setOpen(buildingNumber)}
            >
              <span className="row">
                <strong>Building {buildingNumber}</strong>

                {count > 0 && (
                  <em>
                    {count} alert{count > 1 ? 's' : ''}
                  </em>
                )}
              </span>

              {/* 8 sensor indicators */}
              <span className="windows">
                {eightSensors.map((d, n) => (
                  <i
                    key={n}
                    title={
                      d
                        ? d.device_id + ' - ' + d.state
                        : `TH-B${buildingNumber}-${String(n + 1).padStart(3, '0')} - No data`
                    }
                    className={
                      d
                        ? `w-${String(d.state || 'unknown').toLowerCase()}`
                        : ''
                    }
                    style={d ? cellStyle(d, metric) : undefined}
                  />
                ))}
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

      {/* Selected building sensors */}
      <div className="card flush">
        <div className="section-head pad">
          <h2>Building {open}: Sensors</h2>
          <span className="muted small">
            {actualSensors.length} of 8 reporting
          </span>
        </div>

        <div className="table-wrap sensor-table">
          <table>
            <thead>
              <tr>
                <th>Sensor</th>
                <th>Temperature</th>
                <th>Humidity</th>
                <th>Battery</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {sensors.map((d, index) => {
                const testSensor = index === 0;
                const status = d.missing
                  ? 'NO DATA'
                  : String(d.state || 'UNKNOWN').toUpperCase();

                return (
                  <tr key={d.device_id}>
                    <td>
                      {d.missing ? (
                        d.device_id
                      ) : (
                        <button
                          className="link"
                          onClick={() => onSelect(d.device_id)}
                        >
                          {d.device_id}
                        </button>
                      )}

                      {testSensor && (
                        <span className="muted small">
                          {' '}• Test sensor
                        </span>
                      )}
                    </td>

                    <td>
                      {value(d, 'temperature') ?? '–'} °C
                    </td>

                    <td>
                      {value(d, 'humidity') ?? '–'} %
                    </td>

                    <td>
                      {value(d, 'battery') ?? '–'} %
                    </td>

                    <td>
                      <span
                        className={`dot w-${status.toLowerCase().replace(' ', '-')}`}
                      />
                      {status}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Building alerts */}
      <h2>Building {open}: Alerts</h2>

      <Alerts
        key={open}
        open={[
          ...by('OPEN'),
          ...by('UNRESOLVED')
        ]}
        inProgress={by('IN_PROGRESS')}
        resolved={by('RESOLVED')}
        acknowledged={by('ACKNOWLEDGED')}
        technicians={technicians}
        onAck={onAck}
        onAssign={onAssign}
      />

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