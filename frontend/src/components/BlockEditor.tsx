'use client';
import { BlockNoteEditor, PartialBlock, filterSuggestionItems } from '@blocknote/core';
import { BlockNoteView } from '@blocknote/mantine';
import {
  useCreateBlockNote, FormattingToolbar, FormattingToolbarController, getFormattingToolbarItems, useComponentsContext,
  SuggestionMenuController, getDefaultReactSlashMenuItems,
} from '@blocknote/react';
import '@blocknote/mantine/style.css';
import './blocknote-theme.css';
import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { uploadImage } from '@/lib/upload';
import { toast, useToastStore } from '@/lib/toast';

/** Only images can be uploaded for now, so the video, audio and file blocks are left out of the / menu. */
const HIDDEN_SLASH_ITEMS = new Set(['video', 'audio', 'file']);

async function uploadFile(file: File): Promise<string> {
  try { return await uploadImage(file); }
  catch (e) { toast.error(e instanceof Error ? e.message : 'The image didn’t upload.'); throw e; }
}

export interface EditorSelection {
  from: number;
  to: number;
  text: string;
  /** Bottom of the selection in viewport pixels, to place the AI review card under it. */
  bottom: number;
}

export type AiToolbarAction = 'improve' | 'shorten' | 'expand' | 'fix_grammar' | 'change_tone';

export interface BlockEditorHandle {
  replaceMarkdown: (text: string) => Promise<void>;
  getSelection: () => EditorSelection | null;
  replaceRange: (from: number, to: number, text: string) => Promise<void>;
  undo: () => void;
  focus: () => void;
}

interface BlockEditorProps {
  structuredContent?: string | null;
  markdownContent?: string | null;
  onChange: (structuredContent: string, markdownOutput: string) => void;
  onAi?: (action: AiToolbarAction) => void;
  editorRef?: React.MutableRefObject<BlockEditorHandle | null>;
}

// Colours come from the app's CSS variables, so the editor follows light/dark automatically.
const ECHO_THEME = {
  colors: {
    editor: { text: 'var(--fg)', background: 'transparent' },
    menu: { text: 'var(--fg)', background: 'var(--surface)' },
    tooltip: { text: 'var(--bg)', background: 'var(--fg)' },
    hovered: { text: 'var(--fg)', background: 'var(--sunken)' },
    selected: { text: 'var(--accent-fg)', background: 'var(--accent)' },
    disabled: { text: 'var(--fg-3)', background: 'var(--sunken)' },
    shadow: 'var(--line-strong)',
    border: 'var(--line)',
    sideMenu: 'var(--fg-3)',
  },
  borderRadius: 8,
  fontFamily: 'var(--read)',
};

/**
 * Resolves the initial blocks once, then mounts the real editor. BlockNote creates its editor
 * instance a single time, so it must not be created before the initial content is known.
 */
export default function BlockEditor(props: BlockEditorProps) {
  const [initialBlocks, setInitialBlocks] = useState<PartialBlock[] | undefined | 'loading'>('loading');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { structuredContent, markdownContent } = props;
      if (structuredContent) {
        try { const parsed = JSON.parse(structuredContent); if (!cancelled) setInitialBlocks(parsed); return; }
        catch (e) { console.error('Failed to parse structuredContent', e); }
      }
      if (markdownContent && markdownContent.trim() !== '') {
        try {
          const blocks = await BlockNoteEditor.create().tryParseMarkdownToBlocks(markdownContent);
          if (!cancelled) setInitialBlocks(blocks); return;
        } catch (e) { console.error('Failed to parse markdown', e); }
      }
      if (!cancelled) setInitialBlocks(undefined);
    })();
    return () => { cancelled = true; };
    // Once per mount: the parent remounts this component (key) for each post.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (initialBlocks === 'loading') {
    return <div aria-busy="true" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="sk" style={{ height: 16, width: '92%' }} /><div className="sk" style={{ height: 16, width: '80%' }} /><div className="sk" style={{ height: 16, width: '86%' }} />
    </div>;
  }
  return <BlockEditorInner {...props} initialBlocks={initialBlocks} />;
}

