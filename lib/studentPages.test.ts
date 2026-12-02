import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { pagesByStudent, sumPages, addPages, ajza, ZERO_PAGES, type Pages } from './studentPages';
import { pagesFor, DEFAULT_PAGES, type PagesRule } from './pages';
import { newPages, reviewPages, surahPages } from './mushaf';
import { PAGES_KEY } from './settings';

/* ── A fake transaction client. Never a real database: .env.local is production. ── */

type Line = { kind: string; recited: boolean };
type Entry = {
  studentId: string; day: string; level?: number | null; track?: string | null;
  talqeenSurah?: string | null; talqeenAyah?: number | null;
  talqeenReviewFrom?: string | null; talqeenReviewTo?: string | null;
  lines?: Line[];
};
type Student = { id: string; track: string | null; currentLevel: number | null };

function fakeTx(students: Student[], entries: Entry[], settingValue?: unknown) {
  const full = entries.map((e) => ({
    level: null, track: null, talqeenSurah: null, talqeenAyah: null,
    talqeenReviewFrom: null, talqeenReviewTo: null, lines: [], ...e,
  }));
  const dayCalls: any[] = [];
  const tx = {
    setting: {
      findUnique: vi.fn(async (args: any) =>
        settingValue !== undefined && args?.where?.key === PAGES_KEY ? { key: PAGES_KEY, value: settingValue } : null),
    },
    student: {
      findMany: vi.fn(async (args: any) => {
        const ids: string[] = args.where.id.in;
        return students.filter((s) => ids.includes(s.id));
      }),
    },
    dayEntry: {
      findMany: vi.fn(async (args: any) => {
        dayCalls.push(args);
        const w = args.where;
        let rows = full.filter((e) => w.studentId.in.includes(e.studentId));
        if (w.day?.gte) rows = rows.filter((e) => e.day >= w.day.gte);
        if (w.day?.lte) rows = rows.filter((e) => e.day <= w.day.lte);
        if (w.day?.lt) rows = rows.filter((e) => e.day < w.day.lt);
        if (w.talqeenSurah?.not === null) rows = rows.filter((e) => e.talqeenSurah != null);
        const dir = args.orderBy?.day === 'desc' ? -1 : 1;
        rows = [...rows].sort((a, b) => (a.day < b.day ? -dir : a.day > b.day ? dir : 0));
        if (args.distinct?.includes('studentId')) {
          const seen = new Set<string>();
          rows = rows.filter((r) => (seen.has(r.studentId) ? false : (seen.add(r.studentId), true)));
        }
        return rows;
      }),
    },
  };
  return { tx: tx as any, dayCalls };
}

const lines = (...spec: [string, boolean][]): Line[] => spec.map(([kind, recited]) => ({ kind, recited }));
const ALL3 = lines(['DARS', true], ['MURAJAA_SUGHRA', true], ['MURAJAA_KUBRA', true]);

const close = (a: Pages | undefined, b: Pages) => {
  expect(a).toBeDefined();
  expect(a!.dars).toBeCloseTo(b.dars, 6);
  expect(a!.sughra).toBeCloseTo(b.sughra, 6);
  expect(a!.kubra).toBeCloseTo(b.kubra, 6);
};

