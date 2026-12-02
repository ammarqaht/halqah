'use client';
/* إحصاءات الجمعية — SPEC.md §6.11 (إد-٥-هـ), layout approved 1 Sep 2026.
   What the association asks the mosque for: headcounts, tracks, stages,
   nationalities, and the exam tally. Carries the association's reserved blue
   (DESIGN.md §1.3) because this sheet leaves the mosque.

   Two versions, per the client's decision: cumulative by default, and a
   **period version** via `?from=YYYY-MM-DD&to=YYYY-MM-DD`. The period bounds
   the exam tally (exams carry dates); the roster figures are the roster as it
   stands today — the store keeps no historical roster to slice.

   Talqeen students are counted everywhere here — §4.11 includes them in all
   association statistics. */
import { AutoPaged } from '@/components/print/Paged';
import { Suspense, useMemo } from 'react';
import { useParts } from '@/lib/reportParts';
import { useSearchParams } from 'next/navigation';
import { Printer } from 'lucide-react';
import { PrintHead, PrintFoot, PrintSec, PCELL } from '@/components/PrintHead';
import { Num, toArabicDigits } from '@/components/Num';
import { Btn } from '@/components/ui';
import { useDB } from '@/lib/store';
import { derive } from '@/lib/derive';
import { halaqaLabel } from '@/lib/normalise';
import { nationalityBand, STAGES, TRACK_AR } from '@/lib/types';
import { usePages, type PageCounts } from '@/components/usePages';
import { PeriodLine } from '@/components/PeriodLine';

/** A page or juz count, one decimal at most. */
const pg = (v: number | undefined | null) =>
  v == null ? '—' : <Num>{toArabicDigits(Number.isInteger(v) ? v : v.toFixed(1))}</Num>;
const PAGES_PER_JUZ = 20;
const j = (pages: number) => Math.round((pages / PAGES_PER_JUZ) * 10) / 10;

function CountsTable({ data, totalLabel = 'المجموع' }:
  { data: Record<string, number>; totalLabel?: string }) {
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((n, [, v]) => n + v, 0);
  return (
    <table className="keep w-full border-collapse text-[11px]">
      <thead>
        <tr className="bg-page/60 text-[10px] text-ink-700">
          {entries.map(([k]) => <th key={k} className={PCELL}>{k}</th>)}
          <th className={PCELL}>{totalLabel}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          {entries.map(([k, v]) => (
            <td key={k} className={PCELL}><Num>{toArabicDigits(v)}</Num></td>))}
          <td className={`${PCELL} font-bold`}><Num>{toArabicDigits(total)}</Num></td>
        </tr>
      </tbody>
    </table>
  );
}

