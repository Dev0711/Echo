'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as D from '@radix-ui/react-dialog';
import { Check, AlertTriangle, X, Loader2, ExternalLink, Copy, Sparkles, RotateCw, Clock, ChevronDown } from 'lucide-react';
import { postsApi, errorMessage } from '@/lib/api';
import { AUTO_PLATFORMS, MANUAL_PLATFORMS, platformMeta, wordCountOf } from '@/lib/platforms';
import { formatDateTime } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { PlatformMark } from './PlatformMark';
import { ManualSteps } from './ManualSteps';
import type { Post, PlatformStatus } from '@/types';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  post: Post | null;
  connected: Record<string, boolean>;
  onPostUpdated: (post: Post) => void;
  onConnect: () => void;
  /** Saves the editor's pending changes before anything is sent. */
  flush: () => Promise<void>;
  markdown: string;
  /** Saved GitHub blog settings (repo, folder…), to describe where the post goes. */
  blogSettings?: Record<string, string> | null;
}

const MANUAL_KEY = 'echo_manual_targets';
const loadManual = (): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(MANUAL_KEY) || '[]')); } catch { return new Set(); } };
const saveManual = (s: Set<string>) => { try { localStorage.setItem(MANUAL_KEY, JSON.stringify([...s])); } catch { /* ignore */ } };

/** The post's live address: its canonical URL, else the first published link. */
export const liveUrlOf = (post: Post) =>
  post.canonicalUrl || Object.values(post.platforms || {}).map(s => (s?.status === 'PUBLISHED' ? s.url : null)).find(Boolean) || null;

type Check = { level: 'error' | 'warn' | 'ok'; text: string };

