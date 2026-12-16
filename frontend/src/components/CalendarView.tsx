'use client';
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { parseServerDate } from '@/lib/dates';
import type { PostSummary } from '@/types';

interface Props { posts: PostSummary[]; onOpen: (post: PostSummary) => void }
interface Ev { post: PostSummary; date: Date; kind: 'scheduled' | 'published' }

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const time = (d: Date) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function CalendarView({ posts, onOpen }: Props) {
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });

  const events = useMemo<Ev[]>(() => posts.flatMap((post): Ev[] => {
    if (post.status === 'SCHEDULED') {
      const d = parseServerDate(post.scheduledAt);
      return d ? [{ post, date: d, kind: 'scheduled' }] : [];
    }
    if (['PUBLISHED', 'PARTIALLY_PUBLISHED'].includes(post.status)) {
      const times = Object.values(post.platforms || {}).map(s => parseServerDate(s?.publishedAt)).filter((d): d is Date => !!d);
      const d = times.length ? new Date(Math.max(...times.map(t => t.getTime()))) : parseServerDate(post.updatedAt);
      return d ? [{ post, date: d, kind: 'published' }] : [];
    }
    return [];
  }).sort((a, b) => a.date.getTime() - b.date.getTime()), [posts]);

  // Monday-first grid that always shows whole weeks.
  const days = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const end = new Date(last); end.setDate(last.getDate() + (6 - ((last.getDay() + 6) % 7)));
    const out: Date[] = [];
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) out.push(new Date(d));
    return out;
  }, [cursor]);

  const today = new Date();
  const inMonth = events.filter(e => e.date.getMonth() === cursor.getMonth() && e.date.getFullYear() === cursor.getFullYear());
  const scheduledCount = inMonth.filter(e => e.kind === 'scheduled').length;
  const upcoming = events.filter(e => e.kind === 'scheduled' && e.date >= new Date(today.toDateString()));
  const monthName = cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const shift = (n: number) => setCursor(c => new Date(c.getFullYear(), c.getMonth() + n, 1));

  return (
    <div className="page">
      <div className="page-head">
        <div><h1>{monthName}</h1><p>{scheduledCount} post{scheduledCount === 1 ? '' : 's'} scheduled · {inMonth.length - scheduledCount} published</p></div>
        <span className="spacer" />
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn sm" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft size={15} /></button>
          <button className="btn sm" onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}>Today</button>
          <button className="btn sm" onClick={() => shift(1)} aria-label="Next month"><ChevronRight size={15} /></button>
        </div>
      </div>

      <div className="cal">
        <div className="cal-head">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => <div key={d}>{d}</div>)}</div>
        <div className="cal-grid">
          {days.map(day => {
            const dayEvents = events.filter(e => sameDay(e.date, day));
            const out = day.getMonth() !== cursor.getMonth();
            return (
              <div key={day.toISOString()} className={`day${out ? ' out' : ''}${sameDay(day, today) ? ' today' : ''}`}>
                <span className="d">{day.getDate()}</span>
                {dayEvents.slice(0, 3).map(e => (
                  <button key={e.post.id} className={`ev${e.kind === 'published' ? ' pub' : ''}`} onClick={() => onOpen(e.post)}
                    title={`${e.post.title || 'Untitled'} · ${e.kind === 'scheduled' ? 'goes out' : 'published'} ${time(e.date)}`}>
                    <small>{time(e.date)}</small>{e.post.title || 'Untitled'}
                  </button>
                ))}
                {dayEvents.length > 3 && <span className="ev-more">+{dayEvents.length - 3} more</span>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="cal-list">
        <p className="sec-t" style={{ margin: '0 0 4px' }}>Coming up</p>
        {upcoming.length === 0 && <div className="empty"><h3>Nothing scheduled</h3><p>Open a post and choose Publish → Schedule to plan it here.</p></div>}
        {upcoming.map(e => (
          <button key={e.post.id} className="dest" style={{ gridTemplateColumns: 'minmax(0,1fr) auto', textAlign: 'left', cursor: 'pointer' }} onClick={() => onOpen(e.post)}>
            <div style={{ minWidth: 0 }}><b>{e.post.title || 'Untitled'}</b>
              <small>{e.date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} · {time(e.date)} · {(e.post.scheduledPlatforms || []).length} platform{(e.post.scheduledPlatforms || []).length === 1 ? '' : 's'}</small></div>
            <span className="pill sched">Scheduled</span>
          </button>
        ))}
      </div>
      <p className="hint" style={{ marginTop: 12 }}>To schedule a post, open it and choose Publish → Schedule.</p>
    </div>
  );
}
