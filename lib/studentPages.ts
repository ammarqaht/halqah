/* أوجه الحفظ والمراجعة لكل طالب في فترة — مصدر واحد لكل التقارير.

   «اضافة عدد اوجه الحفظ (الدرس) والمراجعة الكبرى والمراجعة الصغرى و عدد اجزاء
   الحفظ والمراجعة الكبرى» — asked of the halaqa report, the student report and
   the association figures alike (client, Dec 2026). Three reports computing it
   three ways is how they come to disagree, so it is computed here, once.

   Counted from what the teacher RECORDED as recited, never from the plan:
   · the two plan tracks: each recited line is worth what lib/pages.ts says
     that track and level is worth (the client's «مسارات الحفظ» sheet);
   · التلقين: the position he reached against the one before it, and the
     surahs he went back over, measured in the mushaf (lib/mushaf.ts) —
     «حساب عدد اوجه الحفظ والمراجعة في مسار التلقين في جميع التقارير».
     Talqeen review counts as المراجعة الكبرى: it goes back over whole surahs
     already memorised, and the association's figures carry the major review. */
import 'server-only';
import type { Prisma, PrismaClient } from '@prisma/client';
import { PAGES_KEY } from './settings';
import { pagesFor, readPages } from './pages';
import { newPages, reviewPages, rangePages, PAGES_PER_JUZ } from './mushaf';
import type { Track } from './types';

type Tx = Prisma.TransactionClient | PrismaClient;

export type Pages = { dars: number; sughra: number; kubra: number };
export const ZERO_PAGES: Pages = { dars: 0, sughra: 0, kubra: 0 };

export const addPages = (a: Pages, b: Pages): Pages =>
  ({ dars: a.dars + b.dars, sughra: a.sughra + b.sughra, kubra: a.kubra + b.kubra });

/** Ajza off pages — one decimal is as precise as a juz count is worth. */
export const ajza = (pages: number) => Math.round((pages / PAGES_PER_JUZ) * 10) / 10;

/**
 * Pages per student between `from` and `to` (inclusive; either may be empty
 * for an open end). Students with nothing recorded are absent from the map.
 */
export async function pagesByStudent(
  tx: Tx,
  studentIds: string[],
  { from, to }: { from?: string | null; to?: string | null } = {},
): Promise<Map<string, Pages>> {
  const out = new Map<string, Pages>();
  if (!studentIds.length) return out;

  const rule = readPages((await tx.setting.findUnique({ where: { key: PAGES_KEY } }))?.value);
  const range = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };

  const [students, entries] = await Promise.all([
    tx.student.findMany({ where: { id: { in: studentIds } },
      select: { id: true, track: true, currentLevel: true } }),
    tx.dayEntry.findMany({
      where: { studentId: { in: studentIds }, ...(from || to ? { day: range } : {}) },
      orderBy: { day: 'asc' },
      select: {
        studentId: true, day: true, level: true, track: true,
        talqeenSurah: true, talqeenAyah: true, talqeenReviewFrom: true, talqeenReviewTo: true,
        lines: { select: { kind: true, recited: true, fromSurah: true, fromAyah: true, toSurah: true, toAyah: true } },
      },
    }),
  ]);
  const info = new Map(students.map((s) => [s.id, s]));

  /* Where each talqeen boy stood before the period opened — his first day in
     it is measured from there, not from the start of the surah. */
  const before = new Map<string, { surah: string | null; ayah: number | null }>();
  if (from) {
    /* Anyone with a talqeen day in the period — not only those on talqeen
       today: a boy who moved track mid-period still has those days. */
    const talqeen = [...new Set([
      ...students.filter((s) => s.track === 'TALQEEN').map((s) => s.id),
      ...entries.filter((e) => e.track === 'TALQEEN').map((e) => e.studentId),
    ])];
    if (talqeen.length) {
      const prior = await tx.dayEntry.findMany({
        where: { studentId: { in: talqeen }, day: { lt: from }, talqeenSurah: { not: null } },
        orderBy: { day: 'desc' },
        distinct: ['studentId'],
        select: { studentId: true, talqeenSurah: true, talqeenAyah: true },
      });
      prior.forEach((p) => before.set(p.studentId, { surah: p.talqeenSurah, ayah: p.talqeenAyah }));
    }
  }

  const last = new Map(before);
  for (const e of entries) {
    const st = info.get(e.studentId);
    const track = ((e.track as Track | null) ?? (st?.track as Track | null) ?? null);
    let p: Pages = ZERO_PAGES;

    if (track === 'TALQEEN') {
      let dars = 0;
      if (e.talqeenSurah) {
        const prev = last.get(e.studentId) ?? null;
        dars = newPages(prev, { surah: e.talqeenSurah, ayah: e.talqeenAyah });
        last.set(e.studentId, { surah: e.talqeenSurah, ayah: e.talqeenAyah });
      }
      const kubra = e.talqeenReviewFrom ? reviewPages(e.talqeenReviewFrom, e.talqeenReviewTo) : 0;
      p = { dars, sughra: 0, kubra };
    } else if (track === 'SPECIAL') {
      /* المسار الخاص — the passage the teacher chose, measured in the mushaf. */
      const d = { ...ZERO_PAGES };
      for (const l of e.lines) {
        if (!l.recited || !l.fromSurah) continue;
        const n = rangePages(l.fromSurah, l.fromAyah, l.toSurah, l.toAyah);
        if (l.kind === 'DARS') d.dars += n;
        else if (l.kind === 'MURAJAA_SUGHRA') d.sughra += n;
        else if (l.kind === 'MURAJAA_KUBRA') d.kubra += n;
      }
      p = d;
    } else {
      const unit = pagesFor(track, e.level ?? st?.currentLevel ?? null, rule);
      const d = { ...ZERO_PAGES };
      for (const l of e.lines) {
        if (!l.recited) continue;
        if (l.kind === 'DARS') d.dars += unit.dars;
        else if (l.kind === 'MURAJAA_SUGHRA') d.sughra += unit.sughra;
        else if (l.kind === 'MURAJAA_KUBRA') d.kubra += unit.kubra;
      }
      p = d;
    }
    out.set(e.studentId, addPages(out.get(e.studentId) ?? ZERO_PAGES, p));
  }
  return out;
}

/** Sum over a list of students. */
export function sumPages(m: Map<string, Pages>, ids: Iterable<string>): Pages {
  let t = ZERO_PAGES;
  for (const id of ids) { const p = m.get(id); if (p) t = addPages(t, p); }
  return t;
}
