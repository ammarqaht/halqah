/* POST /api/admin/join-requests — a supervisor rejects or approves a request.
   `@/lib/db`, `@/lib/auth` and `@/lib/rev` are mocked: no database is touched. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';

const h = vi.hoisted(() => {
  const joinRequest = { findUnique: vi.fn(), updateMany: vi.fn(), update: vi.fn(), findMany: vi.fn() };
  const student = { findFirst: vi.fn(), create: vi.fn(), findMany: vi.fn() };
  const studentCredential = { findUnique: vi.fn(), create: vi.fn(), findMany: vi.fn() };
  const auditLog = { create: vi.fn() };
  const halaqa = { findUnique: vi.fn() };
  const tx = { joinRequest, student, studentCredential, auditLog, halaqa };
  const db = { ...tx, $transaction: vi.fn(async (fn: any) => fn(tx)) };
  return { db, tx, joinRequest, student, studentCredential, auditLog, halaqa,
    readSession: vi.fn(), bumpRev: vi.fn(async () => 1) };
});

vi.mock('server-only', () => ({}));
vi.mock('@/lib/db', () => ({ db: h.db }));
vi.mock('@/lib/rev', () => ({ bumpRev: h.bumpRev }));
vi.mock('@/lib/auth', () => ({
  readSession: h.readSession,
  LOGIN_ID_FIRST: 1001, TEACHER_ID_FIRST: 2001,
  hashPin: vi.fn(async (p: string) => `h:${p}`), hashPassword: vi.fn(async (p: string) => `h:${p}`),
}));

import { POST } from './route';

const SESSION = { sub: 'sup-1', name: 'المشرف' };
const pending = (patch: Record<string, unknown> = {}) => ({
  id: 'jr-1', fullName: 'محمد عبدالله أحمد القحطاني', nationalId: '1012345678',
  birthDate: '2015-06-15', guardianPhone: '0512345678', stage: 'ابتدائي', grade: 'خامس ابتدائي',
  loginNo: '1042', status: 'PENDING', ...patch,
});
const post = (b: unknown) => new Request('http://x/api/admin/join-requests', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

beforeEach(() => {
  vi.clearAllMocks();
  h.readSession.mockResolvedValue(SESSION);
  h.joinRequest.findUnique.mockResolvedValue(pending());
  h.joinRequest.updateMany.mockResolvedValue({ count: 1 });
  h.joinRequest.update.mockResolvedValue({});
  h.halaqa.findUnique.mockResolvedValue({ id: 'hq-1', teacher: 'الشيخ أحمد' });
  h.student.findFirst.mockResolvedValue(null);
  h.student.create.mockImplementation(async ({ data }: any) => ({ id: 'st-9', ...data }));
  h.studentCredential.findUnique.mockResolvedValue(null);
  h.studentCredential.create.mockResolvedValue({});
  h.auditLog.create.mockResolvedValue({});
  h.db.$transaction.mockImplementation(async (fn: any) => fn(h.tx));
});

describe('POST /api/admin/join-requests — auth and lookup', () => {
  it('should return 401 without a session', async () => {
    h.readSession.mockResolvedValue(null);
    const res = await POST(post({ id: 'jr-1', action: 'reject' }));
    expect(res.status).toBe(401);
    expect(h.joinRequest.findUnique).not.toHaveBeenCalled();
  });

  it('should return 404 for an unknown request', async () => {
    h.joinRequest.findUnique.mockResolvedValue(null);
    expect((await POST(post({ id: 'nope', action: 'reject' }))).status).toBe(404);
  });

  it('should return 400 for an unknown action', async () => {
    expect((await POST(post({ id: 'jr-1', action: 'delete' }))).status).toBe(400);
  });
});

describe('reject', () => {
  it('should write REJECTED with the decider and an audit row', async () => {
    const res = await POST(post({ id: 'jr-1', action: 'reject', note: '  مكرر  ' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const call = h.joinRequest.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: 'jr-1', status: 'PENDING' });
    expect(call.data).toMatchObject({ status: 'REJECTED', decidedById: 'sup-1',
      decidedByName: 'المشرف', decisionNote: 'مكرر' });
    expect(call.data.decidedAt).toBeInstanceOf(Date);
    expect(h.auditLog.create).toHaveBeenCalledWith({ data: { actorId: 'sup-1', action: 'REJECT_JOIN',
      entity: 'join_request', entityId: 'jr-1', after: { note: 'مكرر' } } });
  });

  it('should cap the note at 300 characters', async () => {
    await POST(post({ id: 'jr-1', action: 'reject', note: 'ا'.repeat(500) }));
    expect(h.joinRequest.updateMany.mock.calls[0][0].data.decisionNote).toHaveLength(300);
  });

  it('should return 409 if another supervisor decided it in between', async () => {
    h.joinRequest.updateMany.mockResolvedValue({ count: 0 });
    expect((await POST(post({ id: 'jr-1', action: 'reject' }))).status).toBe(409);
    expect(h.auditLog.create).not.toHaveBeenCalled();
  });

  it('should return 409 on an already-decided request', async () => {
    h.joinRequest.findUnique.mockResolvedValue(pending({ status: 'APPROVED' }));
    expect((await POST(post({ id: 'jr-1', action: 'reject' }))).status).toBe(409);
    expect(h.joinRequest.updateMany).not.toHaveBeenCalled();
  });
});

describe('approve', () => {
  it('should require a halaqa', async () => {
    const res = await POST(post({ id: 'jr-1', action: 'approve', track: 'SILVER' }));
    expect(res.status).toBe(400);
    expect(h.db.$transaction).not.toHaveBeenCalled();
  });

  it('should require an existing halaqa', async () => {
    h.halaqa.findUnique.mockResolvedValue(null);
    expect((await POST(post({ id: 'jr-1', action: 'approve', halaqaId: 'ghost', track: 'SILVER' }))).status).toBe(400);
  });

  it.each([undefined, '', 'PLATINUM'])('should require a valid track (%s)', async (track) => {
    const res = await POST(post({ id: 'jr-1', action: 'approve', halaqaId: 'hq-1', track }));
    expect(res.status).toBe(400);
    expect(h.db.$transaction).not.toHaveBeenCalled();
  });

  it('should return 409 on an already-decided request', async () => {
    h.joinRequest.findUnique.mockResolvedValue(pending({ status: 'REJECTED' }));
    const res = await POST(post({ id: 'jr-1', action: 'approve', halaqaId: 'hq-1', track: 'SILVER' }));
    expect(res.status).toBe(409);
    expect(h.student.create).not.toHaveBeenCalled();
  });

  it('should return 409 when the claim loses a race (DECIDED)', async () => {
    h.joinRequest.updateMany.mockResolvedValue({ count: 0 });
    const res = await POST(post({ id: 'jr-1', action: 'approve', halaqaId: 'hq-1', track: 'SILVER' }));
    expect(res.status).toBe(409);
    expect(h.student.create).not.toHaveBeenCalled();
  });

  it('should return 409 EXISTS when an active student has the same id', async () => {
    h.student.findFirst.mockResolvedValue({ id: 'st-1' });
    const res = await POST(post({ id: 'jr-1', action: 'approve', halaqaId: 'hq-1', track: 'SILVER' }));
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('في الحلقات طالب نشط بهذه الهوية.');
    expect(h.student.findFirst).toHaveBeenCalledWith({
      where: { nationalId: '1012345678', status: 'ACTIVE' }, select: { id: true } });
    expect(h.student.create).not.toHaveBeenCalled();
  });

  it('should return 409 on a P2002 clash inside the transaction', async () => {
    h.student.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 't' }));
    expect((await POST(post({ id: 'jr-1', action: 'approve', halaqaId: 'hq-1', track: 'SILVER' }))).status).toBe(409);
  });

  it('should return 500 on an unexpected error', async () => {
    h.student.create.mockRejectedValue(new Error('boom'));
    expect((await POST(post({ id: 'jr-1', action: 'approve', halaqaId: 'hq-1', track: 'SILVER' }))).status).toBe(500);
  });

  it.each([
    ['1012345678', 'سعودي'],
    ['2012345678', 'غير سعودي'],
  ])('should create the student (id %s → %s) with the promised loginNo', async (nationalId, nationality) => {
    h.joinRequest.findUnique.mockResolvedValue(pending({ nationalId }));
    const res = await POST(post({ id: 'jr-1', action: 'approve', halaqaId: 'hq-1', track: 'GOLDEN' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, studentId: 'st-9', username: '1042', changed: false, halaqa: 'الشيخ أحمد' });

    expect(h.joinRequest.updateMany.mock.calls[0][0]).toMatchObject({
      where: { id: 'jr-1', status: 'PENDING' }, data: { status: 'APPROVED', decidedById: 'sup-1' } });
    expect(h.student.create).toHaveBeenCalledWith({ data: {
      fullName: 'محمد عبدالله أحمد القحطاني', nationalId, birthDate: '2015-06-15',
      guardianPhone: '0512345678', stage: 'ابتدائي', grade: 'خامس ابتدائي',
      nationality, halaqaId: 'hq-1', track: 'GOLDEN', status: 'ACTIVE' } });
    expect(h.studentCredential.create).toHaveBeenCalledWith({ data: {
      studentId: 'st-9', username: '1042', pinHash: `h:${nationalId}`, mustChangePin: false } });
    expect(h.joinRequest.update).toHaveBeenCalledWith({ where: { id: 'jr-1' }, data: { studentId: 'st-9' } });
    expect(h.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      actorId: 'sup-1', action: 'APPROVE_JOIN', entity: 'student', entityId: 'st-9',
      after: { halaqaId: 'hq-1', track: 'GOLDEN', username: '1042' } }) });
    expect(h.bumpRev).toHaveBeenCalledTimes(1);
  });

  it('should fall back to the next free number when the promised one is held', async () => {
    h.studentCredential.findUnique.mockResolvedValue({ username: '1042' });
    h.student.findMany.mockResolvedValue([{ id: 'st-9', fullName: 'محمد', nationalId: '1012345678' }]);
    h.studentCredential.findMany.mockResolvedValue([{ studentId: 'x', username: '1001' }, { studentId: 'y', username: '1042' }]);
    h.joinRequest.findMany.mockResolvedValue([{ loginNo: '1002' }]);
    const res = await POST(post({ id: 'jr-1', action: 'approve', halaqaId: 'hq-1', track: 'TALQEEN' }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j).toMatchObject({ username: '1003', changed: true });
    expect(h.studentCredential.create).toHaveBeenCalledTimes(1);
    expect(h.studentCredential.create.mock.calls[0][0].data.username).toBe('1003');
  });
});