function AiButtons({ onAi }: { onAi: (a: AiToolbarAction) => void }) {
  const Components = useComponentsContext()!;
  const B = Components.FormattingToolbar.Button;
  return (
    <>
      <span className="bn-ai-label" aria-hidden="true"><Sparkles size={13} />AI</span>
      <B className="bn-ai-btn" mainTooltip="Make the selected text clearer" onClick={() => onAi('improve')}>Improve</B>
      <B className="bn-ai-btn" mainTooltip="Make it shorter" onClick={() => onAi('shorten')}>Shorten</B>
      <B className="bn-ai-btn" mainTooltip="Fix spelling and grammar" onClick={() => onAi('fix_grammar')}>Fix grammar</B>
      <B className="bn-ai-btn" mainTooltip="Add a little more detail" onClick={() => onAi('expand')}>Expand</B>
      <B className="bn-ai-btn" mainTooltip="Rewrite in another tone" onClick={() => onAi('change_tone')}>Tone</B>
      <span className="bn-ai-sep" aria-hidden="true" />
    </>
  );
}

function BlockEditorInner({ onChange, onAi, editorRef, initialBlocks }: BlockEditorProps & { initialBlocks: PartialBlock[] | undefined }) {
  // uploadFile turns on the image block's Upload tab. Pasted and dropped files are handled below,
  // so a failed upload never leaves an empty placeholder block behind.
  const editor = useCreateBlockNote({ initialContent: initialBlocks, uploadFile });

  /** Uploads image files and inserts them after the given block (or the cursor's block). */
  const insertImages = async (files: File[], afterId?: string | null) => {
    const images = files.filter(f => f.type.startsWith('image/'));
    if (images.length < files.length) toast.error('Only images can be uploaded for now (JPG, PNG, GIF, WebP or SVG).');
    let ref: string = (afterId && editor.getBlock(afterId)?.id) || editor.getTextCursorPosition().block.id;
    for (const file of images) {
      const id = toast.info(`Uploading ${file.name || 'image'}…`);
      try {
        const url = await uploadImage(file);
        const [inserted] = editor.insertBlocks([{ type: 'image', props: { url, name: file.name } }], ref, 'after');
        if (inserted) ref = inserted.id;
        useToastStore.getState().dismiss(id);
      } catch (e) {
        useToastStore.getState().dismiss(id);
        toast.error(e instanceof Error ? e.message : 'The image didn’t upload.');
      }
    }
  };

  const onPasteCapture = (e: React.ClipboardEvent) => {
    const files = Array.from(e.clipboardData?.files ?? []);
    // Rich pastes (e.g. from a web page) carry HTML too; let the editor handle those.
    if (!files.length || e.clipboardData.types.includes('text/html')) return;
    e.preventDefault(); e.stopPropagation();
    void insertImages(files);
  };

  const onDropCapture = (e: React.DragEvent) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!files.length) return; // moving blocks around inside the editor carries no files
    e.preventDefault(); e.stopPropagation();
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-node-type="blockContainer"]');
    void insertImages(files, under?.getAttribute('data-id'));
  };

  const emit = async () => {
    const blocks = editor.document;
    onChange(JSON.stringify(blocks), await editor.blocksToMarkdownLossy(blocks));
  };

  useEffect(() => {
    if (!editorRef) return;
    editorRef.current = {
      replaceMarkdown: async (text: string) => {
        const blocks = await editor.tryParseMarkdownToBlocks(text);
        editor.replaceBlocks(editor.document, blocks);
        await emit();
      },
      getSelection: () => {
        const state = editor.prosemirrorState;
        const { from, to } = state.selection;
        if (from === to) return null;
        // Block separators keep multi-paragraph selections from arriving with words glued together.
        const text = state.doc.textBetween(from, to, '\n\n', ' ');
        if (!text.trim()) return null;
        let bottom = 0;
        try { bottom = editor.prosemirrorView?.coordsAtPos(to).bottom ?? 0; } catch { /* layout not ready */ }
        return { from, to, text, bottom };
      },
      replaceRange: async (from: number, to: number, text: string) => {
        editor.transact(tr => { tr.insertText(text, from, to); });
        await emit();
      },
      undo: () => { editor.undo(); void emit(); },
      focus: () => editor.focus(),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, editorRef]);

  return (
    <div className="bn-echo" onPasteCapture={onPasteCapture} onDropCapture={onDropCapture}>
      <BlockNoteView editor={editor} theme={ECHO_THEME} formattingToolbar={false} slashMenu={false} onChange={() => { void emit(); }}>
        <SuggestionMenuController triggerCharacter="/" getItems={async query =>
          filterSuggestionItems(getDefaultReactSlashMenuItems(editor).filter(item => !HIDDEN_SLASH_ITEMS.has((item as { key?: string }).key ?? '')), query)} />
        <FormattingToolbarController formattingToolbar={() => (
          <FormattingToolbar>
            {onAi && <AiButtons onAi={onAi} />}
            {getFormattingToolbarItems()}
          </FormattingToolbar>
        )} />
      </BlockNoteView>
    </div>
  );
}
