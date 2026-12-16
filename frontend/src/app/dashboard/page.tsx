'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { auth } from '@/lib/auth';
import { parseServerDate } from '@/lib/dates';
import { statusPill } from '@/lib/postDisplay';
import { usePostStore } from '@/lib/store';
import { postsApi, credentialsApi, errorMessage } from '@/lib/api';
import { API_BASE_URL } from '@/lib/config';
import { toast } from '@/lib/toast';
import { AUTO_PLATFORMS, platformMeta } from '@/lib/platforms';
import { currentTheme, setTheme } from '@/lib/theme';
import { AppShell, type NavView } from '@/components/AppShell';
import { CommandPalette, type Command } from '@/components/CommandPalette';
import { PostsView } from '@/components/PostsView';
import { CalendarView } from '@/components/CalendarView';
import { ConnectionsView } from '@/components/ConnectionsView';
import { AnalyticsDashboard } from '@/components/AnalyticsDashboard';
import { Editor, type EditorHandle } from '@/components/Editor';
import { PreviewScreen } from '@/components/PreviewScreen';
import { PublishDialog } from '@/components/PublishDialog';
import { VersionHistoryPanel } from '@/components/VersionHistoryPanel';
import { Pencil, Moon, Send, FileText, ArrowRight, Loader2 } from 'lucide-react';
import type { PostSummary } from '@/types';

/** Screens live in the URL hash so Back/Forward and reloads work: #posts, #edit/<id>, #preview/<id>… */
type Route = { view: NavView } | { view: 'edit' | 'preview'; id: string };

