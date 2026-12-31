import { useCallback, useEffect, useState } from 'react';
import { api, session, setUnauthorizedHandler, USE_MOCK } from './api.js';
import { LoginPage } from './auth.jsx';
import { ConfirmDialog } from './confirm.jsx';
import SimLab from './SimLab.jsx';
import { Sidebar, Dashboard, Fleet, Alerts, Detail, Technicians, Settings } from './components.jsx';
import { TechnicianView } from './technician.jsx';
import { Buildings, AssignDialog, NewTechnician } from './buildings.jsx';
import { Live } from './live.jsx';
import { Bell, NotifyProvider, useNotify, useWatcher } from './notifications.jsx';

const TITLES = { buildings: 'Buildings', overview: 'Dashboard', devices: 'Devices', simulation: 'Simulation', alerts: 'Alerts', technicians: 'Technicians', settings: 'Settings' };
const REFRESH_MS = 5000; // refresh every 5 seconds so changes feel real-time
const IDLE_MS = 30 * 60 * 1000; // sign out after 30 minutes without activity

export default function App() {
  const [user, setUser] = useState(() => session.user());
  const [notice, setNotice] = useState('');
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('sw_theme') === 'dark' ? 'dark' : 'light'; }
    catch { return 'light'; }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('sw_theme', theme); } catch { /* storage may be disabled */ }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((current) => current === 'dark' ? 'light' : 'dark');
  }, []);

  const logout = useCallback((message = '') => {
    session.clear();
    setUser(null);
    setNotice(message);
  }, []);

  // Any 401 from the API (expired or invalid token) sends the user back to the login page.
  useEffect(() => {
    setUnauthorizedHandler(() => logout('Your session has expired. Please sign in again.'));
  }, [logout]);

  // Sign out when the user is inactive or the token expires, without waiting for an API call.
  useEffect(() => {
    if (!user) return undefined;
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll'];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true, capture: true }));
    const t = setInterval(() => {
      const exp = session.expiresAt();
      if (exp && exp <= Date.now()) logout('Your session has expired. Please sign in again.');
      else if (Date.now() - last >= IDLE_MS) logout('You were signed out after 30 minutes of inactivity.');
    }, 10000);
    return () => {
      clearInterval(t);
      events.forEach((e) => window.removeEventListener(e, touch, { capture: true }));
    };
  }, [user, logout]);

  function onAuth(token, u) {
    session.save(token, u);
    setNotice('');
    setUser(u);
  }

  if (!user) return <LoginPage onAuth={onAuth} notice={notice} />;
  return <Shell key={user.user_id} user={user} theme={theme} setTheme={setTheme} toggleTheme={toggleTheme} onLogout={() => logout('You have been signed out.')} />;
}

// Holds the current page so a click on a notification can open the right one.
function Shell({ user, theme, setTheme, toggleTheme, onLogout }) {
  const [view, setView] = useState(user.role === 'ADMIN' ? 'buildings' : 'overview');
  return (
    <NotifyProvider userKey={user.user_id} onOpen={(n) => n.view && setView(n.view)}>
      <Workspace user={user} view={view} setView={setView} theme={theme} setTheme={setTheme} toggleTheme={toggleTheme} onLogout={onLogout} />
    </NotifyProvider>
  );
}

