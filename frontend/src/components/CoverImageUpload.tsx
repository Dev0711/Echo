'use client';
import { useRef, useState } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';
import { auth } from '@/lib/auth';
import { BACKEND_URL } from '@/lib/config';
import { toast } from '@/lib/toast';

/** Cover image above the title: "+ Add cover" when empty, the image with Change/Remove when set. */
export function CoverImage({ url, onChange }: { url?: string | null; onChange: (url: string | null) => void }) {
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const upload = async (file: File) => {
    if (!file.type.startsWith('image/')) { toast.error('Choose an image file (JPG, PNG, GIF or WebP).'); return; }
    setUploading(true);
    try {
      const sigRes = await fetch(`${BACKEND_URL}/api/media/signature`, { headers: { Authorization: `Bearer ${auth.getToken()}` } });
      if (!sigRes.ok) throw new Error('signature');
      const sig = await sigRes.json();
      const form = new FormData();
      form.append('file', file); form.append('api_key', sig.apiKey); form.append('timestamp', String(sig.timestamp)); form.append('signature', sig.signature);
      const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, { method: 'POST', body: form });
      const data = await res.json();
      if (data.secure_url) onChange(data.secure_url); else throw new Error('upload');
    } catch {
      toast.error('The cover image didn’t upload. Check your connection and try again.');
    } finally { setUploading(false); }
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
