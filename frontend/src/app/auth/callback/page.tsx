'use client';

import { useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { auth } from '@/lib/auth';
import { Loader2 } from 'lucide-react';

function CallbackHandler() {
  const searchParams = useSearchParams();

  useEffect(() => {
    const token = searchParams.get('token');
    const error = searchParams.get('error');
    if (token) { auth.setToken(token); window.location.href = '/dashboard'; }
    else if (error) { window.location.href = '/login?error=' + error; }
    else { window.location.href = '/login'; }
  }, [searchParams]);

  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <span className="brand-mark" style={{ width: 32, height: 32, fontSize: 15 }}>e</span>
        <span className="muted" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Loader2 size={15} className="animate-spin" />Signing you in…</span>
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <Loader2 size={18} className="animate-spin muted" />
      </div>
    }>
      <CallbackHandler />
    </Suspense>
  );
}
