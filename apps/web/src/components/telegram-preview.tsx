'use client';

import { useState } from 'react';
import { useLocale } from 'next-intl';
import { Loader2, Send } from 'lucide-react';
import { useCleanBackdrop } from '@/components/shared';
import { Button } from '@/components/ui/button';
import { messageLayout, sampleMessage, type TelegramTorrentEventType } from '@/lib/integrations/telegram/layout';
import type { NotificationPreferences } from '@/lib/types';

const events = {
  new_episode: ['Новые серии', 'New episodes'],
  new: ['Новый релиз', 'New release'],
  new_season: ['Новый сезон', 'New season'],
  update: ['Обновление раздачи', 'Updated release'],
  error: ['Ошибка мониторинга', 'Monitoring error'],
};

export function TelegramPreview({ prefs, canSend }: { prefs: NotificationPreferences; canSend: boolean }) {
  const ru = useLocale() === 'ru';
  const [event, setEvent] = useState<TelegramTorrentEventType>('new_episode');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState('');
  const style = prefs.telegramStyle ?? 'standard';
  const showMedia = prefs.telegramShowMedia !== false && style !== 'compact' && event !== 'error';
  const showDescription = prefs.telegramShowDescription !== false;
  const image = useCleanBackdrop({ enabled: showMedia, mediaType: 'tv', title: 'Nocturne', altTitle: 'Ноктюрн', year: 2026 });
  const { blocks, button } = messageLayout(sampleMessage(event, style, showMedia, showDescription, image));

  async function send() {
    setSending(true);
    setResult('');
    try {
      const response = await fetch('/api/user/telegram/test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, style, showMedia, showDescription }),
      });
      if (response.status === 429) setResult(ru ? 'Повторите через минуту.' : 'Try again in a minute.');
      else if (response.status === 409) setResult(ru ? 'Сначала сохраните настройки Telegram.' : 'Save your Telegram settings first.');
      else if (response.status === 503) setResult(ru ? 'Бот не настроен.' : 'Bot not configured.');
      else if (!response.ok) throw new Error();
      else {
        const { format } = await response.json();
        setResult((ru ? 'Отправлено · ' : 'Sent · ') + (format === 'rich' ? 'Rich Message' : 'HTML'));
      }
    } catch {
      setResult(ru ? 'Доставка не подтверждена. Проверьте чат и доступ бота.' : 'Delivery unconfirmed. Check the chat and bot permissions.');
    } finally { setSending(false); }
  }

  return <section className="min-w-0 space-y-3 border-t pt-4">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="font-bold">{ru ? 'Предпросмотр' : 'Preview'}</h3>
      <select aria-label={ru ? 'Событие' : 'Event'} className="min-h-11 max-w-full rounded-md border bg-card px-2 text-sm"
        value={event} onChange={e => { setEvent(e.target.value as TelegramTorrentEventType); setResult(''); }}>
        {Object.entries(events).map(([key, labels]) => <option key={key} value={key}>{labels[ru ? 0 : 1]}</option>)}
      </select>
    </div>
    <div className="rounded-lg bg-[#dce9e7] p-1.5 text-[#152435] sm:p-5 dark:bg-[#101b27] dark:text-[#eef5fa]">
      <div lang="ru" className="mx-auto max-w-[430px] space-y-1 text-sm leading-5 [overflow-wrap:anywhere]">
        <div className="space-y-2 overflow-hidden rounded-lg bg-white py-3 shadow-sm dark:bg-[#203347]">
          {blocks.map((block, index) => {
            switch (block.type) {
              case 'photo': return <div key={index} className="aspect-video bg-cover bg-center" style={{ backgroundImage: 'url("' + block.photo.media + '")' }} />;
              case 'heading': return <p key={index} className={'px-3 font-extrabold ' + (block.size === 1 ? 'text-2xl' : 'text-base')}>{block.text}</p>;
              case 'paragraph':
                if (typeof block.text !== 'string') return <p key={index} className="px-3">{block.text[0]}
                  <a className="font-semibold text-sky-800 dark:text-sky-300" href={block.text[1].url} target="_blank" rel="noreferrer">{block.text[1].text}</a>
                </p>;
                return <p key={index} className={'whitespace-pre-line px-3 ' + (block.text.startsWith('🌙') ? 'text-xs font-bold text-sky-800 dark:text-sky-300' : '')}>{block.text}</p>;
              case 'details': return <details key={index} className="mx-3 rounded-sm border-l-2 border-sky-500 bg-sky-500/10 px-2">
                <summary className="min-h-11 cursor-pointer py-3 text-xs font-bold text-sky-800 dark:text-sky-200">{block.summary}</summary>
                <p className="whitespace-pre-line pb-2 text-xs leading-5">{block.blocks[0].text}</p>
              </details>;
              case 'table': return <dl key={index} className="mx-3 grid grid-cols-3 gap-px rounded bg-sky-500/10 text-xs">
                {block.cells[0].map((cell, i) => <div key={cell.text} className="min-w-0 p-1.5">
                  <dt className="opacity-80">{cell.text}</dt><dd className="mt-1 font-bold">{block.cells[1][i].text}</dd>
                </div>)}
              </dl>;
            }
          })}
        </div>
        <div className={'rounded-md p-3 text-center font-bold text-white ' + (event === 'error' ? 'bg-red-700' : 'bg-emerald-700')}>{button}</div>
        {event !== 'error' && <div className="grid grid-cols-[2fr_1fr] gap-1 text-center text-xs font-semibold">
          <span className="rounded-md bg-black/10 p-2 dark:bg-white/10">↗ Страница раздачи</span>
          <span className="rounded-md bg-black/10 p-2 dark:bg-white/10">☆ IMDb</span>
        </div>}
      </div>
    </div>
    <p className="text-sm text-muted-foreground">{canSend
      ? (ru ? 'В сохранённый чат придёт пример с текущим оформлением. Вместо скачивания откроется мониторинг.' : 'Send the current layout to your saved chat. The sample links to monitoring.')
      : (ru ? 'Для теста включите Telegram, укажите чат и сохраните настройки.' : 'Enable Telegram, enter a chat and save settings to test.')}</p>
    <Button type="button" className="h-auto min-h-11 w-full whitespace-normal sm:w-auto" variant="outline" disabled={!canSend || sending} onClick={send}>
      {sending ? <Loader2 className="animate-spin" /> : <Send />}{ru ? 'Отправить тестовое сообщение' : 'Send test message'}
    </Button>
    <p role="status" className="text-sm">{result}</p>
  </section>;
}
