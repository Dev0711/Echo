import { platformMeta } from '@/lib/platforms';

export type MarkState = 'ok' | 'bad' | 'wait';
const STATE_LABEL: Record<MarkState, string> = { ok: 'live', bad: 'failed', wait: 'queued' };

/** The small coloured square that stands for a platform, with an optional status dot. */
export function PlatformMark({ id, state, large }: { id: string; state?: MarkState; large?: boolean }) {
  const p = platformMeta(id);
  const label = state ? `${p.name} · ${STATE_LABEL[state]}` : p.name;
  return (
    <span className={`pm${large ? ' lg' : ''}`} style={{ background: p.color }} title={label} aria-label={label} role="img">
      <span aria-hidden="true">{p.mark}</span>
      {state && <i className={`dot ${state}`} />}
    </span>
  );
}
