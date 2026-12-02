/* الحلقات المحذوفة — so a deleted halaqa stays deleted.

   «حلقة تركي جمعه لا تزال احذفها وترجع» (client, 1 Dec 2026). Every supervisor
   browser keeps its own copy of the halaqat, and a copy taken before the delete
   still names it. On its next save that page sent the halaqa back up, and the
   save re-created it — under its old id, as if nothing had happened.

   So the server remembers the ids it deleted and will not create them again,
   whatever an old page sends. A new halaqa always gets a fresh id, so this
   never blocks a real addition. */
import 'server-only';
import type { Prisma, PrismaClient } from '@prisma/client';

type Tx = Prisma.TransactionClient | PrismaClient;
const KEY = 'halaqat_deleted';

export async function deletedHalaqaIds(tx: Tx): Promise<Set<string>> {
  const row = await tx.setting.findUnique({ where: { key: KEY } });
  return new Set(Array.isArray(row?.value) ? (row!.value as unknown[]).map(String) : []);
}

export async function markHalaqatDeleted(tx: Tx, ids: string[]): Promise<void> {
  if (!ids.length) return;
  /* Row-locked, so two deletes at once cannot each drop the other's id. */
  await tx.$executeRaw`
    INSERT INTO settings (key, value, updated_at) VALUES (${KEY}, '[]'::jsonb, now())
    ON CONFLICT (key) DO NOTHING`;
  await tx.$queryRaw`SELECT key FROM settings WHERE key = ${KEY} FOR UPDATE`;
  const all = await deletedHalaqaIds(tx);
  ids.forEach((id) => all.add(id));
  const value = [...all] as Prisma.InputJsonValue;
  await tx.setting.upsert({ where: { key: KEY }, create: { key: KEY, value }, update: { value } });
}
