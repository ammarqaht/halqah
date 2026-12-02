import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { daysBetween, DaysAr, PeriodLine } from './PeriodLine';

/* Rendered with react-dom/server (already a dependency) — no testing-library. */
const text = (html: string) => html.replace(/<[^>]+>/g, '');
const days = (n: number) => text(renderToStaticMarkup(<DaysAr n={n} />));

describe('daysBetween', () => {
  it('should count the same day as one', () => {
    expect(daysBetween('2026-11-08', '2026-11-08')).toBe(1);
  });
  it('should be inclusive of both ends', () => {
    expect(daysBetween('2026-11-01', '2026-11-07')).toBe(7);
    expect(daysBetween('2026-11-01', '2026-11-30')).toBe(30);
  });
  it('should cross a month boundary', () => {
    expect(daysBetween('2026-10-30', '2026-11-02')).toBe(4);
    expect(daysBetween('2026-02-27', '2026-03-01')).toBe(3);   // 2026 not leap
    expect(daysBetween('2028-02-27', '2028-03-01')).toBe(4);   // 2028 leap
  });
  it('should cross a year boundary', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(2);
  });
  it('should not be thrown off by DST (computed in UTC)', () => {
    expect(daysBetween('2026-03-01', '2026-03-31')).toBe(31);
    expect(daysBetween('2026-10-20', '2026-11-10')).toBe(22);
  });
  it('should give 0, never negative, when from is after to', () => {
    expect(daysBetween('2026-11-10', '2026-11-01')).toBe(0);
  });
});

describe('DaysAr wording', () => {
  it('1 → «يوم واحد»', () => { expect(days(1)).toBe('يوم واحد'); });
  it('2 → «يومان»', () => { expect(days(2)).toBe('يومان'); });
  it('3–10 → «أيام» with Arabic-Indic digits', () => {
    expect(days(3)).toBe('٣ أيام');
    expect(days(7)).toBe('٧ أيام');
    expect(days(10)).toBe('١٠ أيام');
  });
  it('11+ → «يومًا»', () => {
    expect(days(11)).toBe('١١ يومًا');
    expect(days(30)).toBe('٣٠ يومًا');
    expect(days(31)).toBe('٣١ يومًا');
  });
  it('should isolate the figure in a bdi', () => {
    expect(renderToStaticMarkup(<DaysAr n={5} />)).toMatch(/<bdi dir="ltr"[^>]*>٥<\/bdi> أيام/);
  });
});

describe('PeriodLine', () => {
  it('should render a one-day period as «يوم واحد»', () => {
    const t = text(renderToStaticMarkup(<PeriodLine from="2026-11-08" to="2026-11-08" />));
    expect(t.startsWith('من ')).toBe(true);
    expect(t).toContain(' إلى ');
    expect(t.endsWith('يوم واحد')).toBe(true);
    expect(t).not.toMatch(/[0-9]/);       // printed surfaces use Arabic-Indic digits
  });
  it('should compute the count from the dates when `days` is not given', () => {
    const t = text(renderToStaticMarkup(<PeriodLine from="2026-10-25" to="2026-11-07" />));
    expect(t.endsWith('١٤ يومًا')).toBe(true);
  });
  it('should prefer an explicit `days`', () => {
    const t = text(renderToStaticMarkup(<PeriodLine from="2026-11-01" to="2026-11-30" days={2} />));
    expect(t.endsWith('يومان')).toBe(true);
  });
});
