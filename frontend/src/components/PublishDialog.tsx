'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as D from '@radix-ui/react-dialog';
import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Check, AlertTriangle, X, Loader2, ExternalLink, Copy, Sparkles, RotateCw, Clock } from 'lucide-react';
import { postsApi, errorMessage } from '@/lib/api';
import { AUTO_PLATFORMS, MANUAL_PLATFORMS, platformMeta, wordCountOf } from '@/lib/platforms';
import { formatDateTime } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { PlatformMark } from './PlatformMark';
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
}

type Check = { level: 'error' | 'warn' | 'ok'; text: string };

/** datetime-local value 5 minutes from now, used as the picker's minimum. */
const localMin = () => { const d = new Date(Date.now() + 5 * 60_000); d.setSeconds(0, 0); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };

async function copyRich(html: string, plain: string) {
  try {
    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
      return true;
    }
    await navigator.clipboard.writeText(plain);
    return true;
  } catch { return false; }
}

export function PublishDialog({ open, onOpenChange, post, connected, onPostUpdated, onConnect, flush, markdown }: Props) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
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
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const statusOf = (id: string): PlatformStatus | undefined => post?.platforms?.[id];

  useEffect(() => {
    if (!open || !post) return;
    setPhase('choose'); setSchedule(false); setWhen(''); setScheduledFor(null); setTitles(null); setSummary('');
    originalTitle.current = post.title;
    setSelected(new Set(AUTO_PLATFORMS.filter(p => connected[p.id] && post.platforms?.[p.id]?.status !== 'PUBLISHED').map(p => p.id)));
    return () => { if (pollRef.current) clearTimeout(pollRef.current); };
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

  const poll = (attempt = 0) => {
    pollRef.current = setTimeout(async () => {
      try {
        const { data } = await postsApi.getById(post.id);
        onPostUpdated(data);
        if (Object.values(data.platforms || {}).some(s => s?.status === 'PENDING') && attempt < 40) poll(attempt + 1);
      } catch { /* keep the last known state */ }
    }, 1800);
  };

  const submit = async (platforms: string[], isRetry = false) => {
    setSubmitting(true);
    try {
      await flush();
      const scheduling = !isRetry && schedule && !!when;
      // UTC without a zone suffix: the server stores UTC wall-clock times.
      await postsApi.publish(post.id, { platforms, ...(scheduling ? { scheduledAt: new Date(when).toISOString().slice(0, 19) } : {}) });
      const { data } = await postsApi.getById(post.id);
      onPostUpdated(data);
      if (!isRetry) { setTargets(platforms); setScheduledFor(scheduling ? data.scheduledAt ?? null : null); }
      setPhase('result');
      if (!scheduling) poll();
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

  const copyFor = async (id: string) => {
    const body = renderToStaticMarkup(<ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>);
    const ok = id === 'medium'
      ? await copyRich(`<h1>${escapeHtml(post.title)}</h1>${body}`, `${post.title}\n\n${markdown}`)
      : await copyRich(`<pre>${escapeHtml(`# ${post.title}\n\n${markdown}`)}</pre>`, `# ${post.title}\n\n${markdown}`);
    if (ok) toast.success(id === 'medium' ? 'Copied. Paste it into a new Medium story.' : 'Markdown copied');
    else toast.error('Your browser blocked copying. Select the text in Preview and copy it instead.');
  };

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
                          <small>{done ? 'Already published' : isConnected ? <>Connected{p.badge ? <> · <span className="pill pro">Pro plan</span></> : null}{post.canonicalUrl ? ' · canonical link added' : ''}</> : 'No key yet'}</small>
                        </div>
                        <div className="acts">
                          {done && st?.url && <a className="btn ghost sm" href={st.url} target="_blank" rel="noopener noreferrer" aria-label={`Open on ${p.name}`}><ExternalLink size={14} /></a>}
                          {!isConnected && <button type="button" className="btn sm" onClick={e => { e.preventDefault(); onOpenChange(false); onConnect(); }}>Connect</button>}
                        </div>
                      </label>
                    );
                  })}
                  <p className="sec-t">Publish by hand (no API)</p>
                  {MANUAL_PLATFORMS.map(p => (
                    <div key={p.id} className="dest">
                      <span style={{ width: 16 }} />
                      <PlatformMark id={p.id} />
                      <div style={{ minWidth: 0 }}><b>{p.name}</b><small>{p.id === 'medium' ? 'Copy it, or import it from the live URL' : 'Reviewed by their editors'}</small></div>
                      <div className="acts">
                        <button type="button" className="btn sm" onClick={() => copyFor(p.id)}><Copy size={13} />Copy</button>
                        <a className="btn sm" href={p.submitUrl} target="_blank" rel="noopener noreferrer">{p.id === 'medium' ? 'Import' : 'Open'} <ExternalLink size={13} /></a>
                      </div>
                    </div>
                  ))}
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
                <span className="note">{chosen.length === 0 ? 'Pick at least one platform, or connect one.' : `${chosen.length} platform${chosen.length === 1 ? '' : 's'}${post.canonicalUrl ? ' · each links back to your original' : ''}`}</span>
                <span className="spacer" />
                <D.Close className="btn">Cancel</D.Close>
                <button className="btn primary" disabled={blocked || chosen.length === 0 || !whenValid || submitting} onClick={() => submit(chosen)}>
                  {submitting && <Loader2 size={14} className="animate-spin" />}
                  {schedule ? `Schedule for ${chosen.length || ''} platform${chosen.length === 1 ? '' : 's'}` : `Publish to ${chosen.length || ''} platform${chosen.length === 1 ? '' : 's'}`}
                </button>
              </div>
            </>
          ) : (
            <Result post={post} targets={targets} scheduledFor={scheduledFor} summary={summary} submitting={submitting}
              onRetry={id => submit([id], true)} onDone={() => onOpenChange(false)} />
          )}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function Result({ post, targets, scheduledFor, summary, submitting, onRetry, onDone }: {
  post: Post; targets: string[]; scheduledFor: string | null; summary: string; submitting: boolean; onRetry: (id: string) => void; onDone: () => void;
}) {
  const st = (id: string) => post.platforms?.[id];
  const live = targets.filter(id => st(id)?.status === 'PUBLISHED');
  const failed = targets.filter(id => st(id)?.status === 'FAILED');
  const pending = targets.length - live.length - failed.length;
  const link = post.canonicalUrl || live.map(id => st(id)?.url).find(Boolean) || '';
  const text = summary || post.title;
  const enc = encodeURIComponent;
  const share: [string, string, string, string][] = [
    ['X', '#0f1419', 'X', `https://x.com/intent/post?text=${enc(text)}&url=${enc(link)}`],
    ['in', '#0a66c2', 'LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${enc(link)}`],
    ['Y', '#ff6600', 'Hacker News', `https://news.ycombinator.com/submitlink?u=${enc(link)}&t=${enc(post.title)}`],
    ['r/', '#ff4500', 'Reddit', `https://www.reddit.com/submit?url=${enc(link)}&title=${enc(post.title)}`],
  ];

  const heading = scheduledFor ? 'Scheduled' : pending > 0 ? 'Publishing…' : live.length === 0 ? 'Publishing failed' : 'Your post is live';
  const sub = scheduledFor ? `Echo will publish it ${formatDateTime(scheduledFor)}. You can cancel from Posts or the Calendar.`
    : pending > 0 ? `Sending to ${targets.length} platform${targets.length === 1 ? '' : 's'}. This usually takes a few seconds.`
    : failed.length ? `${live.length} of ${targets.length} platforms published. ${failed.length === 1 ? 'One needs' : `${failed.length} need`} a retry.`
    : `Published to ${live.length} platform${live.length === 1 ? '' : 's'}.`;

  return (
    <>
      <div className="dlg-col" style={{ gap: 16 }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
          <div className={`big-check${scheduledFor || pending ? ' wait' : ''}`}>{scheduledFor ? <Clock size={22} /> : pending ? <Loader2 size={22} className="animate-spin" /> : live.length ? <Check size={22} /> : <X size={22} />}</div>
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
                  : <small>Publishing…</small>}
              </div>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                {s?.status === 'PUBLISHED' && !scheduledFor && <><span className="st" style={{ color: 'var(--ok)' }}><Check size={14} />Live</span>
                  {s.url && <a className="btn ghost sm" href={s.url} target="_blank" rel="noopener noreferrer" aria-label={`Open on ${name}`}><ExternalLink size={14} /></a>}</>}
                {s?.status === 'FAILED' && !scheduledFor && <button className="btn sm" onClick={() => onRetry(id)} disabled={submitting}><RotateCw size={13} />Retry</button>}
                {(!s || s.status === 'PENDING') && !scheduledFor && <Loader2 size={15} className="animate-spin" style={{ color: 'var(--fg-3)' }} />}
              </span>
            </div>
          );
        })}
        {!scheduledFor && link && (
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

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
