'use client';
import { useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from 'recharts';
import { format, subDays, eachDayOfInterval } from 'date-fns';
import { usePostStore } from '@/lib/store';
import { platformMeta } from '@/lib/platforms';
import { parseServerDate } from '@/lib/dates';
import { PlatformMark } from './PlatformMark';

/** Publishing activity from the writer's own posts. Platform view counts are not collected yet. */
export function AnalyticsDashboard() {
  const { posts } = usePostStore();

  const s = useMemo(() => {
    const published = posts.filter(p => ['PUBLISHED', 'PARTIALLY_PUBLISHED'].includes(p.status)).length;
    const scheduled = posts.filter(p => p.status === 'SCHEDULED').length;
    const drafts = posts.filter(p => p.status === 'DRAFT' || p.status === 'READY').length;
    const perPlatform: Record<string, number> = {};
    let failed = 0;
    posts.forEach(p => Object.entries(p.platforms || {}).forEach(([id, st]) => {
      if (st?.status === 'PUBLISHED') perPlatform[id] = (perPlatform[id] || 0) + 1;
      if (st?.status === 'FAILED') failed++;
    }));
    const tagCounts: Record<string, number> = {};
    posts.forEach(p => (p.tags || []).forEach(t => { tagCounts[t] = (tagCounts[t] || 0) + 1; }));
    const days = eachDayOfInterval({ start: subDays(new Date(), 29), end: new Date() });
    const perDay = days.map(day => {
      const key = format(day, 'yyyy-MM-dd');
      return { date: format(day, 'MMM d'), posts: posts.filter(p => { const d = parseServerDate(p.createdAt); return d && format(d, 'yyyy-MM-dd') === key; }).length };
    });
    const words = posts.reduce((a, p) => a + p.wordCount, 0);
    return {
      total: posts.length, published, scheduled, drafts, failed, words,
      avgWords: posts.length ? Math.round(words / posts.length) : 0,
      platforms: Object.entries(perPlatform).sort((a, b) => b[1] - a[1]),
      tags: Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 10),
      perDay, last30: perDay.reduce((a, d) => a + d.posts, 0),
    };
  }, [posts]);

  const maxPlatform = Math.max(1, ...s.platforms.map(([, n]) => n));
  const tiles: [string, string | number, string][] = [
    ['Posts', s.total, `${s.drafts} draft${s.drafts === 1 ? '' : 's'}`],
    ['Published', s.published, `${s.scheduled} scheduled`],
    ['Words written', s.words.toLocaleString(), `${s.avgWords.toLocaleString()} per post on average`],
    ['Failed publishes', s.failed, s.failed ? 'Retry them from Posts' : 'Nothing needs attention'],
  ];

  return (
    <div className="page">
      <div className="page-head"><div><h1>Analytics</h1><p>Your writing and publishing activity. Views and reactions from each platform come later.</p></div></div>

      <div className="an-tiles">
        {tiles.map(([label, value, sub]) => (
          <div key={label} className="an-tile"><span className="lbl">{label}</span><b>{value}</b><small>{sub}</small></div>
        ))}
      </div>

      <section className="an-card">
        <div className="counter"><h2 className="an-h">Posts started, last 30 days</h2><span>{s.last30} total</span></div>
        <div style={{ width: '100%', height: 200 }}>
          <ResponsiveContainer>
            <BarChart data={s.perDay} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="var(--line)" />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--fg-3)' }} tickLine={false} axisLine={{ stroke: 'var(--line)' }} interval={6} />
              <YAxis tick={{ fontSize: 11, fill: 'var(--fg-3)' }} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
              <Tooltip cursor={{ fill: 'var(--sunken)' }}
                contentStyle={{ background: 'var(--surface)', border: '1px solid var(--line-strong)', borderRadius: 8, fontSize: 12, color: 'var(--fg)' }}
                labelStyle={{ color: 'var(--fg-3)' }} itemStyle={{ color: 'var(--fg)' }} formatter={(v) => [v, 'Posts']} />
              <Bar dataKey="posts" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="an-grid">
        <section className="an-card">
          <h2 className="an-h">Published per platform</h2>
          {s.platforms.length === 0 ? <p className="hint">Nothing published yet.</p> : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {s.platforms.map(([id, n]) => (
                <div key={id} className="an-bar">
                  <PlatformMark id={id} /><span className="an-bar-name">{platformMeta(id).name}</span>
                  <span className="an-track"><i style={{ width: `${(n / maxPlatform) * 100}%` }} /></span>
                  <span className="an-n">{n}</span>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="an-card">
          <h2 className="an-h">Most used tags</h2>
          {s.tags.length === 0 ? <p className="hint">No tags yet. Add them in the editor’s Post settings.</p> : (
            <div className="chips">{s.tags.map(([t, n]) => <span key={t} className="chip" style={{ paddingRight: 9 }}>#{t}<span className="muted">{n}</span></span>)}</div>
          )}
        </section>
      </div>
    </div>
  );
}
