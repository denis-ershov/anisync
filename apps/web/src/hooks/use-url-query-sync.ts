'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { buildSyncedQueryString, readEntryId, type QueryParamValue } from '@/lib/ui/url-query';

type Params = Record<string, QueryParamValue>;

export const MODAL_QUERY_KEYS = [
  'entry',
  'game',
  'tab',
  'selected',
  'seasonItem',
  'torrent',
  'panel',
] as const;

/**
 * Возвращает патч для очистки всех модальных query-параметров (кроме `except`, если задан),
 * чтобы параметры разных модалок и навигации по датам не накладывались друг на друга.
 */
export function clearModalParams(except?: string): Params {
  const patch: Params = {};
  for (const key of MODAL_QUERY_KEYS) {
    if (key !== except) patch[key] = null;
  }
  return patch;
}

/**
 * Читаем текущий адрес в момент записи, чтобы независимые фильтры не затирали друг друга.
 * ВАЖНО: в `history.pushState`/`replaceState` нельзя передавать внутренние ключи Next.js
 * (`__NA`, `_N`, `__PRIVATE_NEXTJS_INTERNALS_TREE`), иначе патч App Router считает вызов
 * внутренним и НЕ обновляет `useSearchParams()`. Next.js сам копирует эти поля в новый state.
 */
export function updateUrl(values: Params, push = false, modal?: string) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const before = url.href;
  url.search = buildSyncedQueryString(url.search, values);
  for (const name of ['q', 'search']) {
    const raw = values[name];
    if (typeof raw === 'string' && raw.length) url.searchParams.set(name, raw);
  }
  if (before === url.href) return;
  const prevModal =
    window.history.state && typeof window.history.state === 'object'
      ? (window.history.state as { aniModal?: string }).aniModal
      : undefined;
  const marker = modal ?? (push ? undefined : prevModal);
  const nextState: { aniModal?: string } = marker ? { aniModal: marker } : {};
  window.history[push ? 'pushState' : 'replaceState'](nextState, '', url.href);
  window.dispatchEvent(new Event('anisync:url'));
}

export function loginUrl(message?: string) {
  const params = new URLSearchParams({ returnTo: location.pathname + location.search + location.hash });
  if (message) params.set('message', message);
  return '/login?' + params;
}

export function useUrlDetail(key: string) {
  const params = useSearchParams();
  const value = params.get(key);
  const select = useCallback((next: string | null) => {
    const current = new URLSearchParams(location.search).get(key);
    if (current === next) return;
    if (!next && history.state?.aniModal === key) {
      history.back();
      return;
    }
    const change: Params = next
      ? { ...clearModalParams(key), [key]: next }
      : { [key]: null };
    if (key === 'game') change.tab = null;
    updateUrl(change, Boolean(next && !current), next && !current ? key : undefined);
  }, [key]);
  const clearInvalid = useCallback(() => {
    const change: Params = { [key]: null };
    if (key === 'game') change.tab = null;
    updateUrl(change, false);
  }, [key]);
  return [value, select, clearInvalid] as const;
}

export function useGameUrl() {
  const [value, select, clearInvalid] = useUrlDetail('game');
  const id = readEntryId(value);
  useEffect(() => {
    if (value && id === null) clearInvalid();
  }, [value, id, clearInvalid]);
  return [
    id,
    useCallback((nextId: number | null) => select(nextId ? String(nextId) : null), [select]),
    clearInvalid,
  ] as const;
}

export function useSyncUrlQuery(values: Params, defaults: Params) {
  const key = JSON.stringify([values, defaults]);
  const last = useRef<Params | null>(null);
  useEffect(() => {
    const previous = last.current;
    last.current = values;
    const patch: Params = {};
    for (const [name, value] of Object.entries(values)) {
      if (previous && previous[name] === value) continue;
      patch[name] = value === defaults[name] ? null : value;
    }
    if ('month' in patch && previous) {
      patch.date = null;
      Object.assign(patch, clearModalParams());
    }
    const changesPage = Boolean(
      previous && ('month' in patch || ('page' in patch && Object.keys(patch).length === 1)),
    );
    if (changesPage) {
      Object.assign(patch, clearModalParams());
    }
    updateUrl(patch, changesPage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
