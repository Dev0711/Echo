'use client';

import { useState, type FormEvent } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Github, Loader2 } from 'lucide-react';
import { errorMessage, postsApi } from '@/lib/api';
import { usePostStore } from '@/lib/store';
import type { PostCreateRequest, PostSummary } from '@/types';

export function GitHubDraft({ onOpen }: { onOpen: (post: PostSummary) => void }) {
  const [open, setOpen] = useState(false);
  const [repository, setRepository] = useState('');
  const [draft, setDraft] = useState<PostCreateRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (!draft) {
        setDraft((await postsApi.githubDraft(repository.trim())).data);
        return;
      }
      const { data } = await postsApi.create(draft);
      usePostStore.getState().addPost(data);
      setOpen(false);
      setDraft(null);
      setRepository('');
      onOpen(usePostStore.getState().posts[0]);
    } catch (e) {
      setError(errorMessage(e, draft ? 'Could not save your draft.' : 'Could not generate a draft.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={value => {
      if (!busy) { setOpen(value); setError(''); }
    }}>
      <Dialog.Trigger asChild>
        <button className="btn"><Github size={16} />{draft ? 'Review GitHub draft' : 'Draft from GitHub'}</button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="scrim" />
        <Dialog.Content className={draft ? 'dialog' : 'dialog narrow'}>
          <form onSubmit={submit}>
            <div className="dlg-head">
              <Dialog.Title asChild><h2>{draft ? 'Review your draft' : 'Draft from GitHub'}</h2></Dialog.Title>
            </div>
            <div className="dlg-col">
              <Dialog.Description className="muted">
                {draft ? 'Check the technical details against ' + draft.sourceUrl + ' before saving.'
                  : 'Echo sends up to 20,000 characters of the public README to Gemini. You can edit the result before saving.'}
              </Dialog.Description>
              {draft ? <>
                <label className="field">Title
                  <input className="input" required maxLength={200} value={draft.title}
                    onChange={e => setDraft({ ...draft, title: e.target.value })} />
                </label>
                <label className="field">Markdown
                  <textarea className="input mono" required rows={14} value={draft.bodyMarkdown}
                    onChange={e => setDraft({ ...draft, bodyMarkdown: e.target.value })} />
                </label>
              </> : <label className="field">Public GitHub repository
                <input className="input" required placeholder="owner/repository or https://github.com/owner/repository"
                  value={repository} disabled={busy} onChange={e => setRepository(e.target.value)} />
              </label>}
              {error && <p className="err" role="alert">{error}</p>}
            </div>
            <div className="dlg-foot">
              {draft && <button type="button" className="btn ghost" disabled={busy}
                onClick={() => { setDraft(null); setError(''); }}>Discard draft</button>}
              <span className="spacer" />
              <Dialog.Close asChild><button type="button" className="btn ghost" disabled={busy}>Close</button></Dialog.Close>
              <button type="submit" className="btn primary" disabled={busy || (draft
                ? !draft.title.trim() || !draft.bodyMarkdown.trim() : !repository.trim())}>
                {busy && <Loader2 size={15} className="animate-spin" />}
                {draft ? (busy ? 'Saving…' : 'Save and open') : (busy ? 'Generating…' : 'Generate draft')}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