/** datetime-local value 5 minutes from now, used as the picker's minimum. */
const localMin = () => { const d = new Date(Date.now() + 5 * 60_000); d.setSeconds(0, 0); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

export function PublishDialog({ open, onOpenChange, post, connected, onPostUpdated, onConnect, flush, markdown, blogSettings }: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [manual, setManual] = useState<Set<string>>(new Set());
  const [expanded, setExpanded] = useState<string | null>(null);
  const [schedule, setSchedule] = useState(false);
  const [when, setWhen] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [phase, setPhase] = useState<'choose' | 'result'>('choose');
  const [targets, setTargets] = useState<string[]>([]);
  const [scheduledFor, setScheduledFor] = useState<string | null>(null);
  const [titles, setTitles] = useState<string[] | null>(null);
  const [summary, setSummary] = useState('');
  const [aiBusy, setAiBusy] = useState<'titles' | 'summary' | null>(null);
  const originalTitle = useRef('');


  const statusOf = (id: string): PlatformStatus | undefined => post?.platforms?.[id];

  useEffect(() => {
    if (!open || !post) return;
    setPhase('choose'); setSchedule(false); setWhen(''); setScheduledFor(null); setTitles(null); setSummary('');
    originalTitle.current = post.title;
    setManual(loadManual()); setExpanded(null);
    setSelected(new Set(AUTO_PLATFORMS.filter(p => connected[p.id] && post.platforms?.[p.id]?.status !== 'PUBLISHED').map(p => p.id)));
    if (post.status === 'QUEUED' || post.status === 'PUBLISHING') {
      setTargets(AUTO_PLATFORMS.map(p => p.id).filter(id => post.platforms[id] && post.platforms[id].status !== 'NOT_STARTED'));
      setPhase('result');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, post?.id]);

  const checks = useMemo<Check[]>(() => {
    if (!post) return [];
    const out: Check[] = [];
    const words = wordCountOf(markdown);
    if (!post.title?.trim()) out.push({ level: 'error', text: 'Add a title before publishing' });
    if (words === 0) out.push({ level: 'error', text: 'The post is empty' });
    const tags = post.tags || [];
    const done = [post.title?.trim() && 'title', post.coverImageUrl && 'cover', tags.length && `${tags.length} tag${tags.length === 1 ? '' : 's'}`, post.metaDescription && 'a meta description'].filter(Boolean);
    if (!post.coverImageUrl) out.push({ level: 'warn', text: 'No cover image. Posts with one get more clicks on Dev.to and Hashnode.' });
    if (!tags.length) out.push({ level: 'warn', text: 'No tags. They help readers find your post.' });
    for (const id of selected) {
      const max = platformMeta(id).maxTags;
      if (max && tags.length > max) out.push({ level: 'warn', text: `${platformMeta(id).name} uses only the first ${max} tags` });
    }
    if (done.length) out.unshift({ level: 'ok', text: `${done.join(', ').replace(/^./, c => c.toUpperCase())} ${done.length === 1 ? 'is' : 'are'} set` });
    return out;
  }, [post, selected, markdown]);

  if (!post) return null;
  const blocked = checks.some(c => c.level === 'error');
  const whenValid = !schedule || (!!when && new Date(when).getTime() > Date.now() + 60_000);
  const chosen = [...selected];
  const toggle = (id: string) => setSelected(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const submit = async (platforms: string[], isRetry = false) => {
    setSubmitting(true);
    try {
      await flush();
      const scheduling = !isRetry && schedule && !!when;
      // UTC without a zone suffix: the server stores UTC wall-clock times.
      await postsApi.publish(post.id, { platforms, ...(scheduling ? { scheduledAt: new Date(when).toISOString().slice(0, 19) } : {}) });
      const scheduledAt = scheduling ? new Date(when).toISOString().slice(0, 19) : undefined;
      const states = { ...post.platforms };
      if (!scheduling) {
        for (const id of platforms) {
          if (states[id]?.status !== 'PUBLISHED') states[id] = { status: 'QUEUED' };
        }
      }
      onPostUpdated({ ...post, status: scheduling ? 'SCHEDULED' : 'QUEUED', platforms: states,
        scheduledAt, scheduledPlatforms: scheduling ? platforms : undefined });
      if (!isRetry) { setTargets(platforms); setScheduledFor(scheduledAt ?? null); }
      setPhase('result');
    } catch (e) {
      toast.error(errorMessage(e, 'Publishing failed. Please try again.'));
    } finally { setSubmitting(false); }
  };

  const ai = async (kind: 'titles' | 'summary') => {
    setAiBusy(kind);
    try {
      await flush();
      const content = `${post.title}\n\n${markdown}`;
      if (kind === 'titles') {
        const { data } = await postsApi.aiAssist(post.id, { action: 'suggest_titles', content });
        setTitles((data.items || []).filter(t => t && t !== originalTitle.current).slice(0, 3));
      } else {
        const { data } = await postsApi.aiAssist(post.id, { action: 'summarize', content });
        setSummary((data.result || '').trim());
      }
    } catch (e) { toast.error(errorMessage(e, 'The AI request failed. Try again.')); }
    finally { setAiBusy(null); }
  };

  const toggleManual = (id: string) => setManual(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); saveManual(n); return n; });
  const manualChosen = MANUAL_PLATFORMS.filter(p => manual.has(p.id)).map(p => p.id);
  const live = liveUrlOf(post);
  const blogWhere = blogSettings?.repo ? `${blogSettings.repo}${blogSettings.folder ? `/${blogSettings.folder}` : ''}` : null;

  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="scrim" />
        <D.Content className={`dialog${phase === 'result' ? ' narrow' : ''}`} aria-describedby={undefined}>
          {phase === 'choose' ? (
            <>
              <div className="dlg-head">
                <D.Title asChild><h2>Publish “{post.title || 'Untitled'}”</h2></D.Title>
                <span className="spacer" />
                <D.Close className="btn ghost sm">Close</D.Close>
              </div>
              <div className="dlg-body">
                <div className="dlg-col">
                  <p className="sec-t">Publish automatically</p>
                  {AUTO_PLATFORMS.map(p => {
                    const st = statusOf(p.id);
                    const done = st?.status === 'PUBLISHED';
                    const isConnected = !!connected[p.id];
                    const on = selected.has(p.id);
                    return (
                      <label key={p.id} className={`dest${on ? ' on' : ''}`} style={{ cursor: isConnected && !done ? 'pointer' : 'default' }}>
                        <input type="checkbox" checked={done || on} disabled={!isConnected || done} onChange={() => toggle(p.id)} aria-label={p.name} />
                        <PlatformMark id={p.id} />
                        <div style={{ minWidth: 0 }}>
                          <b>{p.name}</b>
                          <small>{st?.status === 'FAILED' ? st.error : done ? 'Already published' : !isConnected ? 'No key yet'
                            : p.id === 'github' ? <>Your original · commits to {blogWhere || 'your repo'}</>
                            : <>Connected{p.badge ? <> · <span className="pill pro">Pro plan</span></> : null}{post.canonicalUrl || selected.has('github') ? ' · links back to your original' : ''}</>}</small>
                        </div>
                        <div className="acts">
                          {done && st?.url && <a className="btn ghost sm" href={st.url} target="_blank" rel="noopener noreferrer" aria-label={`Open on ${p.name}`}><ExternalLink size={14} /></a>}
                          {!isConnected && <button type="button" className="btn sm" onClick={e => { e.preventDefault(); onOpenChange(false); onConnect(); }}>Connect</button>}
                        </div>
                      </label>
                    );
                  })}
                  <p className="sec-t">Also post by hand (no API)</p>
                  {MANUAL_PLATFORMS.map(p => {
                    const done = statusOf(p.id)?.status === 'PUBLISHED';
                    return (
                      <div key={p.id}>
                        <label className={`dest${manual.has(p.id) ? ' on' : ''}`} style={{ cursor: 'pointer' }}>
                          <input type="checkbox" checked={manual.has(p.id)} onChange={() => toggleManual(p.id)} aria-label={`Also post to ${p.name}`} />
                          <PlatformMark id={p.id} state={done ? 'ok' : undefined} />
                          <div style={{ minWidth: 0 }}><b>{p.name}</b><small>{done ? 'Posted' : p.id === 'medium' ? 'Steps to import it, after it’s live' : 'Steps to paste it in, after publishing'}</small></div>
                          <div className="acts">
                            {live && !done && <button type="button" className="btn ghost sm" aria-expanded={expanded === p.id} onClick={e => { e.preventDefault(); setExpanded(x => (x === p.id ? null : p.id)); }}>Steps<ChevronDown size={13} /></button>}
                          </div>
                        </label>
                        {expanded === p.id && <div style={{ marginTop: 8 }}><ManualSteps platform={p.id} post={post} markdown={markdown} liveUrl={live} onPosted={onPostUpdated} /></div>}
                      </div>
                    );
                  })}
                </div>

                <div className="dlg-col">
                  <p className="sec-t">Ready check</p>
                  {checks.map((c, i) => (
                    <div key={i} className={`status-line ${c.level === 'ok' ? 'ok' : c.level === 'warn' ? 'warn' : 'bad'}`}>
                      {c.level === 'ok' ? <Check size={14} /> : c.level === 'warn' ? <AlertTriangle size={14} /> : <X size={14} />}{c.text}
                    </div>
                  ))}

                  <p className="sec-t">AI suggestions <span style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}>(optional)</span></p>
                  {titles === null ? (
                    <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => ai('titles')} disabled={!!aiBusy || !markdown.trim()}>
                      {aiBusy === 'titles' ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}Suggest titles
                    </button>
                  ) : (
                    <div className="field" role="radiogroup" aria-label="Title">
                      <span className="lbl">Title</span>
                      {[originalTitle.current, ...titles].map((t, i) => (
                        <label key={i} className={`opt${post.title === t ? ' on' : ''}`}>
                          <input type="radio" name="title" checked={post.title === t} onChange={() => onPostUpdated({ ...post, title: t })} />
                          <span>{i === 0 ? `Keep: ${t || 'Untitled'}` : t}</span>
                        </label>
                      ))}
                    </div>
                  )}
                  {summary ? (
                    <div className="field">
                      <label htmlFor="summary">Short summary for sharing</label>
                      <textarea id="summary" className="input" rows={3} value={summary} onChange={e => setSummary(e.target.value)} />
                    </div>
                  ) : (
                    <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => ai('summary')} disabled={!!aiBusy || !markdown.trim()}>
                      {aiBusy === 'summary' ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}Write a short summary for sharing
                    </button>
                  )}

                  <p className="sec-t">When</p>
                  <div className="seg" role="radiogroup" aria-label="When">
                    <button role="radio" aria-checked={!schedule} onClick={() => setSchedule(false)}>Now</button>
                    <button role="radio" aria-checked={schedule} onClick={() => setSchedule(true)}>Schedule</button>
                  </div>
                  {schedule && (
                    <div className="field">
                      <label htmlFor="when">Date and time</label>
                      <input id="when" className="input" type="datetime-local" value={when} min={localMin()} onChange={e => setWhen(e.target.value)} />
                      <span className="hint">{when ? `Goes out ${new Date(when).toLocaleString(undefined, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'Pick a date and time'} · {Intl.DateTimeFormat().resolvedOptions().timeZone}</span>
                    </div>
                  )}
                </div>
              </div>
              <div className="dlg-foot">
                <span className="note">{chosen.length === 0 ? (manualChosen.length ? 'Nothing to publish automatically. Echo will show the steps for each site.' : 'Pick at least one platform, or connect one.')
                  : selected.has('github') && chosen.length > 1 ? 'Your blog goes first so the others can link to it'
                  : `${chosen.length} platform${chosen.length === 1 ? '' : 's'}${post.canonicalUrl ? ' · each links back to your original' : ''}`}</span>
                <span className="spacer" />
                <D.Close className="btn">Cancel</D.Close>
                {chosen.length === 0 && manualChosen.length > 0 ? (
                  <button className="btn primary" disabled={blocked} onClick={() => { setTargets([]); setScheduledFor(null); setPhase('result'); }}>Show steps</button>
                ) : (
                <button className="btn primary" disabled={blocked || chosen.length === 0 || !whenValid || submitting} onClick={() => submit(chosen)}>
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  {schedule ? `Schedule for ${chosen.length || ''} platform${chosen.length === 1 ? '' : 's'}` : `Publish to ${chosen.length || ''} platform${chosen.length === 1 ? '' : 's'}`}
                </button>
                )}
              </div>
            </>
          ) : (
            <Result post={post} targets={targets} manual={manualChosen} markdown={markdown} onPostUpdated={onPostUpdated} scheduledFor={post.status === 'SCHEDULED' ? scheduledFor : null} summary={summary} submitting={submitting}
              onRetry={id => submit([id], true)} onDone={() => onOpenChange(false)} />
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function Result({ post, targets, manual, markdown, onPostUpdated, scheduledFor, summary, submitting, onRetry, onDone }: {
  post: Post; targets: string[]; manual: string[]; markdown: string; onPostUpdated: (p: Post) => void;
  scheduledFor: string | null; summary: string; submitting: boolean; onRetry: (id: string) => void; onDone: () => void;
}) {
  const st = (id: string) => post.platforms?.[id];
  const live = targets.filter(id => st(id)?.status === 'PUBLISHED');
  const failed = targets.filter(id => st(id)?.status === 'FAILED');
  const pending = targets.length - live.length - failed.length;
  const link = liveUrlOf(post) || '';
  const text = summary || post.title;
  const enc = encodeURIComponent;
  const share: [string, string, string, string][] = [
    ['X', '#0f1419', 'X', `https://x.com/intent/post?text=${enc(text)}&url=${enc(link)}`],
    ['in', '#0a66c2', 'LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${enc(link)}`],
    ['Y', '#ff6600', 'Hacker News', `https://news.ycombinator.com/submitlink?u=${enc(link)}&t=${enc(post.title)}`],
    ['r/', '#ff4500', 'Reddit', `https://www.reddit.com/submit?url=${enc(link)}&title=${enc(post.title)}`],
  ];

  const handOnly = targets.length === 0;
  const heading = handOnly ? 'Finish by hand' : scheduledFor ? 'Scheduled' : pending > 0 ? 'Publishing…' : live.length === 0 ? 'Publishing failed' : failed.length ? 'Partially published' : 'Your post is live';
  const sub = handOnly ? (link ? 'Your post is already live, so Medium can import it from its link.' : 'Copy the post and paste it into each site.') : scheduledFor ? `Echo will publish it ${formatDateTime(scheduledFor)}. You can cancel from Posts or the Calendar.`
    : pending > 0 ? `Sending to ${targets.length} platform${targets.length === 1 ? '' : 's'}. You can close this window and track delivery in Posts.`
    : failed.length ? `${live.length} of ${targets.length} platforms published. ${failed.length === 1 ? 'One needs' : `${failed.length} need`} a retry.`
    : `Published to ${live.length} platform${live.length === 1 ? '' : 's'}.`;

  return (
    <>
      <div className="dlg-col" style={{ gap: 16 }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <div className={`big-check${scheduledFor || pending || handOnly ? ' wait' : ''}`}>{handOnly ? <Copy size={20} /> : scheduledFor ? <Clock size={22} /> : pending ? <Loader2 size={22} className="animate-spin" /> : live.length ? <Check size={22} /> : <X size={22} />}</div>
          <div style={{ minWidth: 0 }}><D.Title asChild><h2 style={{ font: '400 28px/1.1 var(--display)' }}>{heading}</h2></D.Title><p className="muted" style={{ margin: '2px 0 0' }}>{sub}</p></div>
        </div>
        {targets.map(id => {
          const s = st(id);
          const name = platformMeta(id).name;
          return (
            <div key={id} className="res">
              <PlatformMark id={id} />
              <div style={{ minWidth: 0 }}><b>{name}</b>
                {scheduledFor ? <small>Queued</small>
                  : s?.status === 'PUBLISHED' ? <small>{s.url?.replace(/^https?:\/\//, '') || 'Published'}</small>
                  : s?.status === 'FAILED' ? <small className="err">{s.error || 'The platform rejected the post.'}</small>
                  : s?.status === 'RETRYING' ? <small>Attempt {s.attempts} failed. Retry {formatDateTime(s.nextAttemptAt!)} · {s.error}</small>
                  : s?.status === 'QUEUED' ? <small>Queued</small>
                  : <small>Publishing · attempt {s?.attempts || 1}</small>}
              </div>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {s?.status === 'PUBLISHED' && !scheduledFor && <><span className="st" style={{ color: 'var(--ok)' }}><Check size={14} />Live</span>
                  {s.url && <a className="btn ghost sm" href={s.url} target="_blank" rel="noopener noreferrer" aria-label={`Open on ${name}`}><ExternalLink size={14} /></a>}</>}
                {s?.status === 'FAILED' && !scheduledFor && <button className="btn sm" onClick={() => onRetry(id)} disabled={submitting || pending > 0}><RotateCw size={13} />Retry</button>}
                {(!s || s.status === 'PENDING') && !scheduledFor && <Loader2 size={15} className="animate-spin" style={{ color: 'var(--fg-3)' }} />}
              </span>
            </div>
          );
        })}
        {manual.length > 0 && !scheduledFor && (
          <>
            {!handOnly && <p className="sec-t">Finish by hand</p>}
            {pending > 0 && !link && <p className="hint" style={{ margin: 0 }}>Waiting for your post to go live, so Medium can import it…</p>}
            {manual.map(id => <ManualSteps key={id} platform={id} post={post} markdown={markdown} liveUrl={link || null} onPosted={onPostUpdated} />)}
          </>
        )}
        {manual.length > 0 && scheduledFor && <p className="hint" style={{ margin: 0 }}>When it goes out, open Publish on this post again for the {manual.map(id => platformMeta(id).name).join(' and ')} steps.</p>}
        {!scheduledFor && link && !handOnly && (
          <>
            <p className="sec-t">Share it</p>
            <div className="share">{share.map(([m, c, n, u]) => <a key={n} href={u} target="_blank" rel="noopener noreferrer"><b style={{ background: c }}>{m}</b>{n}</a>)}</div>
            <div className="keyrow">
              <input className="input mono" readOnly value={link} aria-label="Post link" onFocus={e => e.target.select()} />
              <button className="btn" onClick={async () => { try { await navigator.clipboard.writeText(link); toast.success('Link copied'); } catch { toast.error('Copy blocked. Select the link and copy it.'); } }}><Copy size={14} />Copy link</button>
            </div>
          </>
        )}
      </div>
      <div className="dlg-foot">
        <span className="note">{!scheduledFor && link ? 'Share links open with the title and link filled in.' : ''}</span>
        <span className="spacer" />
        <button className="btn primary" onClick={onDone}>Done</button>
      </div>
    </>
  );
}
