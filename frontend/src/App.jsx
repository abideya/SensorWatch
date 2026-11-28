import { useCallback, useEffect, useState } from 'react';
import { api, session, setUnauthorizedHandler, USE_MOCK } from './api.js';
import { LoginPage } from './auth.jsx';
import { Sidebar, Stats, Fleet, Alerts, Detail, Technicians } from './components.jsx';

const TITLES = { overview: 'Overview', devices: 'Devices', alerts: 'Alerts', technicians: 'Technicians' };
const REFRESH_MS = 10000;

export default function App() {
  const [user, setUser] = useState(() => session.user());
  const [notice, setNotice] = useState('');
  const [view, setView] = useState('overview');
  const [stats, setStats] = useState(null);
  const [devices, setDevices] = useState([]);
  const [openAlerts, setOpenAlerts] = useState([]);
  const [ackAlerts, setAckAlerts] = useState([]);
  const [technicians, setTechnicians] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [updated, setUpdated] = useState(null);
  const [error, setError] = useState('');

  const logout = useCallback((message = '') => {
    session.clear();
    setUser(null);
    setSelectedId(null);
    setNotice(message);
  }, []);

  // Any 401 from the API (expired or invalid token) sends the user back to the login page.
  useEffect(() => {
    setUnauthorizedHandler(() => logout('Your session has expired. Please sign in again.'));
  }, [logout]);

  const refresh = useCallback(async () => {
    try {
      const [s, d, o, a] = await Promise.all([
        api.getStats(), api.listDevices(), api.listAlerts('OPEN'), api.listAlerts('ACKNOWLEDGED'),
      ]);
      setStats(s); setDevices(d); setOpenAlerts(o); setAckAlerts(a);
      setUpdated(new Date()); setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    refresh();
    api.listTechnicians().then(setTechnicians).catch(() => {});
    const t = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(t);
  }, [user, refresh]);

  function onAuth(token, u) {
    session.save(token, u);
    setNotice('');
    setView('overview');
    setUser(u);
  }

  if (!user) return <LoginPage onAuth={onAuth} notice={notice} />;

  const selected = devices.find((d) => d.device_id === selectedId);

  async function guard(fn) {
    try { await fn(); setError(''); } catch (e) { setError(e.message); }
    refresh();
  }
  const ack = (id) => guard(() => api.ackAlert(id));
  const assign = (id, techId) => guard(() => api.assignAlert(id, techId));
  const toggle = (d) => guard(() => api.setDeviceStatus(d.device_id, d.status === 'INACTIVE' ? 'ACTIVE' : 'INACTIVE'));

  const fleet = (
    <Fleet devices={devices} selectedId={selectedId} onSelect={setSelectedId} onToggle={toggle} onChanged={refresh} />
  );
  const detail = selected && <Detail key={selected.device_id} device={selected} onClose={() => setSelectedId(null)} />;
  const alertsView = (limit) => (
    <Alerts open={openAlerts} acknowledged={ackAlerts} technicians={technicians} onAck={ack} onAssign={assign} limit={limit} />
  );

  return (
    <div className="shell">
      <Sidebar user={user} view={view} setView={setView} openAlerts={openAlerts.length} onLogout={() => logout('You have been signed out.')} />
      <div className="content">
        <header>
          <div>
            <h1>{TITLES[view]}</h1>
            <span className="muted small">Signed in as {user.user_id}.</span>
          </div>
          <div className="header-right">
            <span className="live"><i className="pulse" /> Live - {updated ? updated.toLocaleTimeString() : '...'}</span>
            <button className="chip" onClick={refresh}>Refresh</button>
          </div>
        </header>

        {USE_MOCK && <div className="notice">Demo data: set API_URL in config.js to connect to the SensorWatch API.</div>}
        {error && <div className="error">{error}</div>}

        {view === 'overview' && (<><Stats stats={stats} />{fleet}{detail}{alertsView(3)}</>)}
        {view === 'devices' && (<>{fleet}{detail}</>)}
        {view === 'alerts' && alertsView()}
        {view === 'technicians' && <Technicians technicians={technicians} />}
      </div>
    </div>
  );
}
