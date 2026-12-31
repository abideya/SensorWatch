import { useEffect, useState } from 'react';

const SCENARIOS = { heat: 'Heat wave', drain: 'Battery drain', outage: 'Power cut' };
const BUILDING = (d) => (d.location || 'Unassigned').split(' - ')[0];

// Projection rules (illustrative): alert above 45 °C or below 15 % battery.
function project(d, kind, hour, power, target) {
  const v = d.last_values || {};
  const seed = [...d.device_id].reduce((a, c) => a + c.charCodeAt(0), 0) % 10;
  const temp = (v.temperature ?? 22) + (kind === 'heat' ? hour * power * (0.035 + seed * 0.003) : 0);
  const battery = Math.max(0, (v.battery ?? 100) - (kind === 'drain' ? hour * power * (0.08 + seed * 0.012) : 0));
  const off = d.state === 'OFFLINE' || (kind === 'outage' && BUILDING(d) === target && hour >= 1 + (seed % 4));
  const state = d.status === 'INACTIVE' || off ? 'off' : temp > 45 || battery < 15 ? 'bad' : 'ok';
  return { temp, battery, state };
}

export default function SimLab({ devices, onSelect }) {
  const [kind, setKind] = useState('heat');
  const [hour, setHour] = useState(0);
  const [power, setPower] = useState(50);
  const [play, setPlay] = useState(false);
  const [pick, setPick] = useState('');

  useEffect(() => {
    if (!play) return;
    const t = setInterval(() => setHour((h) => (h >= 12 ? (setPlay(false), 12) : h + 1)), 600);
    return () => clearInterval(t);
  }, [play]);

  if (!devices.length) return <section className="lab"><p>Add a device to run a simulation.</p></section>;

  const buildings = [...new Set(devices.map(BUILDING))].sort();
  const target = buildings.includes(pick) ? pick : buildings[0];
  const rows = devices.map((d) => ({ d, ...project(d, kind, hour, power, target) }));
  const health = Math.round((rows.filter((r) => r.state === 'ok').length / rows.length) * 100);
  const first = devices.map((d) => {
    let h = 0;
    while (h <= 12 && project(d, kind, h, power, target).state === 'ok') h++;
    return { d, h };
  }).filter((x) => x.h <= 12).sort((a, b) => a.h - b.h).slice(0, 3);

  return (
    <section className="lab">
      <header>
        <div><h2>What happens if…</h2><p>Simulation from current readings. Nothing is sent to your devices.</p></div>
        <output className={health < 60 ? 'bad' : ''}>{health}%<small>healthy at +{hour} h</small></output>
      </header>

      <div className="controls">
        {Object.entries(SCENARIOS).map(([k, label]) => (
          <button key={k} className={k === kind ? 'on' : ''} onClick={() => { setKind(k); setHour(0); }}>{label}</button>
        ))}
        {kind === 'outage'
          ? <label>Building <select value={target} onChange={(e) => setPick(e.target.value)}>{buildings.map((b) => <option key={b}>{b}</option>)}</select></label>
          : <label>Intensity <input type="range" min="10" max="100" value={power} onChange={(e) => setPower(+e.target.value)} /></label>}
        <label className="time">Hours ahead <input type="range" min="0" max="12" value={hour} onChange={(e) => { setPlay(false); setHour(+e.target.value); }} /></label>
        <button onClick={() => { if (hour >= 12) setHour(0); setPlay(!play); }}>{play ? 'Pause' : 'Play'}</button>
      </div>

      <div className="floors">
        {buildings.map((b) => (
          <div key={b}>
            <h3>{b}</h3>
            {rows.filter((r) => BUILDING(r.d) === b).map((r) => (
              <button key={r.d.device_id} className={`tile ${r.state}`} onClick={() => onSelect(r.d.device_id)}>
                <b>{r.d.device_id}</b>
                <span>{r.state === 'off' ? 'Offline' : `${r.temp.toFixed(0)} °C, ${r.battery.toFixed(0)}%`}</span>
              </button>
            ))}
          </div>
        ))}
      </div>

      <p className="next">
        {first.length ? `Check first: ${first.map((x) => `${x.d.device_id} (${x.h ? `+${x.h} h` : 'now'})`).join(', ')}` : 'No device fails in the next 12 hours.'}
      </p>
    </section>
  );
}
