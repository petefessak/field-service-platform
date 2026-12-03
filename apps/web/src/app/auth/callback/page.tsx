'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { userManager } from '@/lib/auth';

/** Keycloak sends the browser back here after sign-in. */
export default function AuthCallback() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    userManager()
      .signinRedirectCallback()
      .then((user) => {
        const returnTo = (user.state as { returnTo?: string } | undefined)?.returnTo;
        // Only same-site paths, never an outside URL.
        window.location.replace(returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') ? returnTo : '/tickets');
      })
      .catch((e: Error) => setError(e.message));
  }, [router]);
  return <div className="center">{error ? <div className="alert error">Sign-in failed: {error}</div> : <span className="muted">Signing in…</span>}</div>;
}
