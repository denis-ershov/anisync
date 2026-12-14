'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type AppThemeMode = 'dark' | 'light' | 'system';

const STORAGE_KEY = 'anisync_theme';

type ThemeContextValue = {
  theme: AppThemeMode;
  resolvedTheme: 'dark' | 'light';
  setTheme: (next: AppThemeMode) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  resolvedTheme: 'dark',
  setTheme: () => {},
});

function resolveEffectiveTheme(mode: AppThemeMode): 'dark' | 'light' {
  if (mode === 'light') return 'light';
  if (mode === 'dark') return 'dark';
  if (typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

function applyThemeClass(effective: 'dark' | 'light') {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.classList.toggle('dark', effective === 'dark');
  root.classList.toggle('light', effective === 'light');
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppThemeMode>('dark');
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>('dark');

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as AppThemeMode | null;
      const initial: AppThemeMode =
        saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'dark';
      setThemeState(initial);
      const effective = resolveEffectiveTheme(initial);
      setResolvedTheme(effective);
      applyThemeClass(effective);
    } catch {
      applyThemeClass('dark');
    }
  }, []);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: light)');
    const handleSystemChange = () => {
      if (theme === 'system') {
        const effective = resolveEffectiveTheme('system');
        setResolvedTheme(effective);
        applyThemeClass(effective);
      }
    };
    media.addEventListener('change', handleSystemChange);
    return () => media.removeEventListener('change', handleSystemChange);
  }, [theme]);

  const setTheme = useCallback((next: AppThemeMode) => {
    setThemeState(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    const effective = resolveEffectiveTheme(next);
    setResolvedTheme(effective);
    applyThemeClass(effective);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}
