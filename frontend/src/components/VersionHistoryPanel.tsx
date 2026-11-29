'use client';
import { useState, useEffect, useMemo, useCallback } from 'react';
import { X, Clock, RotateCcw, Loader2, Bookmark, Star, Sparkles, Send, Undo2, Pencil } from 'lucide-react';
import { postsApi, errorMessage } from '@/lib/api';
import { timeAgo, parseServerDate } from '@/lib/dates';
import { wordDiff, diffStats } from '@/lib/diff';
import { toast } from '@/lib/toast';
import type { Post, VersionSummary, VersionDetail, VersionReason } from '@/types';

interface Props {
  postId: string;
  /** The text currently in the editor, used to show what a version would change. */
  currentMarkdown: string;
  isOpen: boolean;
  onClose: () => void;
  onRestored: (post: Post) => void;
}

const REASON: Record<VersionReason, { label: string; icon: typeof Clock; tone: string }> = {
  AUTO: { label: 'Autosave', icon: Clock, tone: 'var(--fg-3)' },
  MANUAL: { label: 'Saved by you', icon: Bookmark, tone: 'var(--accent)' },
  PUBLISH: { label: 'Published', icon: Send, tone: 'var(--ok)' },
  SCHEDULE: { label: 'Scheduled', icon: Send, tone: 'var(--ok)' },
  PRE_AI: { label: 'Before AI edit', icon: Sparkles, tone: 'var(--accent)' },
  PRE_RESTORE: { label: 'Before restore', icon: Undo2, tone: 'var(--warn)' },
};

