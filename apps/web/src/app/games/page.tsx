import { withQuery } from '@/lib/ui/url-query';
import { redirect } from 'next/navigation';

export default async function GamesIndexPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(withQuery('/games/catalog', await searchParams));
}
