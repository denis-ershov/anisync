import type {Metadata, Viewport} from 'next';
import { Inter, Manrope, Plus_Jakarta_Sans, Rubik, Sofia_Sans } from 'next/font/google';
import './globals.css';
import { Toaster } from "@/components/ui/toaster";
import {NextIntlClientProvider} from 'next-intl';
import {getLocale, getMessages} from 'next-intl/server';
import { AuthProvider } from '@/contexts/auth-context';
import { QueryProvider } from '@/components/providers/query-provider';
import { SerwistClientProvider } from '@/components/providers/serwist-provider';
import { ThemeProvider } from '@/components/providers/theme-provider';
import { PwaInstallPrompt } from '@/components/pwa/install-prompt';

const manrope = Manrope({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-manrope',
});

const sofiaSans = Sofia_Sans({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-sofia-sans',
});

const inter = Inter({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-inter',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin', 'cyrillic-ext'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-jakarta',
});

const rubik = Rubik({
  subsets: ['latin', 'cyrillic'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-rubik',
});

export const metadata: Metadata = {
  applicationName: 'AniSync',
  title: 'AniSync',
  description: 'Your personal anime schedule and recommendation hub.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'AniSync',
  },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/logo.svg', type: 'image/svg+xml' },
    ],
    apple: '/icons/icon-192.png',
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: '#09090f',
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  const messages = await getMessages();
  const fontVars = `${manrope.variable} ${sofiaSans.variable} ${inter.variable} ${plusJakartaSans.variable} ${rubik.variable}`;
  return (
    <html lang={locale} data-font="manrope" className={`dark ${fontVars}`} suppressHydrationWarning>
      <body className="font-body antialiased">
        <NextIntlClientProvider locale={locale} messages={messages}>
          <ThemeProvider>
            <SerwistClientProvider>
              <QueryProvider>
                <AuthProvider>
                  {children}
                  <PwaInstallPrompt />
                  <Toaster />
                </AuthProvider>
              </QueryProvider>
            </SerwistClientProvider>
          </ThemeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
