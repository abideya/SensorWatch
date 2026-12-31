import { useState } from 'react';
import { Live } from './live.jsx';
import { Avatar, PhotoPicker, getPhoto, savePhoto } from './avatar.jsx';
import { Bell, useNotify } from './notifications.jsx';
import { Sidebar, Kpi, Bars, lastDays, ago, fmt, Due } from './components.jsx';

const RANK = { HIGH: 0, CRITICAL: 0, MEDIUM: 1, LOW: 2 };
const bySeverity = (x, y) => (RANK[x.severity] ?? 3) - (RANK[y.severity] ?? 3) || new Date(y.created_at) - new Date(x.created_at);
const isHigh = (a) => a.severity === 'HIGH' || a.severity === 'CRITICAL';
const sev = (a) => String(a.severity).toLowerCase();
const mins = (a) => (new Date(a.updated_at) - new Date(a.created_at)) / 60000;
const TITLES = { overview: 'Dashboard', alerts: 'My alerts', history: 'History', profile: 'Profile' };
const TYPE_LABEL = {
  THRESHOLD: 'Value out of range', LOW_BATTERY: 'Low battery', DEVICE_OFFLINE: 'Sensor not responding',
  STATISTICAL: 'Unusual reading', VARIATION: 'Sudden change',
};
const niceMins = (m) => (m >= 120 ? `${(m / 60).toFixed(1)} h` : `${m.toFixed(0)} min`);

/* Buttons on each alert: start, then say if it was fixed or not. */
function TaskActions({ a, onOutcome }) {
  const [mode, setMode] = useState(null); // null | 'fixed' | 'failed'
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function send(outcome, text) {
    setBusy(true); setErr('');
    try { await onOutcome(a.alert_id, outcome, text); setMode(null); setNote(''); }
    catch (e) { setErr(e.message); } finally { setBusy(false); }
  }

  if (a.status === 'OPEN') {
    return <div className="task-actions"><button className="primary sm" disabled={busy} onClick={() => send('IN_PROGRESS')}>Start working</button>{err && <div className="error">{err}</div>}</div>;
  }
  if (a.status !== 'IN_PROGRESS') return null;
  if (!mode) {
    return (
      <div className="task-actions">
        <button className="primary sm ok" onClick={() => setMode('fixed')}>Mark as fixed</button>
        <button className="mini danger" onClick={() => setMode('failed')}>Could not fix</button>
      </div>
    );
  }
  const failed = mode === 'failed';
  return (
    <div className="task-confirm">
      <label>{failed ? 'What stopped you? The administrator will read this.' : 'What did you do? (optional)'}
        <textarea rows="3" value={note} onChange={(e) => setNote(e.target.value)} autoFocus
          placeholder={failed ? 'For example: spare part needed, no access to the room' : 'For example: replaced the battery'} />
      </label>
      {err && <div className="error">{err}</div>}
      <div className="task-actions">
        <button className={`primary sm ${failed ? 'bad' : 'ok'}`} disabled={busy || (failed && note.trim().length < 3)}
          onClick={() => send(failed ? 'UNRESOLVED' : 'RESOLVED', note)}>
          {busy ? 'Sending...' : failed ? 'Report as not fixed' : 'Confirm it is fixed'}
        </button>
        <button className="mini" onClick={() => { setMode(null); setErr(''); }}>Back</button>
      </div>
    </div>
  );
}

function TaskCard({ a, onOutcome }) {
  const fresh = Date.now() - new Date(a.updated_at || a.created_at).getTime() < 20000;
  return (
    <article className={`task sev-${sev(a)}${fresh ? ' fresh' : ''}`}>
      <div className="row">
        <div><span className={`badge sev-${sev(a)}`}>{a.severity}</span> <strong>{a.device_id}</strong> <span className="muted small">{TYPE_LABEL[a.type] || a.type}</span></div>
        <span className="muted small">{ago(a.created_at)}</span>
      </div>
      {a.location && <span className="muted small">{a.location}</span>}
      <div>{a.reason}</div>
      {a.admin_message && <div className="note">Administrator: {a.admin_message}</div>}
      <Due a={a} />
      {a.outcome_note && <div className="note">Your note: {a.outcome_note}</div>}
      <TaskActions a={a} onOutcome={onOutcome} />
    </article>
  );
}

