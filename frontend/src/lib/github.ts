/** Site generators Echo can write posts for, with the usual folder and post address. */
export type BlogPreset = 'hugo' | 'jekyll' | 'astro' | 'zenn';

export const BLOG_PRESETS: { id: BlogPreset; name: string; folder: string; postUrl: string; hint: string }[] = [
  { id: 'hugo', name: 'Hugo', folder: 'content/posts', postUrl: 'https://your-site.dev/posts/{slug}/', hint: 'Most Hugo themes read posts from content/posts.' },
  { id: 'jekyll', name: 'Jekyll / GitHub Pages', folder: '_posts', postUrl: 'https://you.github.io/{yyyy}/{mm}/{dd}/{slug}.html', hint: 'Files are named with the date, as Jekyll expects.' },
  { id: 'astro', name: 'Astro / Next.js / other', folder: 'src/content/blog', postUrl: 'https://your-site.dev/blog/{slug}', hint: 'Uses title, description, pubDate, tags and heroImage.' },
  { id: 'zenn', name: 'Zenn', folder: 'articles', postUrl: 'https://zenn.dev/your-name/articles/{slug}', hint: 'For a repo connected to Zenn. Tags become Zenn topics.' },
];

export const presetOf = (id?: string | null) => BLOG_PRESETS.find(p => p.id === id) ?? BLOG_PRESETS[0];

/** The same slug rule as the backend, for the live example. */
export function slugify(title: string): string {
  const s = (title || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return (s || 'post').slice(0, 60).replace(/-+$/, '');
}

export function exampleUrl(pattern: string, title = 'My first post'): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return pattern.replace('{slug}', slugify(title)).replace('{yyyy}', String(d.getUTCFullYear()))
    .replace('{mm}', pad(d.getUTCMonth() + 1)).replace('{dd}', pad(d.getUTCDate()));
}
