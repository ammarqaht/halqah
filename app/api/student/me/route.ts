import { readSpecialNext } from '@/lib/day';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { scope } from '../_scope';
import { balanceOf, earnsPoints } from '@/lib/points';
import { ajzaExact, ajzaForLevel } from '@/lib/exams';
import { TRACK_AR, LEVEL_MAX, type Track } from '@/lib/types';
import { halaqaLabel, shortName } from '@/lib/normalise';
import { levelsFor } from '@/lib/types';
import { applyAutoAbsence } from '@/lib/absence-run';

/* Who is asking, and the handful of facts every screen needs about him.
   The balance is recomputed from the ledger on every request — §3.5: it is
   never a stored column, so it is structurally incapable of drifting. */
export async function GET() {
  const g = await scope();
  if (!g.ok) return g.res;
  /* الغياب التلقائي — the days that have passed are settled before they are read. */
  await applyAutoAbsence();

  const student = await db.student.findUnique({
    where: { id: g.s.sub },
    include: { credential: { select: { mustChangePin: true, username: true } } },
  });
  if (!student) return NextResponse.json({ error: 'لم يُعثر على الطالب.' }, { status: 404 });

  const halaqa = student.halaqaId
    ? await db.halaqa.findUnique({ where: { id: student.halaqaId } }) : null;

  /* رأي معلّمه في جاهزيته — مكتوب في مؤشّره. */
  const hold = await db.studentProgress.findUnique({
    where: { studentId: student.id },
    select: { examHoldAt: true, examHoldBy: true, examHoldNote: true },
  });

  const track = student.track as Track | null;
  const eligible = earnsPoints({ track });
  const txns = eligible
    ? await db.pointTxn.findMany({ where: { studentId: student.id }, select: { delta: true } })
    : [];

  /* His level, or the newest sheet he was handed. The roster's «المستوى الحالي»
     column is empty in the client's file, so the plan is often the only record
     of it — and a page that shows «المستوى 0» to a boy on level 60 is worse
     than one that shows nothing. */
  let level = student.currentLevel;
  if (level == null) {
    const newest = await db.studentPlan.findFirst({
      where: { studentId: student.id }, orderBy: { issuedAt: 'desc' }, select: { level: true } });
    level = newest?.level ?? null;
  }
  const total = track && track !== 'TALQEEN' ? levelsFor(track).length : 0;
  /* The level counts DOWN — 60 is the start of the silver track and 1 its end —
     so progress is how far the number has fallen, not how high it has risen. */
  const done = level != null && total ? Math.max(0, Math.min(total, total - level + 1)) : 0;

  /* His next booked exam, and how many days away it is.
     Only BOOKED — a sitting already done or cancelled is not something to warn
     a boy about — and only from today forward, so a date that has passed does
     not sit on his screen as a countdown into the negative. */
  const today = new Date().toISOString().slice(0, 10);
  const next = await db.examBooking.findFirst({
    where: { studentId: student.id, status: 'BOOKED', scheduledOn: { gte: today } },
    orderBy: { scheduledOn: 'asc' },
  });
  const daysAway = next ? Math.max(0, Math.round(
    (Date.parse(`${next.scheduledOn}T00:00:00`) - Date.parse(`${today}T00:00:00`)) / 86_400_000,
  )) : null;

  return NextResponse.json({
    /* Set for حساب المطوّر — see lib/dev. */
    preview: g.s.preview,
    id: student.id,
    fullName: student.fullName,
    username: student.credential?.username ?? '',
    halaqaName: halaqa ? halaqaLabel(halaqa.name || halaqa.teacher) : null,
    teacher: halaqa ? halaqaLabel(shortName(halaqa.teacher)) : null,
    track,
    trackAr: track ? TRACK_AR[track] : null,
    grade: student.grade || null,
    stage: student.stage || null,
    currentLevel: level,
    /* `ajzaForLevel` returns null on a silver EVEN level because §4.8 gates
       association readiness on a WHOLE juz and must not round. For a boy
       reading his own page, «نصف جزء» is the true answer and «—» is not. */
    ajza: ajzaExact(track, level),
    ajzaWhole: ajzaForLevel(track, level),
    levelTotal: total,
    progressPct: total ? Math.round((done / total) * 100) : 0,
    eligibleForPoints: eligible,
    balance: eligible ? txns.reduce((n, t) => n + t.delta, 0) : 0,
    mustChangePin: student.credential?.mustChangePin ?? false,
    attendedDays: student.attendedDays,
    /* منهج الغد — المسار الخاص وحده: «يظهر للطالب تسميعه ومنهج الغد في الحساب
       الخاص به» (client, Dec 2026). His recitation is «حضوري وتسميعي». */
    specialNext: track === 'SPECIAL'
      ? readSpecialNext((await db.studentProgress.findUnique({
          where: { studentId: student.id }, select: { specialNext: true } }))?.specialNext)
      : null,
    /* «ويظهر عند … الطالب ذلك أن الطالب ليس مستعدًّا للاختبار ويحتاج مراجعة»
       (client, 18 Sep 2026). He is told what his teacher thinks, in his
       teacher's own words where there are any — being told to prepare is the
       whole point of telling him at all. */
    examHold: hold?.examHoldAt
      ? {
          at: hold.examHoldAt.toISOString(),
          by: hold.examHoldBy ?? '',
          note: hold.examHoldNote,
        }
      : null,
    nextExam: next ? {
      scheduledOn: next.scheduledOn,
      badge: next.badge,
      level: next.level,
      daysAway,
    } : null,
  });
}
