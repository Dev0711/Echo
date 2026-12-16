'use client';
import { useMemo, useState } from 'react';
import { Search, Trash2, RotateCw, CalendarX } from 'lucide-react';
import { gradientFor, isDraft, needsAttention, platformStates, statusPill, whenLabel } from '@/lib/postDisplay';
import { PlatformMark } from './PlatformMark';
import { GitHubDraft } from './GitHubDraft';
import type { PostSummary } from '@/types';

type Tab = 'all' | 'drafts' | 'scheduled' | 'published' | 'attention';

interface Props {
  posts: PostSummary[];
  isLoading: boolean;
  onOpen: (post: PostSummary) => void;
  onCreate: () => void;
  onDelete: (post: PostSummary) => void;
  onRetryFailed: (post: PostSummary) => void;
  onUnschedule: (post: PostSummary) => void;
}

export function PostsView({ posts, isLoading, onOpen, onCreate, onDelete, onRetryFailed, onUnschedule }: Props) {
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => ({
    all: posts.length,
    drafts: posts.filter(isDraft).length,
    scheduled: posts.filter(p => p.status === 'SCHEDULED').length,
    published: posts.filter(p => ['PUBLISHED', 'PARTIALLY_PUBLISHED'].includes(p.status)).length,
    attention: posts.filter(needsAttention).length,
  }), [posts]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return posts.filter(p => {
      if (tab === 'drafts' && !isDraft(p)) return false;
      if (tab === 'scheduled' && p.status !== 'SCHEDULED') return false;
      if (tab === 'published' && !['PUBLISHED', 'PARTIALLY_PUBLISHED'].includes(p.status)) return false;
      if (tab === 'attention' && !needsAttention(p)) return false;
      if (!q) return true;
      return (p.title || '').toLowerCase().includes(q) || (p.tags || []).some(t => t.toLowerCase().includes(q));
    });
  }, [posts, tab, query]);

  const tabs: { id: Tab; label: string }[] = [
    { id: 'all', label: 'All' }, { id: 'drafts', label: 'Drafts' }, { id: 'scheduled', label: 'Scheduled' }, { id: 'published', label: 'Published' },
    ...(counts.attention > 0 ? [{ id: 'attention' as Tab, label: 'Needs attention' }] : []),
  ];

  const emptyCopy: Record<Tab, string> = {
    all: '', drafts: 'Posts you start show up here until you publish them.',
    scheduled: 'Schedule a post from the Publish dialog and it shows up here.',
    published: 'Posts you publish show up here with a link to each platform.',
    attention: 'Nothing needs your attention.',
  };

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>Posts</h1><p>Write once, publish to your developer communities.</p></div>
        <span className="spacer" />
        <GitHubDraft onOpen={onOpen} />
      </div>

      {isLoading && posts.length === 0 ? (
        <div className="list" aria-busy="true" aria-label="Loading posts">
          {[0, 1, 2].map(i => (
            <div key={i} className="row" style={{ cursor: 'default' }}>
              <div className="sk" style={{ width: 88, aspectRatio: '16/10', maxWidth: '100%' }} />
              <div className="row-body" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div className="sk" style={{ height: 14, width: '55%' }} /><div className="sk" style={{ height: 12, width: '85%' }} /><div className="sk" style={{ height: 10, width: '30%' }} />
              </div>
            </div>
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="empty">
          <h3>Your first post starts here</h3>
          <p>Write it once in Echo, then publish it to Dev.to and Hashnode in one step.</p>
          <button className="btn primary" onClick={onCreate}>Write your first post</button>
        </div>
      ) : (
        <>
          <div className="toolbar">
            <div className="tabs" role="tablist" aria-label="Filter posts">
              {tabs.map(t => (
                <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={t.id === 'attention' ? 'attn' : undefined}>
                  {t.label}<span className="n">{counts[t.id]}</span>
                </button>
              ))}
            </div>
            <label className="search"><Search size={15} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search title or tag" aria-label="Search posts" /></label>
          </div>

          {visible.length === 0 ? (
            <div className="empty">
              <h3>{query ? 'No matches' : 'Nothing here yet'}</h3>
              <p>{query ? `No post title or tag matches “${query}”.` : emptyCopy[tab]}</p>
              {!query && tab !== 'attention' && <button className="btn primary" onClick={onCreate}>New post</button>}
            </div>
          ) : (
            <div className="list">
              {visible.map(post => {
                const pill = statusPill(post);
                const states = platformStates(post);
                const label = post.tags?.[0] ? `#${post.tags[0]}` : '';
                return (
                  <div key={post.id} className="row" role="link" tabIndex={0} aria-label={`Open ${post.title || 'Untitled'}`}
                    onClick={() => onOpen(post)} onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(post); }}>
                    <div className={`thumb${post.coverImageUrl ? ' img' : ''}`} style={post.coverImageUrl ? undefined : { background: gradientFor(post.id) }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {post.coverImageUrl ? <img src={post.coverImageUrl} alt="" /> : label}
                    </div>
                    <div className="row-body">
                      <p className={`row-title${post.title ? '' : ' untitled'}`}>{post.title || 'Untitled'}</p>
                      <p className="row-ex">{post.excerpt || <span className="muted">No text yet</span>}</p>
                      <div className="row-meta"><span className={`pill ${pill.cls}`}>{pill.label}</span><span>{whenLabel(post)}</span><span>·</span><span>{post.wordCount.toLocaleString()} words</span></div>
                    </div>
                    {states.length > 0 && <div className="plats">{states.map(([id, st]) => <PlatformMark key={id} id={id} state={st} />)}</div>}
                    <div className="row-acts" onClick={e => e.stopPropagation()}>
                      {needsAttention(post) && <button className="icon-btn" onClick={() => onRetryFailed(post)} aria-label="Retry failed platforms" title="Retry failed platforms"><RotateCw size={14} /></button>}
                      {post.status === 'SCHEDULED' && <button className="icon-btn" onClick={() => onUnschedule(post)} aria-label="Cancel schedule" title="Cancel schedule"><CalendarX size={14} /></button>}
                      <button className="icon-btn danger" onClick={() => onDelete(post)} aria-label={`Delete ${post.title || 'Untitled'}`} title="Delete"><Trash2 size={14} /></button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
