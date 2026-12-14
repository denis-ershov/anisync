import { redirect } from 'next/navigation';

export default function ReleasesIndexPage() {
  redirect('/releases/dashboard');
}
