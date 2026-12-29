import { useCallback, useEffect, useState } from 'react';
import { api, session, setUnauthorizedHandler, USE_MOCK } from './api.js';
import { LoginPage } from './auth.jsx';
import { Sidebar, Dashboard, Fleet, Alerts, Detail, Technicians } from './components.jsx';
import { TechnicianView } from './technician.jsx';
import { Bell, NotifyProvider, useNotify, useWatcher } from './notifications.jsx';

const TITLES = { overview: 'Dashboard', devices: 'Devices', alerts: 'Alerts', technicians: 'Technicians' };
const REFRESH_MS = 5000; // refresh every 5 seconds so changes feel real-time

export default function App() {
  const [user, setUser] = useState(() => session.user());
  const [notice, setNotice] = useState('');

  const logout = useCallback((message = '') => {
    session.clear();
    setUser(null);
    setNotice(message);
  }, []);

  // Any 401 from the API (expired or invalid token) sends the user back to the login page.
  useEffect(() => {
    setUnauthorizedHandler(() => logout('Your session has expired. Please sign in again.'));
  }, [logout]);

  function onAuth(token, u) {
    session.save(token, u);
    setNotice('');
    setUser(u);
  }

  if (!user) return <LoginPage onAuth={onAuth} notice={notice} />;
  return <Shell key={user.user_id} user={user} onLogout={() => logout('You have been signed out.')} />;
}

// Holds the current page so a click on a notification can open the right one.
function Shell({ user, onLogout }) {
  const [view, setView] = useState('overview');
  return (
    <NotifyProvider userKey={user.user_id} onOpen={(n) => n.view && setView(n.view)}>
      <Workspace user={user} view={view} setView={setView} onLogout={onLogout} />
    </NotifyProvider>
  );
}

function Workspace({ user, view, setView, onLogout }) {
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
        onLogout={onLogout} updated={updated} error={error} onRefresh={refresh} />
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
  const assign = (id, techId) => guard(() => api.assignAlert(id, techId), `Assigned to ${techName(techId)}`);
  const toggle = (d) => guard(() => api.setDeviceStatus(d.device_id, d.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE'));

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
            <span className="live"><i className="pulse" /> Live - {updated ? updated.toLocaleTimeString() : '...'}</span>
            <button className="chip" onClick={refresh}>Refresh</button>
            <Bell />
          </div>
        </header>

        <div className="content">
          {USE_MOCK && <div className="notice"></div>}
          {error && <div className="error">{error}</div>}

          {view === 'overview' && (
            <Dashboard stats={stats} devices={devices} alerts={alerts} selectedId={selectedId}
              onSelect={setSelectedId} onToggle={toggle} go={setView} detail={detail} />
          )}
          {view === 'devices' && (
            <Fleet devices={devices} selectedId={selectedId} onSelect={setSelectedId} onToggle={toggle}
              onChanged={refresh} detail={detail} />
          )}
          {view === 'alerts' && (
            <Alerts open={openAlerts} acknowledged={ackAlerts} inProgress={progressAlerts} resolved={resolvedAlerts}
              technicians={technicians} onAck={ack} onAssign={assign} />
          )}
          {view === 'technicians' && <Technicians technicians={technicians} alerts={alerts} />}
        </div>
      </div>
    </div>
  );
}