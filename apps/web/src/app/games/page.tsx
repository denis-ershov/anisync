import { redirect } from 'next/navigation';

export default function GamesIndexPage() {
  redirect('/games/catalog');
}
