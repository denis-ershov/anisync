import { withQuery } from '@/lib/ui/url-query';
import { redirect } from 'next/navigation';

export default async function ReleasesIndexPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(withQuery('/releases/dashboard', await searchParams));
}
