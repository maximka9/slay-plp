"use client";
/* Signed private avatars should not pass through a shared optimization cache. */
/* eslint-disable @next/next/no-img-element */

import { AlertCircle, Check, Copy, LoaderCircle, X } from "lucide-react";
import { ReactNode, useEffect, useState } from "react";

export function Button({
  children,
  variant = "primary",
  loading,
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost"; loading?: boolean }) {
  return (
    <button className={`admin-button admin-button-${variant} ${className}`} disabled={loading || props.disabled} {...props}>
      {loading && <LoaderCircle size={15} className="admin-spin" />}
      {children}
    </button>
  );
}

export function Input({ label, hint, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }) {
  return (
    <label className="admin-field">
      {label && <span className="admin-label">{label}</span>}
      <input className="admin-input" {...props} />
      {hint && <small className="admin-hint">{hint}</small>}
    </label>
  );
}

export function Textarea({ label, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string }) {
  return (
    <label className="admin-field">
      {label && <span className="admin-label">{label}</span>}
      <textarea className="admin-input admin-textarea" {...props} />
    </label>
  );
}

export function Select({ label, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string; children: ReactNode }) {
  return (
    <label className="admin-field">
      {label && <span className="admin-label">{label}</span>}
      <select className="admin-input" {...props}>{children}</select>
    </label>
  );
}

export function Card({ children, className = "", ...props }: React.HTMLAttributes<HTMLElement>) {
  return <section className={`admin-card ${className}`} {...props}>{children}</section>;
}

export function SectionHeading({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="admin-section-heading">
      <div><h2>{title}</h2>{description && <p>{description}</p>}</div>
      {action}
    </div>
  );
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return <div className="admin-empty"><span>✦</span><strong>{title}</strong>{description && <p>{description}</p>}</div>;
}

export function ErrorBanner({ message, onDismiss }: { message: string; onDismiss?: () => void }) {
  return <div className="admin-error" role="alert"><AlertCircle size={17} /><span>{message}</span>{onDismiss && <button aria-label="Закрыть" onClick={onDismiss}><X size={15} /></button>}</div>;
}

export function Toast({ message, kind = "success", onDismiss }: { message: string; kind?: "success" | "error"; onDismiss: () => void }) {
  useEffect(() => { const timer = window.setTimeout(onDismiss, 4500); return () => window.clearTimeout(timer); }, [onDismiss]);
  return <div className={`admin-toast admin-toast-${kind}`} role="status">{kind === "success" ? <Check size={16} /> : <AlertCircle size={16} />}<span>{message}</span><button aria-label="Закрыть" onClick={onDismiss}><X size={15} /></button></div>;
}

export function CopyButton({ value, label = "Копировать" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 1600); } catch { /* clipboard can be unavailable in http */ }
  }
  return <Button type="button" variant="secondary" className="admin-copy" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Скопировано" : label}</Button>;
}

export function Avatar({ src, name, size = "md" }: { src?: string | null; name?: string; size?: "sm" | "md" | "lg" }) {
  const initials = (name || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return src ? <img className={`admin-avatar admin-avatar-${size}`} src={src} alt={name || "Аватар"} /> : <span className={`admin-avatar admin-avatar-${size} admin-avatar-fallback`}>{initials}</span>;
}
