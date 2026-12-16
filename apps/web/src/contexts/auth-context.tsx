"use client";

import { createContext, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { AuthUser } from '@/lib/types';

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  login: (user: AuthUser) => void;
  logout: () => Promise<boolean>;
  updateUser: (user: AuthUser) => void;
  checkAuth: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

async function purgeClientPrivateCaches() {
  if (typeof window === 'undefined') return;
  try {
    navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_PRIVATE_CACHES' });
  } catch {
    // ignore SW messaging errors
  }
  try {
    if ('caches' in window) {
      await Promise.all([
        window.caches.delete('apis').catch(() => false),
        window.caches.delete('next-data').catch(() => false),
      ]);
    }
  } catch {
    // ignore CacheStorage errors
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const lastUserIdRef = useRef<number | null>(null);

  const resetCachesIfAccountChanged = (nextUserId: number | null) => {
    const prevUserId = lastUserIdRef.current;
    if (prevUserId !== null && prevUserId !== nextUserId) {
      void queryClient.cancelQueries();
      queryClient.clear();
      void purgeClientPrivateCaches();
    }
    lastUserIdRef.current = nextUserId;
  };

  useEffect(() => {
    if (/\/(?:login|register)\/?$/.test(pathname)) {
      setIsLoading(false);
      return;
    }

    void checkAuth();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const checkAuth = async () => {
    try {
      const response = await fetch('/api/auth/me', {
        credentials: 'include',
        cache: 'no-store',
      });

      if (response.ok) {
        const data = await response.json();
        const nextUser: AuthUser | null = data.user ?? null;
        resetCachesIfAccountChanged(nextUser?.id ?? null);
        setUser(nextUser);
      } else {
        resetCachesIfAccountChanged(null);
        setUser(null);
      }
    } catch (error) {
      console.error('[Auth Context] Auth check error:', error);
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  };

  const login = (userData: AuthUser) => {
    resetCachesIfAccountChanged(userData.id);
    setUser(userData);
  };

  const logout = async (): Promise<boolean> => {
    let serverConfirmed = false;
    try {
      const res = await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      serverConfirmed = res.ok;
      if (!res.ok) {
        console.warn('[Auth Context] Logout was not confirmed by server:', res.status);
      }
    } catch (error) {
      console.error('Logout failed:', error);
    } finally {
      lastUserIdRef.current = null;
      await queryClient.cancelQueries().catch(() => undefined);
      queryClient.clear();
      await purgeClientPrivateCaches();
      setUser(null);
    }
    return serverConfirmed;
  };

  const updateUser = (userData: AuthUser) => {
    setUser(userData);
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, login, logout, updateUser, checkAuth }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
