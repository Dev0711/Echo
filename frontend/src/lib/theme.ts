'use client';
import { useEffect, useState } from 'react';

export type Theme = 'light' | 'dark';
const KEY = 'echo_theme';

const systemTheme = (): Theme =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';

/** The theme in effect: the saved choice, otherwise the system setting. */
export function currentTheme(): Theme {
  if (typeof document === 'undefined') return 'light';
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'dark' || attr === 'light' ? attr : systemTheme();
}

export function setTheme(theme: Theme) {
  document.documentElement.setAttribute('data-theme', theme);
  try { localStorage.setItem(KEY, theme); } catch { /* private mode: still applies for this visit */ }
  window.dispatchEvent(new CustomEvent('echo-theme', { detail: theme }));
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, set] = useState<Theme>('light');
  useEffect(() => {
    set(currentTheme());
    const onChange = () => set(currentTheme());
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    window.addEventListener('echo-theme', onChange);
    mq?.addEventListener?.('change', onChange);
    return () => { window.removeEventListener('echo-theme', onChange); mq?.removeEventListener?.('change', onChange); };
  }, []);
  return [theme, setTheme];
}
