'use client';
/* المسار الخاص — «تكون طريقة التسجيل من قبل المعلم للطالب في هذا المسار بشكل
   يدوي عن طريق قائمة منسدلة تحتوي على اسماء السور وارقام الايات للدرس والمراجعة
   الصغرى والمراجعة الكبرى» (client, Dec 2026).

   One row per line: من سورة · آية — إلى سورة · آية. The surah is a list of the
   114, the ayah a list of that surah's own ayat, so nothing typed can be wrong. */
import { Combobox } from '@/components/Combobox';
import { SURAHS, findSurah } from '@/lib/surahs';
import { cx } from '@/lib/cx';

export type RangeDraft = { fromSurah: string; fromAyah: string; toSurah: string; toAyah: string };
export const EMPTY_RANGE: RangeDraft = { fromSurah: '', fromAyah: '', toSurah: '', toAyah: '' };

const SURAH_OPTS = SURAHS.map((s) => ({ value: s.name, label: s.name, hint: String(s.n) }));
const SEL = 'h-10 rounded-lg border border-ink-200 bg-paper px-2 text-sm2 text-ink-900 focus:border-brand-700 focus:outline-none';

function Ayah({ surah, value, onChange, label }: {
  surah: string; value: string; onChange: (v: string) => void; label: string;
}) {
  const n = findSurah(surah)?.ayahs ?? 0;
  return (
    <select aria-label={label} value={value} disabled={!n} onChange={(e) => onChange(e.target.value)}
      className={cx(SEL, 'w-[4.75rem] min-w-[4.75rem] max-w-[4.75rem] shrink-0 disabled:opacity-50')}>
      <option value="">آية</option>
      {Array.from({ length: n }, (_, i) => <option key={i} value={String(i + 1)}>{i + 1}</option>)}
    </select>
  );
}

export function SpecialRange({ value, onChange, label }: {
  value: RangeDraft; onChange: (v: RangeDraft) => void; label: string;
}) {
  const put = (p: Partial<RangeDraft>) => onChange({ ...value, ...p });
  return (
    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
      <div className="flex items-center gap-1.5">
        <span className="w-6 shrink-0 text-micro text-ink-500">من</span>
        <div className="min-w-0 flex-1">
          <Combobox value={value.fromSurah} options={SURAH_OPTS} placeholder="السورة"
            searchPlaceholder="ابحث باسم السورة…"
            onChange={(v) => put({ fromSurah: v, fromAyah: '', ...(value.toSurah ? {} : { toSurah: v }) })} />
        </div>
        <Ayah surah={value.fromSurah} value={value.fromAyah} label={`${label} — من آية`}
          onChange={(v) => put({ fromAyah: v })} />
      </div>
      <div className="flex items-center gap-1.5">
        <span className="w-6 shrink-0 text-micro text-ink-500">إلى</span>
        <div className="min-w-0 flex-1">
          <Combobox value={value.toSurah} options={SURAH_OPTS} placeholder="السورة"
            searchPlaceholder="ابحث باسم السورة…"
            onChange={(v) => put({ toSurah: v, toAyah: '' })} />
        </div>
        <Ayah surah={value.toSurah} value={value.toAyah} label={`${label} — إلى آية`}
          onChange={(v) => put({ toAyah: v })} />
      </div>
    </div>
  );
}

/** «من البقرة ١ إلى البقرة ٥» — or «» when nothing was chosen. */
export function rangeText(r: Partial<RangeDraft> | null | undefined): string {
  if (!r?.fromSurah) return '';
  const a = `${r.fromSurah}${r.fromAyah ? ` ${r.fromAyah}` : ''}`;
  const b = r.toSurah ? `${r.toSurah}${r.toAyah ? ` ${r.toAyah}` : ''}` : '';
  return b && b !== a ? `من ${a} إلى ${b}` : a;
}
