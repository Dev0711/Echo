'use client';

import { useEffect, useState } from 'react';
import { auth } from '@/lib/auth';
import { PlatformMark } from '@/components/PlatformMark';

export default function LoginPage() {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (auth.isAuthenticated()) { window.location.href = '/dashboard'; return; }
    setFailed(new URLSearchParams(window.location.search).has('error'));
  }, []);

  return (
    <div className="welcome">
      <div className="w-left">
        <div className="brand"><span className="brand-mark">e</span><span>Echo</span></div>
        <h1>Write once.<br /><em>Publish</em> everywhere developers read.</h1>
        <p>Draft in one calm editor, then send the same post to Dev.to and Hashnode. Each one gets the right format and links back to your original.</p>
        {failed && <div className="status-line bad" role="alert" style={{ alignSelf: 'flex-start' }}>Sign-in didn’t complete. Please try again.</div>}
        <button className="g-btn" onClick={() => auth.loginWithGoogle()}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M45 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.8-2.1 5.1-4.4 6.7v5.5h7.1c4.2-3.9 6.5-9.6 6.5-16.2z" /><path fill="#34A853" d="M24 46c5.9 0 10.9-2 14.5-5.3l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9H4.5v5.7C8.1 41.1 15.5 46 24 46z" /><path fill="#FBBC05" d="M11.8 28.3c-.4-1.3-.7-2.8-.7-4.3s.3-3 .7-4.3V14H4.5C3 17 2 20.4 2 24s1 7 2.5 10l7.3-5.7z" /><path fill="#EA4335" d="M24 10.7c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 29.9 2 24 2 15.5 2 8.1 6.9 4.5 14l7.3 5.7c1.7-5.2 6.5-9 12.2-9z" /></svg>
          Continue with Google
        </button>
        <div className="w-plats">{['devto', 'hashnode', 'medium', 'hackernoon', 'dzone'].map(id => <PlatformMark key={id} id={id} />)}<span>and more coming</span></div>
      </div>
      <div className="w-right" aria-hidden="true">
        <div className="w-card">
          <span className="pill pub">Published to 2 platforms</span>
          <h3>Designing idempotent webhooks in Spring Boot</h3>
          <p>Retries are guaranteed. Duplicates don’t have to be. A walkthrough of idempotency keys and a replay-safe handler.</p>
          <div className="plats"><PlatformMark id="devto" state="ok" /><PlatformMark id="hashnode" state="ok" /></div>
        </div>
      </div>
    </div>
  );
}