describe('pagesByStudent — GOLDEN / SILVER', () => {
  it('should return an empty map and not query when no ids are given', async () => {
    const { tx } = fakeTx([], []);
    const m = await pagesByStudent(tx, [], { from: '2026-11-01', to: '2026-11-30' });
    expect(m.size).toBe(0);
    expect(tx.setting.findUnique).not.toHaveBeenCalled();
    expect(tx.dayEntry.findMany).not.toHaveBeenCalled();
  });

  it('should multiply each recited golden line by pagesFor(track, level)', async () => {
    const { tx } = fakeTx(
      [{ id: 'g', track: 'GOLDEN', currentLevel: 30 }],
      [{ studentId: 'g', day: '2026-11-02', track: 'GOLDEN', level: 30, lines: ALL3 },
       { studentId: 'g', day: '2026-11-03', track: 'GOLDEN', level: 30, lines: ALL3 }],
    );
    const m = await pagesByStudent(tx, ['g'], { from: '2026-11-01', to: '2026-11-30' });
    const u = pagesFor('GOLDEN', 30);
    close(m.get('g'), { dars: 2 * u.dars, sughra: 2 * u.sughra, kubra: 2 * u.kubra });
    // golden level 30 = juz 1: lesson 1, sughra 3, kubra 10
    close(m.get('g'), { dars: 2, sughra: 6, kubra: 20 });
  });

  it('should count unrecited lines as zero', async () => {
    const { tx } = fakeTx(
      [{ id: 's', track: 'SILVER', currentLevel: 60 }],
      [{ studentId: 's', day: '2026-11-02', track: 'SILVER', level: 60,
         lines: lines(['DARS', true], ['MURAJAA_SUGHRA', false], ['MURAJAA_KUBRA', false]) }],
    );
    const m = await pagesByStudent(tx, ['s'], { from: '2026-11-01', to: '2026-11-30' });
    close(m.get('s'), { dars: 0.5, sughra: 0, kubra: 0 });
  });

  it('should give silver its own units (half page lesson, 2 lessons sughra, band kubra)', async () => {
    const { tx } = fakeTx(
      [{ id: 's', track: 'SILVER', currentLevel: 40 }],
      [{ studentId: 's', day: '2026-11-02', lines: ALL3 }],
    );
    const m = await pagesByStudent(tx, ['s'], { from: '2026-11-01', to: '2026-11-30' });
    // track/level fall back to the student's: silver level 40 → juz 11 → kubra 10
    close(m.get('s'), pagesFor('SILVER', 40));
    close(m.get('s'), { dars: 0.5, sughra: 1, kubra: 10 });
  });

  it("should prefer the entry's own level over the student's currentLevel", async () => {
    const { tx } = fakeTx(
      [{ id: 'g', track: 'GOLDEN', currentLevel: 5 }],          // juz 26 → kubra 20
      [{ studentId: 'g', day: '2026-11-02', track: 'GOLDEN', level: 25, lines: ALL3 }], // juz 6 → kubra 10
    );
    const m = await pagesByStudent(tx, ['g'], { from: '2026-11-01', to: '2026-11-30' });
    expect(m.get('g')!.kubra).toBe(10);
  });

  it("should prefer the entry's own track over the student's current track", async () => {
    const { tx } = fakeTx(
      [{ id: 'x', track: 'GOLDEN', currentLevel: 60 }],
      [{ studentId: 'x', day: '2026-11-02', track: 'SILVER', level: 60, lines: ALL3 }],
    );
    const m = await pagesByStudent(tx, ['x'], { from: '2026-11-01', to: '2026-11-30' });
    close(m.get('x'), pagesFor('SILVER', 60));
  });

  it('should count nothing for a plan student with no level anywhere', async () => {
    const { tx } = fakeTx(
      [{ id: 'g', track: 'GOLDEN', currentLevel: null }],
      [{ studentId: 'g', day: '2026-11-02', lines: ALL3 }],
    );
    const m = await pagesByStudent(tx, ['g'], { from: '2026-11-01', to: '2026-11-30' });
    close(m.get('g'), ZERO_PAGES);
  });

  it('should read the rule from the settings table', async () => {
    const rule: PagesRule = { ...DEFAULT_PAGES, GOLDEN: { ...DEFAULT_PAGES.GOLDEN, lesson: 2 } };
    const { tx } = fakeTx(
      [{ id: 'g', track: 'GOLDEN', currentLevel: 30 }],
      [{ studentId: 'g', day: '2026-11-02', lines: lines(['DARS', true]) }],
      rule,
    );
    const m = await pagesByStudent(tx, ['g'], { from: '2026-11-01', to: '2026-11-30' });
    expect(m.get('g')!.dars).toBe(2);
    expect(tx.setting.findUnique).toHaveBeenCalledWith({ where: { key: PAGES_KEY } });
  });

  it('should only count entries inside [from, to] inclusive', async () => {
    const { tx, dayCalls } = fakeTx(
      [{ id: 'g', track: 'GOLDEN', currentLevel: 30 }],
      ['2026-10-31', '2026-11-01', '2026-11-15', '2026-11-30', '2026-12-01'].map((day) =>
        ({ studentId: 'g', day, lines: lines(['DARS', true]) })),
    );
    const m = await pagesByStudent(tx, ['g'], { from: '2026-11-01', to: '2026-11-30' });
    expect(m.get('g')!.dars).toBe(3);
    expect(dayCalls[0].where.day).toEqual({ gte: '2026-11-01', lte: '2026-11-30' });
  });

  it('should leave the day filter off entirely when both ends are open', async () => {
    const { tx, dayCalls } = fakeTx(
      [{ id: 'g', track: 'GOLDEN', currentLevel: 30 }],
      [{ studentId: 'g', day: '2020-01-01', lines: lines(['DARS', true]) }],
    );
    const m = await pagesByStudent(tx, ['g']);
    expect(m.get('g')!.dars).toBe(1);
    expect(dayCalls[0].where.day).toBeUndefined();
    expect(dayCalls).toHaveLength(1);          // no prior lookup without `from`
  });

  it('should leave students with nothing recorded out of the map', async () => {
    const { tx } = fakeTx(
      [{ id: 'a', track: 'GOLDEN', currentLevel: 30 }, { id: 'b', track: 'GOLDEN', currentLevel: 30 }],
      [{ studentId: 'a', day: '2026-11-02', lines: lines(['DARS', true]) }],
    );
    const m = await pagesByStudent(tx, ['a', 'b'], { from: '2026-11-01', to: '2026-11-30' });
    expect(m.has('a')).toBe(true);
    expect(m.has('b')).toBe(false);
  });
});

