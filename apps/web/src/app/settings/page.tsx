import { withQuery } from '@/lib/ui/url-query';
import { redirect } from 'next/navigation';

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(withQuery('/settings/profile', await searchParams));
}
