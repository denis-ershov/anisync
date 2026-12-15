import { NextRequest, NextResponse } from 'next/server';
import { requireCurrentUserId } from '@/lib/api/auth';
import {
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
} from '@/lib/i18n/locale';
import { UserSettingsService } from '@/lib/services/user-service';
import type { UpdateUserSettingsData } from '@/lib/types';

export async function GET(request: NextRequest) {
  try {
    const userId = await requireCurrentUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    const settings = await UserSettingsService.getUserSettings(userId);
    if (!settings) {
      return NextResponse.json({ error: 'Settings not found' }, { status: 404 });
    }

    return NextResponse.json({ settings });
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const userId = await requireCurrentUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    const body: UpdateUserSettingsData = await request.json();
    const prefs = body?.notificationPreferences;
    const validStyles = ['cinematic', 'editorial', 'dense', 'standard', 'premium', 'compact'];
    const validScales = ['auto', 'color', 'mono', 'line', 'numbers'];
    if (prefs && (typeof prefs !== 'object' || Array.isArray(prefs) ||
        (prefs.telegramChatId != null && typeof prefs.telegramChatId !== 'string') ||
        (prefs.telegramStyle !== undefined && !validStyles.includes(prefs.telegramStyle)) ||
        (prefs.telegramProgressScale !== undefined && !validScales.includes(prefs.telegramProgressScale)) ||
        [prefs.telegram, prefs.telegramShowMedia, prefs.telegramShowDescription].some(
          value => value !== undefined && typeof value !== 'boolean'
        ))) {
      return NextResponse.json({ error: 'Invalid Telegram settings' }, { status: 400 });
    }
    if (prefs && (['anime', 'releases', 'torrents'] as const)
      .some(key => prefs[key] !== undefined && typeof prefs[key] !== 'boolean')) {
      return NextResponse.json({ error: 'Invalid notification preference' }, { status: 400 });
    }
    try {
      const updatedSettings = await UserSettingsService.updateUserSettings(userId, body);
      if (!updatedSettings) {
        return NextResponse.json({ error: 'Failed to update settings' }, { status: 500 });
      }

      const response = NextResponse.json({
        message: 'Settings updated successfully',
        settings: updatedSettings,
      });

      const nextLocale = normalizeLocale(body.language);
      if (nextLocale) {
        response.cookies.set(LOCALE_COOKIE_NAME, nextLocale, {
          path: '/',
          maxAge: LOCALE_COOKIE_MAX_AGE,
          sameSite: 'lax',
          httpOnly: false,
        });
      }

      return response;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      if (message.includes('must be a connected')) {
        return NextResponse.json({ error: message }, { status: 400 });
      }
      throw error;
    }
  } catch {
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
