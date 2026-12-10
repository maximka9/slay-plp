'use client';
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from 'react';
import { Film, Play, X } from 'lucide-react';

export type Clip = { id: string; title: string; description?: string | null; media?: { kind: 'embed' | 'video' | 'link' | 'upload'; url: string; preview?: string | null } | null };

export function ClipPlayer({ clip }: { clip: Clip }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const position = useRef(0);
  const retried = useRef(false);
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState('');
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const media = clip.media;
  useEffect(() => {
    if (media?.kind !== 'upload') return;
    const controller = new AbortController();
    fetch(media.url, { cache: 'no-store', signal: controller.signal }).then(async r => {
      if (r.ok) setPreview((await r.json() as {url:string}).url);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [media]);
  if (!media) return null;

  async function loadVideo() {
    setError('');
    try {
      const response = await fetch(media!.url, { cache: 'no-store' });
      if (!response.ok) throw new Error();
      setUrl((await response.json() as {url:string}).url);
    } catch { setError('Не удалось получить ссылку на видео. Откройте клип ещё раз.'); }
  }

  return <article className="clip-card surface">
    <div className="clip-preview">
      {media.preview ? <img src={media.preview} alt="" loading="lazy" /> : preview ? <video src={preview + '#t=0.1'} preload="metadata" playsInline muted aria-hidden="true" /> : <Film aria-hidden="true" />}
    </div>
    <strong>{clip.title}</strong>
    {media.kind === 'link' ? <a className="clip-link" href={media.url} target="_blank" rel="noopener noreferrer">Открыть ссылку ↗</a> :
      <button className="clip-link" type="button" onClick={() => {
        retried.current = false; position.current = 0;
        setUrl(''); setOpen(true); dialog.current?.showModal();
        if (media.kind === 'upload') void loadVideo();
      }} aria-label={`Открыть клип: ${clip.title}`}><Play size={14} /> Воспроизвести</button>}
    <dialog ref={dialog} className="clip-dialog surface" aria-label={clip.title} onClose={() => setOpen(false)} onClick={event => {
      if (event.target === event.currentTarget) dialog.current?.close();
    }}>
      {open && <div>
        <div className="clip-dialog-heading"><strong>{clip.title}</strong><button className="btn btn-quiet" onClick={() => dialog.current?.close()} aria-label="Закрыть клип"><X size={20} /></button></div>
        {media.kind === 'embed' ? <iframe title={clip.title} src={media.url} allow="fullscreen; encrypted-media" /> : (url || media.kind === 'video') ? <video
          ref={video} controls playsInline preload="metadata" src={url || media.url}
          onLoadedMetadata={() => { if (position.current && video.current) video.current.currentTime = position.current; }}
          onError={() => {
            if (media.kind !== 'upload' || retried.current) { setError('Видео не удалось воспроизвести.'); return; }
            retried.current = true; position.current = video.current?.currentTime ?? 0; void loadVideo();
          }} /> : !error && <p role="status">Загружаем видео…</p>}
        {error && <p className="error" role="alert">{error}</p>}
        {clip.description && <p className="muted">{clip.description}</p>}
      </div>}
    </dialog>
  </article>;
}
