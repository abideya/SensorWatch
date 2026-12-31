import { useEffect, useState } from 'react';
import { Avatar } from './avatar.jsx';

// Decorative simulation shown beside the form. No real device or account is involved.
const STEPS = [
  { temp: 23, state: 'ok', title: 'All sensors normal', text: 'Readings arrive every few seconds.' },
  { temp: 79, state: 'bad', title: 'Alert: temperature too high', text: 'Server room, floor 2.' },
  { temp: 54, state: 'warn', title: 'Technician on site', text: 'The repair is in progress.' },
  { temp: 24, state: 'ok', title: 'Fixed', text: 'The administrator is informed.' },
];
const SENSORS = [[92, 118], [168, 118], [244, 118], [92, 178], [244, 178], [92, 238], [244, 238]];

export function Scene({ name, role, photo }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const t = setInterval(() => setI((n) => (n + 1) % STEPS.length), 2800);
    return () => clearInterval(t);
  }, []);
  const s = STEPS[i];
  return (
    <div className={`scene ${s.state}`}>
      <svg viewBox="0 0 420 300" aria-hidden="true">
        <defs>
          <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#1b4272" /><stop offset="1" stopColor="#0d2442" />
          </linearGradient>
        </defs>
        <ellipse cx="200" cy="282" rx="180" ry="12" fill="#000" opacity=".3" />
        <path d="M56 80 L168 34 L280 80 Z" fill="#245594" />
        <rect x="62" y="80" width="212" height="200" rx="6" fill="url(#wall)" stroke="#2f62a3" />
        {SENSORS.map(([x, y], n) => (
          <g key={n}>
            <rect x={x - 26} y={y - 20} width="52" height="40" rx="5" fill="#0a1d36" />
            <circle className={`wave ${n === 4 ? 'hot' : ''}`} cx={x} cy={y} r="6" style={{ animationDelay: `${n * 0.3}s` }} />
            <circle className={n === 4 ? 'node hot' : 'node'} cx={x} cy={y} r="5" />
          </g>
        ))}
        <rect x="150" y="160" width="36" height="120" rx="4" fill="#0a1d36" />
        <path className="link-line" d="M274 178 C310 178 306 92 338 88" />
        <g transform="translate(372 76)">
          <path d="M-30 14h56a16 16 0 000-32 24 24 0 00-44-8 20 20 0 00-12 40z" fill="#e8f1ff" />
          <text y="6" textAnchor="middle" fontSize="11" fontWeight="700" fill="#0b2545">CLOUD</text>
        </g>
        <g transform="translate(346 176)">
          <rect x="-34" y="-46" width="68" height="112" rx="12" fill="#0a1d36" stroke="#3b74bd" strokeWidth="2" />
          <text y="-6" textAnchor="middle" fontSize="22" fontWeight="800" className="reading">{s.temp}°</text>
          <text y="14" textAnchor="middle" fontSize="9" fill="#8fb4e3">SENSOR 05</text>
          <rect x="-22" y="30" width="44" height="14" rx="7" className="status-bar" />
        </g>
      </svg>

      <div className="scene-event">
        <i />
        <div><strong>{s.title}</strong><span>{s.text}</span></div>
      </div>

      <div className="scene-badge">
  <Avatar src={photo} name={name} role={role} />
  <div>
    <strong>
      {name || (role === 'ADMIN' ? 'Your profile' : 'Your profile')}
    </strong>
    <span>
      {role === 'ADMIN' ? 'Administrator' : 'Technician'}
    </span>
  </div>
</div></div>
  );
}
