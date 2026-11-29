'use client';
import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ChevronLeft } from 'lucide-react';
import type { Post } from '@/types';

type Target = 'devto' | 'hashnode' | 'medium';
const TABS: [Target, string][] = [['devto', 'Dev.to'], ['hashnode', 'Hashnode'], ['medium', 'Medium']];
const slug = (t: string) => (t || 'untitled').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'untitled';

/** Shows the post roughly as each platform will render it, on desktop or phone width. */
export function PreviewScreen({ post, markdown, onBack, onPublish }: { post: Post; markdown: string; onBack: () => void; onPublish: () => void }) {
  const [target, setTarget] = useState<Target>('devto');
  const [device, setDevice] = useState<'desk' | 'mobile'>('desk');
  const tags = post.tags || [];
  const s = slug(post.title);
  const url = { devto: `dev.to/you/${s}`, hashnode: `you.hashnode.dev/${s}`, medium: `medium.com/@you/${s}` }[target];
  const tagLine = target === 'devto' ? tags.slice(0, 4).map(t => `#${t}`).join(' ') : target === 'hashnode' ? tags.slice(0, 5).join(' · ') : '';
  const minutes = Math.max(1, Math.round(markdown.split(/\s+/).filter(Boolean).length / 230));
  const note = target === 'devto'
    ? `Dev.to shows only the first 4 tags${tags.length > 4 ? `, so “${tags.slice(4).join('”, “')}” won’t appear` : ''}.${post.canonicalUrl ? ' A canonical link back to your original is added.' : ''}`
    : target === 'hashnode' ? 'Hashnode shows up to 5 tags under the title.'
    : 'Medium is published by hand: in the Publish dialog, copy the post or import it from its live URL.';

  return (
    <>
      <div className="ed-top">
        <button className="btn ghost sm" onClick={onBack}><ChevronLeft size={15} />Back to editing</button>
        <span className="spacer" />
        <button className="btn primary sm" onClick={onPublish}>Publish…</button>
      </div>
      <div className="pv-bar">
        <div className="seg" role="tablist" aria-label="Platform">
          {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={target === id} onClick={() => setTarget(id)}>{label}</button>)}
        </div>
        <span className="spacer" />
        <div className="seg" role="tablist" aria-label="Device">
          <button role="tab" aria-selected={device === 'desk'} onClick={() => setDevice('desk')}>Desktop</button>
          <button role="tab" aria-selected={device === 'mobile'} onClick={() => setDevice('mobile')}>Mobile</button>
        </div>
      </div>
      <div className="pv-stage">
        <div className={`pv-frame${device === 'mobile' ? ' mobile' : ''}`}>
          <div className="pv-chrome" aria-hidden="true"><i /><i /><i /><span>{url}</span></div>
          <div className={`pv-body pv-${target}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {post.coverImageUrl && <div className="pv-cover"><img src={post.coverImageUrl} alt="" /></div>}
            <h1>{post.title || 'Untitled'}</h1>
            <div className="pv-tags">{target === 'medium' ? `${minutes} min read` : tagLine || <span style={{ opacity: .6 }}>No tags</span>}</div>
            <div className="pv-md">
              {markdown.trim()
                ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{markdown}</ReactMarkdown>
                : <p style={{ opacity: .6 }}>Nothing written yet.</p>}
            </div>
          </div>
        </div>
        <p className="pv-note">{note}</p>
      </div>
    </>
  );
}
