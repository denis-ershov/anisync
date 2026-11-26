import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireCurrentUserId } from '@/lib/api/auth';
import { apiKeyScopes } from '@/lib/db/schema';
import { ApiKeyService } from '@/lib/services/api-key-service';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('api:user:api-keys');

const createApiKeySchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80, 'Name is too long'),
  scopes: z.array(z.enum(apiKeyScopes)).min(1, 'Select at least one scope'),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
});

export async function GET(request: NextRequest) {
  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const keys = await ApiKeyService.listForUser(userId);
    return NextResponse.json({ keys }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    log.error({ err: error, userId }, 'Failed to list API keys');
    return NextResponse.json({ error: 'Failed to load API keys' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = createApiKeySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid request payload' },
      { status: 400 }
    );
  }

  try {
    const created = await ApiKeyService.createForUser(userId, {
      name: parsed.data.name,
      scopes: parsed.data.scopes,
      expiresInDays: parsed.data.expiresInDays ?? null,
    });

    return NextResponse.json(created, {
      status: 201,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to create API key';
    const isClientError =
      message.includes('Maximum') || message.includes('scope') || message.includes('name');
    if (!isClientError) {
      log.error({ err: error, userId }, 'Failed to create API key');
    }
    return NextResponse.json(
      { error: isClientError ? message : 'Failed to create API key' },
      { status: isClientError ? 400 : 500 }
    );
  }
}
