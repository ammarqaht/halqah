/* مواضع المصحف بالأوجه — مصحف المدينة، ٦٠٤ أوجه.

   «حساب عدد اوجه الحفظ والمراجعة في مسار التلقين في جميع التقارير» (client,
   Dec 2026). A talqeen boy has no level and no plan, so the track rule in
   lib/pages.ts gives him zero. What his teacher DOES record is a position —
   the surah and ayah he reached — and the surahs he went back over. Turning
   those into pages needs one thing: where each surah sits in the mushaf.

   SURAH_START is the page each surah begins on. Within a surah, and across
   surahs that share a page, the page is shared out by ayah count. That is an
   approximation inside a page — exact to the page for anything long, and close
   for the short surahs talqeen is mostly made of — and it is the same
   approximation everywhere, so two reports can never disagree about it. */
import { SURAHS, findSurah } from './surahs';

/** The page each surah starts on, by surah number (index 0 = al-Fatiha). */
const SURAH_START = [
  1, 2, 50, 77, 106, 128, 151, 177, 187, 208, 221, 235, 249, 255, 262, 267, 282, 293, 305, 312,
  322, 332, 342, 350, 359, 367, 377, 385, 396, 404, 411, 415, 418, 428, 434, 440, 446, 453, 458, 467,
  477, 483, 489, 496, 499, 502, 507, 511, 515, 518, 520, 523, 526, 528, 531, 534, 537, 542, 545, 549,
  551, 553, 554, 556, 558, 560, 562, 564, 566, 568, 570, 572, 574, 575, 577, 578, 580, 582, 583, 585,
  586, 587, 587, 589, 590, 591, 591, 592, 593, 594, 595, 595, 596, 596, 597, 597, 598, 598, 599, 599,
  600, 600, 601, 601, 601, 602, 602, 602, 603, 603, 603, 604, 604, 604,
];
const LAST_PAGE = 604;

/* Each surah's start and length in a continuous page coordinate (0 = the
   start of page 1, 604 = the end of the mushaf). Surahs that begin on the
   same page form a group; the group's pages are shared by ayah count. */
const { START, LEN } = (() => {
  const start = new Array<number>(114).fill(0);
  const len = new Array<number>(114).fill(0);
  let i = 0;
  while (i < 114) {
    let j = i;
    while (j + 1 < 114 && SURAH_START[j + 1] === SURAH_START[i]) j++;
    const groupStart = SURAH_START[i] - 1;
    const groupEnd = j + 1 < 114 ? SURAH_START[j + 1] - 1 : LAST_PAGE;
    /* A group that ends on the page the next one starts still owns part of
       that page; give it at least the page it starts on. */
    const span = Math.max(groupEnd - groupStart, 1);
    const ayahs = SURAHS.slice(i, j + 1).reduce((n, s) => n + s.ayahs, 0);
    let at = groupStart;
    for (let k = i; k <= j; k++) {
      start[k] = at;
      len[k] = (span * SURAHS[k].ayahs) / ayahs;
      at += len[k];
    }
    i = j + 1;
  }
  return { START: start, LEN: len };
})();

/** Where `ayah` of a surah ends, in pages from the start of the mushaf.
    No ayah ⇒ the whole surah. Unknown surah ⇒ null. */
export function pagePos(surah: unknown, ayah?: number | null): number | null {
  const s = findSurah(surah);
  if (!s) return null;
  const k = s.n - 1;
  const a = ayah == null || !Number.isFinite(ayah) ? s.ayahs : Math.min(Math.max(ayah, 0), s.ayahs);
  return START[k] + (LEN[k] * a) / s.ayahs;
}

/** A surah's own length in pages. */
export function surahPages(surah: unknown): number {
  const s = findSurah(surah);
  return s ? LEN[s.n - 1] : 0;
}

/** Start of a surah, in the same coordinate. */
function surahStart(surah: unknown): number | null {
  const s = findSurah(surah);
  return s ? START[s.n - 1] : null;
}

export type Position = { surah: string | null | undefined; ayah?: number | null };

/**
 * Pages newly memorised between two recorded positions.
 *
 * Talqeen moves surah by surah — usually from the end of the mushaf backwards,
 * each surah from its first ayah. So within one surah it is the distance
 * between the two positions; on reaching a new surah it is what was left of the
 * old one plus what has been done of the new.
 * With no previous position, the whole of what is recorded in the current
 * surah counts — the first day he is registered.
 */
export function newPages(prev: Position | null, cur: Position): number {
  const c = pagePos(cur.surah, cur.ayah);
  const cs = surahStart(cur.surah);
  if (c == null || cs == null) return 0;
  if (!prev?.surah) return Math.max(0, c - cs);
  const p = pagePos(prev.surah, prev.ayah);
  const ps = surahStart(prev.surah);
  if (p == null || ps == null) return Math.max(0, c - cs);
  if (findSurah(prev.surah)?.n === findSurah(cur.surah)?.n) return Math.max(0, c - p);
  const prevLeft = Math.max(0, ps + surahPages(prev.surah) - p);
  return prevLeft + Math.max(0, c - cs);
}

/** Pages in a review from one surah to another, both whole, in either order. */
export function reviewPages(from: unknown, to?: unknown): number {
  const a = findSurah(from);
  if (!a) return 0;
  const b = findSurah(to) ?? a;
  const lo = Math.min(a.n, b.n) - 1;
  const hi = Math.max(a.n, b.n) - 1;
  return START[hi] + LEN[hi] - START[lo];
}

/** Pages in a passage from (surah, ayah) to (surah, ayah), in either order. */
export function rangePages(fromSurah: unknown, fromAyah: number | null, toSurah: unknown, toAyah: number | null): number {
  const fs = findSurah(fromSurah);
  if (!fs) return 0;
  const ts = findSurah(toSurah) ?? fs;
  const a = pagePos(fs.name, fromAyah == null ? 0 : Math.max(0, fromAyah - 1));
  const b = pagePos(ts.name, toAyah);
  if (a == null || b == null) return 0;
  /* Backwards (juz' amma read from an-Nas upward) is the same passage. */
  return b >= a ? b - a : (pagePos(fs.name, fromAyah) ?? a) - (pagePos(ts.name, toAyah == null ? 0 : Math.max(0, toAyah - 1)) ?? b);
}

/** Twenty pages to a juz — how «أجزاء الحفظ والمراجعة» are read off pages. */
export const PAGES_PER_JUZ = 20;
