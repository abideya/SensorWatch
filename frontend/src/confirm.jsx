import { useEffect, useRef } from 'react';

// Native <dialog>: traps focus and closes with Escape. Cancel is focused first.
export function ConfirmDialog({ title, text, label, run, cancel, onClose }) {
  const ref = useRef(null);
  useEffect(() => { if (!ref.current.open) ref.current.showModal(); }, []);
  const dismiss = () => { cancel?.(); onClose(); };
  return (
    <dialog ref={ref} className="confirm" aria-labelledby="confirm-title" onCancel={dismiss}>
      <h2 id="confirm-title">{title}</h2>
      <p className="muted">{text}</p>
      <div className="confirm-actions">
        <button className="chip" autoFocus onClick={dismiss}>Cancel</button>
        <button className="primary sm bad" onClick={() => { onClose(); run(); }}>{label}</button>
      </div>
    </dialog>
  );
}