function dayLabel(iso: string): string {
  const d = parseServerDate(iso) ?? new Date(iso);
  const today = new Date();
  const diff = Math.round((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

export function VersionHistoryPanel({ postId, currentMarkdown, isOpen, onClose, onRestored }: Props) {
  const [versions, setVersions] = useState<VersionSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [naming, setNaming] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true); setError(null);
    try { setVersions((await postsApi.versions(postId)).data); }
    catch (e) { setError(errorMessage(e, 'Could not load version history.')); }
    finally { setIsLoading(false); }
  }, [postId]);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedId(null); setDetail(null); setConfirming(false); setNaming(false);
    void load();
  }, [isOpen, load]);

  useEffect(() => {
    if (!selectedId) { setDetail(null); return; }
    let cancelled = false;
    postsApi.version(postId, selectedId)
      .then(r => { if (!cancelled) setDetail(r.data); })
      .catch(e => toast.error(errorMessage(e, 'Could not open that version.')));
    return () => { cancelled = true; };
  }, [postId, selectedId]);

  const groups = useMemo(() => {
    const out: { day: string; items: VersionSummary[] }[] = [];
    for (const v of versions) {
      const day = dayLabel(v.savedAt);
      const last = out[out.length - 1];
      if (last && last.day === day) last.items.push(v); else out.push({ day, items: [v] });
    }
    return out;
  }, [versions]);

  const diff = useMemo(() => (detail ? wordDiff(detail.bodyMarkdown ?? '', currentMarkdown) : []), [detail, currentMarkdown]);
  const stats = diffStats(diff);

  const saveNamed = async () => {
    setIsSaving(true);
    try {
      await postsApi.saveVersion(postId, nameInput.trim() || undefined);
      toast.success('Version saved. It will be kept until you unpin it.');
      setNaming(false); setNameInput('');
      await load();
    } catch (e) { toast.error(errorMessage(e)); }
    finally { setIsSaving(false); }
  };

  const restore = async () => {
    if (!selectedId) return;
    setIsRestoring(true);
    try {
      const { data } = await postsApi.restoreVersion(postId, selectedId);
      onRestored(data);
      toast.success('Version restored. Your previous text was saved — find it under “Before restore”.');
      onClose();
    } catch (e) { toast.error(errorMessage(e, 'Could not restore this version.')); }
    finally { setIsRestoring(false); setConfirming(false); }
  };

  const togglePin = async (v: VersionSummary) => {
    try {
      const { data } = await postsApi.updateVersion(postId, v.id, { pinned: !v.pinned });
      setVersions(list => list.map(x => (x.id === v.id ? { ...x, ...data } : x)));
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const rename = async (v: VersionSummary, label: string) => {
    if ((v.label ?? '') === label.trim()) return;
    try {
      const { data } = await postsApi.updateVersion(postId, v.id, { label: label.trim() });
      setVersions(list => list.map(x => (x.id === v.id ? { ...x, ...data } : x)));
    } catch (e) { toast.error(errorMessage(e)); }
  };

  if (!isOpen) return null;
  const selected = versions.find(v => v.id === selectedId) ?? null;

  return (
    <div className="vh-wrap">
      <div className="scrim" onClick={onClose} />
      <aside className="vh" role="dialog" aria-modal="true" aria-label="Version history">
        <header className="dlg-head">
          <div style={{ minWidth: 0 }}>
            <h2>Version history</h2>
            <p className="hint" style={{ margin: '2px 0 0' }}>Pick a version to see what changed, then restore it.</p>
          </div>
          <span className="spacer" />
          <button onClick={onClose} aria-label="Close" className="icon-btn"><X size={15} /></button>
        </header>

        <div className="vh-sec">
          {naming ? (
            <div className="keyrow">
              <input autoFocus className="input" value={nameInput} maxLength={80} onChange={e => setNameInput(e.target.value)} aria-label="Version name"
                onKeyDown={e => { if (e.key === 'Enter') void saveNamed(); if (e.key === 'Escape') setNaming(false); }}
                placeholder="Name it (optional), e.g. “First draft”" />
              <button onClick={saveNamed} disabled={isSaving} className="btn primary">{isSaving ? <Loader2 size={13} className="animate-spin" /> : 'Save'}</button>
            </div>
          ) : (
            <button onClick={() => setNaming(true)} className="btn" style={{ width: '100%', borderStyle: 'dashed' }}><Bookmark size={14} /> Save a version of what you have now</button>
          )}
        </div>

        {selected && detail && (
          <section className="vh-sec" style={{ background: 'var(--bg)', display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="counter">
              <span>Compared with your current text: <span style={{ color: 'var(--ok)' }}>+{stats.added}</span> <span style={{ color: 'var(--bad)' }}>−{stats.removed}</span> words</span>
              <label style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <Pencil size={11} />
                <input defaultValue={selected.label ?? ''} key={selected.id} maxLength={80} placeholder="Add a name" aria-label="Version name"
                  onBlur={e => void rename(selected, e.target.value)} className="vh-name" />
              </label>
            </div>
            <div className="ai-review" style={{ position: 'static', boxShadow: 'none', padding: 10 }}>
              {diff.length === 0 || (stats.added === 0 && stats.removed === 0)
                ? <p className="hint" style={{ margin: 0 }}>Same as your current text.</p>
                : <div className="diff" style={{ fontSize: 14, maxHeight: 200 }}>{diff.map((t, i) => t.type === 'removed' ? <del key={i}>{t.text} </del> : t.type === 'added' ? <ins key={i}>{t.text} </ins> : <span key={i}>{t.text} </span>)}</div>}
            </div>
            <p className="hint" style={{ margin: 0 }}><span style={{ color: 'var(--bad)' }}>Red</span>: only in this version · <span style={{ color: 'var(--ok)' }}>green</span>: only in your text now.</p>
            {confirming ? (
              <div className="status-line warn" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                <span>Replace your current text with this version? Your current text is saved first, so you can always go back.</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button onClick={restore} disabled={isRestoring} className="btn primary sm">{isRestoring ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}Yes, restore</button>
                  <button onClick={() => setConfirming(false)} className="btn ghost sm">Cancel</button>
                </div>
              </div>
            ) : (
              <button onClick={() => setConfirming(true)} className="btn primary"><RotateCcw size={14} /> Restore this version</button>
            )}
          </section>
        )}

        <div className="vh-list">
          {isLoading ? (
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}><div className="sk" style={{ height: 12, width: '60%' }} /><div className="sk" style={{ height: 12, width: '75%' }} /><div className="sk" style={{ height: 12, width: '50%' }} /></div>
          ) : error ? (
            <div style={{ padding: 20, textAlign: 'center' }}><p style={{ color: 'var(--bad)' }}>{error}</p><button onClick={load} className="btn sm">Try again</button></div>
          ) : versions.length === 0 ? (
            <div className="empty" style={{ margin: 20 }}><p style={{ margin: 0 }}>No versions yet. Echo saves one every couple of minutes while you write.</p></div>
          ) : groups.map(g => (
            <div key={g.day}>
              <p className="vh-day">{g.day}</p>
              {g.items.map(v => {
                const r = REASON[v.reason] ?? REASON.AUTO;
                const Icon = r.icon;
                const active = v.id === selectedId;
                return (
                  <div key={v.id} className={`vh-item${active ? ' on' : ''}`}>
                    <button className="vh-main" onClick={() => { setSelectedId(active ? null : v.id); setConfirming(false); }} aria-pressed={active}>
                      <span className="vh-t"><Icon size={12} style={{ color: r.tone, flex: 'none' }} /><b>{v.label || r.label}</b><span className="muted">· {timeAgo(v.savedAt)}</span></span>
                      <span className="vh-p">{v.wordCount.toLocaleString()} words{v.preview ? ` · ${v.preview.replace(/\s+/g, ' ')}` : ''}</span>
                    </button>
                    <button onClick={() => void togglePin(v)} className={`vh-pin${v.pinned ? ' on' : ''}`} aria-label={v.pinned ? 'Stop keeping this version' : 'Keep this version'}
                      title={v.pinned ? 'Kept. Click to allow automatic cleanup' : 'Keep this version'}>
                      <Star size={14} fill={v.pinned ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <footer className="vh-foot">Autosaved versions are thinned out over time (hourly, then daily, for 30 days). Starred versions are kept.</footer>
      </aside>
    </div>
  );
}
