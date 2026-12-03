'use client';

import { User, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Me } from './types';

export const AUTH_MODE = process.env.NEXT_PUBLIC_AUTH_MODE === 'dev' ? 'dev' : 'keycloak';
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';
const DEV_KEY = 'dev-staff-id';

let manager: UserManager | null = null;
export function userManager(): UserManager {
  if (!manager) {
    const origin = window.location.origin;
    manager = new UserManager({
      authority: process.env.NEXT_PUBLIC_KEYCLOAK_ISSUER ?? 'http://localhost:8080/realms/staff',
      client_id: process.env.NEXT_PUBLIC_KEYCLOAK_CLIENT_ID ?? 'office-web',
      redirect_uri: `${origin}/auth/callback`,
      post_logout_redirect_uri: origin,
      response_type: 'code',
      scope: 'openid profile email',
      automaticSilentRenew: true,
      // Session storage: the sign-in ends when the browser tab closes.
      userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    });
  }
  return manager;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

interface AuthState {
  me: Me | null;
  loading: boolean;
  error: string | null;
  signIn: (devStaffId?: string) => Promise<void>;
  signOut: () => Promise<void>;
  api: <T>(path: string, init?: { method?: string; body?: unknown }) => Promise<T>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [devId, setDevId] = useState<string | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const headers = useCallback((): Record<string, string> => {
    if (AUTH_MODE === 'dev') return devId ? { 'x-staff-id': devId } : {};
    return user?.access_token ? { authorization: `Bearer ${user.access_token}` } : {};
  }, [user, devId]);

  const api = useCallback(
    async <T,>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> => {
      const res = await fetch(`${API_URL}${path}`, {
        method: init.method ?? 'GET',
        headers: { ...headers(), ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
      const text = await res.text();
      const data = text ? JSON.parse(text) : null;
      if (!res.ok) {
        const issues = data?.message?.issues ?? data?.issues;
        const detail = Array.isArray(issues) ? issues.map((i: { path: string; message: string }) => `${i.path}: ${i.message}`).join('; ') : '';
        const msg = typeof data?.message === 'string' ? data.message : data?.message?.message ?? res.statusText;
        throw new ApiError(res.status, detail ? `${msg} (${detail})` : msg);
      }
      return data as T;
    },
    [headers],
  );

  // Restore an existing session on load.
  useEffect(() => {
    if (AUTH_MODE === 'dev') {
      setDevId(window.localStorage.getItem(DEV_KEY));
      return;
    }
    const um = userManager();
    um.getUser().then((u) => {
      setUser(u && !u.expired ? u : null);
      if (!u || u.expired) setLoading(false);
    });
    const onLoaded = (u: User) => setUser(u);
    const onGone = () => setUser(null);
    um.events.addUserLoaded(onLoaded);
    um.events.addUserUnloaded(onGone);
    um.events.addSilentRenewError(onGone);
    return () => {
      um.events.removeUserLoaded(onLoaded);
      um.events.removeUserUnloaded(onGone);
      um.events.removeSilentRenewError(onGone);
    };
  }, []);

  // Load the staff profile whenever the sign-in changes.
  useEffect(() => {
    const signedIn = AUTH_MODE === 'dev' ? !!devId : !!user;
    if (!signedIn) {
      setMe(null);
      if (AUTH_MODE === 'dev') setLoading(false);
      return;
    }
    setLoading(true);
    api<Me>('/me')
      .then((m) => {
        setMe(m);
        setError(null);
      })
      .catch((e: ApiError) => {
        setMe(null);
        setError(e.message);
      })
      .finally(() => setLoading(false));
  }, [user, devId, api]);

  const signIn = useCallback(async (devStaffId?: string) => {
    if (AUTH_MODE === 'dev') {
      if (!devStaffId) return;
      window.localStorage.setItem(DEV_KEY, devStaffId);
      setDevId(devStaffId);
      return;
    }
    await userManager().signinRedirect({ state: { returnTo: window.location.pathname } });
  }, []);

  const signOut = useCallback(async () => {
    setMe(null);
    if (AUTH_MODE === 'dev') {
      window.localStorage.removeItem(DEV_KEY);
      setDevId(null);
      return;
    }
    await userManager().signoutRedirect();
  }, []);

  const value = useMemo(() => ({ me, loading, error, signIn, signOut, api }), [me, loading, error, signIn, signOut, api]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

export const canDispatch = (me: Me | null) => me?.role === 'ADMIN' || me?.role === 'DISPATCHER';
export const canEdit = (me: Me | null) => canDispatch(me) || me?.role === 'BILLING';