describe('pagesByStudent — TALQEEN', () => {
  it('should measure dars between successive positions, seeded from the last entry before `from`', async () => {
    const { tx, dayCalls } = fakeTx(
      [{ id: 't', track: 'TALQEEN', currentLevel: null }],
      [
        { studentId: 't', day: '2026-10-20', track: 'TALQEEN', talqeenSurah: 'النبأ', talqeenAyah: 5 },
        { studentId: 't', day: '2026-10-28', track: 'TALQEEN', talqeenSurah: 'النبأ', talqeenAyah: 10 },
        { studentId: 't', day: '2026-11-02', track: 'TALQEEN', talqeenSurah: 'النبأ', talqeenAyah: 20 },
        { studentId: 't', day: '2026-11-03', track: 'TALQEEN', talqeenSurah: 'النبأ', talqeenAyah: 40 },
      ],
    );
    const m = await pagesByStudent(tx, ['t'], { from: '2026-11-01', to: '2026-11-30' });
    const expected =
      newPages({ surah: 'النبأ', ayah: 10 }, { surah: 'النبأ', ayah: 20 }) +
      newPages({ surah: 'النبأ', ayah: 20 }, { surah: 'النبأ', ayah: 40 });
    close(m.get('t'), { dars: expected, sughra: 0, kubra: 0 });
    // i.e. ayah 10 → 40 of 40: three quarters of the surah
    expect(m.get('t')!.dars).toBeCloseTo(surahPages('النبأ') * 0.75, 6);

    // the second query looks strictly before `from`, newest first, one per student
    expect(dayCalls).toHaveLength(2);
    expect(dayCalls[1].where.day).toEqual({ lt: '2026-11-01' });
    expect(dayCalls[1].where.studentId.in).toEqual(['t']);
    expect(dayCalls[1].orderBy).toEqual({ day: 'desc' });
    expect(dayCalls[1].distinct).toEqual(['studentId']);
  });

  it('should count the first in-period position from the surah start when there is no prior entry', async () => {
    const { tx } = fakeTx(
      [{ id: 't', track: 'TALQEEN', currentLevel: null }],
      [{ studentId: 't', day: '2026-11-02', talqeenSurah: 'الملك' }],
    );
    const m = await pagesByStudent(tx, ['t'], { from: '2026-11-01', to: '2026-11-30' });
    expect(m.get('t')!.dars).toBeCloseTo(surahPages('الملك'), 6);
  });

  it('should send talqeen review to kubra via reviewPages', async () => {
    const { tx } = fakeTx(
      [{ id: 't', track: 'TALQEEN', currentLevel: null }],
      [{ studentId: 't', day: '2026-11-02', talqeenReviewFrom: 'النبأ', talqeenReviewTo: 'الناس' }],
    );
    const m = await pagesByStudent(tx, ['t'], { from: '2026-11-01', to: '2026-11-30' });
    close(m.get('t'), { dars: 0, sughra: 0, kubra: reviewPages('النبأ', 'الناس') });
  });

  it('should ignore lines on a talqeen entry', async () => {
    const { tx } = fakeTx(
      [{ id: 't', track: 'TALQEEN', currentLevel: 30 }],
      [{ studentId: 't', day: '2026-11-02', track: 'TALQEEN', lines: ALL3 }],
    );
    const m = await pagesByStudent(tx, ['t'], { from: '2026-11-01', to: '2026-11-30' });
    close(m.get('t'), ZERO_PAGES);
  });

  it('should not move the position on a talqeen day with no surah recorded', async () => {
    const { tx } = fakeTx(
      [{ id: 't', track: 'TALQEEN', currentLevel: null }],
      [
        { studentId: 't', day: '2026-11-02', talqeenSurah: 'النبأ', talqeenAyah: 20 },
        { studentId: 't', day: '2026-11-03' },
        { studentId: 't', day: '2026-11-04', talqeenSurah: 'النبأ', talqeenAyah: 30 },
      ],
    );
    const m = await pagesByStudent(tx, ['t'], { from: '2026-11-01', to: '2026-11-30' });
    const expected = newPages(null, { surah: 'النبأ', ayah: 30 });
    expect(m.get('t')!.dars).toBeCloseTo(expected, 6);
  });

  it('should look up a prior position for a student on SILVER now with TALQEEN entries in the period', async () => {
    const { tx, dayCalls } = fakeTx(
      [{ id: 'm', track: 'SILVER', currentLevel: 60 }],
      [
        { studentId: 'm', day: '2026-10-25', track: 'TALQEEN', talqeenSurah: 'النبأ', talqeenAyah: 30 },
        { studentId: 'm', day: '2026-11-02', track: 'TALQEEN', talqeenSurah: 'النبأ', talqeenAyah: 40 },
        { studentId: 'm', day: '2026-11-10', track: 'SILVER', level: 60, lines: lines(['DARS', true]) },
      ],
    );
    const m = await pagesByStudent(tx, ['m'], { from: '2026-11-01', to: '2026-11-30' });
    expect(dayCalls).toHaveLength(2);
    expect(dayCalls[1].where.studentId.in).toEqual(['m']);
    const talqeen = newPages({ surah: 'النبأ', ayah: 30 }, { surah: 'النبأ', ayah: 40 });
    expect(m.get('m')!.dars).toBeCloseTo(talqeen + 0.5, 6);
    // and not the whole first 40 ayahs, which is what it would be without the seed
    expect(m.get('m')!.dars).toBeLessThan(newPages(null, { surah: 'النبأ', ayah: 40 }));
  });

  it('should skip the prior lookup when nobody is on talqeen', async () => {
    const { tx, dayCalls } = fakeTx(
      [{ id: 'g', track: 'GOLDEN', currentLevel: 30 }],
      [{ studentId: 'g', day: '2026-11-02', track: 'GOLDEN', lines: ALL3 }],
    );
    await pagesByStudent(tx, ['g'], { from: '2026-11-01', to: '2026-11-30' });
    expect(dayCalls).toHaveLength(1);
  });

  it('should keep students apart when several are seeded together', async () => {
    const { tx } = fakeTx(
      [{ id: 'a', track: 'TALQEEN', currentLevel: null }, { id: 'b', track: 'TALQEEN', currentLevel: null }],
      [
        { studentId: 'a', day: '2026-10-01', talqeenSurah: 'النبأ', talqeenAyah: 10 },
        { studentId: 'b', day: '2026-10-30', talqeenSurah: 'النبأ', talqeenAyah: 35 },
        { studentId: 'a', day: '2026-11-02', talqeenSurah: 'النبأ', talqeenAyah: 40 },
        { studentId: 'b', day: '2026-11-02', talqeenSurah: 'النبأ', talqeenAyah: 40 },
      ],
    );
    const m = await pagesByStudent(tx, ['a', 'b'], { from: '2026-11-01', to: '2026-11-30' });
    expect(m.get('a')!.dars).toBeCloseTo(surahPages('النبأ') * 0.75, 6);
    expect(m.get('b')!.dars).toBeCloseTo(surahPages('النبأ') * 0.125, 6);
  });
});

