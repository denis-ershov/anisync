'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Play,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useLocale } from 'next-intl';

import { cn } from '@/lib/utils';

export type LightboxImageItem = {
  /** URL для миниатюры */
  thumbSrc: string;
  /** Полноразмерный URL для просмотра в лайтбоксе (если не задан, берётся thumbSrc) */
  fullSrc?: string;
  alt?: string;
};

export type LightboxVideoItem = {
  videoId: string;
  name: string;
};

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

function isSafeYoutubeId(videoId: string): boolean {
  return YOUTUBE_ID_RE.test(videoId.trim());
}

type ImageLightboxModalProps = {
  images: LightboxImageItem[];
  index: number | null;
  onIndexChange: (next: number | null) => void;
  title?: string;
};

/**
 * Полноэкранный лайтбокс изображений поверх любых модальных окон.
 * Поддерживает клавиатуру (←/→/Esc), свайпы на тач-экранах, увеличение и ленту миниатюр.
 */
export function ImageLightboxModal({
  images,
  index,
  onIndexChange,
  title,
}: ImageLightboxModalProps) {
  const locale = useLocale();
  const isRu = locale === 'ru';
  const [zoomed, setZoomed] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);

  const open = index !== null && index >= 0 && index < images.length;
  const current = open ? images[index] : null;
  const total = images.length;

  const goPrev = useCallback(() => {
    if (index === null || total <= 1) return;
    setZoomed(false);
    onIndexChange((index - 1 + total) % total);
  }, [index, total, onIndexChange]);

  const goNext = useCallback(() => {
    if (index === null || total <= 1) return;
    setZoomed(false);
    onIndexChange((index + 1) % total);
  }, [index, total, onIndexChange]);

  useEffect(() => {
    setZoomed(false);
  }, [index]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goPrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        goNext();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, goPrev, goNext]);

  useEffect(() => {
    if (open && activeThumbRef.current) {
      activeThumbRef.current.scrollIntoView({
        behavior: 'smooth',
        inline: 'center',
        block: 'nearest',
      });
    }
  }, [open, index]);

  const activeSrc = current ? current.fullSrc || current.thumbSrc : '';

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          setZoomed(false);
          onIndexChange(null);
        }
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-black/92 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className="fixed inset-0 z-[70] flex flex-col outline-none"
          onTouchStart={(event) => {
            if (zoomed || event.touches.length !== 1) return;
            touchStartXRef.current = event.touches[0].clientX;
          }}
          onTouchEnd={(event) => {
            if (zoomed || touchStartXRef.current === null || event.changedTouches.length !== 1) {
              touchStartXRef.current = null;
              return;
            }
            const deltaX = event.changedTouches[0].clientX - touchStartXRef.current;
            touchStartXRef.current = null;
            if (Math.abs(deltaX) >= 48) {
              if (deltaX > 0) goPrev();
              else goNext();
            }
          }}
        >
          <DialogPrimitive.Title className="sr-only">
            {title || (isRu ? 'Просмотр изображения' : 'Image viewer')}
          </DialogPrimitive.Title>
          <DialogPrimitive.Description className="sr-only">
            {isRu
              ? 'Используйте стрелки влево и вправо для навигации или Escape для закрытия'
              : 'Use left and right arrows to navigate or Escape to close'}
          </DialogPrimitive.Description>

          {/* Верхняя панель управления */}
          <div className="flex shrink-0 items-center justify-between gap-3 px-3 py-2.5 text-white sm:px-5 sm:py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              {total > 0 && index !== null ? (
                <span className="shrink-0 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-extrabold tabular-nums">
                  {index + 1} / {total}
                </span>
              ) : null}
              {title ? (
                <span className="truncate text-xs font-bold text-white/85 sm:text-sm">
                  {title}
                </span>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                aria-label={zoomed ? (isRu ? 'Уменьшить' : 'Zoom out') : (isRu ? 'Увеличить' : 'Zoom in')}
                title={zoomed ? (isRu ? 'Уменьшить' : 'Zoom out') : (isRu ? 'Увеличить' : 'Zoom in')}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)]"
              >
                {zoomed ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
              </button>

              {activeSrc ? (
                <a
                  href={activeSrc}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={isRu ? 'Открыть оригинал' : 'Open original'}
                  title={isRu ? 'Открыть оригинал' : 'Open original'}
                  className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)]"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              ) : null}

              <DialogPrimitive.Close
                aria-label={isRu ? 'Закрыть' : 'Close'}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-white/15 text-white transition-colors hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)]"
              >
                <X className="h-5 w-5" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* Область просмотра изображения */}
          <div
            className={cn(
              'relative flex min-h-0 flex-1 items-center justify-center px-2 py-1 sm:px-14',
              zoomed ? 'overflow-auto' : 'overflow-hidden',
            )}
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                onIndexChange(null);
              }
            }}
          >
            {total > 1 ? (
              <button
                type="button"
                onClick={goPrev}
                aria-label={isRu ? 'Предыдущее изображение' : 'Previous image'}
                className="absolute left-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white backdrop-blur-md transition-colors hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)] sm:left-4"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
            ) : null}

            {current ? (
              // Нативный <img> даёт мгновенное точное масштабирование без ограничений aspect-ratio
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={activeSrc}
                alt={current.alt || title || ''}
                onClick={() => setZoomed((z) => !z)}
                className={cn(
                  'select-none rounded-[var(--radius-control)] shadow-[0_24px_80px_rgba(0,0,0,0.75)] transition-transform duration-200',
                  zoomed
                    ? 'max-h-none max-w-none cursor-zoom-out object-contain sm:scale-125'
                    : 'max-h-[76dvh] max-w-[94vw] cursor-zoom-in object-contain sm:max-h-[80dvh] sm:max-w-[88vw]',
                )}
                style={zoomed ? { width: 'min(160vw, 1800px)', height: 'auto' } : undefined}
              />
            ) : null}

            {total > 1 ? (
              <button
                type="button"
                onClick={goNext}
                aria-label={isRu ? 'Следующее изображение' : 'Next image'}
                className="absolute right-2 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/65 text-white backdrop-blur-md transition-colors hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)] sm:right-4"
              >
                <ChevronRight className="h-6 w-6" />
              </button>
            ) : null}
          </div>

          {/* Нижняя лента миниатюр */}
          {total > 1 ? (
            <div className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-6">
              <div className="mx-auto flex max-w-4xl items-center gap-2 overflow-x-auto py-1 [scrollbar-width:thin]">
                {images.map((item, idx) => {
                  const isActive = idx === index;
                  return (
                    <button
                      key={`${item.thumbSrc}-${idx}`}
                      ref={isActive ? activeThumbRef : null}
                      type="button"
                      onClick={() => onIndexChange(idx)}
                      aria-label={`${isRu ? 'Изображение' : 'Image'} ${idx + 1}`}
                      aria-current={isActive ? 'true' : undefined}
                      className={cn(
                        'relative h-12 w-20 shrink-0 overflow-hidden rounded-md border-2 transition-all sm:h-14 sm:w-24',
                        isActive
                          ? 'border-[var(--iris)] opacity-100 ring-2 ring-[var(--iris)]/40'
                          : 'border-transparent opacity-55 hover:opacity-90',
                      )}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.thumbSrc}
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

type VideoPlayerModalProps = {
  videos: LightboxVideoItem[];
  activeIndex: number | null;
  onActiveIndexChange: (next: number | null) => void;
  title?: string;
};

/**
 * Модальное окно видеоплеера (YouTube).
 * - На десктопе (md+): занимает ~80% ширины экрана, ограничиваясь по высоте экрана (16:9 без обрезки).
 * - На планшетах (sm): до 92% ширины.
 * - На мобильных (< sm): 96% ширины в портрете и адаптивная высота в ландшафтной ориентации.
 */
export function VideoPlayerModal({
  videos,
  activeIndex,
  onActiveIndexChange,
  title,
}: VideoPlayerModalProps) {
  const locale = useLocale();
  const isRu = locale === 'ru';

  const open = activeIndex !== null && activeIndex >= 0 && activeIndex < videos.length;
  const current = open ? videos[activeIndex] : null;
  const safeId = current && isSafeYoutubeId(current.videoId) ? current.videoId.trim() : null;
  const hasMultiple = videos.length > 1;

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onActiveIndexChange(null);
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[70] bg-black/88 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          className={cn(
            'fixed left-1/2 top-1/2 z-[70] flex -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-panel)] border border-white/15 bg-[#0b0c14] text-white shadow-[0_32px_120px_rgba(0,0,0,0.85)] outline-none',
            // Адаптивный расчёт размера:
            // - mobile portrait: 96vw; mobile landscape (малая высота): ограничиваем по dvh с сохранением 16:9
            // - tablet (sm): 92vw; desktop (md+): 80vw (с потолком по высоте экрана, чтобы 16:9 никогда не обрезался)
            hasMultiple
              ? 'w-[min(96vw,calc((92dvh-104px)*16/9))] sm:w-[min(92vw,calc((90dvh-112px)*16/9))] md:w-[min(80vw,calc((90dvh-116px)*16/9))]'
              : 'w-[min(96vw,calc((92dvh-56px)*16/9))] sm:w-[min(92vw,calc((88dvh-56px)*16/9))] md:w-[min(80vw,calc((88dvh-56px)*16/9))]',
            'max-h-[94dvh]',
          )}
        >
          {/* Шапка модалки видео */}
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 py-2 sm:px-4 sm:py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Play className="h-4 w-4 shrink-0 fill-[var(--iris)] text-[var(--iris)]" aria-hidden />
              <div className="min-w-0">
                <DialogPrimitive.Title className="truncate text-xs font-extrabold text-white sm:text-sm">
                  {current?.name || title || (isRu ? 'Трейлер' : 'Trailer')}
                </DialogPrimitive.Title>
                {title && current?.name && current.name !== title ? (
                  <DialogPrimitive.Description className="hidden truncate text-[11px] text-white/60 sm:block">
                    {title}
                  </DialogPrimitive.Description>
                ) : (
                  <DialogPrimitive.Description className="sr-only">
                    {current?.name || title || 'Video'}
                  </DialogPrimitive.Description>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {safeId ? (
                <a
                  href={`https://www.youtube.com/watch?v=${safeId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-white/15 bg-white/5 px-2.5 text-xs font-bold text-white/85 transition-colors hover:bg-white/15 hover:text-white"
                >
                  <span className="hidden sm:inline">YouTube</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : null}

              <DialogPrimitive.Close
                aria-label={isRu ? 'Закрыть' : 'Close'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)]"
              >
                <X className="h-4 w-4" />
              </DialogPrimitive.Close>
            </div>
          </div>

          {/* 16:9 Плеер */}
          <div className="relative aspect-video w-full shrink-0 bg-black">
            {safeId ? (
              <iframe
                key={safeId}
                src={`https://www.youtube-nocookie.com/embed/${safeId}?autoplay=1&rel=0&modestbranding=1`}
                title={current?.name || title || 'YouTube video'}
                className="h-full w-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
            ) : (
              <div className="flex h-full items-center justify-center text-sm text-white/60">
                {isRu ? 'Видео недоступно' : 'Video unavailable'}
              </div>
            )}
          </div>

          {/* Переключатель трейлеров, если их несколько */}
          {hasMultiple ? (
            <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-t border-white/10 bg-[#0f101a] px-3 py-2 [scrollbar-width:thin] sm:px-4">
              {videos.map((v, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={`${v.videoId}-${idx}`}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onActiveIndexChange(idx)}
                    className={cn(
                      'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors',
                      isActive
                        ? 'border-[var(--iris)] bg-[var(--iris)]/20 text-[#f1ebff]'
                        : 'border-white/10 bg-white/5 text-white/70 hover:bg-white/10 hover:text-white',
                    )}
                  >
                    <Play className={cn('h-3 w-3 shrink-0', isActive && 'fill-current')} aria-hidden />
                    <span className="max-w-[200px] truncate">{v.name}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