/* ---------- Dashboard ---------- */
function Overview({ alerts, onOutcome, go }) {
  const todo = alerts.filter((a) => a.status === 'OPEN');
  const doing = alerts.filter((a) => a.status === 'IN_PROGRESS');
  const fixed = alerts.filter((a) => a.status === 'RESOLVED');
  const failed = alerts.filter((a) => a.status === 'UNRESOLVED');
  const active = [...todo, ...doing];
  const finished = fixed.length + failed.length;
  const rate = finished ? Math.round((fixed.length / finished) * 100) : null;
  const times = fixed.map(mins).filter((m) => m >= 0);
  const avg = times.length ? times.reduce((s, m) => s + m, 0) / times.length : null;
  const attention = [...todo.sort(bySeverity), ...doing.sort(bySeverity)].slice(0, 3);
  const recent = [...alerts].sort((a, b) => new Date(b.updated_at || b.created_at) - new Date(a.updated_at || a.created_at)).slice(0, 6);
  const high = active.filter(isHigh).length;
  const med = active.filter((a) => a.severity === 'MEDIUM').length;
  const low = active.length - high - med;
  const pct = (n) => (active.length ? Math.round((n / active.length) * 100) : 0);
  const what = { OPEN: ['Assigned to you', 'warn'], IN_PROGRESS: ['You started', ''], RESOLVED: ['You fixed', 'ok'], UNRESOLVED: ['You could not fix', 'bad'] };

  return (
    <>
      <div className="kpis">
        <Kpi value={todo.length} label="To do" caption={todo.length ? 'waiting for you to start' : 'nothing waiting'} tone="red" edge />
        <Kpi value={doing.length} label="In progress" caption="you are working on" tone="orange" edge />
        <Kpi value={fixed.length} label="Fixed" caption="reported as fixed" tone="green" edge />
        <Kpi value={rate === null ? '-' : `${rate}%`} label="Fix rate" caption={finished ? `${fixed.length} of ${finished} finished` : 'after your first finished alert'} tone="blue" edge />
      </div>

      <div className="dash3">
        <section className="card">
          <div className="panel-title"><h2>Needs your attention</h2><button className="link" onClick={() => go('alerts')}>View all</button></div>
          <div className="tech-list">
            {attention.length === 0 && <p className="muted">You are all caught up. New alerts assigned to you appear here instantly.</p>}
            {attention.map((a) => <TaskCard key={a.alert_id} a={a} onOutcome={onOutcome} />)}
          </div>
        </section>

        <div className="side-col">
          <section className="card">
            <div className="panel-title"><h2>Priority of my alerts</h2></div>
            <div className="dist">
              {[['High', high, 'red'], ['Medium', med, 'orange'], ['Low', low, 'blue']].map(([name, n, tone]) => (
                <div key={name}>
                  <div className="row"><span><i className={`dot ${tone}`} />{name}</span><strong>{pct(n)}%</strong></div>
                  <div className={`prog ${tone}`}><i style={{ width: `${pct(n)}%` }} /></div>
                  <span className="muted small">{n} active</span>
                </div>
              ))}
            </div>
          </section>
          <section className="card">
            <h3>My results</h3>
            <div className="sumrow"><span>Fixed</span><strong className="ok-text">{fixed.length}</strong></div>
            <div className="sumrow"><span>Could not fix</span><strong className="bad-text">{failed.length}</strong></div>
            <div className="sumrow"><span>Average time to fix</span><strong>{avg === null ? '-' : niceMins(avg)}</strong></div>
          </section>
        </div>
      </div>

      <div className="dash3">
        <section className="card">
          <div className="panel-title"><h2>My alerts, last 7 days</h2></div>
          <Bars data={lastDays(alerts)} />
          <div className="legend tiny">
            <span><i className="dot red" />High</span><span><i className="dot orange" />Medium</span><span><i className="dot blue" />Low</span>
          </div>
        </section>
        <section className="card">
          <div className="panel-title"><h2>Recent activity</h2></div>
          {recent.length === 0 && <p className="muted small">Nothing yet.</p>}
          {recent.map((a) => (
            <div className="act" key={a.alert_id}>
              <i className={what[a.status]?.[1] || ''} />
              <div className="grow"><span>{what[a.status]?.[0] || a.status} <strong>{a.device_id}</strong></span><span className="muted small">{ago(a.updated_at || a.created_at)}</span></div>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}

/* ---------- My alerts ---------- */
function MyAlerts({ alerts, onOutcome }) {
  const [tab, setTab] = useState('todo');
  const [prio, setPrio] = useState('ALL');
  const [q, setQ] = useState('');
  const TABS = [['todo', 'To do', (a) => a.status === 'OPEN'], ['doing', 'In progress', (a) => a.status === 'IN_PROGRESS']];
  const cur = TABS.find((t) => t[0] === tab);
  const list = alerts.filter(cur[2])
    .filter((a) => prio === 'ALL' || (prio === 'HIGH' ? isHigh(a) : a.severity === prio))
    .filter((a) => `${a.device_id} ${a.location || ''} ${a.reason}`.toLowerCase().includes(q.toLowerCase()))
    .sort(bySeverity);
  const handle = async (id, o, note) => { await onOutcome(id, o, note); if (o === 'IN_PROGRESS') setTab('doing'); };

  return (
    <section className="stack">
      <div className="section-head" style={{ marginBottom: 0 }}>
        <div className="filters">
          {TABS.map(([k, label, fn]) => (
            <button key={k} className={tab === k ? 'chip on' : 'chip'} onClick={() => setTab(k)}>{label} ({alerts.filter(fn).length})</button>
          ))}
        </div>
        <div className="filters">
          <input className="search" placeholder="Search sensor or place" value={q} onChange={(e) => setQ(e.target.value)} />
          {[['ALL', 'All'], ['HIGH', 'High'], ['MEDIUM', 'Medium'], ['LOW', 'Low']].map(([k, label]) => (
            <button key={k} className={prio === k ? 'chip on' : 'chip'} onClick={() => setPrio(k)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="tech-list">
        {list.length === 0 && (
          <div className="card muted">
            {tab === 'todo' ? 'Nothing to do right now. New alerts assigned to you appear here instantly.' : 'Nothing in progress. Open an alert from To do and press Start working.'}
          </div>
        )}
        {list.map((a) => <TaskCard key={a.alert_id} a={a} onOutcome={handle} />)}
      </div>
    </section>
  );
}

/* ---------- History ---------- */
function History({ alerts }) {
  const [f, setF] = useState('ALL');
  const done = alerts.filter((a) => a.status === 'RESOLVED' || a.status === 'UNRESOLVED')
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at));
  const shown = done.filter((a) => f === 'ALL' || a.status === f);
  return (
    <div className="card flush">
      <div className="section-head pad">
        <h2>Finished alerts <span className="muted small">({shown.length})</span></h2>
        <div className="filters">
          {[['ALL', 'All'], ['RESOLVED', 'Fixed'], ['UNRESOLVED', 'Could not fix']].map(([k, label]) => (
            <button key={k} className={f === k ? 'chip on' : 'chip'} onClick={() => setF(k)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Sensor</th><th>Priority</th><th>Problem</th><th>Result</th><th>My note</th><th>Finished</th></tr></thead>
          <tbody>
            {shown.map((a) => (
              <tr key={a.alert_id}>
                <td><strong>{a.device_id}</strong><div className="muted small">{a.location || ''}</div></td>
                <td><span className={`badge sev-${sev(a)}`}>{a.severity}</span></td>
                <td>{a.reason}</td>
                <td><span className={`badge ${a.status === 'RESOLVED' ? 'fixed' : 'failed'}`}>{a.status === 'RESOLVED' ? 'Fixed' : 'Could not fix'}</span></td>
                <td className="muted">{a.outcome_note || '-'}</td>
                <td className="muted">{fmt(a.updated_at)}</td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan="6" className="muted">No finished alerts yet. They appear here after you mark them as fixed or not fixed.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ---------- Profile ---------- */
function Profile({ user, alerts }) {
  const { sound, perm, toggleSound, enableDesktop } = useNotify();
  const [, setVersion] = useState(0); // redraws the picker after a photo change
  return (
    <div className="two">
      <section className="card">
        <div className="profile-head">
          <Avatar id={user.email || user.user_id} name={user.name || user.user_id} size="lg" />
          <div><h2>{user.name || user.user_id}</h2><span className="muted small">{user.user_id}</span></div>
          <span className="badge progress">Technician</span>
        </div>
        <PhotoPicker value={getPhoto(user.email || user.user_id)} name={user.name || user.user_id}
          onChange={(v) => { savePhoto(user.email || user.user_id, v); setVersion((n) => n + 1); }} />
        <div className="sumrow"><span>Alerts assigned to me</span><strong>{alerts.length}</strong></div>
        <div className="sumrow"><span>Fixed</span><strong className="ok-text">{alerts.filter((a) => a.status === 'RESOLVED').length}</strong></div>
        <div className="sumrow"><span>Could not fix</span><strong className="bad-text">{alerts.filter((a) => a.status === 'UNRESOLVED').length}</strong></div>
      </section>

      <div className="side-col">
        <section className="card">
          <h3>Notifications</h3>
          <div className="setrow">
            <div><strong>Sound</strong><div className="muted small">A short beep when a new alert is assigned to you.</div></div>
            <button className={sound ? 'chip on' : 'chip'} onClick={toggleSound}>{sound ? 'On' : 'Off'}</button>
          </div>
          <div className="setrow">
            <div><strong>Desktop alerts</strong><div className="muted small">Pop-ups even when this tab is in the background. The tab must stay open.</div></div>
            {perm === 'granted' && <span className="badge fixed">On</span>}
            {perm === 'denied' && <span className="badge failed">Blocked in browser</span>}
            {perm === 'unsupported' && <span className="badge disabled">Not supported</span>}
            {perm === 'default' && <button className="chip add" onClick={enableDesktop}>Turn on</button>}
          </div>
        </section>
        <section className="card">
          <h3>How it works</h3>
          <ol className="howto">
            <li>Open an alert from <strong>My alerts</strong> and press <strong>Start working</strong>.</li>
            <li>When you finish, press <strong>Mark as fixed</strong>, or <strong>Could not fix</strong> and say why.</li>
            <li>The administrator sees your answer instantly and can send the alert to someone else.</li>
          </ol>
        </section>
      </div>
    </div>
  );
}

/* ---------- Technician shell: same sidebar and layout as the administrator ---------- */
export function TechnicianView({ user, alerts, view, setView, onOutcome, onLogout, updated, error, onRefresh, theme = 'light', toggleTheme }) {
  const page = TITLES[view] ? view : 'alerts';
  const items = [
    ['overview', 'Dashboard'],
    ['alerts', 'My alerts', alerts.filter((a) => a.status === 'OPEN').length],
    ['history', 'History'],
    ['profile', 'Profile'],
  ];
  return (
    <div className="shell">
      <Sidebar user={user} view={page} setView={setView} items={items} onLogout={onLogout} />
      <div className="main">
        <header className="topbar">
          <div>
            <h1>{TITLES[page]}</h1>
            <span className="muted small">You only see the alerts assigned to you.</span>
          </div>
          <div className="header-right">
            <Live ok={!error} updated={updated} />
            <button className="chip" onClick={onRefresh}>Refresh</button>
            <button className="theme-toggle" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`} title={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}><span>{theme === "dark" ? "☀" : "☾"}</span><span className="theme-toggle-label">{theme === "dark" ? "Light mode" : "Dark mode"}</span></button>
            <Bell />
          </div>
        </header>

        <div className="content">
          {error && <div className="error">{error}</div>}
          {page === 'overview' && <Overview alerts={alerts} onOutcome={onOutcome} go={setView} />}
          {page === 'alerts' && <MyAlerts alerts={alerts} onOutcome={onOutcome} />}
          {page === 'history' && <History alerts={alerts} />}
          {page === 'profile' && <Profile user={user} alerts={alerts} />}
        </div>
      </div>
    </div>
  );
}