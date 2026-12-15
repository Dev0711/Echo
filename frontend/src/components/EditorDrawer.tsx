'use client';
import { useEffect, useState } from 'react';
import { Sparkles, X, Loader2 } from 'lucide-react';
import { postsApi, errorMessage } from '@/lib/api';
import { usePostStore } from '@/lib/store';
import { timeAgo } from '@/lib/dates';
import { toast } from '@/lib/toast';
import type { Post, VersionSummary, VersionReason } from '@/types';

type Tab = 'details' | 'seo' | 'history';
const REASON: Record<VersionReason, string> = {
  AUTO: 'Autosave', MANUAL: 'Saved by you', PUBLISH: 'Published', SCHEDULE: 'Scheduled', PRE_AI: 'Before AI edit', PRE_RESTORE: 'Before restore',
};
const MAX_TAGS = 10;
const cleanTag = (t: string) => t.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-').slice(0, 30);

/** Right-hand panel in the editor: tags, canonical URL, SEO and recent versions. */
export function EditorDrawer({ post, hidden, markdown, onOpenHistory }: { post: Post; hidden: boolean; markdown: string; onOpenHistory: () => void }) {
  const { updatePost } = usePostStore();
  const [tab, setTab] = useState<Tab>('details');
  const [tagInput, setTagInput] = useState('');
  const [tagIdeas, setTagIdeas] = useState<string[]>([]);
  const [busy, setBusy] = useState<'tags' | 'meta' | null>(null);
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const set = (u: Partial<Post>) => updatePost(post.id, u);
  const tags = post.tags || [];

  const addTag = (raw: string) => {
    const t = cleanTag(raw);
    if (!t || tags.includes(t)) return;
    if (tags.length >= MAX_TAGS) { toast.info(`Posts can have up to ${MAX_TAGS} tags.`); return; }
    set({ tags: [...tags, t] });
  };

  const ai = async (action: 'suggest_tags' | 'meta_description') => {
    if (!markdown.trim()) { toast.info('Write some of the post first, then the AI can help.'); return; }
    setBusy(action === 'suggest_tags' ? 'tags' : 'meta');
    try {
      const { data } = await postsApi.aiAssist(post.id, { action, content: `${post.title}\n\n${markdown}` });
      if (action === 'suggest_tags') setTagIdeas((data.items || []).map(cleanTag).filter(t => t && !tags.includes(t)));
      else if (data.result) set({ metaDescription: data.result.trim().slice(0, 300) });
    } catch (e) { toast.error(errorMessage(e, 'The AI request failed. Try again.')); }
    finally { setBusy(null); }
  };

  useEffect(() => {
    if (hidden) return;
    let cancelled = false;
    postsApi.versions(post.id).then(r => { if (!cancelled) setVersions(r.data); }).catch(() => { if (!cancelled) setVersions([]); });
    return () => { cancelled = true; };
  }, [post.id, hidden, tab]);

  const meta = post.metaDescription || '';
  const metaCls = meta.length === 0 ? '' : meta.length <= 160 ? 'ok' : 'warn';
  const host = (() => { try { return post.canonicalUrl ? new URL(post.canonicalUrl).host + new URL(post.canonicalUrl).pathname : ''; } catch { return ''; } })();

  const versionList = (limit: number) => versions === null
    ? <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}><div className="sk" style={{ height: 12, width: '70%' }} /><div className="sk" style={{ height: 12, width: '55%' }} /></div>
    : versions.length === 0 ? <p className="hint">Versions appear here as you write.</p>
    : <div className="timeline">{versions.slice(0, limit).map(v => (
        <div key={v.id} className={`tl${v.pinned ? ' pin' : ''}`}><i /><div>{v.label ? `“${v.label}”` : REASON[v.reason]}<small>{timeAgo(v.savedAt)} · {v.wordCount.toLocaleString()} words{v.pinned ? ' · kept' : ''}</small></div></div>
      ))}</div>;

  return (
    <aside className="drawer" hidden={hidden} aria-label="Post settings">
      <div className="seg" role="tablist" aria-label="Post settings sections">
        {(['details', 'seo', 'history'] as Tab[]).map(t => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>{t === 'seo' ? 'SEO' : t[0].toUpperCase() + t.slice(1)}</button>
        ))}
      </div>

      {tab === 'details' && (
        <>
          <div className="field">
            <div className="counter"><span className="lbl">Tags</span>
              <button className="linkbtn" onClick={() => ai('suggest_tags')} disabled={busy === 'tags'}>{busy === 'tags' ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}Suggest</button></div>
            <div className="chips">
              {tags.map(t => <span key={t} className="chip">{t}<button onClick={() => set({ tags: tags.filter(x => x !== t) })} aria-label={`Remove tag ${t}`}><X size={12} /></button></span>)}
              <input className="chip-input" value={tagInput} placeholder="+ Add tag" aria-label="Add tag"
                onChange={e => setTagInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(tagInput); setTagInput(''); } else if (e.key === 'Backspace' && !tagInput && tags.length) set({ tags: tags.slice(0, -1) }); }}
                onBlur={() => { if (tagInput.trim()) { addTag(tagInput); setTagInput(''); } }} />
            </div>
            {tagIdeas.length > 0 && (
              <div className="chips" aria-label="Suggested tags">
                <span className="hint">Add:</span>
                {tagIdeas.map(t => <button key={t} className="btn sm" onClick={() => { addTag(t); setTagIdeas(ideas => ideas.filter(x => x !== t)); }}>+ {t}</button>)}
              </div>
            )}
            <span className="hint">Dev.to uses the first 4 tags, Hashnode the first 5.</span>
          </div>
          <div className="field">
            <label htmlFor="canonical">Canonical URL</label>
            <input id="canonical" className="input" type="url" placeholder="https://your-blog.dev/post" value={post.canonicalUrl || ''} onChange={e => set({ canonicalUrl: e.target.value })} />
            <span className="hint">If this post first appeared on your own site, put its address here. Other platforms will point back to it.</span>
          </div>
          {metaField()}
          <div className="field"><span className="lbl">Recent versions</span>{versionList(3)}<button className="linkbtn" style={{ alignSelf: 'flex-start' }} onClick={onOpenHistory}>Open full history</button></div>
        </>
      )}

      {tab === 'seo' && (
        <>
          {metaField()}
          <div className="field">
            <span className="lbl">Google preview</span>
            <div className="serp"><span className="u">{host || 'your-site.dev › blog'}</span><span className="t">{post.title || 'Untitled'}</span><span className="d">{meta || 'Add a meta description to control the text shown here.'}</span></div>
          </div>
          <div className="field">
            <label htmlFor="seoimg">Social image URL</label>
            <input id="seoimg" className="input" type="url" placeholder="Uses the cover image if empty" value={post.seoImageUrl || ''} onChange={e => set({ seoImageUrl: e.target.value })} />
            <span className="hint">Shown when the link is shared on X, LinkedIn or Slack.</span>
          </div>
        </>
      )}

      {tab === 'history' && (
        <div className="field">
          <span className="lbl">Versions</span>
          {versionList(12)}
          <button className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={onOpenHistory}>Compare and restore…</button>
        </div>
      )}
    </aside>
  );

  function metaField() {
    return (
      <div className="field">
        <div className="counter"><label htmlFor="meta" className="lbl">Meta description</label>
          <button className="linkbtn" onClick={() => ai('meta_description')} disabled={busy === 'meta'}>{busy === 'meta' ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}Write it for me</button></div>
        <textarea id="meta" className="input" rows={3} value={meta} placeholder="One or two sentences about the post" onChange={e => set({ metaDescription: e.target.value })} />
        <div className="counter"><span>Shown in Google and link previews</span><span className={metaCls}>{meta.length} / 160</span></div>
      </div>
    );
  }
}
