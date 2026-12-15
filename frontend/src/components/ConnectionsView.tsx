'use client';
import { useEffect, useState } from 'react';
import { ExternalLink, Check, AlertTriangle, Loader2, Eye, EyeOff } from 'lucide-react';
import { credentialsApi, errorMessage } from '@/lib/api';
import { AUTO_PLATFORMS, MANUAL_PLATFORMS, PLATFORMS, type PlatformInfo } from '@/lib/platforms';
import { BLOG_PRESETS, exampleUrl, presetOf, type BlogPreset } from '@/lib/github';
import { toast } from '@/lib/toast';
import { PlatformMark } from './PlatformMark';

export interface TestState { ok: boolean; account?: string | null; message?: string | null }
export type PlatformSettings = Record<string, Record<string, string>>;

interface Props {
  connected: Record<string, boolean>;
  settings: PlatformSettings;
  onChanged: (platform: string, connected: boolean, settings?: Record<string, string> | null) => void;
}

export function ConnectionsView({ connected, settings, onChanged }: Props) {
  const soon = PLATFORMS.filter(p => p.soon);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Connections</h1><p>Keys are encrypted and only used to publish your posts.</p></div></div>
      <div className="conn-group"><h2>Publish automatically</h2><p>Echo posts for you.</p></div>
      <div className="cards">
        {AUTO_PLATFORMS.map(p => <AutoCard key={p.id} p={p} connected={!!connected[p.id]} saved={settings[p.id]} onChanged={onChanged} />)}
        {soon.map(p => (
          <section key={p.id} className="card soon">
            <div className="card-h"><PlatformMark id={p.id} large /><div><b>{p.name}<span className="pill draft">Coming soon</span></b><small>{p.description}</small></div></div>
          </section>
        ))}
      </div>
      <div className="conn-group"><h2>Publish by hand</h2><p>These sites have no public API. After you publish, Echo shows the steps with your post’s link ready to paste.</p></div>
      <div className="cards">
        {MANUAL_PLATFORMS.map(p => (
          <section key={p.id} className="card">
            <div className="card-h"><PlatformMark id={p.id} large /><div><b>{p.name}</b><small>{p.description}</small></div></div>
            <div className="card-foot">
              <a className="btn sm" href={p.submitUrl} target="_blank" rel="noopener noreferrer">{p.submitLabel} <ExternalLink size={13} /></a>
              <span className="spacer" /><span className="pill draft">Manual</span>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

const BLOG_DEFAULTS = (preset: BlogPreset) => ({ preset, branch: 'main', folder: presetOf(preset).folder, postUrl: presetOf(preset).postUrl });

function AutoCard({ p, connected, saved, onChanged }: { p: PlatformInfo; connected: boolean; saved?: Record<string, string>; onChanged: Props['onChanged'] }) {
  const [value, setValue] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null);
  const [test, setTest] = useState<TestState | null>(null);
  const isBlog = p.id === 'github';
  const [blog, setBlog] = useState<Record<string, string>>(() => ({ repo: '', ...BLOG_DEFAULTS('hugo'), ...(saved || {}) }));
  useEffect(() => { if (saved) setBlog(b => ({ ...b, ...saved })); }, [saved]);
  const field = p.field!;
  const inputId = `key-${p.id}`;
  const blogChanged = isBlog && JSON.stringify(cleanBlog(blog)) !== JSON.stringify(cleanBlog({ repo: '', ...BLOG_DEFAULTS('hugo'), ...(saved || {}) }));
  const blogReady = !isBlog || /^[\w.-]+\/[\w.-]+$/.test(blog.repo?.trim() || '');

  const runTest = async (useTyped: boolean): Promise<TestState> => {
    setBusy('test');
    try {
      const body = { ...(useTyped && value.trim() ? { [field.key]: value.trim() } : {}), ...(isBlog ? { settings: cleanBlog(blog) } : {}) };
      const { data } = await credentialsApi.test(p.id, body);
      setTest(data);
      return data;
    } catch (e) {
      const t: TestState = { ok: false, message: errorMessage(e, 'Could not test the connection.') };
      setTest(t); return t;
    } finally { setBusy(null); }
  };

  const save = async () => {
    if (!value.trim() && !(connected && blogChanged)) return;
    if (!blogReady) { toast.error('Enter the repository as owner/name, for example asha/blog.'); return; }
    setBusy('save');
    try {
      const { data } = await credentialsApi.save(p.id, { ...(value.trim() ? { [field.key]: value.trim() } : {}), ...(isBlog ? { settings: cleanBlog(blog) } : {}) });
      setValue(''); onChanged(p.id, true, data.settings);
      setBusy(null);
      const t = await runTest(false);
      toast.success(t.ok ? `${p.name} connected${t.account ? `: ${t.account}` : ''}` : `${p.name} saved, but the test failed`);
    } catch (e) {
      toast.error(errorMessage(e, `Could not save ${p.name}.`));
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('remove');
    try { await credentialsApi.delete(p.id); onChanged(p.id, false, null); setTest(null); toast.success(`${p.name} disconnected`); }
    catch (e) { toast.error(errorMessage(e, `Could not disconnect ${p.name}.`)); }
    finally { setBusy(null); }
  };

  const status = test
    ? test.ok ? { cls: 'ok', icon: <Check size={14} />, text: `Connected${test.account ? `: ${test.account}` : ''}. It works.` }
              : { cls: 'bad', icon: <AlertTriangle size={14} />, text: test.message || 'The key did not work.' }
    : connected ? { cls: '', icon: <Check size={14} />, text: isBlog && saved?.repo ? `Saved: ${saved.repo} · ${saved.folder || presetOf(saved.preset).folder}. Use Test connection to check it.` : 'Key saved. Use Test connection to check it still works.' } : null;

  const setPreset = (preset: BlogPreset) => setBlog(b => ({ ...b, ...BLOG_DEFAULTS(preset), branch: b.branch || 'main' }));

  return (
    <section className="card" aria-labelledby={`${p.id}-name`} style={isBlog ? { gridColumn: '1 / -1' } : undefined}>
      <div className="card-h"><PlatformMark id={p.id} large />
        <div><b id={`${p.id}-name`}>{p.name}{p.badge && <span className="pill pro">{p.badge}</span>}{connected && <span className="pill pub">Connected</span>}{isBlog && <span className="pill draft">Becomes the original</span>}</b><small>{p.description}</small></div>
      </div>
      <ol className="steps">{p.steps?.map(s => <li key={s}>{s}</li>)}</ol>
      <a className="btn sm" style={{ alignSelf: 'flex-start' }} href={p.keyUrl} target="_blank" rel="noopener noreferrer">{p.keyLabel} <ExternalLink size={13} /></a>
      <div className="keyrow" style={{ position: 'relative' }}>
        <label htmlFor={inputId} className="sr-only">{field.label}</label>
        <input id={inputId} className="input mono" type={show ? 'text' : 'password'} autoComplete="off" spellCheck={false}
          placeholder={connected ? 'Paste a new key to replace the saved one' : field.placeholder}
          value={value} onChange={e => setValue(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') void save(); }} style={{ paddingRight: 36 }} />
        <button type="button" className="icon-btn" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide key' : 'Show key'}
          style={{ position: 'absolute', right: 4, top: 4, border: 0 }}>{show ? <EyeOff size={14} /> : <Eye size={14} />}</button>
      </div>

      {isBlog && (
        <div className="blog-grid">
          <div className="field">
            <label htmlFor="gh-preset">Your site is built with</label>
            <select id="gh-preset" className="input" value={blog.preset} onChange={e => setPreset(e.target.value as BlogPreset)}>
              {BLOG_PRESETS.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
            <span className="hint">{presetOf(blog.preset).hint}</span>
          </div>
          <div className="field">
            <label htmlFor="gh-repo">Repository</label>
            <input id="gh-repo" className="input mono" placeholder="owner/name, e.g. asha/blog" value={blog.repo || ''} onChange={e => setBlog(b => ({ ...b, repo: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor="gh-branch">Branch</label>
            <input id="gh-branch" className="input mono" placeholder="main" value={blog.branch || ''} onChange={e => setBlog(b => ({ ...b, branch: e.target.value }))} />
          </div>
          <div className="field">
            <label htmlFor="gh-folder">Folder for posts</label>
            <input id="gh-folder" className="input mono" placeholder={presetOf(blog.preset).folder} value={blog.folder || ''} onChange={e => setBlog(b => ({ ...b, folder: e.target.value }))} />
          </div>
          <div className="field" style={{ gridColumn: '1 / -1' }}>
            <label htmlFor="gh-url">Post address</label>
            <input id="gh-url" className="input mono" placeholder={presetOf(blog.preset).postUrl} value={blog.postUrl || ''} onChange={e => setBlog(b => ({ ...b, postUrl: e.target.value }))} />
            <span className="hint">Use {'{slug}'} for the post name, and {'{yyyy}'}, {'{mm}'}, {'{dd}'} for the date. A post called “My first post” will be at <b className="mono-inline">{exampleUrl(blog.postUrl || presetOf(blog.preset).postUrl)}</b></span>
          </div>
        </div>
      )}

      {status && <div className={`status-line ${status.cls}`} role="status">{status.icon}{status.text}</div>}
      <div className="card-foot">
        <button className="btn sm" onClick={() => runTest(true)} disabled={!!busy || (!connected && !value.trim()) || !blogReady}>
          {busy === 'test' && <Loader2 size={13} className="animate-spin" />}Test connection
        </button>
        <span className="spacer" />
        {connected && <button className="btn ghost sm danger" onClick={remove} disabled={!!busy}>{busy === 'remove' && <Loader2 size={13} className="animate-spin" />}Disconnect</button>}
        <button className="btn primary sm" onClick={save} disabled={!!busy || !blogReady || (!value.trim() && !(connected && blogChanged))}>
          {busy === 'save' && <Loader2 size={13} className="animate-spin" />}{!connected ? 'Save' : value.trim() ? 'Replace key' : 'Save changes'}
        </button>
      </div>
    </section>
  );
}

function cleanBlog(b: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ['repo', 'branch', 'preset', 'folder', 'postUrl']) { const v = (b[k] || '').trim(); if (v) out[k] = v; }
  return out;
}
