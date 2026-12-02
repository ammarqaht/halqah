import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { cleanJoin, validateJoin, type JoinInput } from '@/lib/join';
import { nextStudentLoginNo } from '@/lib/credentials';
import { ipOf } from '@/lib/loginLimit';
import { take, over, HOUR, BUSY_AR } from '@/lib/joinLimit';

/* طلب تسجيل طالب جديد — عامّ، بلا دخول.
   «نحتاج صفحة للطالب الجديد الي يبي يسجل … ثم يوصل الطلب الى صفحة الاشراف
   ويتم قبول الطلب من المشرف وتحويله للحلقة» (العميل، ديسمبر ٢٠٢٦).

   It writes ONE row in `join_requests` and nothing else: the boy is not a
   student until a supervisor accepts him, so no count, report or list sees him
   before then. His login number is reserved now and returned, so the page can
   tell him his number and that his password is his national id. */
export async function POST(req: Request) {
  /* Per address (a family registering its boys), and across everyone — the
     address is the caller's to forge, the hour is not (lib/joinLimit). */
  const ip = ipOf(req);
  if (!take(`join:ip:${ip}`, 12, HOUR) || over('join:all', 120)) {
    return NextResponse.json({ error: BUSY_AR }, { status: 429 });
  }
  if (await db.joinRequest.count({ where: { status: 'PENDING' } }) >= 400) {
    return NextResponse.json({ error: 'التسجيل متوقّف مؤقتًا. حاول لاحقًا.' }, { status: 503 });
  }

  const raw = (await req.json().catch(() => ({}))) as Partial<JoinInput>;
  const input: JoinInput = {
    fullName: String(raw.fullName ?? ''), nationalId: String(raw.nationalId ?? ''),
    birthDate: String(raw.birthDate ?? ''), guardianPhone: String(raw.guardianPhone ?? ''),
    stage: String(raw.stage ?? ''), grade: String(raw.grade ?? ''),
  };
  const errors = validateJoin(input);
  if (Object.keys(errors).length) return NextResponse.json({ errors }, { status: 400 });
  const d = cleanJoin(input);
  /* Only a well-formed request spends the shared hour — junk cannot close the
     door for everyone. */
  if (!take('join:all', 120, HOUR)) return NextResponse.json({ error: BUSY_AR }, { status: 429 });

  /* The same boy sending again — same id AND same birth date — gets his number
     back rather than a second one. Anything else is accepted as a new request,
     whether or not the id is already known: answering «this id is a student» or
     «this id is waiting» would tell a stranger who is enrolled, and refusing a
     second request would let a stranger block the real boy by applying first.
     The supervisor sees duplicates flagged and decides. */
  /* Ten sends per id an hour — enough for a parent retrying, too few to guess
     a birth date into the recovery answer below. */
  if (!take(`join:id:${d.nationalId}`, 10, HOUR)) {
    return NextResponse.json({ error: BUSY_AR }, { status: 429 });
  }
  const mine = await db.joinRequest.findFirst({
    where: { nationalId: d.nationalId, birthDate: d.birthDate, status: 'PENDING' } });
  if (mine) {
    return NextResponse.json({ ok: true, again: true, loginNo: mine.loginNo,
      firstName: mine.fullName.split(' ')[0] });
  }

  /* Two requests at the same instant can pick the same number; the unique
     index refuses the second and it simply takes the next. */
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const row = await db.$transaction(async (tx) => {
        const loginNo = await nextStudentLoginNo(tx);
        return tx.joinRequest.create({ data: { ...d, loginNo } });
      });
      return NextResponse.json({ ok: true, loginNo: row.loginNo, firstName: d.fullName.split(' ')[0] });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') continue;
      return NextResponse.json({ error: 'تعذّر إرسال الطلب. حاول مرة أخرى.' }, { status: 500 });
    }
  }
  return NextResponse.json({ error: 'تعذّر إرسال الطلب. حاول مرة أخرى.' }, { status: 500 });
}
