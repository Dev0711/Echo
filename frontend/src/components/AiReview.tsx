'use client';
import { useEffect, useMemo } from 'react';
import { Sparkles, Loader2 } from 'lucide-react';
import { postsApi, errorMessage } from '@/lib/api';
import { wordDiff } from '@/lib/diff';
import type { AiToolbarAction } from './BlockEditor';

export interface AiReviewState {
  action: AiToolbarAction;
  option?: string;
  from: number;
  to: number;
  original: string;
  /** Offset from the top of the writing column, just under the selection. */
  top: number;
  status: 'tones' | 'loading' | 'ready' | 'error';
  result?: string;
  error?: string;
}

const LABEL: Record<AiToolbarAction, string> = {
  improve: 'Improve', shorten: 'Shorten', expand: 'Expand', fix_grammar: 'Fix grammar', change_tone: 'Tone',
};
const TONES = ['professional', 'casual', 'friendly', 'confident', 'concise'];
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

interface Props {
  postId: string;
  state: AiReviewState;
  context: string;
  onChange: (s: AiReviewState) => void;
  onAccept: (text: string) => void;
  onClose: () => void;
}

/**
 * Shows an AI suggestion as a red/green change under the selected text. Nothing in the post
 * changes until the writer accepts it (⌘/Ctrl+Enter); Esc discards it.
 */
export function AiReview({ postId, state, context, onChange, onAccept, onClose }: Props) {
  useEffect(() => {
    if (state.status !== 'loading') return;
    let cancelled = false;
    postsApi.aiAssist(postId, { action: state.action, content: state.original, context, option: state.option })
      .then(({ data }) => {
        if (cancelled) return;
        const text = (data.result || '').trim();
        onChange(text ? { ...state, status: 'ready', result: text } : { ...state, status: 'error', error: 'The AI returned nothing. Try again.' });
      })
      .catch(e => { if (!cancelled) onChange({ ...state, status: 'error', error: errorMessage(e, 'The AI request failed. Try again.') }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.status, state.action, state.option]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && state.status === 'ready' && state.result) { e.preventDefault(); onAccept(state.result); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [state, onAccept, onClose]);

  const diff = useMemo(() => (state.result ? wordDiff(state.original, state.result) : []), [state.original, state.result]);
  const unchanged = state.status === 'ready' && diff.every(t => t.type === 'same');
  const title = state.option ? `${LABEL[state.action]}: ${state.option}` : LABEL[state.action];
  const retry = () => onChange({ ...state, status: 'loading', result: undefined, error: undefined });

  return (
    <div className="ai-review" style={{ top: state.top }} role="dialog" aria-label={`AI suggestion: ${title}`}>
      <div className="acts">
        <span className="what"><Sparkles size={14} />{title}</span>
        {state.status === 'ready' && <span className="hint">{words(state.original)} → {words(state.result || '')} words</span>}
      </div>

      {state.status === 'tones' && (
        <>
          <span className="hint">Rewrite the selected text in which tone?</span>
          <div className="tones">{TONES.map(t => <button key={t} className="btn sm" onClick={() => onChange({ ...state, option: t, status: 'loading' })}>{t[0].toUpperCase() + t.slice(1)}</button>)}</div>
        </>
      )}
      {state.status === 'loading' && <span className="hint" style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Loader2 size={14} className="animate-spin" />Writing a suggestion…</span>}
      {state.status === 'error' && <div className="status-line bad" role="alert">{state.error}</div>}
      {state.status === 'ready' && (
        unchanged
          ? <div className="status-line ok">Looks good already. The AI suggested no changes.</div>
          : <div className="diff" aria-label="Suggested change">{diff.map((t, i) => t.type === 'same' ? <span key={i}>{t.text} </span> : t.type === 'removed' ? <del key={i}>{t.text} </del> : <ins key={i}>{t.text} </ins>)}</div>
      )}

      <div className="acts">
        <span className="hint">The post only changes when you accept.</span>
        <span className="spacer" />
        {(state.status === 'ready' || state.status === 'error') && <button className="btn ghost sm" onClick={retry}>Try again</button>}
        <button className="btn sm" onClick={onClose}>Discard<kbd>Esc</kbd></button>
        {state.status === 'ready' && !unchanged && <button className="btn primary sm" onClick={() => onAccept(state.result!)}>Accept<kbd>⌘↵</kbd></button>}
      </div>
    </div>
  );
}
