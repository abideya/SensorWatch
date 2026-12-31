
import { useState } from 'react';
import { api, USE_MOCK } from './api.js';
import { PhotoPicker, savePhoto, getPhoto } from './avatar.jsx';
import { Scene } from './scene.jsx';

const strength = (p) => {
  let s = 0;
  if (p.length >= 8) s++;
  if (p.length >= 12) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p) || /[^A-Za-z0-9]/.test(p)) s++;
  return s;
};

const LABELS = ['Too short', 'Weak', 'Okay', 'Good', 'Strong'];

export function LoginPage({ onAuth, notice }) {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('TECHNICIAN');
  const [confirm, setConfirm] = useState('');
  const [invite, setInvite] = useState('');
  const [show, setShow] = useState(false);
  const [photo, setPhoto] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const signup = mode === 'signup';
  const sc = strength(password);

  const switchMode = (m) => {
    setMode(m);
    setError('');
  };

  async function submit(e) {
    e.preventDefault();
    setError('');

    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail) {
      return setError('Please enter your email address.');
    }

    if (signup) {
      if (password.length < 8) {
        return setError('Choose a password with at least 8 characters.');
      }

      if (password !== confirm) {
        return setError('The two passwords are not the same.');
      }
    }

    setLoading(true);

    try {
      const { token, user } = signup
        ? await api.signup({
            user_id: normalizedEmail,
            password,
            role,
            name: name.trim(),
            email: normalizedEmail,
            ...(role === 'ADMIN'
              ? { invite_code: invite.trim() }
              : {}),
          })
        : await api.login(normalizedEmail, password);

      if (signup && photo) savePhoto(user.email || user.user_id, photo);
      onAuth(token, user);
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth">
      <aside className="hero">
        <div className="logo hero-logo">SensorWatch</div>

        <h1>Monitor every sensor from one place.</h1>
        <p>Live device status, clear alerts and a repair follow-up for your team.</p>
        <Scene
          name={signup ? name.trim() : ''}
          role={signup ? role : 'TECHNICIAN'}
          photo={signup ? photo : getPhoto(email)}
        />
      </aside>

      <main className="auth-side">
        <form className="auth-card" onSubmit={submit}>
          <h2>{signup ? 'Create your account' : 'Sign in'}</h2>

          <p className="muted">
            {signup
              ? 'Choose your role, then fill in your details.'
              : 'Sign in with your email and password. Administrators and technicians use the same page.'}
          </p>

          {USE_MOCK && !signup && (
            <div className="notice">
              Demo mode: no API URL configured. Administrator:{' '}
              <strong>admin@sensorwatch.com</strong> /{' '}
              <strong>admin123</strong>.
              Technician: <strong>tech1</strong> /{' '}
              <strong>tech12345</strong>.
            </div>
          )}

          {USE_MOCK && signup && (
            <div className="notice">
              Demo mode: the administrator invite code is{' '}
              <strong>SENSOR-ADMIN</strong>.
            </div>
          )}

          {notice && <div className="notice">{notice}</div>}

          {signup && (
            <fieldset className="roles">
              <legend>I am a</legend>

              <label className={`rolebox ${role === 'TECHNICIAN' ? 'on' : ''}`}>
                <input
                  type="radio"
                  name="role"
                  checked={role === 'TECHNICIAN'}
                  onChange={() => setRole('TECHNICIAN')}
                />
                <strong>Technician</strong>
                <span>See my assigned alerts and report if they are fixed.</span>
              </label>

              <label className={`rolebox ${role === 'ADMIN' ? 'on' : ''}`}>
                <input
                  type="radio"
                  name="role"
                  checked={role === 'ADMIN'}
                  onChange={() => setRole('ADMIN')}
                />
                <strong>Administrator</strong>
                <span>Manage devices, assign alerts, follow repairs.</span>
              </label>
            </fieldset>
          )}

          {signup && <PhotoPicker value={photo} onChange={setPhoto} name={name} role={role} />}

          {signup && (
            <label>
              Full name
              <input
                required
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Karim Ben Salah"
              />
            </label>
          )}

          <label>
            Email
            <input
              required
              autoFocus={!signup}
              maxLength={254}
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@sensorwatch.com"
            />

            {signup && role === 'TECHNICIAN' && (
              <span className="muted small">
                Alert e-mails are sent to this address.
              </span>
            )}
          </label>

          <label>
            Password
            <div className="pw">
              <input
                type={show ? 'text' : 'password'}
                required
                autoComplete={signup ? 'new-password' : 'current-password'}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={signup ? 'At least 8 characters' : 'Password'}
              />

              <button
                type="button"
                aria-label={show ? 'Hide password' : 'Show password'}
                onClick={() => setShow(!show)}
              >
                {show ? 'Hide' : 'Show'}
              </button>
            </div>

            {signup && password && (
              <span className={`meter s${sc}`}>
                <i /><i /><i /><i />
                <b>{LABELS[sc]}</b>
              </span>
            )}
          </label>

          {signup && (
            <label>
              Confirm password
              <input
                type={show ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
          )}

          {signup && role === 'ADMIN' && (
            <label>
              Administrator invite code
              <input
                required
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                placeholder="Ask the platform owner"
              />
              <span className="muted small">
                Only people with this code can create an administrator account.
              </span>
            </label>
          )}

          {error && <div className="error" role="alert">{error}</div>}

          <button className="primary" disabled={loading}>
            {loading
              ? 'Please wait...'
              : signup
                ? 'Create account'
                : 'Sign in'}
          </button>

          <p className="auth-switch muted">
            {signup ? 'Already have an account?' : 'New here?'}{' '}
            <button
              type="button"
              className="link"
              onClick={() => switchMode(signup ? 'signin' : 'signup')}
            >
              {signup ? 'Sign in' : 'Create an account'}
            </button>
          </p>
        </form>
      </main>
    </div>
  );
}
