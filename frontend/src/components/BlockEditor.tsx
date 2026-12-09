'use client';
import { BlockNoteEditor, PartialBlock, filterSuggestionItems } from '@blocknote/core';
import { BlockNoteView } from '@blocknote/mantine';
import {
  useCreateBlockNote, FormattingToolbar, FormattingToolbarController, getFormattingToolbarItems, useComponentsContext,
  SuggestionMenuController, getDefaultReactSlashMenuItems,
} from '@blocknote/react';
import '@blocknote/mantine/style.css';
import './blocknote-theme.css';
import { useEffect, useRef, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { uploadImage } from '@/lib/upload';
import { toast } from '@/lib/toast';

/** Only images can be uploaded for now, so the video, audio and file blocks are left out of the / menu. */
const HIDDEN_SLASH_ITEMS = new Set(['video', 'audio', 'file']);

/**
 * "/" items that change what kind of line this is. BlockNote's default adds a new block below when the
 * line has text; writers expect *this* line to become a heading or list, keeping its text.
 */
const TURN_INTO: Record<string, { type: string; props?: Record<string, unknown> }> = {
  paragraph: { type: 'paragraph' },
  heading: { type: 'heading', props: { level: 1 } },
  heading_2: { type: 'heading', props: { level: 2 } },
  heading_3: { type: 'heading', props: { level: 3 } },
  quote: { type: 'quote' },
  code_block: { type: 'codeBlock' },
  bullet_list: { type: 'bulletListItem' },
  numbered_list: { type: 'numberedListItem' },
  check_list: { type: 'checkListItem' },
};

type InlineItem = { type: string; text?: string; content?: InlineItem[]; [k: string]: unknown };

/** Splits a block's inline content at a character offset, keeping bold/italic/links on both sides. */
function splitInline(content: InlineItem[], offset: number): [InlineItem[], InlineItem[]] {
  const before: InlineItem[] = []; const after: InlineItem[] = [];
  let pos = 0;
  for (const item of content) {
    const text = item.type === 'link' ? (item.content || []).map(c => c.text || '').join('') : (item.text ?? '');
    const len = text.length;
    if (pos + len <= offset) before.push(item);
    else if (pos >= offset) after.push(item);
    else {
      const cut = offset - pos;
      if (item.type === 'link') {
        const [lb, la] = splitInline(item.content || [], cut);
        before.push({ ...item, content: lb }); after.push({ ...item, content: la });
      } else {
        before.push({ ...item, text: text.slice(0, cut) }); after.push({ ...item, text: text.slice(cut) });
      }
    }
    pos += len;
  }
  return [before, after];
}

/** Text blocks whose content can be split at the cursor. */
const SPLITTABLE = new Set(['paragraph', 'heading', 'quote', 'bulletListItem', 'numberedListItem', 'checkListItem']);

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
  // Set below; the paste handler is given to the editor before the editor exists.
  const pasteRef = useRef<(event: ClipboardEvent) => boolean | undefined>(() => undefined);
  // uploadFile turns on the image block's Upload tab. Pasted and dropped images are placed by us,
  // exactly where the writer pastes or drops them.
  const editor = useCreateBlockNote({
    initialContent: initialBlocks,
    uploadFile,
    pasteHandler: ({ event, defaultPasteHandler }) =>
      pasteRef.current(event) ?? defaultPasteHandler({ prioritizeMarkdownOverHTML: true, plainTextAsMarkdown: true }),
  });

  type Spot = { blockId: string; where: 'before' | 'after' | 'replace' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ed = editor as any; // block types are checked at runtime; BlockNote's generics are very strict

  /** Where the cursor is: replace an empty line, else before/after the line or split it at the cursor. */
  const spotAtCursor = (): Spot => {
    const block = editor.getTextCursorPosition().block;
    const content = Array.isArray(block.content) ? (block.content as InlineItem[]) : null;
    const length = content ? splitInline(content, Infinity)[0].reduce((n, i) => n + (i.type === 'link' ? (i.content || []).map(c => c.text || '').join('').length : (i.text ?? '').length), 0) : 0;
    if (block.type === 'paragraph' && length === 0) return { blockId: block.id, where: 'replace' };
    if (!content || !SPLITTABLE.has(block.type)) return { blockId: block.id, where: 'after' };
    const offset = editor.prosemirrorState.selection.$from.parentOffset;
    if (offset <= 0) return { blockId: block.id, where: 'before' };
    if (offset >= length) return { blockId: block.id, where: 'after' };
    // Mid-line: split the line at the cursor; new content goes between the two halves.
    const [before, after] = splitInline(content, offset);
    ed.updateBlock(block, { content: before });
    ed.insertBlocks([{ type: block.type, props: block.props, content: after }], block, 'after');
    return { blockId: block.id, where: 'after' };
  };

  /** Inserts blocks at a spot and returns them. */
  const place = (blocks: unknown[], spot: Spot) => {
    const target = editor.getBlock(spot.blockId);
    if (!target) return ed.insertBlocks(blocks, editor.document[editor.document.length - 1], 'after');
    if (spot.where === 'replace') return ed.replaceBlocks([target], blocks).insertedBlocks;
    return ed.insertBlocks(blocks, target, spot.where);
  };

  /** Uploads images, showing each one's placeholder where it will appear. */
  const insertImages = async (files: File[], spot: Spot) => {
    const images = files.filter(f => f.type.startsWith('image/'));
    if (images.length < files.length) toast.error('Only images can be uploaded for now (JPG, PNG, GIF, WebP or SVG).');
    if (!images.length) return;
    const placeholders = place(images.map(f => ({ type: 'image', props: { name: f.name } })), spot) as { id: string }[];
    await Promise.all(images.map(async (file, i) => {
      const id = placeholders[i]?.id;
      try {
        const url = await uploadImage(file);
        if (id && editor.getBlock(id)) ed.updateBlock(id, { props: { url, name: file.name } });
      } catch (e) {
        if (id && editor.getBlock(id)) editor.removeBlocks([id]);
        toast.error(e instanceof Error ? e.message : 'The image didn’t upload.');
      }
    }));
  };

  pasteRef.current = (event: ClipboardEvent) => {
    const cd = event.clipboardData;
    if (!cd) return undefined;
    const files = Array.from(cd.files ?? []);
    if (files.length && !cd.types.includes('text/html')) { void insertImages(files, spotAtCursor()); return true; }

    const text = cd.getData('text/plain');
    const html = cd.getData('text/html');
    const block = editor.getTextCursorPosition().block;
    // One line, or pasting into code: the default already puts it right at the cursor.
    if (block.type === 'codeBlock' || !/\n\s*\S/.test((text || '').trim() ? text.trim() : (html ? 'x\nx' : ''))) return undefined;

    event.preventDefault();
    if (!editor.prosemirrorState.selection.empty) editor.transact(tr => { tr.deleteSelection(); });
    void (async () => {
      const parsed = text.trim() ? await editor.tryParseMarkdownToBlocks(text) : await editor.tryParseHTMLToBlocks(html);
      if (!parsed.length) return;
      const inserted = place(parsed, spotAtCursor()) as { id: string }[];
      const last = inserted[inserted.length - 1];
      if (last) { try { editor.setTextCursorPosition(last.id, 'end'); } catch { /* e.g. an image has no text cursor */ } }
    })();
    return true;
  };

  const onDropCapture = (e: React.DragEvent) => {
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!files.length) return; // moving blocks around inside the editor carries no files
    e.preventDefault(); e.stopPropagation();
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-node-type="blockContainer"]');
    const id = el?.getAttribute('data-id');
    const block = id ? editor.getBlock(id) : undefined;
    if (!el || !block) { void insertImages(files, { blockId: editor.document[editor.document.length - 1].id, where: 'after' }); return; }
    const empty = block.type === 'paragraph' && Array.isArray(block.content) && block.content.length === 0;
    const r = el.getBoundingClientRect();
    void insertImages(files, { blockId: block.id, where: empty ? 'replace' : e.clientY < r.top + r.height / 2 ? 'before' : 'after' });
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
    <div className="bn-echo" onDropCapture={onDropCapture}>
      <BlockNoteView editor={editor} theme={ECHO_THEME} formattingToolbar={false} slashMenu={false} onChange={() => { void emit(); }}>
        <SuggestionMenuController triggerCharacter="/" getItems={async query =>
          filterSuggestionItems(getDefaultReactSlashMenuItems(editor)
            .filter(item => !HIDDEN_SLASH_ITEMS.has((item as { key?: string }).key ?? ''))
            .map(item => {
              const turn = TURN_INTO[(item as { key?: string }).key ?? ''];
              return turn ? { ...item, onItemClick: () => { ed.updateBlock(editor.getTextCursorPosition().block, turn); } } : item;
            }), query)} />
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
