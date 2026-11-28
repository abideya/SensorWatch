import { useState } from 'react';
import { api, USE_MOCK } from './api.js';

export function LoginPage({ onAuth, notice }) {
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { token, user } = await api.login(userId.trim(), password);
      // The API only lets the ADMIN role query the platform (Lambda authorizer),
      // so other roles are refused here with a clear message instead of a wall of 403 errors.
      if (user.role !== 'ADMIN') {
        setError('This dashboard is reserved for administrators. Technician accounts receive alert assignments by e-mail.');
        return;
      }
      onAuth(token, user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth">
      <aside className="hero">
        <div className="logo hero-logo">SensorWatch</div>
        <h1>Know about it<br />before it breaks.</h1>
        <p>IoT monitoring, anomaly detection and fleet supervision, built on AWS serverless.</p>
        <ul>
          <li>Fleet status: online, offline, alert</li>
          <li>Alerts on threshold, variation, statistical and battery rules</li>
          <li>Temperature, humidity and battery history</li>
        </ul>
        <div className="orb o1" /><div className="orb o2" />
      </aside>

      <main className="auth-side">
        <form className="auth-card" onSubmit={submit}>
          <h2>Administrator sign in</h2>
          <p className="muted">Sign in with your administrator email (or user id) and password.</p>

          {USE_MOCK && (
            <div className="notice">
              Demo mode: no API URL configured. Sign in with <strong>admin@sensorwatch.com</strong> and password <strong>admin123</strong>.
            </div>
          )}
          {notice && <div className="notice">{notice}</div>}

          <label>Email or user id
            <input required autoFocus autoComplete="username" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="admin@sensorwatch.com" />
          </label>
          <label>Password
            <div className="pw">
              <input type={show ? 'text' : 'password'} required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
              <button type="button" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>
            </div>
          </label>

          {error && <div className="error">{error}</div>}
          <button className="primary" disabled={loading}>{loading ? 'Signing in...' : 'Sign in'}</button>
        </form>
      </main>
    </div>
  );
}
