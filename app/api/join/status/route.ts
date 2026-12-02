import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { digitsOnly } from '@/lib/join';
import { ipOf } from '@/lib/loginLimit';
import { take, over, HOUR, BUSY_AR } from '@/lib/joinLimit';

/* «وش صار على طلبي؟» — by national id AND birth date, so a number found on a
   school paper is not enough to read someone's status. */
export async function POST(req: Request) {
  const ip = ipOf(req);
  const b = await req.json().catch(() => ({}));
  const nationalId = digitsOnly(b.nationalId);
  const birthDate = String(b.birthDate ?? '').slice(0, 10);

  /* Guessing a birth date for a known id is the attack: so misses are capped
     per ID (whatever address they claim), per address, and for everyone. */
  const misses = [`status:id:${nationalId}`, `status:ip:${ip}`, 'status:all'] as const;
  const caps = [5, 20, 200];
  if (misses.some((k, i) => over(k, caps[i]))) {
    return NextResponse.json({ error: BUSY_AR }, { status: 429 });
  }

  const row = /^\d{10}$/.test(nationalId) && /^\d{4}-\d{2}-\d{2}$/.test(birthDate)
    ? await db.joinRequest.findFirst({ where: { nationalId, birthDate }, orderBy: { createdAt: 'desc' } })
    : null;
  if (!row) {
    misses.forEach((k, i) => take(k, caps[i], HOUR));
    return NextResponse.json({ error: 'لم نجد طلبًا بهذه البيانات.' }, { status: 404 });
  }

  let halaqa: string | null = null;
  let loginNo = row.loginNo;
  if (row.status === 'APPROVED' && row.studentId) {
    const st = await db.student.findUnique({ where: { id: row.studentId },
      select: { halaqa: { select: { teacher: true } }, credential: { select: { username: true } } } });
    halaqa = st?.halaqa?.teacher ?? null;
    loginNo = st?.credential?.username ?? loginNo;
  }

  return NextResponse.json({
    status: row.status,
    firstName: row.fullName.split(' ')[0],
    loginNo: row.status === 'REJECTED' ? null : loginNo,
    halaqa,
    note: row.status === 'REJECTED' ? row.decisionNote : '',
  });
}
