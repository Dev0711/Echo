'use client';
import { useState } from 'react';
import { ExternalLink, Check, AlertTriangle, Loader2, Eye, EyeOff } from 'lucide-react';
import { credentialsApi, errorMessage } from '@/lib/api';
import { AUTO_PLATFORMS, MANUAL_PLATFORMS, PLATFORMS, type PlatformInfo } from '@/lib/platforms';
import { toast } from '@/lib/toast';
import { PlatformMark } from './PlatformMark';

export interface TestState { ok: boolean; account?: string | null; message?: string | null }

interface Props {
  connected: Record<string, boolean>;
  onChanged: (platform: string, connected: boolean) => void;
}

export function ConnectionsView({ connected, onChanged }: Props) {
  const soon = PLATFORMS.filter(p => p.soon);
  return (
    <div className="page">
      <div className="page-head"><div><h1>Connections</h1><p>Keys are encrypted and only used to publish your posts.</p></div></div>
      <div className="conn-group"><h2>Publish automatically</h2><p>Echo posts for you.</p></div>
      <div className="cards">
        {AUTO_PLATFORMS.map(p => <AutoCard key={p.id} p={p} connected={!!connected[p.id]} onChanged={onChanged} />)}
        {soon.map(p => (
          <section key={p.id} className="card soon">
            <div className="card-h"><PlatformMark id={p.id} large /><div><b>{p.name}<span className="pill draft">Coming soon</span></b><small>{p.description}</small></div></div>
          </section>
        ))}
      </div>
      <div className="conn-group"><h2>Publish by hand</h2><p>These sites have no public API. Echo prepares the content and opens the right page when you publish.</p></div>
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

function AutoCard({ p, connected, onChanged }: { p: PlatformInfo; connected: boolean; onChanged: Props['onChanged'] }) {
  const [value, setValue] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<'save' | 'test' | 'remove' | null>(null);
  const [test, setTest] = useState<TestState | null>(null);
  const field = p.field!;
  const inputId = `key-${p.id}`;

  const runTest = async (useTyped: boolean): Promise<TestState> => {
    setBusy('test');
    try {
      const { data } = await credentialsApi.test(p.id, useTyped && value.trim() ? { [field.key]: value.trim() } : undefined);
      setTest(data);
      return data;
    } catch (e) {
      const t: TestState = { ok: false, message: errorMessage(e, 'Could not test the connection.') };
      setTest(t); return t;
    } finally { setBusy(null); }
  };

  const save = async () => {
    if (!value.trim()) return;
    setBusy('save');
    try {
      await credentialsApi.save(p.id, { [field.key]: value.trim() });
      setValue(''); onChanged(p.id, true);
      setBusy(null);
      const t = await runTest(false);
      toast.success(t.ok ? `${p.name} connected${t.account ? ` as ${t.account}` : ''}` : `${p.name} key saved, but the test failed`);
    } catch (e) {
      toast.error(errorMessage(e, `Could not save the ${p.name} key.`));
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('remove');
    try { await credentialsApi.delete(p.id); onChanged(p.id, false); setTest(null); toast.success(`${p.name} disconnected`); }
    catch (e) { toast.error(errorMessage(e, `Could not disconnect ${p.name}.`)); }
    finally { setBusy(null); }
  };

  const status = test
    ? test.ok ? { cls: 'ok', icon: <Check size={14} />, text: `Connected${test.account ? ` as ${test.account}` : ''}. The key works.` }
              : { cls: 'bad', icon: <AlertTriangle size={14} />, text: test.message || 'The key did not work.' }
    : connected ? { cls: '', icon: <Check size={14} />, text: 'Key saved. Use Test connection to check it still works.' } : null;

  return (
    <section className="card" aria-labelledby={`${p.id}-name`}>
      <div className="card-h"><PlatformMark id={p.id} large />
        <div><b id={`${p.id}-name`}>{p.name}{p.badge && <span className="pill pro">{p.badge}</span>}{connected && <span className="pill pub">Connected</span>}</b><small>{p.description}</small></div>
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
      {status && <div className={`status-line ${status.cls}`} role="status">{status.icon}{status.text}</div>}
      <div className="card-foot">
        <button className="btn sm" onClick={() => runTest(true)} disabled={!!busy || (!connected && !value.trim())}>
          {busy === 'test' && <Loader2 size={13} className="animate-spin" />}Test connection
        </button>
        <span className="spacer" />
        {connected && <button className="btn ghost sm danger" onClick={remove} disabled={!!busy}>{busy === 'remove' && <Loader2 size={13} className="animate-spin" />}Disconnect</button>}
        <button className="btn primary sm" onClick={save} disabled={!!busy || !value.trim()}>
          {busy === 'save' && <Loader2 size={13} className="animate-spin" />}{connected ? 'Replace key' : 'Save'}
        </button>
      </div>
    </section>
  );
}
