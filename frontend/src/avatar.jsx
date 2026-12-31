import { useEffect, useState } from 'react';

/*
  Profile photos are kept in this browser only: the API has no route for them yet.
  Images are cropped and re-encoded on a canvas, which also removes camera metadata (GPS, etc.).
*/
const PREFIX = 'sw_photo_';
const EVENT = 'sw-photo';
const key = (id) => PREFIX + String(id || '').trim().toLowerCase();

export const getPhoto = (id) => {
  try {
    const v = localStorage.getItem(key(id));
    return v?.startsWith('data:image/jpeg;base64,') ? v : '';
  } catch { return ''; }
};

export function savePhoto(id, data) {
  try {
    if (data) localStorage.setItem(key(id), data);
    else localStorage.removeItem(key(id));
    window.dispatchEvent(new Event(EVENT));
  } catch { /* storage full or disabled: the initials stay */ }
}

export async function readPhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPG, PNG or WebP image.');
  if (file.size > 5 * 1024 * 1024) throw new Error('The image must be smaller than 5 MB.');
  let img;
  try { img = await createImageBitmap(file); } catch { throw new Error('This file is not a readable image.'); }
  const side = Math.min(img.width, img.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, 192, 192);
  ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 192, 192);
  img.close();
  return canvas.toDataURL('image/jpeg', 0.85);
}

const initialsOf = (n) => String(n || '').split(/[\s._@-]+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

// Photo if there is one, otherwise a coloured circle with initials.
export function Avatar({ id, name, size = '', role, src }) {
  const [, redraw] = useState(0);
  useEffect(() => {
    const on = () => redraw((n) => n + 1);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  const photo = src ?? getPhoto(id);
  const label = initialsOf(name || id);
  return (
    <span className={`avatar ${size} ${role === 'ADMIN' ? 'is-admin' : ''}`} aria-hidden="true">
      {photo ? <img src={photo} alt="" /> : label || (
        <svg viewBox="0 0 24 24" width="55%" height="55%" fill="currentColor"><circle cx="12" cy="8" r="4.5" /><path d="M3 22a9 8 0 0118 0z" /></svg>
      )}
    </span>
  );
}

export function PhotoPicker({ value, onChange, name, role, hint = 'Optional. Saved on this device only.' }) {
  const [error, setError] = useState('');
  async function pick(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try { onChange(await readPhoto(file)); setError(''); } catch (err) { setError(err.message); }
  }
  return (
    <div className="photo-picker">
      <Avatar src={value} name={name} role={role} size="xl" />
      <div>
        <div className="photo-actions">
          <label className="chip file">
            {value ? 'Change photo' : 'Add a photo'}
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={pick} />
          </label>
          {value && <button type="button" className="link" onClick={() => onChange('')}>Remove</button>}
        </div>
        <span className="muted small">{hint}</span>
        {error && <div className="error" role="alert">{error}</div>}
      </div>
    </div>
  );
}
