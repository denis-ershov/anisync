import { BrandLogo } from "@/components/brand-logo";
import { RegisterForm } from "@/components/auth/register-form";
import { internalReturnPath } from "@/lib/ui/url-query";
import Link from "next/link";
import { isFeatureEnabled } from "@/lib/feature-flags.server";
import { getTranslations } from "next-intl/server";

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getTranslations('Auth');
  const registrationOpen = isFeatureEnabled('registration');
  const resolved = await searchParams;
  const rawReturnTo = Array.isArray(resolved.returnTo) ? resolved.returnTo[0] : resolved.returnTo;
  const safeReturnTo = rawReturnTo ? internalReturnPath(rawReturnTo) : null;
  const loginHref =
    safeReturnTo && safeReturnTo !== '/'
      ? `/login?returnTo=${encodeURIComponent(safeReturnTo)}`
      : '/login';

  if (!registrationOpen) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md space-y-4 text-center">
          <h1 className="font-headline text-3xl font-bold tracking-tight">
            {t('registrationClosedTitle')}
          </h1>
          <p className="text-muted-foreground">{t('registrationClosedDescription')}</p>
          <Link href={loginHref} className="text-primary underline-offset-4 hover:underline">
            {t('signIn')}
          </Link>
        </div>
      </div>
    );
  }
  
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mb-4 flex justify-center">
            <BrandLogo className="h-12 w-12" />
          </div>
          <h1 className="font-headline text-3xl font-extrabold tracking-tight">
            {t('createAccount')}
          </h1>
          <p className="mt-2 text-muted-foreground">
            {t('registerSubtitle')}
          </p>
        </div>
        <RegisterForm />
        <div className="mt-6 text-center">
          <p className="text-sm text-muted-foreground">
            {t('haveAccount')}{' '}
            <Link href={loginHref} className="text-primary hover:underline">
              {t('signIn')}
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
