import { NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { db } from '@/lib/db';
import { scope, fail, rosterOf } from '../_scope';

/* رسائل المعلم — «امكانية ارسال رسالة خاصة داخل النظام ل جميع المشرفين، مشرف
   معين، لجميع الطلاب، طالب معين» (client, Dec 2026).

   «الطلاب» are HIS students: the halaqa of the session, resolved here, never a
   list the page sends. A row per reader for students — the same discipline as
   the supervisor's sends, so each boy's «read» is his own. To the supervisors
   it is one row: `adminId` null for all of them, or the one chosen. */

const MAX_BODY = 500;

export async function GET(req: Request) {
  const sc = await scope(req);
  if (!sc.ok) return sc.res;
  const { who } = sc;

  const [admins, students, sent] = await Promise.all([
    db.adminUser.findMany({ where: { active: true }, orderBy: { fullName: 'asc' },
      select: { id: true, fullName: true } }),
    rosterOf(who.halaqaId),
    db.adminMessage.findMany({
      where: { fromRole: 'TEACHER', createdById: who.id },
      orderBy: { createdAt: 'desc' }, take: 120 }),
  ]);
  const studentName = new Map(students.map((s) => [s.id, s.fullName]));
  const adminName = new Map(admins.map((a) => [a.id, a.fullName]));

  /* One card per send. */
  const cards = new Map<string, { id: string; body: string; to: string; at: string; n: number }>();
  for (const m of sent) {
    const key = m.groupId ?? m.id;
    const c = cards.get(key) ?? { id: key, body: m.body, to: m.scopeLabel, at: m.createdAt.toISOString(), n: 0 };
    c.n += 1;
    if (m.audience === 'ADMINS' && m.adminId) c.to = `المشرف ${adminName.get(m.adminId) ?? ''}`.trim();
    if (m.audience === 'STUDENTS' && m.studentId && c.n === 1 && m.scopeLabel === 'طالب بعينه') {
      c.to = studentName.get(m.studentId) ?? c.to;
    }
    cards.set(key, c);
  }

  return NextResponse.json({
    admins,
    students: students.map((s) => ({ id: s.id, fullName: s.fullName })),
    sent: [...cards.values()].slice(0, 40),
  });
}

export async function POST(req: Request) {
  const sc = await scope(req);
  if (!sc.ok) return sc.res;
  const { who } = sc;

  const raw = await req.json().catch(() => ({}));
  const body = String(raw.body ?? '').trim().slice(0, MAX_BODY);
  if (!body) return fail('اكتب نص الرسالة.');
  const to = String(raw.to ?? '');
  const id = raw.id ? String(raw.id) : null;
  const by = { createdById: who.id, createdByName: who.name, fromRole: 'TEACHER' };

  if (to === 'ADMINS_ALL' || to === 'ADMIN') {
    let adminId: string | null = null;
    if (to === 'ADMIN') {
      const a = id ? await db.adminUser.findFirst({ where: { id, active: true }, select: { id: true } }) : null;
      if (!a) return fail('اختر المشرف.');
      adminId = a.id;
    }
    await db.adminMessage.create({ data: {
      body, audience: 'ADMINS', adminId, ...by,
      scopeLabel: adminId ? 'مشرف بعينه' : 'كل المشرفين',
    } });
    return NextResponse.json({ ok: true, sent: 1 });
  }

  if (to === 'STUDENTS_ALL' || to === 'STUDENT') {
    const roster = await rosterOf(who.halaqaId);
    const targets = to === 'STUDENT' ? roster.filter((s) => s.id === id) : roster;
    if (!targets.length) return fail(to === 'STUDENT' ? 'اختر الطالب من حلقتك.' : 'لا طلاب في حلقتك.');
    const groupId = randomUUID();
    await db.adminMessage.createMany({ data: targets.map((s) => ({
      body, audience: 'STUDENTS', studentId: s.id, groupId, ...by,
      scopeLabel: to === 'STUDENT' ? 'طالب بعينه' : 'كل طلاب الحلقة',
    })) });
    return NextResponse.json({ ok: true, sent: targets.length });
  }

  return fail('اختر إلى من تُرسل.');
}
