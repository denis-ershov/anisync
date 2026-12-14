'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { SlidersHorizontal } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export function ScheduleFilters() {
  const [open, setOpen] = useState(false);
  const t = useTranslations('Filters');
  const status = useTranslations('AnimeCard.watchStatus');
  const genre = useTranslations('Genres');
  const ru = useLocale() === 'ru';
  const params = useSearchParams();
  const router = useRouter();
  const [error, setError] = useState(false);
  const title = ru ? 'Фильтры' : 'Filters';
  const ranges = [['Year', 'releaseYear'], ['Rating', 'rating'], ['Episodes', 'episodes']] as const;
  const apply = (form?: FormData) => {
    const next = new URLSearchParams();
    if (form) {
      for (const [key] of ranges) {
        const lo = form.get('min' + key), hi = form.get('max' + key);
        if (lo && hi && Number(lo) > Number(hi)) { setError(true); return; }
      }
      form.forEach((value, key) => {
        if (String(value).trim()) next.set(key, form.getAll(key).join(',').trim());
      });
    }
    setOpen(false);
    router.replace(next.size ? '/anime?' + next : '/anime', { scroll: false });
  };
  return <Dialog open={open} onOpenChange={v => { setOpen(v); setError(false); }}>
    <DialogTrigger asChild><Button variant="secondary" className="min-h-11 min-w-11 px-2" aria-label={title}>
      <SlidersHorizontal className="size-4" /><span className="hidden sm:inline">{title}</span>{params.size ? ' •' : ''}
    </Button></DialogTrigger>
    <DialogContent className="max-h-[92dvh] overflow-y-auto">
      <DialogTitle>{title}</DialogTitle>
      <form className="grid gap-3 text-sm" onSubmit={e => { e.preventDefault(); apply(new FormData(e.currentTarget)); }}>
        {(['genres', 'types'] as const).map(key => <fieldset key={key}>
          <legend className="font-bold">{key === 'genres' ? t('genres') : t('type.title')}</legend>
          <div className="flex flex-wrap gap-x-3">
            {(key === 'genres' ? ['Action','Comedy','Drama','Fantasy','Romance','Sci-Fi'] : ['TV','OVA','Movie','Special','ONA']).map(v =>
              <label key={v} className="flex min-h-11 items-center gap-1"><input name={key} type="checkbox" value={v}
                defaultChecked={params.get(key)?.split(',').includes(v)} />{key === 'genres' ? genre(v) : t('type.' + v)}</label>)}
          </div>
        </fieldset>)}
        <select name="status" aria-label={t('status.title')} className="min-h-11 rounded border bg-card" defaultValue={params.get('status') ?? ''}>
          <option value="">{t('status.placeholder')}</option>
          {['watching','planned','rewatching','completed','on_hold','dropped'].map(v => <option key={v} value={v}>{status(v)}</option>)}
        </select>
        <label>{t('studio')}<Input name="studio" defaultValue={params.get('studio') ?? ''} /></label>
        {ranges.map(([key,label]) => <fieldset key={key}>
          <legend>{t(label)}</legend>
          <div className="flex gap-2">{['min','max'].map((start,i) => {
            const text = ru ? (i ? 'До' : 'От') : (i ? 'To' : 'From');
            return <Input type="number" key={start} min={0} step={key === 'Rating' ? 0.1 : 1}
              max={key === 'Rating' ? 10 : 99999} name={start+key} defaultValue={params.get(start+key) ?? ''}
              placeholder={text} aria-label={t(label)+' '+text} />;
          })}</div>
        </fieldset>)}
        {error && <p role="alert">{ru ? 'Проверьте границы диапазона' : 'Check the range limits'}</p>}
        <div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={() => apply()}>{t('reset')}</Button>
          <Button type="submit">{t('apply')}</Button></div>
      </form>
    </DialogContent>
  </Dialog>;
}
