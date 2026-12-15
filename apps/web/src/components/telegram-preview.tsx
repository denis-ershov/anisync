'use client';

import Image from 'next/image';
import { Fragment, useState } from 'react';
import { useLocale } from 'next-intl';
import { Check, Code2, Copy, Loader2, Send, Smartphone, Sun, Moon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  TELEGRAM_SAMPLE_SCENARIOS,
  getSampleScenario,
} from '@/lib/integrations/telegram/scenarios';
import {
  normalizeProgressScale,
  normalizeTelegramStyle,
  resolveProgressScale,
  type RichMessageBlock,
  type RichText,
  type TelegramCanonicalStyle,
  type TelegramRichMessagePayload,
  type TelegramSampleScenarioId,
} from '@/lib/integrations/telegram/types';
import type { NotificationPreferences } from '@/lib/types';

type WatchlistPreviewSource = {
  id: number;
  title: string;
  type: string;
  year: string | null;
  imdbId: string;
  hasRelease: boolean;
};

type PreviewResponse = {
  sourceMode: 'watchlist' | 'scenario';
  activeWatchlistItemId: number | null;
  watchlistItems: WatchlistPreviewSource[];
  activeStyle: TelegramCanonicalStyle;
  payload: TelegramRichMessagePayload;
  variants: Record<TelegramCanonicalStyle, TelegramRichMessagePayload>;
  meta?: {
    isSeries: boolean;
    seasonTotal: number | null;
    airedEpisodes: number | null;
  };
};

const VARIANT_META: Record<
  TelegramCanonicalStyle,
  { code: 'A' | 'B' | 'C'; name: string; subRu: string; subEn: string }
> = {
  cinematic: {
    code: 'A',
    name: 'Cinematic',
    subRu: 'Подпись под обложкой',
    subEn: 'Caption under cover',
  },
  editorial: {
    code: 'B',
    name: 'Editorial',
    subRu: 'Типографика и разделители',
    subEn: 'Typography & dividers',
  },
  dense: {
    code: 'C',
    name: 'Dense',
    subRu: 'Компактная сводка',
    subEn: 'Compact summary',
  },
};

function renderRichText(node: RichText, light: boolean): React.ReactNode {
  if (Array.isArray(node)) {
    return node.map((child, idx) => <Fragment key={idx}>{renderRichText(child, light)}</Fragment>);
  }
  if (typeof node === 'string') return node;
  if (node.type === 'bold') {
    return <strong className="font-semibold">{renderRichText(node.text, light)}</strong>;
  }
  if (node.type === 'italic') {
    return <em className="italic">{renderRichText(node.text, light)}</em>;
  }
  if (node.type === 'url') {
    return (
      <a
        href={node.url}
        target="_blank"
        rel="noopener noreferrer"
        className={
          light
            ? 'font-medium text-[#168acd] hover:underline'
            : 'font-medium text-[#6ab3f3] hover:underline'
        }
      >
        {renderRichText(node.text, light)}
      </a>
    );
  }
  return null;
}