function Workspace({ user, view, setView, theme, setTheme, toggleTheme, onLogout }) {
  const admin = user.role === 'ADMIN';
  const { toast } = useNotify();
  const [stats, setStats] = useState(null);
  const [devices, setDevices] = useState([]);
  const [alerts, setAlerts] = useState([]); // every alert the API returns for this user
  const [technicians, setTechnicians] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [updated, setUpdated] = useState(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const [assigning, setAssigning] = useState(null);
  const [pending, setPending] = useState(null); // action waiting for confirmation

  const refresh = useCallback(async () => {
    try {
      if (admin) {
        const [s, d, a, t] = await Promise.all([
          api.getStats(), api.listDevices(), api.listAlerts(), api.listTechnicians().catch(() => null),
        ]);
        setStats(s); setDevices(d); setAlerts(a);
        if (t) setTechnicians(t);
      } else {
        setAlerts(await api.listAlerts());
      }
      setUpdated(new Date()); setError(''); setReady(true);
    } catch (e) {
      setError(e.message);
    }
  }, [admin]);

  // Real-time feel: refresh every few seconds, and right away when the tab becomes visible again.
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, REFRESH_MS);
    const onVisible = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh]);

  const techName = useCallback((id) => {
    if (!id) return 'A technician';
    return technicians.find((t) => t.user_id === id)?.name || id;
  }, [technicians]);

  // Raises a notification whenever something changed since the last refresh.
  useWatcher({ user, alerts, devices, ready, names: techName });

  /* ----- technician: only their own alerts ----- */
  if (!admin) {
    const outcome = async (id, o, note) => {
      try {
        await api.setOutcome(id, o, note);
        toast({
          title: o === 'IN_PROGRESS' ? 'Marked as in progress' : o === 'RESOLVED' ? 'Marked as fixed' : 'Reported as not fixed',
          level: 'ok',
        });
      } finally {
        refresh();
      }
    };
    return (
      <TechnicianView user={user} alerts={alerts} view={view} setView={setView} onOutcome={outcome}
        onLogout={onLogout} updated={updated} error={error} onRefresh={refresh} theme={theme} toggleTheme={toggleTheme} />
    );
  }

  /* ----- administrator ----- */
  const openAlerts = alerts.filter((a) => a.status === 'OPEN' || a.status === 'UNRESOLVED');
  const ackAlerts = alerts.filter((a) => a.status === 'ACKNOWLEDGED');
  const progressAlerts = alerts.filter((a) => a.status === 'IN_PROGRESS');
  const resolvedAlerts = alerts.filter((a) => a.status === 'RESOLVED');
  const selected = devices.find((d) => d.device_id === selectedId);

  async function guard(fn, okTitle) {
    try { await fn(); setError(''); if (okTitle) toast({ title: okTitle, level: 'ok' }); } catch (e) { setError(e.message); }
    refresh();
  }
  const ack = (id) => guard(() => api.ackAlert(id), 'Alert acknowledged');
  const assign = (id, techId) => setAssigning({ id, techId });
  const send = (minutes, message) => guard(() => api.assignAlert(assigning.id, assigning.techId, minutes, message), `Sent to ${techName(assigning.techId)}`);
  const toggle = (d) => {
    if (d.status === 'INACTIVE') return guard(() => api.setDeviceStatus(d.device_id, 'ACTIVE'), `${d.device_id} reactivated`);
    return setPending({
      title: `Deactivate ${d.device_id}?`,
      text: 'The device will be shown as deactivated until you reactivate it.',
      label: 'Deactivate',
      run: () => guard(() => api.setDeviceStatus(d.device_id, 'INACTIVE'), `${d.device_id} deactivated`),
    });
  };
  const askAck = (id) => new Promise((done) => setPending({
    title: 'Dismiss this alert?',
    text: 'It will be marked as acknowledged and can no longer be assigned to a technician.',
    label: 'Dismiss alert',
    run: () => ack(id).then(done),
    cancel: done,
  }));

  const detail = selected && <Detail key={selected.device_id} device={selected} onClose={() => setSelectedId(null)} />;

  return (
    <div className="shell">
      <Sidebar user={user} view={view} setView={setView} openAlerts={openAlerts.length} onLogout={onLogout} />
      <div className="main">
        <header className="topbar">
          <div>
            <h1>{TITLES[view]}</h1>
            <span className="muted small">Signed in as {user.user_id}.</span>
          </div>
          <div className="header-right">
            <Live ok={!error} updated={updated} />
            <button className="chip" onClick={refresh}>Refresh</button>
            <button className="theme-toggle" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}><span>{theme === "dark" ? "☀" : "☾"}</span><span className="theme-toggle-label">{theme === "dark" ? "Light mode" : "Dark mode"}</span></button>
            <Bell />
          </div>
        </header>

        <div className="content">
          {USE_MOCK && <div className="notice">Demo mode: you are looking at sample data.</div>}
          {error && <div className="error" role="alert">{error}</div>}
          {!ready && !error && <div className="muted" role="status">Loading your data...</div>}

          {ready && view === 'buildings' && (
            <Buildings devices={devices} alerts={alerts} technicians={technicians} onSelect={setSelectedId} onAck={askAck} onAssign={assign} />
          )}
          {ready && view === 'simulation' && <><SimLab devices={devices} onSelect={setSelectedId} /></>}
          {ready && view === 'overview' && (
            <Dashboard stats={stats} devices={devices} alerts={alerts} selectedId={selectedId}
              onSelect={setSelectedId} onToggle={toggle} go={setView} />
          )}
          {ready && view === 'devices' && (
            <Fleet devices={devices} selectedId={selectedId} onSelect={setSelectedId} onToggle={toggle}
              onChanged={refresh} />
          )}
          {ready && view === 'alerts' && (
            <Alerts open={openAlerts} acknowledged={ackAlerts} inProgress={progressAlerts} resolved={resolvedAlerts}
              technicians={technicians} onAck={askAck} onAssign={assign} />
          )}
          {ready && view === 'technicians' && <NewTechnician onCreated={refresh} />}
          {ready && view === 'technicians' && <Technicians technicians={technicians} alerts={alerts} />}
          {view === 'settings' && admin && <Settings user={user} theme={theme} setTheme={setTheme} />}
        </div>
      </div>
      {detail}
      {assigning && <AssignDialog name={techName(assigning.techId)} onSend={send} onClose={() => setAssigning(null)} />}
      {pending && <ConfirmDialog {...pending} onClose={() => setPending(null)} />}
    </div>
  );
}