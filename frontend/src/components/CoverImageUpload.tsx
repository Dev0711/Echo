'use client';
import { useRef, useState } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';
import { uploadImage } from '@/lib/upload';
import { toast } from '@/lib/toast';

/** Cover image above the title: "+ Add cover" when empty, the image with Change/Remove when set. */
export function CoverImage({ url, onChange }: { url?: string | null; onChange: (url: string | null) => void }) {
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    setUploading(true);
    try { onChange(await uploadImage(file)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'The cover image didn’t upload.'); }
    finally { setUploading(false); }
  };

  const input = <input ref={fileRef} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ''; }} />;

  if (!url) {
    return (
      <div className="cover-add" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void upload(f); }}>
        <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}>
          {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />}{uploading ? 'Uploading cover…' : 'Add cover'}
        </button>
        {input}
      </div>
    );
  }
  return (
    <div className="cover">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt="Cover" />
      <div className="cover-acts">
        <button type="button" className="btn sm" onClick={() => fileRef.current?.click()} disabled={uploading}>{uploading && <Loader2 size={13} className="animate-spin" />}Change</button>
        <button type="button" className="btn sm" onClick={() => onChange(null)}>Remove</button>
      </div>
      {input}
    </div>
  );
}
