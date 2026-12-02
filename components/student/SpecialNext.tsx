'use client';
/* منهج الغد — المسار الخاص: ما حدّده معلمه لليوم التالي. */
import { CalendarClock } from 'lucide-react';
import type { Me as StudentMe } from '@/components/student/Me';
import { Num, toArabicDigits } from '@/components/Num';

const LINES = [
  { k: 'DARS', label: 'الدرس' },
  { k: 'MURAJAA_SUGHRA', label: 'المراجعة الصغرى' },
  { k: 'MURAJAA_KUBRA', label: 'المراجعة الكبرى' },
] as const;

const text = (r: { fromSurah: string; fromAyah: number | null; toSurah: string; toAyah: number | null }) => {
  const a = `${r.fromSurah}${r.fromAyah != null ? ` ${toArabicDigits(r.fromAyah)}` : ''}`;
  const b = `${r.toSurah}${r.toAyah != null ? ` ${toArabicDigits(r.toAyah)}` : ''}`;
  return r.toSurah && b !== a ? `من ${a} إلى ${b}` : a;
};

export function SpecialNext({ me }: { me: StudentMe }) {
  const n = me.specialNext;
  if (me.track !== 'SPECIAL' || !n) return null;
  const rows = LINES.filter((l) => n[l.k]);
  if (!rows.length && !n.note) return null;
  return (
    <section className="rise rounded-2xl border border-brand-200 bg-brand-50/60 p-[18px]">
      <h2 className="flex items-center gap-2 text-base2 font-bold text-ink-900">
        <CalendarClock size={17} className="text-brand-800" /> منهج الغد
      </h2>
      {n.setOn && <p className="mt-0.5 text-micro text-ink-500">حدّده معلمك في <Num>{n.setOn.replaceAll('-', '/')}</Num></p>}
      <ul className="mt-3 space-y-2">
        {rows.map((l) => (
          <li key={l.k} className="rounded-xl bg-paper px-3 py-2.5">
            <span className="block text-micro text-ink-500">{l.label}</span>
            <span className="text-base2 font-medium text-ink-900">{text(n[l.k]!)}</span>
          </li>
        ))}
      </ul>
      {n.note && <p className="mt-2 text-body text-ink-700">{n.note}</p>}
    </section>
  );
}
