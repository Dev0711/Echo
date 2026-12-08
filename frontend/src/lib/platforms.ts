/**
 * Every platform Echo knows about, in one place: the Connections page, the publish dialog,
 * previews and the posts list all read from here.
 *
 * kind:
 *  - 'auto'   Echo publishes through the platform's API with the key the writer saves.
 *  - 'manual' The platform has no public publishing API; Echo prepares the content and opens the page.
 */
export type PlatformKind = 'auto' | 'manual';

export interface PlatformField { key: 'apiKey' | 'accessToken'; label: string; placeholder: string }

export interface PlatformInfo {
  id: string;
  name: string;
  /** Letters shown in the small coloured square. */
  mark: string;
  color: string;
  kind: PlatformKind;
  description: string;
  /** Not built yet: shown on the Connections page as "coming soon". */
  soon?: boolean;
  /** Plan or account requirement shown as a badge. */
  badge?: string;
  keyUrl?: string;
  keyLabel?: string;
  steps?: string[];
  field?: PlatformField;
  /** Where to submit by hand (manual platforms). */
  submitUrl?: string;
  submitLabel?: string;
  maxTags?: number;
}

export const PLATFORMS: PlatformInfo[] = [
  {
    id: 'devto', name: 'Dev.to', mark: 'DEV', color: '#0a0a0a', kind: 'auto', maxTags: 4,
    description: 'The largest open developer community. Free API.',
    keyUrl: 'https://dev.to/settings/extensions', keyLabel: 'Get your API key',
    steps: ['Open Settings → Extensions on Dev.to', 'Under “DEV Community API Keys”, name it Echo and generate', 'Paste it below'],
    field: { key: 'apiKey', label: 'Dev.to API key', placeholder: 'Paste API key' },
  },
  {
    id: 'hashnode', name: 'Hashnode', mark: 'H', color: '#2962ff', kind: 'auto', maxTags: 5, badge: 'Pro plan required',
    description: 'Developer blogs on your own domain.',
    keyUrl: 'https://hashnode.com/settings/developer', keyLabel: 'Get your token',
    steps: ['Hashnode’s API needs a Pro plan on your blog', 'Open Account settings → Developer and generate a token', 'Paste it below'],
    field: { key: 'accessToken', label: 'Hashnode token', placeholder: 'Paste token' },
  },
  {
    id: 'github', name: 'Your blog (GitHub)', mark: 'GH', color: '#24292f', kind: 'auto',
    description: 'Saves each post as a Markdown file in your blog’s GitHub repo (Hugo, Jekyll, Astro, Next.js or Zenn). Your site rebuilds and the post goes live on your own domain.',
    keyUrl: 'https://github.com/settings/personal-access-tokens/new', keyLabel: 'Create a token',
    steps: ['Create a fine-grained token for your blog’s repository only', 'Under Repository permissions, set Contents to “Read and write”', 'Paste it below and fill in where posts go'],
    field: { key: 'accessToken', label: 'GitHub token', placeholder: 'github_pat_…' },
  },
  {
    id: 'qiita', name: 'Qiita', mark: 'Q', color: '#55c500', kind: 'auto', soon: true,
    description: 'The largest Japanese developer community.',
  },
  {
    id: 'medium', name: 'Medium', mark: 'M', color: '#1a1a1a', kind: 'manual',
    description: 'No API for new accounts. Echo copies the formatted post, or Medium imports it from your post’s URL.',
    submitUrl: 'https://medium.com/p/import', submitLabel: 'Open Medium import',
  },
  {
    id: 'hackernoon', name: 'HackerNoon', mark: 'HN', color: '#0c8c3c', kind: 'manual',
    description: 'Submissions go through HackerNoon’s editor and an editorial review.',
    submitUrl: 'https://hackernoon.com/write', submitLabel: 'Open HackerNoon editor',
  },
  {
    id: 'dzone', name: 'DZone', mark: 'DZ', color: '#d9472b', kind: 'manual',
    description: 'Submissions go through DZone’s editor and an editorial review.',
    submitUrl: 'https://dzone.com/writers-zone', submitLabel: 'Open DZone Writers’ Zone',
  },
];

/** Platforms Echo can publish to today. */
export const AUTO_PLATFORMS = PLATFORMS.filter(p => p.kind === 'auto' && !p.soon)
  .sort((a, b) => Number(b.id === 'github') - Number(a.id === 'github')); // your blog first: it becomes the original
export const MANUAL_PLATFORMS = PLATFORMS.filter(p => p.kind === 'manual');

export const platformMeta = (id: string): PlatformInfo =>
  PLATFORMS.find(p => p.id === id) ?? { id, name: id.charAt(0).toUpperCase() + id.slice(1), mark: id.slice(0, 2).toUpperCase(), color: '#5d6673', kind: 'auto', description: '' };

/** Turns Markdown into a short plain-text excerpt for cards. */
export function excerptOf(markdown?: string, max = 160): string {
  if (!markdown) return '';
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > max ? plain.slice(0, max).trimEnd() + '…' : plain;
}

export const wordCountOf = (markdown?: string) => (markdown ? markdown.split(/\s+/).filter(Boolean).length : 0);
