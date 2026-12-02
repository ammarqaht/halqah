'use client';
/* «من ٢٠٢٦/١١/٠٨ إلى ٢٠٢٦/١١/٠٨ · ١ يوم» — one line, the same on every report.
   «مع الحرص على ضبط التنسيق والمسافات» (client, Dec 2026): on his screen the
   count ran into the date beside it («٠٨ ١٠ · يوم»). Each number is isolated, and
   a right-to-left mark sits between the parts so the separators stay put. */
import { Num, toArabicDigits } from '@/components/Num';
import { formatDate } from '@/lib/dates';

const RLM = '‏';

/** Inclusive calendar days between two `YYYY-MM-DD`. */
export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.max(0, Math.round((b - a) / 86_400_000) + 1);
}

/** «يوم واحد» · «يومان» · «٣ أيام» · «١١ يومًا». */
export function DaysAr({ n }: { n: number }) {
  if (n === 1) return <>يوم واحد</>;
  if (n === 2) return <>يومان</>;
  return <><Num>{toArabicDigits(n)}</Num> {n >= 3 && n <= 10 ? 'أيام' : 'يومًا'}</>;
}

export function PeriodLine({ from, to, days }: { from: string; to: string; days?: number }) {
  const n = days ?? daysBetween(from, to);
  return (
    <span dir="rtl">
      من <Num>{toArabicDigits(formatDate(from))}</Num>{RLM} إلى <Num>{toArabicDigits(formatDate(to))}</Num>
      {RLM} · {RLM}<DaysAr n={n} />
    </span>
  );
}
