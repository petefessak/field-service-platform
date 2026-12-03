'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import type { Account } from '@/lib/types';

/** Type-ahead account search. */
export function AccountPicker({ value, onChange }: { value: Account | null; onChange: (a: Account | null) => void }) {
  const { api } = useAuth();
  const [q, setQ] = useState('');
  const [options, setOptions] = useState<Account[]>([]);

  useEffect(() => {
    if (value || q.trim().length < 2) {
      setOptions([]);
      return;
    }
    const h = setTimeout(() => {
      api<{ items: Account[] }>(`/accounts?kind=CUSTOMER&take=10&q=${encodeURIComponent(q.trim())}`)
        .then((r) => setOptions(r.items))
        .catch(() => setOptions([]));
    }, 250);
    return () => clearTimeout(h);
  }, [q, value, api]);

  if (value) {
    return (
      <div className="row">
        <strong>{value.name}</strong>
        <button type="button" className="link-btn" onClick={() => onChange(null)}>Change</button>
      </div>
    );
  }
  return (
    <div>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type at least 2 letters of the client name" style={{ width: '100%' }} />
      {options.length > 0 && (
        <div className="panel" style={{ padding: 4, marginTop: 4 }}>
          {options.map((a) => (
            <div key={a.id}>
              <button type="button" className="link-btn" style={{ padding: 6 }} onClick={() => onChange(a)}>
                {a.name}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
