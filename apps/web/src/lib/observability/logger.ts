import pino from 'pino';

import { env } from '@/lib/config';

const isDevelopment = process.env.NODE_ENV !== 'production';

export const LOGGER_REDACT_PATHS = [
  'password',
  'passwordHash',
  'token',
  'accessToken',
  'refreshToken',
  'authorization',
  'cookie',
  'apikey',
  'apiKey',
  'secret',
  'clientSecret',
  '*.password',
  '*.passwordHash',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.authorization',
  '*.cookie',
  '*.apikey',
  '*.apiKey',
  '*.secret',
  '*.clientSecret',
  'headers.authorization',
  'headers.cookie',
  'req.headers.authorization',
  'req.headers.cookie',
] as const;

export const logger = pino({
  level: env.DEBUG ? 'debug' : env.LOG_LEVEL,
  base: {
    service: process.env.ANISYNC_PROCESS ?? 'web',
  },
  redact: {
    paths: [...LOGGER_REDACT_PATHS],
    censor: '[REDACTED]',
  },
  transport: isDevelopment
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
        },
      }
    : undefined,
});

export function createLogger(name: string) {
  return logger.child({ module: name });
}
