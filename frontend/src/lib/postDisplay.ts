import type { PostSummary, PlatformStatus } from '@/types';
import type { MarkState } from '@/components/PlatformMark';
import { timeAgo, formatDateTime } from './dates';

const GRADIENTS: [string, string][] = [
  ['#2f4ad0', '#5b74ff'], ['#0c8c3c', '#3fbf7f'], ['#a15c00', '#e7a54a'], ['#c22f2f', '#f07a7a'],
  ['#24292f', '#5d6673'], ['#6b3fd1', '#a88bff'], ['#0f6e8c', '#43b3d6'],
];

/** A stable cover colour for posts without a cover image. */
export function gradientFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  const [a, b] = GRADIENTS[h % GRADIENTS.length];
  return `linear-gradient(135deg, ${a}, ${b})`;
}

export const hasFailedPlatform = (p: Pick<PostSummary, 'status' | 'platforms'>) => Object.values(p.platforms || {}).some(s => s?.status === 'FAILED');
export const needsAttention = (p: Pick<PostSummary, 'status' | 'platforms'>) => p.status === 'PARTIALLY_PUBLISHED' || p.status === 'FAILED' || (p.status === 'PUBLISHED' && hasFailedPlatform(p));
export const isDraft = (p: Pick<PostSummary, 'status' | 'platforms'>) => p.status === 'DRAFT' || p.status === 'READY';

/** Platforms this post has been sent to (or is queued for), with a status dot. */
export function platformStates(p: PostSummary): [string, MarkState][] {
  if (p.status === 'SCHEDULED') return (p.scheduledPlatforms || []).map(id => [id, 'wait']);
  return (Object.entries(p.platforms || {}) as [string, PlatformStatus][])
    .filter(([, s]) => s && s.status !== 'NOT_STARTED')
    .map(([id, s]) => [id, s.status === 'PUBLISHED' || s.status === 'MANUAL_REQUIRED' ? 'ok' : s.status === 'FAILED' ? 'bad' : 'wait']);
}

export function statusPill(p: Pick<PostSummary, 'status' | 'platforms'>): { cls: string; label: string } {
  if (p.status === 'QUEUED') {
    const retry = Object.values(p.platforms || {}).find(s => s?.status === 'RETRYING');
    return { cls: 'sched', label: retry ? 'Retry queued' : 'Queued' };
  }
  if (p.status === 'PUBLISHING') return { cls: 'sched', label: 'Publishing' };
  if (p.status === 'PARTIALLY_PUBLISHED') return { cls: 'fail', label: 'Partially published' };
  if (needsAttention(p)) {
    const n = Object.values(p.platforms || {}).filter(s => s?.status === 'FAILED').length;
    return { cls: 'fail', label: p.status === 'FAILED' ? 'Failed' : `${n} failed` };
  }
  if (p.status === 'SCHEDULED') return { cls: 'sched', label: 'Scheduled' };
  if (p.status === 'PUBLISHED') return { cls: 'pub', label: 'Published' };
  return { cls: 'draft', label: 'Draft' };
}

export function whenLabel(p: PostSummary): string {
  if (p.status === 'SCHEDULED' && p.scheduledAt) return `Scheduled ${formatDateTime(p.scheduledAt)}`;
  if (p.status === 'PUBLISHED' || p.status === 'PARTIALLY_PUBLISHED') {
    const times = Object.values(p.platforms || {}).map(s => s?.publishedAt).filter(Boolean) as string[];
    const last = times.sort().at(-1);
    return `Published ${timeAgo(last || p.updatedAt)}`;
  }
  return `Edited ${timeAgo(p.updatedAt)}`;
}