function AssociationSheet() {
  const db = useDB();
  const sp = useSearchParams();
  const from = sp.get('from');
  const to = sp.get('to');
  const period = !!(from || to);

  /* Which sections to print. The association asks for different cuts at
     different times, and a sheet carrying five tables when one was wanted is
     four tables of noise. Absent, everything prints — the report has always
     meant «all of it», and a bare link must keep meaning that. */
  const show = useParts('association');

  const d = useMemo(() => derive(db), [db]);
  const pages = usePages({ from, to });

  /* «خانة حصيلة الاختبارات فقط اختبار الجمعية خلال الفترة المختارة وحذف
     الاختبارات الاخرى» (client, Dec 2026). */
  const assoc = useMemo(() => {
    const active = new Set(db.students.filter((s) => s.status === 'ACTIVE').map((s) => s.id));
    let total = 0, passed = 0;
    for (const e of db.exams) {
      if (e.type !== 'ASSOCIATION' || !active.has(e.studentId)) continue;
      if (from && e.takenOn < from) continue;
      if (to && e.takenOn > to) continue;
      total++;
      if (e.passed === true) passed++;
    }
    return { total, passed };
  }, [db.exams, db.students, from, to]);

  /* Per halaqa: nationality, stage, and what was memorised and reviewed. */
  const perHalaqa = useMemo(() => {
    const active = db.students.filter((s) => s.status === 'ACTIVE');
    return d.byHalaqa.map((h) => {
      const list = active.filter((s) => s.halaqaId === h.id);
      const stage = (k: string) => list.filter((s) => s.stage === k).length;
      const saudi = list.filter((s) => nationalityBand(s.nationality) === 'سعودي').length;
      const p = list.reduce<PageCounts>((t, s) => {
        const x = pages?.students[s.id];
        return x ? { ...t, dars: t.dars + x.dars, sughra: t.sughra + x.sughra, kubra: t.kubra + x.kubra } : t;
      }, { dars: 0, sughra: 0, kubra: 0, darsAjza: 0, kubraAjza: 0 });
      return { h, n: list.length, saudi, other: list.length - saudi,
        stages: STAGES.map(stage), hifz: p.dars, review: p.sughra + p.kubra };
    });
  }, [db.students, d.byHalaqa, pages]);

  /* «تلقين و تحفيظ (يندرج تحتها الفضي والذهبي) والمجموع». */
  const tr = (t: 'TALQEEN' | 'SILVER' | 'GOLDEN' | 'SPECIAL') => d.tracks[TRACK_AR[t]] ?? 0;

  const teachers = new Set(db.halaqat.map((h) => h.teacher)).size;

  const stat = (label: string, value: number) => (
    <div className="rounded-md border border-ink-200 px-3 py-2 text-center">
      <span className="block font-display text-h2 leading-tight text-assoc-900">
        <Num>{toArabicDigits(value)}</Num>
      </span>
      <span className="text-micro text-ink-600">{label}</span>
    </div>
  );

  return (
    <>
      <div className="no-print mx-auto mb-4 flex w-[794px] max-w-full items-center justify-between gap-4 px-2">
        <p className="text-panel text-ink-600">
          {period
            ? 'الاختبارات والأوجه محصورة بالفترة، وأعداد الطلاب بحالتها اليوم.'
            : 'اختر فترة من شاشة التقارير لتحصر الاختبارات والأوجه بها.'}
        </p>
        <Btn variant="primary" icon={Printer} onClick={() => window.print()}>طباعة</Btn>
      </div>

      <AutoPaged title="إحصاءات الجمعية" toolbar={false}>
        <PrintHead assoc title="إحصاءات الحلقات"
          sub={from && to ? <PeriodLine from={from} to={to} /> : undefined} />

        {d.isEmpty ? (
          <p className="py-12 text-center text-lg2 text-ink-500">القاعدة فارغة — لا شيء يُحصى بعد.</p>
        ) : (
          <>
            <div className="keep grid grid-cols-3 gap-2">
              {/* «مقيّد» و«نشط» صارا رقمًا واحدًا: الإحصاء للجمعية يصف من في
                  الحلقات، والمنقطع خارجه — فعمود يقول العدد نفسه مرتين أهدر
                  خانة من أربع. */}
              {stat('طالبًا', d.students)}
              {stat('حلقات', d.halaqat)}
              {stat('معلمون', teachers)}
            </div>

            {show('tracks') && <>
              <PrintSec assoc>المسارات</PrintSec>
              <table className="keep w-full border-collapse text-[11px]">
                <thead>
                  <tr className="bg-page/60 text-[10px] text-ink-700">
                    <th className={PCELL} rowSpan={2}>تلقين</th>
                    <th className={PCELL} colSpan={4}>تحفيظ</th>
                    <th className={PCELL} rowSpan={2}>المجموع</th>
                  </tr>
                  <tr className="bg-page/60 text-[10px] text-ink-700">
                    <th className={PCELL}>فضي</th>
                    <th className={PCELL}>ذهبي</th>
                    <th className={PCELL}>خاص</th>
                    <th className={PCELL}>مجموع التحفيظ</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className={PCELL}><Num>{toArabicDigits(tr('TALQEEN'))}</Num></td>
                    <td className={PCELL}><Num>{toArabicDigits(tr('SILVER'))}</Num></td>
                    <td className={PCELL}><Num>{toArabicDigits(tr('GOLDEN'))}</Num></td>
                    <td className={PCELL}><Num>{toArabicDigits(tr('SPECIAL'))}</Num></td>
                    <td className={`${PCELL} font-medium`}><Num>{toArabicDigits(tr('SILVER') + tr('GOLDEN') + tr('SPECIAL'))}</Num></td>
                    <td className={`${PCELL} font-bold`}><Num>{toArabicDigits(tr('TALQEEN') + tr('SILVER') + tr('GOLDEN') + tr('SPECIAL'))}</Num></td>
                  </tr>
                </tbody>
              </table>
            </>}

            {show('stages') && <>
              <PrintSec assoc>المراحل الدراسية</PrintSec>
              <CountsTable data={d.stages} />
            </>}

            {show('nationalities') && <>
              <PrintSec assoc>الجنسيات</PrintSec>
              <CountsTable data={d.nationalities} />
            </>}

            {show('exams') && <>
            <PrintSec assoc>اختبار الجمعية{period ? ' — خلال الفترة' : ''}</PrintSec>
            <table className="keep w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-page/60 text-[10px] text-ink-700">
                  {['أُجري', 'اجتازوا', 'لم يجتازوا'].map((h) => <th key={h} className={PCELL}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={PCELL}><Num>{toArabicDigits(assoc.total)}</Num></td>
                  <td className={PCELL}><Num>{toArabicDigits(assoc.passed)}</Num></td>
                  <td className={PCELL}><Num>{toArabicDigits(assoc.total - assoc.passed)}</Num></td>
                </tr>
              </tbody>
            </table>
            </>}

            {/* «اضافة عدد اوجه الحفظ (الدرس) والمراجعة الكبرى و اجزاء الحفظ
                (الدرس) والمراجعة الكبرى» — from the teachers' register. */}
            {show('pages') && <>
            <PrintSec assoc>الحفظ والمراجعة{period ? ' — خلال الفترة' : ''}</PrintSec>
            <table className="keep w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-page/60 text-[10px] text-ink-700">
                  {['أوجه الحفظ (الدرس)', 'أوجه المراجعة الكبرى', 'أجزاء الحفظ', 'أجزاء المراجعة الكبرى']
                    .map((h) => <th key={h} className={PCELL}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={PCELL}>{pg(pages?.total.dars)}</td>
                  <td className={PCELL}>{pg(pages?.total.kubra)}</td>
                  <td className={PCELL}>{pg(pages?.total.darsAjza)}</td>
                  <td className={PCELL}>{pg(pages?.total.kubraAjza)}</td>
                </tr>
              </tbody>
            </table>
            </>}

            {show('halaqat') && <>
            <PrintSec assoc>الحلقات</PrintSec>
            <table className="w-full table-fixed border-collapse text-[9.5px]">
              <colgroup><col className="w-[24%]" /></colgroup>
              <thead>
                <tr className="bg-page/60 text-[9px] text-ink-700">
                  {['الحلقة', 'الطلاب', 'سعودي', 'غير سعودي', ...STAGES,
                    'أوجه الحفظ', 'أوجه المراجعة', 'أجزاء الحفظ', 'أجزاء المراجعة'].map((h) => (
                    <th key={h} className={`${PCELL} px-1`}>{h}</th>))}
                </tr>
              </thead>
              <tbody>
                {perHalaqa.map((x) => (
                  <tr key={x.h.id} className="keep">
                    {/* The name as it is registered, which is what the association's
                        own paperwork carries. */}
                    <td className={`${PCELL} px-1 text-start`}>{halaqaLabel(x.h.name || x.h.teacher)}</td>
                    <td className={PCELL}><Num>{toArabicDigits(x.n)}</Num></td>
                    <td className={PCELL}><Num>{toArabicDigits(x.saudi)}</Num></td>
                    <td className={PCELL}><Num>{toArabicDigits(x.other)}</Num></td>
                    {x.stages.map((v, i) => <td key={i} className={PCELL}><Num>{toArabicDigits(v)}</Num></td>)}
                    <td className={PCELL}>{pages ? pg(Math.round(x.hifz * 10) / 10) : '—'}</td>
                    <td className={PCELL}>{pages ? pg(Math.round(x.review * 10) / 10) : '—'}</td>
                    <td className={PCELL}>{pages ? pg(j(x.hifz)) : '—'}</td>
                    <td className={PCELL}>{pages ? pg(j(x.review)) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </>}
          </>
        )}

        <PrintFoot />
      </AutoPaged>
    </>
  );
}

export default function Page() {
  return <Suspense><AssociationSheet /></Suspense>;
}
