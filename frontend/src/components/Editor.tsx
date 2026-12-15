'use client';

import { useEffect, useRef, useState, useCallback, forwardRef, useImperativeHandle, useLayoutEffect } from 'react';
import dynamic from 'next/dynamic';
import type { BlockEditorHandle, AiToolbarAction } from './BlockEditor';
import { usePostStore } from '@/lib/store';
import { postsApi, errorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { wordCountOf } from '@/lib/platforms';
import { timeAgo } from '@/lib/dates';
import { CoverImage } from './CoverImageUpload';
import { EditorDrawer } from './EditorDrawer';
import { AiReview, type AiReviewState } from './AiReview';
import type { Post, PostAutosaveRequest } from '@/types';
import { ChevronLeft, Clock, PanelRight, Eye } from 'lucide-react';

const BlockEditor = dynamic(() => import('./BlockEditor'), { ssr: false });

interface EditorProps {
  post: Post;
  onBack: () => void;
  onPreview: () => void;
  onPublish: () => void;
  onOpenHistory: () => void;
}

export interface EditorHandle {
  replaceMarkdown: (text: string) => void;
  getMarkdown: () => string;
  /** Saves pending changes now (used before preview/publish). */
  flush: () => Promise<void>;
}

/** Everything besides body/title that autosave persists; used to detect changes. */
const metaKeyOf = (p: Post) => JSON.stringify([p.tags || [], p.coverImageUrl || '', p.metaDescription || '', p.canonicalUrl || '', p.seoImageUrl || '', p.platformOverrides || {}]);
const statusLabel = (p: Post) => (p.status === 'PUBLISHED' ? 'Published' : p.status === 'SCHEDULED' ? 'Scheduled' : p.status === 'FAILED' ? 'Failed' : 'Draft');
const statusCls = (p: Post) => (p.status === 'PUBLISHED' ? 'pub' : p.status === 'SCHEDULED' ? 'sched' : p.status === 'FAILED' ? 'fail' : 'draft');

export const Editor = forwardRef<EditorHandle, EditorProps>(function Editor({ post, onBack, onPreview, onPublish, onOpenHistory }, ref) {
  const [markdown, setMarkdown] = useState(post.bodyMarkdown || '');
  const [structuredContent, setStructuredContent] = useState(post.structuredContent || '');
  const [isSaving, setIsSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<Date | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [, tick] = useState(0);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [ai, setAi] = useState<AiReviewState | null>(null);
  const { updatePost } = usePostStore();

  const blockRef = useRef<BlockEditorHandle>(null);
  const edRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saved = useRef({ content: post.structuredContent || post.bodyMarkdown || '', title: post.title || '', meta: metaKeyOf(post) });
  const latest = useRef({ post, markdown, structuredContent });
  latest.current = { post, markdown, structuredContent };
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  useEffect(() => { try { if (localStorage.getItem('echo_drawer') === '0') setDrawerOpen(false); } catch { /* ignore */ } }, []);
  const toggleDrawer = () => setDrawerOpen(o => { try { localStorage.setItem('echo_drawer', o ? '0' : '1'); } catch { /* ignore */ } return !o; });

  // "Saved · 2s ago" keeps itself fresh.
  useEffect(() => { const t = setInterval(() => tick(n => n + 1), 15_000); return () => clearInterval(t); }, []);

  const save = useCallback(async () => {
    const { post: p, markdown: md, structuredContent: sc } = latest.current;
    const content = sc || md;
    const metaKey = metaKeyOf(p);
    if (content === saved.current.content && p.title === saved.current.title && metaKey === saved.current.meta) { setIsDirty(false); return; }
    setIsSaving(true);
    // Empty string tells the server to clear a field; undefined would mean "leave unchanged".
    const request: PostAutosaveRequest = {
      title: p.title, bodyMarkdown: md, structuredContent: sc, tags: p.tags || [], platformOverrides: p.platformOverrides,
      coverImageUrl: p.coverImageUrl ?? '', metaDescription: p.metaDescription ?? '', canonicalUrl: p.canonicalUrl ?? '', seoImageUrl: p.seoImageUrl ?? '',
    };
    try {
      await postsApi.autosave(p.id, request);
      const now = new Date().toISOString();
      updatePost(p.id, { bodyMarkdown: md, structuredContent: sc, lastAutosavedAt: now, updatedAt: now });
      saved.current = { content, title: p.title, meta: metaKey };
      if (mounted.current) { setLastSaved(new Date()); setSaveError(null); }
    } catch (e) {
      if (mounted.current) setSaveError(errorMessage(e, 'Couldn’t save. Retrying as you type.'));
    } finally {
      if (mounted.current) {
        setIsSaving(false);
        const { post: q, markdown: m2, structuredContent: s2 } = latest.current;
        setIsDirty((s2 || m2) !== saved.current.content || q.title !== saved.current.title || metaKeyOf(q) !== saved.current.meta);
      }
    }
  }, [updatePost]);

  // Debounced autosave whenever the body, title or settings change.
  useEffect(() => {
    const changed = (structuredContent || markdown) !== saved.current.content || post.title !== saved.current.title || metaKeyOf(post) !== saved.current.meta;
    setIsDirty(changed);
    if (!changed) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { void save(); }, 1000);
  }, [markdown, structuredContent, post, save]);

  useImperativeHandle(ref, () => ({
    replaceMarkdown: (text: string) => { setMarkdown(text); void blockRef.current?.replaceMarkdown(text); },
    getMarkdown: () => latest.current.markdown,
    flush: async () => { if (timerRef.current) clearTimeout(timerRef.current); await save(); },
  }), [save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (timerRef.current) clearTimeout(timerRef.current); void save(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  // Title grows with its text.
  useLayoutEffect(() => {
    const el = titleRef.current; if (!el) return;
    el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`;
  }, [post.title]);

  // New, empty posts start with the cursor in the title.
  useEffect(() => { if (!post.title && !post.bodyMarkdown) titleRef.current?.focus(); }, [post.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const startAi = (action: AiToolbarAction) => {
    const sel = blockRef.current?.getSelection();
    if (!sel) { toast.info('Select some text first, then choose an AI action.'); return; }
    const edTop = edRef.current?.getBoundingClientRect().top ?? 0;
    const top = Math.max(0, sel.bottom - edTop + 10);
    setAi({ action, from: sel.from, to: sel.to, original: sel.text, top, status: action === 'change_tone' ? 'tones' : 'loading' });
  };

  const words = wordCountOf(markdown);
  const saveState = saveError ? { cls: 'err', text: saveError }
    : isSaving ? { cls: 'dirty', text: 'Saving…' }
    : isDirty ? { cls: 'dirty', text: 'Unsaved changes' }
    : { cls: '', text: lastSaved ? `Saved · ${timeAgo(lastSaved.toISOString())}` : post.lastAutosavedAt ? `Saved · ${timeAgo(post.lastAutosavedAt)}` : 'Saved' };

  return (
    <>
      <div className="ed-top">
        <button className="btn ghost sm" onClick={onBack} aria-label="Back to posts"><ChevronLeft size={15} /><span className="hide-sm">Posts</span></button>
        <span className={`pill ${statusCls(post)}`}>{statusLabel(post)}</span>
        <span className={`save ${saveState.cls}`} role="status" title={saveState.text}><span className="dot" />{saveState.text}</span>
        <span className="spacer" />
        <button className="btn ghost sm hide-sm" onClick={onOpenHistory}><Clock size={15} />History</button>
        <button className="btn ghost sm" onClick={toggleDrawer} aria-pressed={drawerOpen} aria-label="Post settings"><PanelRight size={15} /><span className="hide-sm">Post settings</span></button>
        <button className="btn sm hide-sm" onClick={onPreview}><Eye size={15} />Preview</button>
        <button className="btn primary sm" onClick={onPublish}>Publish…</button>
      </div>
      <div className="ed-wrap">
        <article className="ed" ref={edRef}>
          <CoverImage url={post.coverImageUrl} onChange={url => updatePost(post.id, { coverImageUrl: url })} />
          <textarea ref={titleRef} className="ed-title" rows={1} aria-label="Title" placeholder="Title" value={post.title}
            onChange={e => updatePost(post.id, { title: e.target.value.replace(/\n/g, ' ') })}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); blockRef.current?.focus(); } }} />
          <BlockEditor key={post.id} editorRef={blockRef} structuredContent={post.structuredContent} markdownContent={post.bodyMarkdown}
            onChange={(sc, md) => { setStructuredContent(sc); setMarkdown(md); }} onAi={startAi} />
          <div className="ed-foot"><span>{words.toLocaleString()} words</span><span>{Math.max(1, Math.round(words / 230))} min read</span><span className="spacer" /><span>Type / for headings, code and images · paste or drop images to add them</span></div>
          {ai && (
            <AiReview postId={post.id} state={ai} context={markdown} onChange={setAi} onClose={() => setAi(null)}
              onAccept={async (text) => {
                const s = ai;
                setAi(null);
                if (timerRef.current) clearTimeout(timerRef.current);
                await save(); // so the "Before AI edit" checkpoint has the latest text
                try { await postsApi.aiCheckpoint(post.id); } catch { /* the edit can still be undone */ }
                await blockRef.current?.replaceRange(s.from, s.to, text);
                toast.success('Change applied', { label: 'Undo', onClick: () => blockRef.current?.undo() });
              }} />
          )}
        </article>
        <EditorDrawer post={post} hidden={!drawerOpen} markdown={markdown} onOpenHistory={onOpenHistory} />
      </div>
    </>
  );
});
