'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

export type AppThemeMode = 'dark' | 'light' | 'system';
export type AppFontFamily = 'manrope' | 'sofia-sans' | 'inter' | 'jakarta' | 'rubik';

export const APP_FONT_OPTIONS: Array<{
  id: AppFontFamily;
  label: string;
  sample: string;
  cssFamily: string;
}> = [
  {
    id: 'manrope',
    label: 'Manrope',
    sample: 'Современный геометрический · По умолчанию',
    cssFamily: "var(--font-manrope), 'Manrope', sans-serif",
  },
  {
    id: 'sofia-sans',
    label: 'Sofia Sans',
    sample: 'Компактный выразительный · Классика AniSync',
    cssFamily: "var(--font-sofia-sans), 'Sofia Sans', sans-serif",
  },
  {
    id: 'inter',
    label: 'Inter',
    sample: 'Максимальная читаемость · Linear / Vercel',
    cssFamily: "var(--font-inter), 'Inter', sans-serif",
  },
  {
    id: 'jakarta',
    label: 'Plus Jakarta Sans',
    sample: 'Мягкий премиальный · Кино и медиа',
    cssFamily: "var(--font-jakarta), 'Plus Jakarta Sans', sans-serif",
  },
  {
    id: 'rubik',
    label: 'Rubik',
    sample: 'Дружелюбный округлый · Чёткая кириллица',
    cssFamily: "var(--font-rubik), 'Rubik', sans-serif",
  },
];

const THEME_STORAGE_KEY = 'anisync_theme';
const FONT_STORAGE_KEY = 'anisync_font';

type ThemeContextValue = {
  theme: AppThemeMode;
  resolvedTheme: 'dark' | 'light';
  setTheme: (next: AppThemeMode) => void;
  font: AppFontFamily;
  setFont: (next: AppFontFamily) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  theme: 'dark',
  resolvedTheme: 'dark',
  setTheme: () => {},
  font: 'manrope',
  setFont: () => {},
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

function applyFontAttr(font: AppFontFamily) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.font = font;
}

function isValidFont(raw: string | null): raw is AppFontFamily {
  return APP_FONT_OPTIONS.some((opt) => opt.id === raw);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppThemeMode>('dark');
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>('dark');
  const [font, setFontState] = useState<AppFontFamily>('manrope');

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem(THEME_STORAGE_KEY) as AppThemeMode | null;
      const initialTheme: AppThemeMode =
        savedTheme === 'light' || savedTheme === 'dark' || savedTheme === 'system'
          ? savedTheme
          : 'dark';
      setThemeState(initialTheme);
      const effective = resolveEffectiveTheme(initialTheme);
      setResolvedTheme(effective);
      applyThemeClass(effective);

      const savedFont = localStorage.getItem(FONT_STORAGE_KEY);
      const initialFont: AppFontFamily = isValidFont(savedFont) ? savedFont : 'manrope';
      setFontState(initialFont);
      applyFontAttr(initialFont);
    } catch {
      applyThemeClass('dark');
      applyFontAttr('manrope');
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
      localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    const effective = resolveEffectiveTheme(next);
    setResolvedTheme(effective);
    applyThemeClass(effective);
  }, []);

  const setFont = useCallback((next: AppFontFamily) => {
    setFontState(next);
    try {
      localStorage.setItem(FONT_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
    applyFontAttr(next);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, resolvedTheme, setTheme, font, setFont }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme() {
  return useContext(ThemeContext);
}
