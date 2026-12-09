'use client';
import { useState } from 'react';
import { Play, X } from 'lucide-react';

export type Clip = { id: string; title: string; description?: string | null; url?: string | null; embedUrl?: string | null };

export function ClipPlayer({ clip }: { clip: Clip }) {
  const [open, setOpen] = useState(false);
  const target = clip.embedUrl || clip.url;
  if (!target) return null;
  return <>
    <button className="clip-link" type="button" onClick={() => setOpen(true)} aria-label={`Открыть клип: ${clip.title}`}><Play size={13} aria-hidden="true" />{clip.title}</button>
    {open && <div role="dialog" aria-modal="true" aria-label={clip.title} onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }} style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'grid', placeItems: 'center', padding: 18, background: 'rgba(0,0,0,.82)' }}>
      <div className="surface" style={{ width: 'min(900px, 100%)', padding: 15 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginBottom: 10, alignItems: 'center' }}><strong style={{ color: 'var(--foam)', fontSize: 14 }}>{clip.title}</strong><button className="btn btn-quiet" type="button" onClick={() => setOpen(false)} aria-label="Закрыть клип"><X size={18} /></button></div>
        {clip.embedUrl ? <div style={{ aspectRatio: '16 / 9' }}><iframe title={clip.title} src={clip.embedUrl} style={{ width: '100%', height: '100%', border: 0, borderRadius: 4 }} allow="fullscreen; encrypted-media" /></div> : <video controls preload="metadata" src={clip.url ?? undefined} style={{ width: '100%', maxHeight: '70vh', display: 'block' }} />}
        {clip.description && <p className="muted" style={{ margin: '10px 0 0', fontSize: 12 }}>{clip.description}</p>}
      </div>
    </div>}
  </>;
}
