import { NextRequest, NextResponse } from 'next/server';
import { requireCurrentUserId } from '@/lib/api/auth';
import { ApiKeyService } from '@/lib/services/api-key-service';
import { createLogger } from '@/lib/observability/logger';

const log = createLogger('api:user:api-keys:delete');

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { id } = await context.params;
  const keyId = Number(id);
  if (!Number.isInteger(keyId) || keyId <= 0) {
    return NextResponse.json({ error: 'Invalid key ID' }, { status: 400 });
  }

  try {
    const revoked = await ApiKeyService.revokeForUser(userId, keyId);
    if (!revoked) {
      return NextResponse.json({ error: 'API key not found' }, { status: 404 });
    }
    return NextResponse.json({ revoked: true, id: keyId });
  } catch (error) {
    log.error({ err: error, userId, keyId }, 'Failed to revoke API key');
    return NextResponse.json({ error: 'Failed to revoke API key' }, { status: 500 });
  }
}
