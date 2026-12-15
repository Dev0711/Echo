'use client';
import { useState } from 'react';
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { postsApi, errorMessage } from '@/lib/api';
import { copyRich, copyText, escapeHtml, markdownToHtml } from '@/lib/copy';
import { platformMeta } from '@/lib/platforms';
import { toast } from '@/lib/toast';
import { PlatformMark } from './PlatformMark';
import type { Post } from '@/types';

interface Props {
  platform: 'medium' | 'hackernoon' | 'dzone' | string;
  post: Post;
  markdown: string;
  /** The post's live address (canonical or first published link), if it has one. */
  liveUrl: string | null;
  onPosted: (post: Post) => void;
}

/**
 * Step-by-step for a site without a publishing API. Medium can import a live post by its link;
 * HackerNoon and DZone take pasted Markdown. "Mark as posted" records it so it shows in Posts.
 */
export function ManualSteps({ platform, post, markdown, liveUrl, onPosted }: Props) {
  const meta = platformMeta(platform);
  const status = post.platforms?.[platform];
  const done = status?.status === 'PUBLISHED';
  const [url, setUrl] = useState('');
  const [saving, setSaving] = useState(false);

  const copyLink = async () => { if (liveUrl && await copyText(liveUrl)) toast.success('Link copied'); else toast.error('Copy blocked. Select the link and copy it.'); };
  const copyPost = async () => {
    const ok = await copyRich(`<h1>${escapeHtml(post.title)}</h1>${markdownToHtml(markdown)}`, `${post.title}\n\n${markdown}`);
    if (ok) toast.success('Post copied with its formatting'); else toast.error('Copy blocked. Select the text in Preview and copy it.');
  };
  const copyMarkdown = async () => {
    const ok = await copyText(`# ${post.title}\n\n${markdown}`);
    if (ok) toast.success('Markdown copied'); else toast.error('Copy blocked. Select the text in Preview and copy it.');
  };
  const markPosted = async () => {
    setSaving(true);
    try { const { data } = await postsApi.markPosted(post.id, platform, url.trim() || undefined); onPosted(data); toast.success(`Marked as posted on ${meta.name}`); }
    catch (e) { toast.error(errorMessage(e, 'Could not save that.')); }
    finally { setSaving(false); }
  };

  const linkRow = liveUrl && (
    <div><code className="mono-inline" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>{liveUrl}</code>
      <button className="btn sm" onClick={copyLink}><Copy size={13} />Copy link</button></div>
  );

  return (
    <div className="manual">
      <div className="manual-h"><PlatformMark id={platform} state={done ? 'ok' : undefined} /><b>{meta.name}</b><span className="spacer" />
        {done && <span className="done"><Check size={14} />Posted{status?.url && <a className="btn ghost sm" href={status.url} target="_blank" rel="noopener noreferrer" aria-label={`Open on ${meta.name}`}><ExternalLink size={13} /></a>}</span>}
      </div>
      {!done && (
        <>
          {platform === 'medium' ? (
            liveUrl ? (
              <ol>
                <li>Copy your post’s link.{linkRow}</li>
                <li>Open Medium’s import page, paste the link and click <b>Import</b>. Medium copies the post and notes where it first appeared, so search engines don’t treat it as a duplicate.
                  <div><a className="btn sm" href="https://medium.com/p/import" target="_blank" rel="noopener noreferrer">Open Medium import <ExternalLink size={13} /></a></div></li>
                <li>Check the draft on Medium and click Publish.</li>
              </ol>
            ) : (
              <ol>
                <li>Copy the post. Headings, links, lists and code keep their formatting.<div><button className="btn sm" onClick={copyPost}><Copy size={13} />Copy post</button></div></li>
                <li>Start a new story on Medium and paste.<div><a className="btn sm" href="https://medium.com/new-story" target="_blank" rel="noopener noreferrer">Open Medium <ExternalLink size={13} /></a></div></li>
                <li>Check it and click Publish.</li>
              </ol>
            )
          ) : (
            <ol>
              <li>Copy the post as Markdown.<div><button className="btn sm" onClick={copyMarkdown}><Copy size={13} />Copy Markdown</button></div></li>
              <li>Open the {meta.name} editor and paste.<div><a className="btn sm" href={meta.submitUrl} target="_blank" rel="noopener noreferrer">{meta.submitLabel} <ExternalLink size={13} /></a></div></li>
              {liveUrl && <li>In the story settings, set the canonical (original) link to your post.{linkRow}</li>}
              <li>Add tags and submit it. {meta.name}’s editors review it before it goes live.</li>
            </ol>
          )}
          {platform === 'medium' && liveUrl && <span className="alt">Import not working? <button className="linkbtn" onClick={copyPost}>Copy the formatted post</button> and paste it into a new story instead.</span>}
          <div className="keyrow">
            <input className="input" placeholder={`Paste the ${meta.name} link (optional)`} aria-label={`${meta.name} link`} value={url} onChange={e => setUrl(e.target.value)} />
            <button className="btn" onClick={markPosted} disabled={saving}>{saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}Mark as posted</button>
          </div>
        </>
      )}
    </div>
  );
}
