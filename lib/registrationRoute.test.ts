import { describe, expect, it, vi, beforeEach } from 'vitest';

/* The route is imported with its database and session mocked: .env.local
   points at production and no test may reach it. */
vi.mock('server-only', () => ({}));
const db = vi.hoisted(() => ({
  halaqa: { findUnique: vi.fn() },
  student: { findMany: vi.fn(async () => []) },
  dayEntry: { findMany: vi.fn(async () => []) },
  exam: { findMany: vi.fn(async () => []) },
}));
const readSession = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({ db }));
vi.mock('@/lib/auth', () => ({ readSession }));

import { GET } from '@/app/api/admin/registration/route';
import { weekFrom } from '@/lib/knights';

const call = async (qs: string) => {
  const res = await GET(new Request(`http://test.local/api/admin/registration?${qs}`));
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  readSession.mockResolvedValue({ role: 'ADMIN', id: 'admin-1' });
  db.student.findMany.mockResolvedValue([]);
});

describe('GET /api/admin/registration — period', () => {
  it('should refuse without a session', async () => {
    readSession.mockResolvedValue(null);
    expect((await call('to=2026-11-30')).status).toBe(401);
  });

  it('should reject a malformed `to` with 400', async () => {
    expect((await call('to=30-11-2026')).status).toBe(400);
  });

  it('should default to the week ending `to` when no `from` is given', async () => {
    const { status, body } = await call('to=2026-11-30');
    expect(status).toBe(200);
    expect(body.to).toBe('2026-11-30');
    expect(body.from).toBe(weekFrom('2026-11-30'));
    expect(body.from).toBe('2026-11-24');
  });

  it('should keep a valid `from` inside the month', async () => {
    const { body } = await call('from=2026-11-10&to=2026-11-30');
    expect(body.from).toBe('2026-11-10');
  });

  it('should accept `from` equal to `to` (a single day)', async () => {
    const { body } = await call('from=2026-11-30&to=2026-11-30');
    expect(body.from).toBe('2026-11-30');
  });

  it('should accept `from` exactly 30 days before `to`', async () => {
    const { body } = await call('from=2026-10-31&to=2026-11-30');
    expect(body.from).toBe('2026-10-31');
  });

  it('should clamp a `from` more than 30 days back to 30 days before `to`', async () => {
    expect((await call('from=2026-01-01&to=2026-11-30')).body.from).toBe('2026-10-31');
    expect((await call('from=2026-10-30&to=2026-11-30')).body.from).toBe('2026-10-31');
    // across a year boundary (no DST transition inside the window in any zone)
    expect((await call('from=2025-01-01&to=2026-01-15')).body.from).toBe('2025-12-16');
  });

  it('should fall back to weekFrom(to) when `from` is after `to`', async () => {
    const { body } = await call('from=2026-12-05&to=2026-11-30');
    expect(body.from).toBe('2026-11-24');
  });

  it('should fall back to weekFrom(to) when `from` is malformed', async () => {
    for (const bad of ['abc', '2026/11/10', '10-11-2026', '2026-1-1']) {
      expect((await call(`from=${encodeURIComponent(bad)}&to=2026-11-30`)).body.from).toBe('2026-11-24');
    }
  });

  it('should query the database with the clamped range', async () => {
    db.student.findMany.mockResolvedValue([
      { id: 's1', fullName: 'أحمد', track: 'GOLDEN', currentLevel: 30, progress: null, plans: [] },
    ] as any);
    db.dayEntry.findMany.mockClear();
    await call('from=2026-01-01&to=2026-11-30');
    expect(db.dayEntry.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { studentId: { in: ['s1'] }, day: { gte: '2026-10-31', lte: '2026-11-30' } },
    }));
  });
});
