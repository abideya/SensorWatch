import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

const Ctx = createContext({ push: () => {}, toast: () => {} });
export const useNotify = () => useContext(Ctx);

const ago = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString();
};

let audio;
function beep() {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = 880; g.gain.value = 0.08;
    o.connect(g); g.connect(audio.destination);
    o.start(); o.stop(audio.currentTime + 0.18);
  } catch { /* sound is optional */ }
}

/*
  push(n)  : saved in the bell, shown as a toast, desktop notification if the tab is hidden, optional sound.
  toast(n) : toast only (feedback for the user's own actions).
  n = { title, body, level: 'ok' | 'info' | 'warn' | 'critical', view?, tag? }
*/
export function NotifyProvider({ userKey, onOpen, children }) {
  const storeKey = `sw_notes_${userKey}`;
  const [items, setItems] = useState(() => {
    try { return JSON.parse(localStorage.getItem(storeKey)) || []; } catch { return []; }
  });
  const [toasts, setToasts] = useState([]);
  const [sound, setSound] = useState(() => localStorage.getItem('sw_sound') === '1');
  const [perm, setPerm] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  const seq = useRef(0);

  useEffect(() => {
    try { localStorage.setItem(storeKey, JSON.stringify(items.slice(0, 40))); } catch { /* storage full */ }
  }, [items, storeKey]);

  const unread = items.filter((i) => !i.read).length;
  useEffect(() => { document.title = unread ? `(${unread}) SensorWatch` : 'SensorWatch'; }, [unread]);

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const toast = useCallback((n) => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-3), { ...n, id }]);
    setTimeout(() => dismiss(id), n.level === 'critical' ? 12000 : 6000);
  }, [dismiss]);

  const push = useCallback((n) => {
    setItems((l) => [{ ...n, id: `${Date.now()}-${Math.random()}`, ts: new Date().toISOString(), read: false }, ...l]);
    toast(n);
    if (document.hidden && perm === 'granted') {
      try { const d = new Notification(n.title, { body: n.body, tag: n.tag }); d.onclick = () => window.focus(); } catch { /* ignore */ }
    }
    if (sound && n.level !== 'ok') beep();
  }, [toast, perm, sound]);

  const value = useMemo(() => ({
    push, toast, items, unread, sound, perm, onOpen,
    markAllRead: () => setItems((l) => l.map((i) => ({ ...i, read: true }))),
    markRead: (id) => setItems((l) => l.map((i) => (i.id === id ? { ...i, read: true } : i))),
    toggleSound: () => {
      const next = !sound;
      setSound(next); localStorage.setItem('sw_sound', next ? '1' : '0');
      if (next) beep();
    },
    enableDesktop: async () => { setPerm(await Notification.requestPermission()); },
  }), [push, toast, items, unread, sound, perm, onOpen]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.level || 'info'}`}>
            <div className="grow"><strong>{t.title}</strong>{t.body && <p>{t.body}</p>}</div>
            <button className="toast-x" onClick={() => dismiss(t.id)} aria-label="Close">x</button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

/* ---------- bell + history panel ---------- */
export function Bell() {
  const { items, unread, sound, perm, markAllRead, markRead, toggleSound, enableDesktop, onOpen } = useNotify();
  const [open, setOpen] = useState(false);
  return (
    <div className="bell-wrap">
      <button className="bell" onClick={() => setOpen(!open)} aria-label={`Notifications, ${unread} unread`} aria-expanded={open}>
        Notifications
        {unread > 0 && <em>{unread > 9 ? '9+' : unread}</em>}
      </button>
      {open && (
        <>
          <div className="backdrop" onClick={() => setOpen(false)} />
          <div className="bell-panel">
            <div className="row bell-head">
              <h3>Notifications</h3>
              <button className="link" onClick={markAllRead} disabled={!unread}>Mark all as read</button>
            </div>
            <div className="bell-list">
              {items.length === 0 && <p className="muted small bell-empty">Nothing yet. New alerts and updates will appear here.</p>}
              {items.map((n) => (
                <button key={n.id} className={`bell-item ${n.level} ${n.read ? '' : 'unread'}`}
                  onClick={() => { markRead(n.id); onOpen?.(n); setOpen(false); }}>
                  <span className="grow"><strong>{n.title}</strong>{n.body && <span className="small muted">{n.body}</span>}</span>
                  <span className="small muted">{ago(n.ts)}</span>
                </button>
              ))}
            </div>
            <div className="bell-foot">
              <button className="link" onClick={toggleSound}>Sound {sound ? 'on' : 'off'}</button>
              {perm === 'default' && <button className="link" onClick={enableDesktop}>Turn on desktop alerts</button>}
              {perm === 'granted' && <span className="small muted">Desktop alerts on</span>}
              {perm === 'denied' && <span className="small muted">Desktop alerts blocked in browser</span>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/*
  Compares each refresh with the previous one and raises a notification for what changed.
  Admin: new alerts, technician progress (started / fixed / could not fix), sensors that stopped responding.
  Technician: alerts newly assigned to them.
*/
export function useWatcher({ user, alerts, devices, ready, names }) {
  const { push } = useNotify();
  const pushRef = useRef(push);
  pushRef.current = push;
  const namesRef = useRef(names);
  namesRef.current = names;
  const prev = useRef(null);

  useEffect(() => {
    if (!ready) return;
    const am = Object.fromEntries(alerts.map((a) => [a.alert_id, a]));
    const dm = Object.fromEntries(devices.map((d) => [d.device_id, d]));
    if (prev.current) {
      const say = pushRef.current;
      const who = namesRef.current;
      const level = (a) => (['HIGH', 'CRITICAL'].includes(a.severity) ? 'critical' : 'warn');
      for (const a of alerts) {
        const o = prev.current.a[a.alert_id];
        if (user.role === 'ADMIN') {
          if (!o) say({ title: `New alert on ${a.device_id}`, body: a.reason, level: level(a), view: 'alerts', tag: a.alert_id });
          else if (o.status !== a.status) {
            const t = who(a.outcome_by);
            if (a.status === 'RESOLVED') say({ title: `${t} fixed ${a.device_id}`, body: a.outcome_note || a.reason, level: 'ok', view: 'alerts', tag: a.alert_id });
            if (a.status === 'UNRESOLVED') say({ title: `${t} could not fix ${a.device_id}`, body: a.outcome_note, level: 'critical', view: 'alerts', tag: a.alert_id });
            if (a.status === 'IN_PROGRESS') say({ title: `${t} started working on ${a.device_id}`, body: a.reason, level: 'info', view: 'alerts', tag: a.alert_id });
          }
        } else if (a.assigned_to === user.user_id && a.status === 'OPEN'
          && (!o || o.assigned_to !== a.assigned_to || o.status !== 'OPEN')) {
          say({ title: `New alert assigned to you: ${a.device_id}`, body: `${a.location || ''} ${a.reason}`.trim(), level: level(a), view: 'alerts', tag: a.alert_id });
        }
      }
      if (user.role === 'ADMIN') {
        for (const d of devices) {
          const o = prev.current.d[d.device_id];
          if (o && o.state !== 'OFFLINE' && d.state === 'OFFLINE' && d.status !== 'INACTIVE')
            say({ title: `${d.device_id} stopped responding`, body: d.location, level: 'warn', view: 'devices', tag: d.device_id });
        }
      }
    }
    prev.current = { a: am, d: dm };
  }, [alerts, devices, ready, user]);
}