export function Live({ ok, updated }) {
  return (
    <span className={`live ${ok ? '' : 'down'}`} role="status">
      <i className="pulse" />
      {!ok ? 'Connection problem' : updated ? `Updated ${updated.toLocaleTimeString()}` : 'Connecting...'}
    </span>
  );
}
