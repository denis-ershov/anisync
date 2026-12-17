import { and, eq, gt, or, isNotNull, asc } from 'drizzle-orm';
import { closeConnection, db, userGameSettings as table } from '../src/lib/db';
import { decryptWithKeyInfo, encryptSecret } from '../src/lib/crypto/secret-box';

// Без --apply проверяем всю выборку, не меняя строки.
async function rotate() {
  const apply = process.argv.includes('--apply');
  if (!process.env.IGDB_ENCRYPTION_KEY?.trim()) throw new Error();
  let cursor = 0;
  let pending = 0;
  let changed = 0;
  let checked = 0;
  while (true) {
    const rows = await db.select().from(table).where(and(gt(table.id, cursor),
      or(isNotNull(table.clientIdEnc), isNotNull(table.clientSecretEnc))))
      .orderBy(asc(table.id)).limit(100);
    if (!rows.length) break;
    for (const row of rows) {
      cursor = row.id;
      checked++;
      if (!row.clientIdEnc || !row.clientSecretEnc) throw new Error();
      const aad = `igdb:user:${row.userId}`;
      const id = decryptWithKeyInfo(row.clientIdEnc, aad);
      const secret = decryptWithKeyInfo(row.clientSecretEnc, aad);
      if (!id.needsRotation && !secret.needsRotation) continue;
      pending++;
      if (!apply) continue;
      // Не перезаписываем реквизиты при одновременной смене или отключении.
      const result = await db.update(table).set({
        clientIdEnc: encryptSecret(id.value, aad),
        clientSecretEnc: encryptSecret(secret.value, aad),
      }).where(and(eq(table.id, row.id), eq(table.clientIdEnc, row.clientIdEnc),
        eq(table.clientSecretEnc, row.clientSecretEnc))).returning({ id: table.id });
      changed += result.length;
    }
  }
  console.info({ checked, pending, changed });
  if (apply && changed !== pending) process.exitCode = 1;
}

rotate().catch(() => {
  console.error('Проверка ключей IGDB прервана. Сохраните прежний ключ и проверьте настройки.');
  process.exitCode = 1;
}).finally(closeConnection);