function parseHash(hash: string): Route {
  const [view, id] = hash.replace(/^#/, '').split('/');
  if ((view === 'edit' || view === 'preview') && id) return { view, id };
  if (view === 'calendar' || view === 'analytics' || view === 'connections') return { view };
  return { view: 'posts' };
}
const go = (hash: string) => { if (window.location.hash !== hash) window.location.hash = hash; };
const UNDO_MS = 6000;

export default function DashboardPage() {
  const [route, setRoute] = useState<Route>({ view: 'posts' });
  const [connected, setConnected] = useState<Record<string, boolean>>({});
  const [platformSettings, setPlatformSettings] = useState<Record<string, Record<string, string>>>({});
  const [creating, setCreating] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [showPublish, setShowPublish] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [liveMarkdown, setLiveMarkdown] = useState('');
  const [detailError, setDetailError] = useState<{ id: string; message: string } | null>(null);
  const { posts, setPosts, addPost, updatePost, removePost, isLoading, setLoading, currentPost, setCurrentPost } = usePostStore();
  const editorRef = useRef<EditorHandle>(null);
  const pendingDeletes = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  const currentId = route.view === 'edit' || route.view === 'preview' ? route.id : null;
  const current = currentPost?.id === currentId ? currentPost : null;

  // ── Loading ─────────────────────────────────────────────────────────────
  const loadPosts = useCallback(async () => {
    setLoading(true);
    try { setPosts((await postsApi.getSummaries()).data.filter(p => !pendingDeletes.current.has(p.id))); }
    catch (e) { toast.error(errorMessage(e, 'Could not load your posts.')); }
    finally { setLoading(false); }
  }, [setLoading, setPosts]);

  useEffect(() => {
    if (!auth.isAuthenticated()) { window.location.href = '/login'; return; }
    const onHash = () => setRoute(parseHash(window.location.hash));
    onHash();
    window.addEventListener('hashchange', onHash);
    void loadPosts();
    credentialsApi.getAll()
      .then(res => {
        setConnected(Object.fromEntries(res.data.map(s => [s.platform, !!s.connected])));
        setPlatformSettings(Object.fromEntries(res.data.filter(s => s.settings).map(s => [s.platform, s.settings as Record<string, string>])));
      })
      .catch(() => { /* connection status is optional */ });
    return () => window.removeEventListener('hashchange', onHash);
  }, [loadPosts]);

  useEffect(() => {
    setCurrentPost(null);
    setDetailError(null);
    setLiveMarkdown('');
    setShowPublish(false);
    setShowHistory(false);
    if (!currentId || pendingDeletes.current.has(currentId)) return;
    const request = new AbortController();
    postsApi.getById(currentId, request.signal)
      .then(({ data }) => { if (!request.signal.aborted) setCurrentPost(data); })
      .catch(e => {
        if (!request.signal.aborted) setDetailError({ id: currentId, message: errorMessage(e, 'Could not load this post.') });
      });
    return () => request.abort();
  }, [currentId, setCurrentPost]);

  // Poll only delivery metadata so a background response cannot replace editor content.
  const tracking = useMemo(() => {
    const active = new Map<string, Pick<PostSummary, 'id' | 'status' | 'scheduledAt'>>(posts.map(p => [p.id, p]));
    if (current) active.set(current.id, current);
    return JSON.stringify([...active.values()]
      .filter(p => ['QUEUED', 'PUBLISHING', 'SCHEDULED'].includes(p.status))
      .map(p => [p.id, p.status, p.scheduledAt]));
  }, [posts, current]);

  useEffect(() => {
    const entries: [string, string, string | null][] = JSON.parse(tracking);
    if (!entries.length) return;
    const controller = new AbortController();
    const interval = entries.some(([, status]) => status !== 'SCHEDULED') ? 3000 : 30000;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      await Promise.allSettled(entries.map(async ([id, status, scheduledAt]) => {
        if (status === 'SCHEDULED' && (parseServerDate(scheduledAt)?.getTime() ?? 0) > Date.now()) return;
        const { data } = await postsApi.delivery(id, controller.signal);
        if (controller.signal.aborted) return;
        const editor = usePostStore.getState().currentPost;
        const { canonicalUrl, ...delivery } = data;
        if (editor?.id === id && !editor.canonicalUrl && canonicalUrl) updatePost(id, data);
        else updatePost(id, delivery);
      }));
      if (!controller.signal.aborted) timer = setTimeout(refresh, interval);
    };
    timer = setTimeout(refresh, interval);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [tracking, updatePost]);

  // ── Actions ─────────────────────────────────────────────────────────────
  const openPost = useCallback((p: PostSummary) => go(`#edit/${p.id}`), []);

  const newPost = useCallback(async () => {
    if (creating) return;
    setCreating(true);
    try {
      const { data } = await postsApi.create({ title: '', bodyMarkdown: '', tags: [] });
      addPost(data); go(`#edit/${data.id}`);
    } catch (e) { toast.error(errorMessage(e, 'Could not start a new post.')); }
    finally { setCreating(false); }
  }, [creating, addPost]);

  /** Deletes after a short delay so the toast's Undo can bring the post back. */
  const deletePost = useCallback((p: PostSummary) => {
    removePost(p.id);
    if (currentId === p.id) go('#posts');
    const timer = setTimeout(async () => {
      try { await postsApi.remove(p.id); }
      catch (e) { addPost(p); toast.error(errorMessage(e, 'Could not delete the post. It’s back in your list.')); }
      finally { pendingDeletes.current.delete(p.id); }
    }, UNDO_MS);
    pendingDeletes.current.set(p.id, timer);
    const name = p.title || 'Untitled';
    toast.success(`Deleted “${name.length > 34 ? `${name.slice(0, 34)}…` : name}”`, {
      label: 'Undo',
      onClick: () => {
        clearTimeout(pendingDeletes.current.get(p.id)); pendingDeletes.current.delete(p.id);
        const list = usePostStore.getState().posts;
        setPosts([...list.filter(post => post.id !== p.id), p].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')));
      },
    });
  }, [removePost, addPost, setPosts, currentId]);

  // Deletes still waiting for their Undo window go through if the tab closes.
  useEffect(() => {
    const flush = () => {
      const token = auth.getToken();
      pendingDeletes.current.forEach((t, id) => {
        clearTimeout(t);
        void fetch(`${API_BASE_URL}/posts/${id}`, { method: 'DELETE', keepalive: true, headers: token ? { Authorization: `Bearer ${token}` } : {} });
      });
      pendingDeletes.current.clear();
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  const unschedule = useCallback(async (p: PostSummary) => {
    try { const { data } = await postsApi.unschedule(p.id); updatePost(p.id, data); toast.success('Schedule cancelled. It’s back in your drafts.'); }
    catch (e) { toast.error(errorMessage(e)); }
  }, [updatePost]);

  const retryFailed = useCallback(async (p: PostSummary) => {
    const failed = Object.entries(p.platforms || {}).filter(([, s]) => s?.status === 'FAILED').map(([id]) => id);
    if (!failed.length) return;
    const uncertain = failed.filter(id => p.platforms[id].error?.includes('Check the '));
    if (uncertain.length && !window.confirm(
      'Delivery was interrupted. Check ' + uncertain.map(id => platformMeta(id).name).join(', ') +
      ' for an existing article first. Retry publishing now?'
    )) return;
    try {
      await postsApi.publish(p.id, { platforms: failed });
      toast.info(`Retrying ${failed.map(id => platformMeta(id).name).join(' and ')}…`);
      updatePost(p.id, { status: "QUEUED" });
    } catch (e) { toast.error(errorMessage(e, 'Retry failed.')); }
  }, [updatePost]);

  const flushEditor = useCallback(async () => { await editorRef.current?.flush(); }, []);
  const backFromEditor = useCallback(async () => {
    const hash = window.location.hash;
    await flushEditor();
    if (window.location.hash === hash) go('#posts');
  }, [flushEditor]);
  const openPublish = useCallback(async () => {
    if (!current) return;
    setLiveMarkdown(editorRef.current?.getMarkdown() ?? current.bodyMarkdown ?? '');
    await flushEditor();
    setShowPublish(true);
  }, [current, flushEditor]);
  const openPreview = useCallback(async () => {
    if (!current) return;
    setLiveMarkdown(editorRef.current?.getMarkdown() ?? current.bodyMarkdown ?? '');
    await flushEditor();
    go(`#preview/${current.id}`);
  }, [current, flushEditor]);
  const openHistory = useCallback(() => {
    setLiveMarkdown(editorRef.current?.getMarkdown() ?? current?.bodyMarkdown ?? '');
    setShowHistory(true);
  }, [current]);

  // ── Keyboard: ⌘K palette, N new post ────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(o => !o); return; }
      const t = e.target as HTMLElement | null;
      const typing = !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'n' && !paletteOpen && !showPublish) { e.preventDefault(); void newPost(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newPost, paletteOpen, showPublish]);

  const commands = useMemo<Command[]>(() => {
    return [
      { id: 'new', group: 'Actions', label: 'New post', hint: 'N', icon: <Pencil size={16} />, run: () => { void newPost(); } },
      { id: 'theme', group: 'Actions', label: `Switch to ${currentTheme() === 'dark' ? 'light' : 'dark'} mode`, icon: <Moon size={16} />, run: () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark') },
      ...(current ? [{ id: 'publish', group: 'Actions', label: `Publish “${current.title || 'Untitled'}”`, icon: <Send size={16} />, run: () => { void openPublish(); } }] : []),
      ...posts.map(p => ({ id: `post-${p.id}`, group: 'Posts', label: p.title || 'Untitled', hint: statusPill(p).label, icon: <FileText size={16} />, run: () => openPost(p) })),
      ...(['posts', 'calendar', 'analytics', 'connections'] as NavView[]).map(v => ({
        id: `go-${v}`, group: 'Go to', label: v[0].toUpperCase() + v.slice(1), icon: <ArrowRight size={16} />, run: () => go(`#${v}`),
      })),
    ];
  }, [posts, current, newPost, openPublish, openPost]);

  // ── Render ──────────────────────────────────────────────────────────────
  const counts = {
    posts: posts.length,
    scheduled: posts.filter(p => p.status === 'SCHEDULED').length,
    connected: AUTO_PLATFORMS.filter(p => connected[p.id]).length,
    total: AUTO_PLATFORMS.length,
  };
  const active: NavView = route.view === 'edit' || route.view === 'preview' ? 'posts' : route.view;

  let screen: React.ReactNode;
  if (route.view === 'edit' || route.view === 'preview') {
    if (!current) {
      screen = detailError?.id === currentId || pendingDeletes.current.has(route.id)
        ? <div className="page"><div className="empty"><h3>Could not open post</h3><p>{detailError?.id === currentId ? detailError.message : 'This post was deleted.'}</p><button className="btn primary" onClick={() => go('#posts')}>Back to posts</button></div></div>
        : <div className="page" style={{ display: 'grid', placeItems: 'center', minHeight: '50vh' }}><Loader2 className="animate-spin" style={{ color: 'var(--fg-3)' }} /></div>;
    } else if (route.view === 'preview') {
      screen = <PreviewScreen hasBlog={!!connected.github} blogUrl={platformSettings.github?.postUrl} post={current} markdown={liveMarkdown || current.bodyMarkdown || ''} onBack={() => go(`#edit/${current.id}`)} onPublish={() => { setLiveMarkdown(liveMarkdown || current.bodyMarkdown || ''); setShowPublish(true); }} />;
    } else {
      screen = <Editor key={current.id} ref={editorRef} post={current} onBack={backFromEditor} onPreview={openPreview} onPublish={openPublish} onOpenHistory={openHistory} />;
    }
  } else if (route.view === 'calendar') screen = <CalendarView posts={posts} onOpen={openPost} />;
  else if (route.view === 'analytics') screen = <AnalyticsDashboard />;
  else if (route.view === 'connections') screen = <ConnectionsView connected={connected} settings={platformSettings} onChanged={(id, on, st) => {
    setConnected(c => ({ ...c, [id]: on }));
    setPlatformSettings(c => { const n = { ...c }; if (st) n[id] = st; else delete n[id]; return n; });
  }} />;
  else screen = <PostsView posts={posts} isLoading={isLoading} onOpen={openPost} onCreate={newPost} onDelete={deletePost} onRetryFailed={retryFailed} onUnschedule={unschedule} />;

  return (
    <AppShell active={active} counts={counts} creating={creating} onNavigate={v => go(`#${v}`)} onNewPost={newPost} onOpenPalette={() => setPaletteOpen(true)}>
      {screen}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
      {current && (
        <>
          <PublishDialog open={showPublish} onOpenChange={setShowPublish} post={current} connected={connected} markdown={liveMarkdown} blogSettings={platformSettings.github}
            flush={flushEditor} onConnect={() => go('#connections')} onPostUpdated={p => updatePost(p.id, p)} />
          <VersionHistoryPanel postId={current.id} currentMarkdown={liveMarkdown} isOpen={showHistory} onClose={() => setShowHistory(false)}
            onRestored={restored => { updatePost(restored.id, restored); editorRef.current?.replaceMarkdown(restored.bodyMarkdown || ''); }} />
        </>
      )}
    </AppShell>
  );
}
