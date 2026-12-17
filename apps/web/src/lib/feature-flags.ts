export type FeatureFlag =
  | 'releases'
  | 'torrents'
  | 'games'
  | 'registration'
  | 'maintenance';

function readPublicBoolean(value: string | undefined) {
  if (!value) {
    return false;
  }

  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

/** Client-safe flags (NEXT_PUBLIC_* only). */
export function isClientFeatureEnabled(flag: FeatureFlag) {
  const publicFlags: Record<FeatureFlag, string | undefined> = {
    releases: process.env.NEXT_PUBLIC_RELEASES_MODULE_ENABLED,
    torrents: process.env.NEXT_PUBLIC_TORRENTS_MODULE_ENABLED,
    games: process.env.NEXT_PUBLIC_GAMES_MODULE_ENABLED,
    registration: process.env.NEXT_PUBLIC_REGISTRATION_OPEN,
    maintenance: process.env.NEXT_PUBLIC_MAINTENANCE_MODE,
  };

  const raw = publicFlags[flag];
  if (raw === undefined || raw === '') {
    // Match server defaults when public env is unset
    if (flag === 'releases' || flag === 'torrents' || flag === 'games') {
      return true;
    }
    return false;
  }

  return readPublicBoolean(raw);
}
