const PATHS = {
  bell: 'M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8M10.3 21a2 2 0 003.4 0',
  check: 'M5 12l5 5 9-10',
  alert: 'M12 3l10 18H2L12 3zM12 10v5M12 18v.5',
  x: 'M6 6l12 12M18 6L6 18',
  sound: 'M4 9v6h4l5 4V5L8 9H4zM16 9a4 4 0 010 6',
  clock: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18',
  info: 'M12 11v6M12 7.5v.5M12 21a9 9 0 100-18 9 9 0 000 18',
};

export const Icon = ({ n, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[n]} /></svg>
);

/* ---------- formatting ---------- */
export const fmt = (iso) =>
  iso ? new Date(iso).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-';
export const hm = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
export const num = (v, d = 1) => (v === null || v === undefined ? '-' : Number(v).toFixed(d));
export const initials = (n) => String(n).split(/[\s._@-]+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

export function timeAgo(iso) {
  if (!iso) return '-';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmt(iso);
}

/* ---------- plain-language labels ---------- */
export const SEV = { HIGH: 'Urgent', CRITICAL: 'Urgent', MEDIUM: 'Important', LOW: 'Minor' };
export const TYPE_LABEL = {
  THRESHOLD: 'Value out of range', LOW_BATTERY: 'Low battery', DEVICE_OFFLINE: 'Sensor not responding',
  STATISTICAL: 'Unusual reading', VARIATION: 'Sudden change',
};
export const ACTIVE = ['OPEN', 'IN_PROGRESS', 'UNRESOLVED'];

// Where an alert is in its life: Detected, Assigned, In progress, Fixed.
export function stage(a) {
  if (a.status === 'ACKNOWLEDGED') return { dismissed: true };
  if (a.status === 'RESOLVED') return { index: 3 };
  if (a.status === 'UNRESOLVED') return { index: 2, failed: true };
  if (a.status === 'IN_PROGRESS') return { index: 2 };
  return { index: a.assigned_to ? 1 : 0 };
}

const STEPS = ['Detected', 'Assigned', 'In progress', 'Fixed'];

function Stepper({ st }) {
  return (
    <ol className="steps" aria-label="Alert progress">
      {STEPS.map((s, i) => {
        const done = i < st.index || (st.index === 3 && i === 3);
        const failed = st.failed && i === st.index;
        const cur = i === st.index && !done && !failed;
        return (
          <li key={s} className={`${done ? 'done' : ''} ${cur ? 'cur' : ''} ${failed ? 'failed' : ''}`}>
            <i />{failed ? 'Couldn’t fix' : s}
          </li>
        );
      })}
    </ol>
  );
}

/* ---------- alert card, shared by admin and technician ---------- */
export function AlertCard({ a, techName, actions }) {
  const sev = String(a.severity).toLowerCase();
  const st = stage(a);
  const fresh = Date.now() - new Date(a.updated_at || a.created_at).getTime() < 20000;
  return (
    <article className={`acard sev-${sev} ${fresh ? 'fresh' : ''}`}>
      <div className="acard-main">
        <div className="acard-top">
          <span className={`pill sev-${sev}`}>{SEV[a.severity] || a.severity}</span>
          <strong>{a.device_id}</strong>
          {a.location && <span className="muted">{a.location}</span>}
          <span className="muted when"><Icon n="clock" size={14} /> {timeAgo(a.created_at)}</span>
        </div>
        <h4>{TYPE_LABEL[a.type] || a.type}</h4>
        <p>{a.reason}</p>
        {st.dismissed
          ? <p className="muted small">Dismissed by {techName(a.acknowledged_by)}</p>
          : <Stepper st={st} />}
        {a.assigned_to && <p className="small muted">Assigned to {techName(a.assigned_to)}</p>}
        {a.outcome_note && (
          <p className={`note ${a.status === 'UNRESOLVED' ? 'bad' : ''}`}>
            “{a.outcome_note}” <span>{techName(a.outcome_by)}</span>
          </p>
        )}
      </div>
      {actions && <div className="acard-actions">{actions}</div>}
    </article>
  );
}

export function Live({ ok, updated, error }) {
  return (
    <span className={`live ${ok ? '' : 'down'}`} role="status">
      <i />
      {ok ? (updated ? `Live, updated ${updated.toLocaleTimeString()}` : 'Connecting...') : `Connection lost: ${error || 'retrying'}`}
    </span>
  );
}