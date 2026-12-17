'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useLocale } from 'next-intl';

import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';

export type MultiSelectOption = {
  value: string;
  label: string;
  count?: number;
};

type MultiSelectFilterProps = {
  options: MultiSelectOption[];
  selected: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  label?: string;
  searchPlaceholder?: string;
  emptyLabel?: string;
  clearLabel?: string;
  /** `overlay` — для тёмных полупрозрачных hero-шапок; `default` — стандартная панель фильтров */
  variant?: 'default' | 'overlay';
  searchable?: boolean;
  className?: string;
  align?: 'start' | 'center' | 'end';
};

/**
 * Единый компонент мультивыбора для фильтров AniSync (платформы, жанры, статусы, форматы).
 * Поддерживает выбор нескольких значений, быстрый поиск внутри длинных списков и сброс в один клик.
 */
export function MultiSelectFilter({
  options,
  selected,
  onChange,
  placeholder,
  label,
  searchPlaceholder,
  emptyLabel,
  clearLabel,
  variant = 'default',
  searchable,
  className,
  align = 'start',
}: MultiSelectFilterProps) {
  const locale = useLocale();
  const isRu = locale === 'ru';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const showSearch = searchable ?? options.length >= 8;
  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const optionLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const opt of options) map.set(opt.value, opt.label);
    return map;
  }, [options]);

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((opt) => opt.label.toLowerCase().includes(q));
  }, [options, query]);

  const toggle = (value: string) => {
    if (selectedSet.has(value)) {
      onChange(selected.filter((item) => item !== value));
    } else {
      onChange([...selected, value]);
    }
  };

  const triggerText = useMemo(() => {
    if (selected.length === 0) return placeholder;
    if (selected.length === 1) {
      return optionLabelMap.get(selected[0]) ?? selected[0];
    }
    if (selected.length === 2) {
      const a = optionLabelMap.get(selected[0]) ?? selected[0];
      const b = optionLabelMap.get(selected[1]) ?? selected[1];
      if (a.length + b.length <= 18) return `${a}, ${b}`;
    }
    return label || placeholder;
  }, [selected, placeholder, label, optionLabelMap]);

  const isActive = selected.length > 0;
  const isOverlay = variant === 'overlay';

  return (
    <div className={cn('relative inline-flex items-center', className)}>
      <Popover
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) setQuery('');
        }}
      >
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-expanded={open}
            aria-label={label || placeholder}
            className={cn(
              'inline-flex h-10 w-full min-w-[150px] items-center justify-between gap-2 rounded-[var(--radius-control)] border px-3 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--iris)] sm:text-sm',
              isOverlay
                ? isActive
                  ? 'border-[var(--iris)] bg-[var(--iris)]/20 text-[#f1ebff] hover:bg-[var(--iris)]/25'
                  : 'border-white/15 bg-[#141521]/85 text-white hover:border-white/30'
                : isActive
                  ? 'border-[var(--iris)]/70 bg-accent/70 text-[var(--iris)] hover:bg-accent'
                  : 'border-border bg-card text-foreground hover:border-[var(--iris)]/45',
              isActive && 'pr-8'
            )}
          >
            <span className="flex min-w-0 items-center gap-1.5 truncate">
              <span className="truncate">{triggerText}</span>
              {selected.length > 1 ? (
                <span
                  className={cn(
                    'inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-[11px] font-extrabold leading-none',
                    isOverlay
                      ? 'bg-[var(--iris)] text-[#1a1130]'
                      : 'bg-[var(--iris)]/20 text-[var(--iris)]'
                  )}
                >
                  {selected.length}
                </span>
              ) : null}
            </span>
            {!isActive ? (
              <ChevronDown
                className={cn(
                  'h-4 w-4 shrink-0 opacity-65 transition-transform duration-150',
                  open && 'rotate-180'
                )}
                aria-hidden
              />
            ) : null}
          </button>
        </PopoverTrigger>

        <PopoverContent
          align={align}
          className="w-[min(280px,88vw)] border-border bg-popover p-2 text-popover-foreground shadow-xl"
        >
          {showSearch ? (
            <div className="relative mb-2">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder || (isRu ? 'Поиск…' : 'Search…')}
                className="h-9 w-full rounded-[var(--radius-control)] border border-border bg-background pl-8 pr-2.5 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:border-[var(--iris)] focus:outline-none"
              />
            </div>
          ) : null}

          <div className="max-h-60 space-y-0.5 overflow-y-auto pr-0.5">
            {filteredOptions.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                {emptyLabel || (isRu ? 'Ничего не найдено' : 'No matches')}
              </p>
            ) : (
              filteredOptions.map((opt) => {
                const checked = selectedSet.has(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={checked}
                    onClick={() => toggle(opt.value)}
                    className={cn(
                      'flex min-h-9 w-full items-center gap-2.5 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-xs font-semibold transition-colors',
                      checked
                        ? 'bg-accent/70 text-foreground'
                        : 'text-foreground/90 hover:bg-muted/70'
                    )}
                  >
                    <span
                      className={cn(
                        'grid h-4 w-4 shrink-0 place-items-center rounded-[4px] border transition-colors',
                        checked
                          ? 'border-[var(--iris)] bg-[var(--iris)] text-[#19112f]'
                          : 'border-muted-foreground/45 bg-background'
                      )}
                      aria-hidden
                    >
                      {checked ? <Check className="h-3 w-3 stroke-[3]" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{opt.label}</span>
                    {typeof opt.count === 'number' ? (
                      <span className="shrink-0 text-[11px] font-bold text-muted-foreground">
                        {opt.count}
                      </span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>

          {selected.length > 0 ? (
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
              <span className="text-[11px] font-semibold text-muted-foreground">
                {isRu ? `Выбрано: ${selected.length}` : `Selected: ${selected.length}`}
              </span>
              <button
                type="button"
                onClick={() => onChange([])}
                className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-control)] px-2 text-xs font-bold text-[var(--iris)] transition-colors hover:bg-accent"
              >
                <X className="h-3 w-3" aria-hidden />
                {clearLabel || (isRu ? 'Сбросить' : 'Clear')}
              </button>
            </div>
          ) : null}
        </PopoverContent>
      </Popover>

      {/* Отдельная кнопка сброса без вложенности <button> в <button> */}
      {isActive ? (
        <button
          type="button"
          onClick={() => onChange([])}
          aria-label={clearLabel || (isRu ? 'Сбросить фильтр' : 'Clear filter')}
          title={clearLabel || (isRu ? 'Сбросить' : 'Clear')}
          className={cn(
            'absolute right-1.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full transition-colors',
            isOverlay
              ? 'text-[#e3dcff] hover:bg-white/15'
              : 'text-[var(--iris)] hover:bg-[var(--iris)]/20'
          )}
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
