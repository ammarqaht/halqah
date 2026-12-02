'use client';
/* تاريخ الميلاد — ثلاث قوائم: يوم وشهر وسنة.
   A calendar is the wrong tool for a birthday: reaching 2016 from today is a
   hundred taps backwards. Three short lists are three taps. Gregorian, because
   `students.birth_date` is. */
import { cx } from '@/lib/cx';
import { INPUT_BARE } from '@/components/ui';

const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const pad = (n: number) => String(n).padStart(2, '0');

export function BirthDatePicker({ value, onChange }: { value: string; onChange: (iso: string) => void }) {
  const [y, m, d] = (value || '--').split('-');
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 23 }, (_, i) => thisYear - 3 - i);
  const daysIn = y && m ? new Date(Number(y), Number(m), 0).getDate() : 31;

  /* Kept as a partial «YYYY-MM-DD» with blanks until all three are chosen, so
     the boxes remember what was picked; validation reads only a whole date. */
  const put = (part: 'y' | 'm' | 'd', v: string) => {
    const next = { y: y || '', m: m || '', d: d || '', [part]: v };
    if (next.y && next.m && next.d && Number(next.d) > new Date(Number(next.y), Number(next.m), 0).getDate()) next.d = '';
    onChange(`${next.y}-${next.m}-${next.d}`);
  };

  const SEL = cx('h-11 w-full', INPUT_BARE);
  return (
    <div className="grid grid-cols-[1fr_1.6fr_1.2fr] gap-2">
      <select aria-label="اليوم" className={SEL} value={d || ''} onChange={(e) => put('d', e.target.value)}>
        <option value="">اليوم</option>
        {Array.from({ length: daysIn }, (_, i) => <option key={i} value={pad(i + 1)}>{i + 1}</option>)}
      </select>
      <select aria-label="الشهر" className={SEL} value={m || ''} onChange={(e) => put('m', e.target.value)}>
        <option value="">الشهر</option>
        {MONTHS.map((name, i) => <option key={name} value={pad(i + 1)}>{i + 1} — {name}</option>)}
      </select>
      <select aria-label="السنة" className={SEL} value={y || ''} onChange={(e) => put('y', e.target.value)}>
        <option value="">السنة</option>
        {years.map((yr) => <option key={yr} value={String(yr)}>{yr}</option>)}
      </select>
    </div>
  );
}
