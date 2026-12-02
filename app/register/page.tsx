/* صفحة التسجيل العامة — «نحتاج صفحة للطالب الجديد الي يبي يسجل» (العميل،
   ديسمبر ٢٠٢٦). تعرّف بالحلقات في سطور — شعارها وحيّها وكم حلقة وكم طالبًا
   ومساراها — ثم النموذج. والأرقام من القاعدة نفسها، لا مكتوبة باليد فتتقادم. */
import type { Metadata } from 'next';
import { db } from '@/lib/db';
import { JoinPage } from '@/components/join/JoinPage';

export const metadata: Metadata = {
  title: 'التسجيل في حلقات جامع محمد العبدالكريم',
  description: 'سجّل ابنك في حلقات تحفيظ القرآن الكريم بجامع محمد العبدالكريم — حي أُحد، الدمام.',
  alternates: { canonical: '/register' },
};

/* Rendered per request: the image is built without a database, and a page
   prerendered then would show zero halaqat until it was revalidated. */
export const dynamic = 'force-dynamic';

export default async function RegisterPage() {
  let halaqat = 0, students = 0, timeSlot = 'العصر';
  try {
    const [h, s] = await Promise.all([
      db.halaqa.findMany({ where: { active: true }, select: { timeSlot: true } }),
      db.student.count({ where: { status: 'ACTIVE' } }),
    ]);
    halaqat = h.length; students = s;
    const slots = new Map<string, number>();
    h.forEach((x) => slots.set(x.timeSlot, (slots.get(x.timeSlot) ?? 0) + 1));
    timeSlot = [...slots.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? timeSlot;
  } catch { /* the form still works without the numbers */ }

  return <JoinPage halaqat={halaqat} students={students} timeSlot={timeSlot} />;
}
