'use client';
import { auth } from './auth';
import { BACKEND_URL } from './config';

const MAX_BYTES = 10 * 1024 * 1024;

/**
 * Uploads an image to the writer's Cloudinary account (signed by the backend) and returns its
 * https URL. Errors carry a message that can be shown to the writer as-is.
 */
export async function uploadImage(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Only images can be uploaded for now (JPG, PNG, GIF, WebP or SVG).');
  }
  if (file.size > MAX_BYTES) {
    throw new Error('That image is larger than 10 MB. Try a smaller or compressed one.');
  }

  let sig: { signature: string; timestamp: number; apiKey: string; cloudName: string };
  try {
    const res = await fetch(`${BACKEND_URL}/api/media/signature`, { headers: { Authorization: `Bearer ${auth.getToken()}` } });
    if (res.status === 400) throw new Error('Image uploads aren’t set up on the server yet (Cloudinary settings are missing).');
    if (!res.ok) throw new Error('upload');
    sig = await res.json();
  } catch (e) {
    if (e instanceof Error && e.message !== 'upload' && !(e instanceof TypeError)) throw e;
    throw new Error('The image didn’t upload. Check your connection and try again.');
  }

  try {
    const form = new FormData();
    form.append('file', file);
    form.append('api_key', sig.apiKey);
    form.append('timestamp', String(sig.timestamp));
    form.append('signature', sig.signature);
    const res = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, { method: 'POST', body: form });
    const data = await res.json();
    if (!res.ok || !data.secure_url) throw new Error('upload');
    return data.secure_url as string;
  } catch {
    throw new Error('The image didn’t upload. Check your connection and try again.');
  }
}