describe('sumPages / addPages / ajza', () => {
  it('should add component-wise without mutating', () => {
    const a = { dars: 1, sughra: 2, kubra: 3 };
    const b = { dars: 0.5, sughra: 1, kubra: 10 };
    expect(addPages(a, b)).toEqual({ dars: 1.5, sughra: 3, kubra: 13 });
    expect(a).toEqual({ dars: 1, sughra: 2, kubra: 3 });
    expect(addPages(ZERO_PAGES, ZERO_PAGES)).toEqual(ZERO_PAGES);
  });

  it('should sum only the listed ids and skip missing ones', () => {
    const m = new Map<string, Pages>([
      ['a', { dars: 1, sughra: 1, kubra: 1 }],
      ['b', { dars: 2, sughra: 2, kubra: 2 }],
      ['c', { dars: 100, sughra: 100, kubra: 100 }],
    ]);
    expect(sumPages(m, ['a', 'b', 'nobody'])).toEqual({ dars: 3, sughra: 3, kubra: 3 });
    expect(sumPages(m, [])).toEqual(ZERO_PAGES);
    expect(sumPages(m, new Set(['c']))).toEqual({ dars: 100, sughra: 100, kubra: 100 });
  });

  it('should read 20 pages as one juz, to one decimal', () => {
    expect(ajza(0)).toBe(0);
    expect(ajza(20)).toBe(1);
    expect(ajza(604)).toBe(30.2);
    expect(ajza(10)).toBe(0.5);
    expect(ajza(1)).toBe(0.1);
    expect(ajza(0.9)).toBe(0);          // 0.045 → 0.0
    expect(ajza(33)).toBe(1.7);         // 1.65 → 1.7
  });
});
