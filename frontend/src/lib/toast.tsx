'use client';
import { create } from 'zustand';
import { X } from 'lucide-react';

type ToastKind = 'success' | 'error' | 'info';
interface ToastAction { label: string; onClick: () => void }
interface ToastItem { id: number; kind: ToastKind; message: string; action?: ToastAction }

interface ToastState {
  toasts: ToastItem[];
  push: (kind: ToastKind, message: string, action?: ToastAction) => number;
  dismiss: (id: number) => void;
}

let nextId = 1;
export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  push: (kind, message, action) => {
    const id = nextId++;
    set(s => ({ toasts: [...s.toasts.slice(-2), { id, kind, message, action }] }));
    // Toasts with an action (Undo) stay a little longer so there is time to use it.
    setTimeout(() => get().dismiss(id), kind === 'error' ? 7000 : action ? 6000 : 3500);
    return id;
  },
  dismiss: id => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })),
}));

/** Fire-and-forget toasts from anywhere: toast.success('Saved', { label: 'Undo', onClick }). */
export const toast = {
  success: (m: string, action?: ToastAction) => useToastStore.getState().push('success', m, action),
  error: (m: string) => useToastStore.getState().push('error', m),
  info: (m: string, action?: ToastAction) => useToastStore.getState().push('info', m, action),
};

export function Toaster() {
  const { toasts, dismiss } = useToastStore();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'} className={`toast${t.kind === 'error' ? ' error' : ''}`}>
          <span>{t.message}</span>
          {t.action && <button className="act" onClick={() => { t.action!.onClick(); dismiss(t.id); }}>{t.action.label}</button>}
          <button className="x" onClick={() => dismiss(t.id)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      ))}
    </div>
  );
}
