import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { readSession } from '@/lib/auth';
import { pagesByStudent, sumPages, ajza, type Pages } from '@/lib/studentPages';

/* أوجه الحفظ والمراجعة — لحلقة أو لطالب أو للجميع، في فترة أو على المدة كاملة.
   The printed reports read it from here (lib/studentPages), so the halaqa sheet,
   the student's file and the association figures all count one way. */
export async function GET(req: Request) {
  if (!await readSession()) return NextResponse.json({ error: 'غير مصرّح' }, { status: 401 });
  const url = new URL(req.url);
  const halaqa = url.searchParams.get('halaqa');
  const student = url.searchParams.get('student');
  const day = (k: string) => {
    const v = (url.searchParams.get(k) || '').slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
  };
  const from = day('from'), to = day('to');

  const ids = student ? [student]
    : (await db.student.findMany({
        where: { status: 'ACTIVE', ...(halaqa ? { halaqaId: halaqa } : {}) }, select: { id: true } }))
      .map((s) => s.id);
  const m = await pagesByStudent(db, ids, { from, to });
  const total = sumPages(m, ids);
  const round = (p: Pages) => ({
    dars: Math.round(p.dars * 10) / 10, sughra: Math.round(p.sughra * 10) / 10,
    kubra: Math.round(p.kubra * 10) / 10, darsAjza: ajza(p.dars), kubraAjza: ajza(p.kubra),
  });
  return NextResponse.json({
    from, to,
    total: round(total),
    students: Object.fromEntries([...m].map(([id, p]) => [id, round(p)])),
  });
}
