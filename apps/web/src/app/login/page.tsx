import { BrandLogo } from "@/components/brand-logo";
import { LoginForm } from "@/components/auth/login-form";
import { LoginMessage } from "@/components/auth/login-message";
import { internalReturnPath } from "@/lib/ui/url-query";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Suspense } from "react";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations('Auth');
  const resolved = await searchParams;
  const rawReturnTo = Array.isArray(resolved.returnTo) ? resolved.returnTo[0] : resolved.returnTo;
  const safeReturnTo = rawReturnTo ? internalReturnPath(rawReturnTo) : null;
  const registerHref =
    safeReturnTo && safeReturnTo !== '/'
      ? `/register?returnTo=${encodeURIComponent(safeReturnTo)}`
      : '/register';

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div className="mb-4 flex justify-center">
            <BrandLogo className="h-12 w-12" />
          </div>
          <h1 className="text-3xl font-extrabold font-headline tracking-tight">
            {t('welcomeBack')}
          </h1>
          <p className="text-muted-foreground mt-2">
            {t('loginSubtitle')}
          </p>
        </div>
        <Suspense fallback={null}>
          <LoginMessage />
        </Suspense>
        <LoginForm />
        <div className="text-center mt-6">
          <p className="text-sm text-muted-foreground">
            {t('noAccount')}{' '}
            <Link href={registerHref} className="text-primary hover:underline">
              {t('signUp')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
