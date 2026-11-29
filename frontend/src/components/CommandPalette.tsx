'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';

export interface Command { id: string; group: string; label: string; hint?: string; icon: React.ReactNode; run: () => void }

/** ⌘K / Ctrl+K: search posts and run commands from anywhere. */
export function CommandPalette({ open, onClose, commands }: { open: boolean; onClose: () => void; commands: Command[] }) {
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (open) { setQ(''); setIndex(0); setTimeout(() => inputRef.current?.focus(), 10); } }, [open]);

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? commands.filter(c => c.label.toLowerCase().includes(needle) || c.group.toLowerCase().includes(needle)) : commands;
  }, [q, commands]);

  useEffect(() => { setIndex(i => Math.min(i, Math.max(0, items.length - 1))); }, [items.length]);
  useEffect(() => { listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [index]);

  if (!open) return null;
  const run = (i: number) => { const c = items[i]; onClose(); c?.run(); };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(i => (i + 1) % Math.max(items.length, 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(i => (i - 1 + items.length) % Math.max(items.length, 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(index); }
  };

  let lastGroup: string | null = null;
  return (
    <div className="cmdk-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cmdk" role="dialog" aria-modal="true" aria-label="Search and commands" onKeyDown={onKeyDown}>
        <div className="cmdk-in">
          <Search size={17} />
          <input ref={inputRef} value={q} onChange={e => { setQ(e.target.value); setIndex(0); }} placeholder="Search posts or type a command"
            aria-label="Search posts or commands" autoComplete="off" role="combobox" aria-expanded="true" aria-controls="cmdk-list"
            aria-activedescendant={items[index] ? `cmdk-${items[index].id}` : undefined} />
          <kbd>Esc</kbd>
        </div>
        <div className="cmdk-list" id="cmdk-list" role="listbox" ref={listRef}>
          {items.length === 0 && <div className="cmdk-empty">No matches. Try a post title, “calendar” or “new”.</div>}
          {items.map((c, i) => {
            const header = c.group !== lastGroup ? <div className="cmdk-group" role="presentation">{c.group}</div> : null;
            lastGroup = c.group;
            return (
              <div key={c.id}>
                {header}
                <div id={`cmdk-${c.id}`} className="cmdk-item" role="option" aria-selected={i === index}
                  onMouseMove={() => setIndex(i)} onClick={() => run(i)}>
                  {c.icon}<span>{c.label}</span>{c.hint && <small>{c.hint}</small>}
                </div>
              </div>
            );
          })}
        </div>
        <div className="cmdk-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>Esc</kbd> close</span></div>
      </div>
    </div>
  );
}