function NativeBlockRenderer({
  block,
  isFirstPhoto,
  light,
}: {
  block: RichMessageBlock;
  isFirstPhoto: boolean;
  light: boolean;
}) {
  const mutedClass = light ? 'text-[#6c7883]' : 'text-[#8ea1b2]';
  const dividerClass = light ? 'bg-[#e3e8ee]' : 'bg-white/10';
  const borderClass = light ? 'border-[#dde4ec]' : 'border-white/10';

  switch (block.type) {
    case 'photo':
      return (
        <div className={isFirstPhoto ? '' : 'px-3 py-1'}>
          <Image
            unoptimized
            src={block.photo.media}
            width={1280}
            height={720}
            alt="Ноктюрн"
            className={isFirstPhoto ? 'block h-auto w-full object-cover' : 'block h-auto w-full rounded-lg object-cover'}
          />
          {block.caption ? (
            <p className={`px-3 pt-2 text-[11px] tracking-wide ${mutedClass}`}>
              {renderRichText(block.caption.text, light)}
            </p>
          ) : null}
        </div>
      );
    case 'heading':
      return (
        <h4
          className={`px-3 pt-1.5 font-bold leading-snug ${
            block.size > 1 ? 'text-[15px]' : 'text-[18px]'
          }`}
        >
          {renderRichText(block.text, light)}
        </h4>
      );
    case 'footer':
      return (
        <p className={`px-3 py-0.5 text-[12px] leading-[17px] ${mutedClass}`}>
          {renderRichText(block.text, light)}
        </p>
      );
    case 'paragraph':
      return (
        <p className="whitespace-pre-line px-3 py-1 text-[13px] leading-[19px]">
          {renderRichText(block.text, light)}
        </p>
      );
    case 'divider':
      return <div className={`mx-3 my-1.5 h-px ${dividerClass}`} />;
    case 'table': {
      const headers = block.cells[0] ?? [];
      const values = block.cells[1] ?? [];
      const cols = Math.max(headers.length, 1);
      const headerRowBg = light ? 'bg-[#edf2f7]' : 'bg-[#213040]';
      const valueRowBg = block.is_striped
        ? light
          ? 'bg-[#f8fafc]'
          : 'bg-[#1c2a38]'
        : 'bg-transparent';
      return (
        <div className="px-3 py-1.5">
          <div
            role="group"
            className={`overflow-hidden rounded-[6px] text-[12px] leading-[17px] ${
              block.is_bordered ? `border ${borderClass}` : ''
            }`}
          >
            <div
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
              className={`grid ${headerRowBg} ${
                block.is_bordered ? `divide-x ${borderClass} border-b ${borderClass}` : ''
              }`}
            >
              {headers.map((header, i) => {
                const alignClass =
                  header.align === 'center'
                    ? 'text-center'
                    : header.align === 'right'
                      ? 'text-right'
                      : 'text-left';
                return (
                  <div key={i} className={`min-w-0 px-2.5 py-1.5 font-medium ${alignClass}`}>
                    {renderRichText(header.text, light)}
                  </div>
                );
              })}
            </div>
            <div
              style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
              className={`grid ${valueRowBg} ${
                block.is_bordered ? `divide-x ${borderClass}` : ''
              }`}
            >
              {headers.map((header, i) => {
                const alignClass =
                  header.align === 'center'
                    ? 'text-center'
                    : header.align === 'right'
                      ? 'text-right'
                      : 'text-left';
                const val = values[i];
                return (
                  <div key={i} className={`min-w-0 truncate px-2.5 py-1.5 ${alignClass}`}>
                    {val ? renderRichText(val.text, light) : '—'}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      );
    }
    case 'details':
      return (
        <details className={`group mx-3 border-t ${borderClass} py-1`}>
          <summary className="flex min-h-9 cursor-pointer list-none items-center gap-2 py-1 text-[13px] select-none [&::-webkit-details-marker]:hidden">
            <span
              className={`text-[11px] transition-transform group-open:rotate-180 ${mutedClass}`}
              aria-hidden
            >
              ⌄
            </span>
            <span>{renderRichText(block.summary, light)}</span>
          </summary>
          <div className="space-y-0.5 pb-1.5">
            {block.blocks.map((inner, idx) => (
              <NativeBlockRenderer
                key={idx}
                block={inner}
                isFirstPhoto={false}
                light={light}
              />
            ))}
          </div>
        </details>
      );
    default:
      return null;
  }
}

export function TelegramPreview({
  prefs,
  canSend,
  onSelectStyle,
}: {
  prefs: NotificationPreferences;
  canSend: boolean;
  onSelectStyle?: (style: TelegramCanonicalStyle) => void;
}) {
  const ru = useLocale() === 'ru';
  const [sourceSelection, setSourceSelection] = useState<string>('auto');
  const [viewMode, setViewMode] = useState<'single' | 'all'>('single');
  const [lightTheme, setLightTheme] = useState(false);
  const [phoneWidth, setPhoneWidth] = useState(false);
  const [inspectStyle, setInspectStyle] = useState<TelegramCanonicalStyle | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState('');

  const activeStyle = normalizeTelegramStyle(prefs.telegramStyle);
  const progressScale = normalizeProgressScale(prefs.telegramProgressScale);
  const showMedia = prefs.telegramShowMedia !== false;
  const showDescription = prefs.telegramShowDescription !== false;

  const isScenarioSelection = sourceSelection.startsWith('scenario:');
  const isWatchlistSelection = sourceSelection.startsWith('watchlist:');
  const selectedScenario: TelegramSampleScenarioId = isScenarioSelection
    ? (sourceSelection.slice('scenario:'.length) as TelegramSampleScenarioId)
    : 'new_episodes';
  const selectedWatchlistId = isWatchlistSelection
    ? Number.parseInt(sourceSelection.slice('watchlist:'.length), 10)
    : undefined;
  const sourceParam: 'auto' | 'watchlist' | 'scenario' = isScenarioSelection
    ? 'scenario'
    : isWatchlistSelection
      ? 'watchlist'
      : 'auto';

  const queryOptions = {
    source: sourceParam,
    watchlistItemId: selectedWatchlistId,
    scenario: selectedScenario,
    style: activeStyle,
    progressScale,
    showMedia,
    showDescription,
  };

  const preview = useQuery<PreviewResponse>({
    queryKey: ['telegram-preview-native', queryOptions],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        source: sourceParam,
        style: activeStyle,
        progressScale,
        showMedia: String(showMedia),
        showDescription: String(showDescription),
      });
      if (selectedWatchlistId) {
        params.set('watchlistItemId', String(selectedWatchlistId));
      } else if (isScenarioSelection) {
        params.set('scenario', selectedScenario);
      }
      const response = await fetch('/api/user/telegram/test?' + params, { signal });
      if (!response.ok) throw new Error('Failed to load preview');
      return response.json();
    },
    staleTime: 60_000,
    retry: false,
  });

  async function send() {
    setSending(true);
    setResult('');
    try {
      const effectiveSource = preview.data?.sourceMode ?? sourceParam;
      const effectiveWatchlistId =
        effectiveSource === 'watchlist'
          ? (selectedWatchlistId ?? preview.data?.activeWatchlistItemId ?? undefined)
          : undefined;
      const response = await fetch('/api/user/telegram/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: effectiveSource,
          ...(effectiveWatchlistId ? { watchlistItemId: effectiveWatchlistId } : { scenario: selectedScenario }),
          style: activeStyle,
          progressScale,
          showMedia,
          showDescription,
        }),
      });
      if (response.status === 429) {
        setResult(ru ? 'Повторите через минуту.' : 'Try again in a minute.');
      } else if (response.status === 409) {
        setResult(ru ? 'Сначала сохраните настройки Telegram.' : 'Save your Telegram settings first.');
      } else if (response.status === 503) {
        setResult(ru ? 'Бот не настроен.' : 'Bot not configured.');
      } else if (!response.ok) {
        throw new Error();
      } else {
        const { format } = await response.json();
        setResult((ru ? 'Отправлено · ' : 'Sent · ') + (format === 'rich' ? 'Rich Message' : 'HTML'));
      }
    } catch {
      setResult(
        ru
          ? 'Доставка не подтверждена. Проверьте чат и доступ бота.'
          : 'Delivery unconfirmed. Check the chat and bot permissions.',
      );
    } finally {
      setSending(false);
    }
  }

  const displayedStyles: TelegramCanonicalStyle[] =
    viewMode === 'all' ? ['cinematic', 'editorial', 'dense'] : [activeStyle];

  const scenarioMeta = getSampleScenario(selectedScenario);
  const effectiveIsSeries =
    preview.data?.sourceMode === 'watchlist'
      ? Boolean(preview.data.meta?.isSeries)
      : scenarioMeta.isSeries;
  const effectiveSeasonTotal =
    preview.data?.sourceMode === 'watchlist'
      ? (preview.data.meta?.seasonTotal ?? null)
      : scenarioMeta.seasonTotal;

  const resolvedScale = resolveProgressScale(progressScale, activeStyle);
  const legendText = !effectiveIsSeries
    ? ''
    : !effectiveSeasonTotal
      ? ru
        ? 'Нет сведений о расписании. Прочерк означает, что значение неизвестно.'
        : 'No schedule data. Dash means unknown.'
      : effectiveSeasonTotal > 12
        ? ru
          ? 'Для длинных сезонов (>12 серий) показаны точные числа без шкалы.'
          : 'Long seasons (>12 episodes) show exact numbers without a bar.'
        : resolvedScale === 'color'
          ? ru
            ? '🟦 В раздаче · 🟩 Вышло, но отсутствует в раздаче · ⬜ Ещё не вышло'
            : '🟦 In release · 🟩 Aired, not in release · ⬜ Upcoming'
          : resolvedScale === 'mono'
            ? ru
              ? '▰ В раздаче · ▱ Только в эфире · · Ещё не вышло'
              : '▰ In release · ▱ Aired only · · Upcoming'
            : resolvedScale === 'line'
              ? ru
                ? '━ В раздаче · ┄ Только в эфире · · Ещё не вышло'
                : '━ In release · ┄ Aired only · · Upcoming'
              : '';

  const inspectPayload = inspectStyle ? preview.data?.variants[inspectStyle] : null;
  const inspectJsonString = inspectPayload ? JSON.stringify(inspectPayload, null, 2) : '';

  async function copyJson() {
    if (!inspectJsonString) return;
    await navigator.clipboard.writeText(inspectJsonString).catch(() => undefined);
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  }

  return (
    <section className="min-w-0 space-y-4 border-t border-border pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">
            {ru ? 'Нативный предпросмотр Telegram (Bot API 10.5)' : 'Native Telegram Preview (Bot API 10.5)'}
          </h3>
          <p className="text-xs text-muted-foreground">
            {ru
              ? 'Рендерится напрямую из того же JSON sendRichMessage, который уходит в Telegram.'
              : 'Rendered directly from the exact sendRichMessage JSON sent to Telegram.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-md border border-border bg-card p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('single')}
              className={`min-h-8 rounded px-2.5 font-medium transition-colors ${
                viewMode === 'single'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {ru ? 'Текущий' : 'Current'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`min-h-8 rounded px-2.5 font-medium transition-colors ${
                viewMode === 'all'
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {ru ? 'Сравнить A / B / C' : 'Compare A / B / C'}
            </button>
          </div>

          <Button
            type="button"
            size="sm"
            variant={lightTheme ? 'default' : 'outline'}
            className="min-h-9 gap-1.5"
            onClick={() => setLightTheme((v) => !v)}
            aria-pressed={lightTheme}
          >
            {lightTheme ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            {lightTheme ? (ru ? 'Светлая' : 'Light') : (ru ? 'Тёмная' : 'Dark')}
          </Button>

          <Button
            type="button"
            size="sm"
            variant={phoneWidth ? 'default' : 'outline'}
            className="min-h-9 gap-1.5"
            onClick={() => setPhoneWidth((v) => !v)}
            aria-pressed={phoneWidth}
          >
            <Smartphone className="h-3.5 w-3.5" />
            {ru ? 'Узкий чат' : 'Mobile'}
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="telegram-preview-scenario" className="text-xs font-medium text-muted-foreground">
          {ru ? 'Источник примера:' : 'Preview source:'}
        </label>
        <select
          id="telegram-preview-scenario"
          className="min-h-10 max-w-full rounded-md border border-border bg-card px-2.5 text-sm"
          value={
            sourceSelection === 'auto' && preview.data?.activeWatchlistItemId
              ? `watchlist:${preview.data.activeWatchlistItemId}`
              : sourceSelection === 'auto'
                ? 'scenario:new_episodes'
                : sourceSelection
          }
          onChange={(e) => {
            setSourceSelection(e.target.value);
            setResult('');
          }}
        >
          {preview.data?.watchlistItems?.length ? (
            <optgroup label={ru ? 'Из моего мониторинга (БД + TMDB)' : 'From my watchlist (DB + TMDB)'}>
              {preview.data.watchlistItems.map((item) => (
                <option key={item.id} value={`watchlist:${item.id}`}>
                  {item.title}
                  {item.year ? ` (${item.year})` : ''}
                </option>
              ))}
            </optgroup>
          ) : null}
          <optgroup label={ru ? 'Демо-сценарии (граничные случаи)' : 'Demo scenarios (edge cases)'}>
            {TELEGRAM_SAMPLE_SCENARIOS.map((item) => (
              <option key={item.id} value={`scenario:${item.id}`}>
                {ru ? item.labelRu : item.labelEn}
              </option>
            ))}
          </optgroup>
        </select>
        {preview.data?.sourceMode === 'watchlist' ? (
          <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-500">
            {ru ? 'Живые данные БД + TMDB' : 'Live DB + TMDB'}
          </span>
        ) : null}
      </div>

      {preview.isError ? (
        <Button type="button" variant="outline" onClick={() => void preview.refetch()}>
          {ru ? 'Повторить загрузку примера' : 'Retry preview'}
        </Button>
      ) : !preview.data ? (
        <div className="h-72 animate-pulse rounded-lg bg-muted" aria-busy="true" />
      ) : (
        <div
          className={`grid gap-4 ${
            viewMode === 'all' ? 'grid-cols-1 xl:grid-cols-3' : 'grid-cols-1'
          }`}
        >
          {displayedStyles.map((styleKey) => {
            const meta = VARIANT_META[styleKey];
            const payload = preview.data.variants[styleKey];
            const isSelected = styleKey === activeStyle;
            const blocks = payload.rich_message.blocks;
            const keyboard = payload.reply_markup?.inline_keyboard ?? [];

            return (
              <article
                key={styleKey}
                className={`flex min-w-0 flex-col rounded-xl border p-3 transition-colors ${
                  isSelected && viewMode === 'all'
                    ? 'border-primary/70 bg-primary/5'
                    : 'border-border bg-card/40'
                }`}
              >
                <div className="mb-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-primary/15 text-xs font-bold text-primary">
                        {meta.code}
                      </span>
                      <span>{meta.name}</span>
                      {isSelected ? (
                        <span className="rounded bg-primary/15 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                          {ru ? 'Выбран' : 'Active'}
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {ru ? meta.subRu : meta.subEn}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {!isSelected && onSelectStyle ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="h-8 px-2 text-xs"
                        onClick={() => onSelectStyle(styleKey)}
                      >
                        {ru ? 'Выбрать' : 'Use'}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1 px-2 text-xs"
                      onClick={() => setInspectStyle(styleKey)}
                      aria-label={`JSON ${meta.code}`}
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      JSON
                    </Button>
                  </div>
                </div>

                <div
                  className={`flex-1 rounded-xl p-2 sm:p-4 transition-colors ${
                    lightTheme
                      ? 'bg-[#dbe7f0] text-[#111827]'
                      : 'bg-[#0e1621] text-[#eef5fa]'
                  }`}
                >
                  <div
                    lang="ru"
                    className={`mx-auto space-y-1 [overflow-wrap:anywhere] ${
                      phoneWidth ? 'max-w-[300px]' : 'max-w-[430px]'
                    }`}
                  >
                    <div
                      className={`overflow-hidden rounded-[14px] pb-2 shadow-sm ${
                        lightTheme ? 'bg-white' : 'bg-[#182533]'
                      }`}
                    >
                      <div
                        className={`px-3 py-1.5 text-[13px] font-semibold ${
                          lightTheme ? 'text-[#168acd]' : 'text-[#71a9f7]'
                        }`}
                      >
                        NightWatcher
                      </div>

                      {blocks.map((block, index) => (
                        <NativeBlockRenderer
                          key={index}
                          block={block}
                          isFirstPhoto={index === 0 && block.type === 'photo'}
                          light={lightTheme}
                        />
                      ))}

                      <div
                        className={`px-3 pt-1 text-right text-[11px] ${
                          lightTheme ? 'text-[#8c9aa6]' : 'text-[#6c7f91]'
                        }`}
                      >
                        11:24
                      </div>
                    </div>

                    {keyboard.map((row, rowIdx) => (
                      <div key={rowIdx} className="flex gap-1 text-center text-[13px] font-medium">
                        {row.map((btn, btnIdx) => (
                          <span
                            key={btnIdx}
                            className={`relative flex-1 truncate rounded-[10px] px-3 py-2 text-white ${
                              btn.style === 'success'
                                ? 'bg-[#348341]'
                                : btn.style === 'danger'
                                  ? 'bg-[#c0392b]'
                                  : lightTheme
                                    ? 'bg-[#5c7890]/85'
                                    : 'bg-[#203042]'
                            }`}
                            title={btn.text}
                          >
                            {btn.text}
                            <span className="absolute right-1.5 top-0.5 text-[10px] opacity-80" aria-hidden>
                              ↗
                            </span>
                          </span>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {legendText ? (
        <p className="text-xs text-muted-foreground">{legendText}</p>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">
          {canSend
            ? ru
              ? `В сохранённый чат придёт вариант ${VARIANT_META[activeStyle].code} (${VARIANT_META[activeStyle].name}) для выбранного сценария.`
              : `Sends variant ${VARIANT_META[activeStyle].code} (${VARIANT_META[activeStyle].name}) for the selected scenario to your saved chat.`
            : ru
              ? 'Для теста включите Telegram, укажите чат и сохраните настройки.'
              : 'Enable Telegram, enter a chat and save settings to test.'}
        </p>

        <Button
          type="button"
          className="min-h-11 shrink-0 gap-2"
          variant="outline"
          disabled={!canSend || sending}
          onClick={send}
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {ru ? 'Отправить тестовое сообщение' : 'Send test message'}
        </Button>
      </div>

      {result ? (
        <p role="status" className="text-sm font-medium">
          {result}
        </p>
      ) : null}

      <Dialog open={Boolean(inspectStyle)} onOpenChange={(open) => !open && setInspectStyle(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {inspectStyle
                ? `${VARIANT_META[inspectStyle].code} · ${VARIANT_META[inspectStyle].name} · sendRichMessage`
                : 'sendRichMessage JSON'}
            </DialogTitle>
            <DialogDescription>
              {ru
                ? 'Точный payload Telegram Bot API 10.5 для отправки в канал или чат.'
                : 'Exact Telegram Bot API 10.5 payload sent to the channel or chat.'}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end">
            <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={copyJson}>
              {copiedJson ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedJson ? (ru ? 'Скопировано' : 'Copied') : (ru ? 'Копировать JSON' : 'Copy JSON')}
            </Button>
          </div>
          <pre className="max-h-[60vh] overflow-auto rounded-lg border border-border bg-muted/50 p-3 text-xs leading-relaxed">
            {inspectJsonString}
          </pre>
        </DialogContent>
      </Dialog>
    </section>
  );
}
