import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { readSession, hashPin } from '@/lib/auth';
import { bumpRev } from '@/lib/rev';
import { issueMissingAccounts } from '@/lib/credentials';

/* طلبات التسجيل — ما وصل من صفحة `/register`، يقبله المشرف ويسنده إلى حلقة.
   القبول وحده يصنع الطالب: صفّ في `students` بحلقته ومساره، وحسابه برقم الدخول
   الذي وُعد به ساعة الطلب، وكلمة مروره هويته — كما لكل طالب. */

const TRACKS = ['TALQEEN', 'SILVER', 'GOLDEN', 'SPECIAL'] as const;

export async function GET() {
  if (!await readSession()) return NextResponse.json({ error: 'غير مصرّح' }, { status: 401 });
  const [pending, decided] = await Promise.all([
    db.joinRequest.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' } }),
    db.joinRequest.findMany({ where: { status: { not: 'PENDING' } },
      orderBy: { decidedAt: 'desc' }, take: 30 }),
  ]);
  /* Duplicates are accepted at the door (see /api/join) and flagged here. */
  const ids = [...new Set(pending.map((r) => r.nationalId))];
  const enrolled = new Set((await db.student.findMany({
    where: { nationalId: { in: ids }, status: 'ACTIVE' }, select: { nationalId: true } }))
    .map((x) => x.nationalId));
  const perId = new Map<string, number>();
  pending.forEach((r) => perId.set(r.nationalId, (perId.get(r.nationalId) ?? 0) + 1));
  const shape = (r: (typeof pending)[number]) => ({
    enrolled: r.status === 'PENDING' && enrolled.has(r.nationalId),
    twins: r.status === 'PENDING' ? (perId.get(r.nationalId) ?? 1) - 1 : 0,
    id: r.id, fullName: r.fullName, nationalId: r.nationalId, birthDate: r.birthDate,
    guardianPhone: r.guardianPhone, stage: r.stage, grade: r.grade, loginNo: r.loginNo,
    status: r.status, studentId: r.studentId, decidedByName: r.decidedByName,
    decidedAt: r.decidedAt?.toISOString() ?? null, decisionNote: r.decisionNote,
    at: r.createdAt.toISOString(),
  });
  return NextResponse.json({ count: pending.length, pending: pending.map(shape), decided: decided.map(shape) });
}

export async function POST(req: Request) {
  const s = await readSession();
  if (!s) return NextResponse.json({ error: 'غير مصرّح' }, { status: 401 });

  const b = await req.json().catch(() => ({}));
  const id = String(b.id ?? '');
  const action = String(b.action ?? '');
  const reqRow = await db.joinRequest.findUnique({ where: { id } });
  if (!reqRow) return NextResponse.json({ error: 'لم يُعثر على الطلب.' }, { status: 404 });
  if (reqRow.status !== 'PENDING') {
    return NextResponse.json({ error: 'قُضي في هذا الطلب من قبل.' }, { status: 409 });
  }

  if (action === 'reject') {
    const note = String(b.note ?? '').trim().slice(0, 300);
    const n = await db.$transaction(async (tx) => {
      const r = await tx.joinRequest.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'REJECTED', decidedById: s.sub, decidedByName: s.name, decidedAt: new Date(),
                decisionNote: note } });
      if (r.count) await tx.auditLog.create({ data: { actorId: s.sub, action: 'REJECT_JOIN',
        entity: 'join_request', entityId: id, after: { note } } });
      return r;
    });
    if (!n.count) return NextResponse.json({ error: 'قُضي في هذا الطلب من قبل.' }, { status: 409 });
    return NextResponse.json({ ok: true });
  }

  if (action !== 'approve') return NextResponse.json({ error: 'طلب غير صحيح.' }, { status: 400 });

  const halaqaId = String(b.halaqaId ?? '');
  const track = TRACKS.includes(b.track) ? b.track as (typeof TRACKS)[number] : null;
  const halaqa = halaqaId ? await db.halaqa.findUnique({ where: { id: halaqaId } }) : null;
  if (!halaqa) return NextResponse.json({ error: 'اختر الحلقة.' }, { status: 400 });
  if (!track) return NextResponse.json({ error: 'اختر المسار.' }, { status: 400 });

  try {
    const out = await db.$transaction(async (tx) => {
      /* Claimed first, so two supervisors accepting at once make one boy. */
      const claimed = await tx.joinRequest.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'APPROVED', decidedById: s.sub, decidedByName: s.name, decidedAt: new Date() } });
      if (!claimed.count) throw new Error('DECIDED');

      const twin = await tx.student.findFirst({
        where: { nationalId: reqRow.nationalId, status: 'ACTIVE' }, select: { id: true } });
      if (twin) throw new Error('EXISTS');

      const student = await tx.student.create({ data: {
        fullName: reqRow.fullName,
        nationalId: reqRow.nationalId,
        birthDate: reqRow.birthDate,
        guardianPhone: reqRow.guardianPhone,
        stage: reqRow.stage,
        grade: reqRow.grade,
        /* The id says it: a citizen's starts with 1, a resident's with 2. */
        nationality: reqRow.nationalId.startsWith('1') ? 'سعودي' : 'غير سعودي',
        halaqaId: halaqa.id,
        track,
        status: 'ACTIVE',
      } });

      /* The number he was promised, unless something took it since — then the
         next free one, and the screen says which. */
      let username = reqRow.loginNo;
      const held = await tx.studentCredential.findUnique({ where: { username } });
      if (!held) {
        await tx.studentCredential.create({ data: {
          studentId: student.id, username, pinHash: await hashPin(reqRow.nationalId), mustChangePin: false } });
      } else {
        const { issued } = await issueMissingAccounts(tx, [student.id]);
        username = issued[0]?.username ?? '';
      }

      await tx.joinRequest.update({ where: { id }, data: { studentId: student.id } });
      await tx.auditLog.create({ data: { actorId: s.sub, action: 'APPROVE_JOIN', entity: 'student',
        entityId: student.id, after: { halaqaId: halaqa.id, track, username } } });
      await bumpRev(tx);
      return { studentId: student.id, username, changed: username !== reqRow.loginNo };
    });
    return NextResponse.json({ ok: true, ...out, halaqa: halaqa.teacher });
  } catch (e) {
    const m = e instanceof Error ? e.message : '';
    if (m === 'DECIDED') return NextResponse.json({ error: 'قُضي في هذا الطلب من قبل.' }, { status: 409 });
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return NextResponse.json({ error: 'تزامن مع حفظ آخر. أعد الضغط على «قبول».' }, { status: 409 });
    }
    if (m === 'EXISTS') return NextResponse.json({ error: 'في الحلقات طالب نشط بهذه الهوية.' }, { status: 409 });
    return NextResponse.json({ error: 'تعذّر القبول. حاول مرة أخرى.' }, { status: 500 });
  }
}
