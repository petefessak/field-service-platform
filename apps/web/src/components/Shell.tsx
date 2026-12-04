'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ReactNode, useState } from 'react';
import { AUTH_MODE, useAuth } from '@/lib/auth';

const LINKS = [
  { href: '/tickets', label: 'Tickets' },
  { href: '/dispatch', label: 'Dispatch' },
  { href: '/accounts', label: 'Accounts' },
  { href: '/workers', label: 'Techs and contractors' },
  { href: '/trucks', label: 'Trucks' },
  { href: '/regions', label: 'Regions' },
];

export function Shell({ children }: { children: ReactNode }) {
  const { me, loading, error, signIn, signOut } = useAuth();
  const path = usePathname();
  const [devId, setDevId] = useState('');

  if (path.startsWith('/auth/')) return <>{children}</>;
  if (loading) return <div className="center muted">Loading…</div>;

  if (!me) {
    return (
      <div className="center">
        <div className="panel signin">
          <h1>Sign in</h1>
          {error && <div className="alert error">{error}</div>}
          {AUTH_MODE === 'dev' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void signIn(devId.trim());
              }}
            >
              <p className="muted small">Development mode: paste a staff ID printed by the seed script.</p>
              <label>
                Staff ID
                <input value={devId} onChange={(e) => setDevId(e.target.value)} />
              </label>
              <p>
                <button className="primary" type="submit">Continue</button>
              </p>
            </form>
          ) : (
            <>
              <p className="muted">Use your company staff login.</p>
              <button className="primary" onClick={() => void signIn()}>Sign in</button>
              {error && (
                <p>
                  <button className="link-btn" onClick={() => void signOut()}>Sign out and try another account</button>
                </p>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="shell">
      <nav className="nav">
        <div className="brand">Field Service</div>
        {LINKS.map((l) => (
          <Link key={l.href} href={l.href} className={path.startsWith(l.href) ? 'active' : ''}>
            {l.label}
          </Link>
        ))}
        <div className="who">
          <div>{me.name}</div>
          <div className="muted">{me.role.toLowerCase().replace('_', ' ')}</div>
          <button onClick={() => void signOut()}>Sign out</button>
        </div>
      </nav>
      <main className="main">{children}</main>
    </div>
  );
}
