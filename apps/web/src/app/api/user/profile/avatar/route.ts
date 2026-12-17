import { NextRequest, NextResponse } from 'next/server';

import { requireCurrentUserId } from '@/lib/api/auth';
import { checkRateLimit } from '@/lib/api/rate-limit';
import { AVATAR_MAX_BYTES, detectAvatarMimeFromMagicBytes } from '@/lib/avatar';
import { createLogger } from '@/lib/observability/logger';
import { UserService } from '@/lib/services/user-service';

const log = createLogger('api:user:profile:avatar');

export async function POST(request: NextRequest) {
  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rate = await checkRateLimit(`avatar-upload:${userId}`, 10, 300);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Too many uploads. Please wait a bit.' }, { status: 429 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get('avatar');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Avatar file is required' }, { status: 400 });
    }

    if (file.size === 0 || file.size > AVATAR_MAX_BYTES) {
      return NextResponse.json(
        { error: `Image must be under ${Math.round(AVATAR_MAX_BYTES / 1024)} KB` },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const detectedMime = detectAvatarMimeFromMagicBytes(buffer);
    if (!detectedMime) {
      return NextResponse.json(
        { error: 'Unsupported image format. Only PNG, JPEG, and WebP are allowed.' },
        { status: 400 }
      );
    }

    const avatarUrl = await UserService.updateUserAvatar(
      userId,
      buffer.toString('base64'),
      detectedMime
    );
    return NextResponse.json({ avatarUrl });
  } catch (error) {
    log.error({ err: error, userId }, 'Failed to upload avatar');
    return NextResponse.json({ error: 'Failed to upload avatar' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const userId = await requireCurrentUserId(request);
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    await UserService.clearUserAvatar(userId);
    return NextResponse.json({ avatarUrl: null });
  } catch (error) {
    log.error({ err: error, userId }, 'Failed to delete avatar');
    return NextResponse.json({ error: 'Failed to delete avatar' }, { status: 500 });
  }
}
