'use client';
import { useEffect, useState } from 'react';
import { auth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { Search, Plus, FileText, CalendarDays, BarChart3, Link2, LogOut } from 'lucide-react';

export type NavView = 'posts' | 'calendar' | 'analytics' | 'connections';

interface Props {
  active: NavView | null;
  counts: { posts: number; scheduled: number; connected: number; total: number };
  creating: boolean;
  onNavigate: (v: NavView) => void;
  onNewPost: () => void;
  onOpenPalette: () => void;
  children: React.ReactNode;
}

const NAV: { id: NavView; label: string; Icon: typeof FileText }[] = [
  { id: 'posts', label: 'Posts', Icon: FileText },
  { id: 'calendar', label: 'Calendar', Icon: CalendarDays },
  { id: 'analytics', label: 'Analytics', Icon: BarChart3 },
  { id: 'connections', label: 'Connections', Icon: Link2 },
];

export function AppShell({ active, counts, creating, onNavigate, onNewPost, onOpenPalette, children }: Props) {
  const [theme, setTheme] = useTheme();
  // Read after mount: the page is pre-rendered without a signed-in user.
  const [user, setUser] = useState<ReturnType<typeof auth.getUser>>(null);
  useEffect(() => { setUser(auth.getUser()); }, []);
  const initials = (user?.name || user?.email || '?').split(/\s+/).map(s => s[0]).join('').slice(0, 2).toUpperCase();
  const count = (id: NavView) =>
    id === 'posts' ? counts.posts : id === 'calendar' ? (counts.scheduled || null) : id === 'connections' ? `${counts.connected}/${counts.total}` : null;

  return (
    <div className="app">
      <aside className="side" aria-label="Main">
        <a className="brand" href="/dashboard" onClick={e => { e.preventDefault(); onNavigate('posts'); }}>
          <span className="brand-mark">e</span><span>Echo</span>
        </a>
        <button className="new-btn" type="button" onClick={onNewPost} disabled={creating} title="New post (N)">
          <Plus size={16} strokeWidth={2.2} /><span>New post</span><kbd>N</kbd>
        </button>
        <button className="search-btn" type="button" onClick={onOpenPalette} aria-label="Search and commands (Ctrl+K)">
          <Search size={14} /><span>Search…</span><kbd>⌘K</kbd>
        </button>
        <nav className="nav">
          {NAV.map(({ id, label, Icon }) => (
            <button key={id} type="button" onClick={() => onNavigate(id)} aria-current={active === id ? 'page' : undefined} aria-label={label}>
              <Icon size={16} strokeWidth={1.8} /><span className="lab">{label}</span>
              {count(id) !== null && <span className="count">{count(id)}</span>}
            </button>
          ))}
        </nav>
        <div className="side-foot">
          <div className="theme-toggle" role="group" aria-label="Theme">
            <button type="button" aria-pressed={theme === 'light'} onClick={() => setTheme('light')}>Light</button>
            <button type="button" aria-pressed={theme === 'dark'} onClick={() => setTheme('dark')}>Dark</button>
          </div>
          <div className="me">
            <div className="avatar">{initials}</div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <b>{user?.name || 'Your account'}</b>
              <small>{user?.email || ''}</small>
            </div>
            <button className="icon-btn" type="button" onClick={() => auth.logout()} aria-label="Sign out" title="Sign out"><LogOut size={14} /></button>
          </div>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
