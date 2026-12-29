import { defaultCache } from '@serwist/next/worker';
import type { PrecacheEntry, SerwistGlobalConfig } from 'serwist';
import { CacheFirst, ExpirationPlugin, NetworkOnly, Serwist } from 'serwist';

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const PRIVATE_CACHE_NAMES = ['apis', 'next-data'];

async function clearPrivateCaches() {
  if (typeof caches === 'undefined') return;
  await Promise.all(
    PRIVATE_CACHE_NAMES.map((name) => caches.delete(name).catch(() => false)),
  );
}

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // Публичные локально-кешированные медиа-ассеты (WebP фоны и логотипы) — CacheFirst на 30 дней.
    {
      matcher: ({ url, sameOrigin }) =>
        sameOrigin && url.pathname.startsWith('/api/media/asset/'),
      handler: new CacheFirst({
        cacheName: 'anisync-media-assets-v1',
        plugins: [
          new ExpirationPlugin({
            maxEntries: 500,
            maxAgeSeconds: 30 * 24 * 60 * 60,
            purgeOnQuotaError: true,
          }),
        ],
      }),
    },
    // Все остальные API-маршруты приложения строго NetworkOnly: приватные данные не должны
    // оседать в Cache Storage и показываться другому аккаунту на общем устройстве.
    {
      matcher: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith('/api/'),
      handler: new NetworkOnly(),
    },
    ...defaultCache,
  ],
  fallbacks: {
    entries: [
      {
        url: '/offline.html',
        matcher({ request }) {
          return request.destination === 'document';
        },
      },
    ],
  },
});

self.addEventListener('activate', (event) => {
  event.waitUntil(clearPrivateCaches());
});

self.addEventListener('message', (event) => {
  if (event.data && typeof event.data === 'object' && event.data.type === 'CLEAR_PRIVATE_CACHES') {
    event.waitUntil(clearPrivateCaches());
  }
});

serwist.addEventListeners();
