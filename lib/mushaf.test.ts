import { describe, it, expect } from 'vitest';
import { pagePos, newPages, reviewPages, surahPages } from './mushaf';

describe('mushaf positions', () => {
  it('spans the whole mushaf', () => {
    expect(pagePos('الفاتحة', 0)).toBe(0);
    expect(pagePos('الناس')).toBeCloseTo(604, 5);
  });
  it('al-Baqara is about 48 pages', () => {
    expect(surahPages('البقرة')).toBeCloseTo(48, 0);
  });
  it('three short surahs share the last page', () => {
    const t = surahPages('الإخلاص') + surahPages('الفلق') + surahPages('الناس');
    expect(t).toBeCloseTo(1, 5);
  });
  it('new pages inside one surah are the distance', () => {
    const half = surahPages('النبأ') / 2;
    expect(newPages({ surah: 'النبأ', ayah: 20 }, { surah: 'النبأ', ayah: 40 })).toBeCloseTo(half, 1);
  });
  it('moving to a new surah counts the rest of the old and the start of the new', () => {
    const v = newPages({ surah: 'الفجر', ayah: 30 }, { surah: 'البلد', ayah: 20 });
    expect(v).toBeCloseTo(surahPages('البلد'), 5);
  });
  it('first record counts what is done of the current surah', () => {
    expect(newPages(null, { surah: 'الملك' })).toBeCloseTo(surahPages('الملك'), 5);
  });
  it('review spans whole surahs in either order', () => {
    expect(reviewPages('الناس', 'النبأ')).toBeCloseTo(reviewPages('النبأ', 'الناس'), 5);
    expect(reviewPages('النبأ', 'الناس')).toBeGreaterThan(20);
    expect(reviewPages('النبأ', 'الناس')).toBeLessThan(24);
    expect(reviewPages('unknown')).toBe(0);
  });
});

describe('mushaf edge cases', () => {
  it('unknown surahs count nothing', () => {
    expect(newPages(null, { surah: 'لا شيء' })).toBe(0);
    expect(newPages({ surah: 'النبأ', ayah: 10 }, { surah: '' })).toBe(0);
    expect(pagePos('لا شيء')).toBeNull();
    expect(surahPages(undefined)).toBe(0);
  });
  it('an unknown previous position counts from the start of the current surah', () => {
    expect(newPages({ surah: 'لا شيء', ayah: 3 }, { surah: 'الملك', ayah: 30 }))
      .toBeCloseTo(newPages(null, { surah: 'الملك', ayah: 30 }), 6);
  });
  it('going back inside a surah is never negative', () => {
    expect(newPages({ surah: 'النبأ', ayah: 30 }, { surah: 'النبأ', ayah: 10 })).toBe(0);
  });
  it('same position twice adds nothing', () => {
    expect(newPages({ surah: 'النبأ', ayah: 20 }, { surah: 'النبأ', ayah: 20 })).toBe(0);
  });
  it('ayah beyond the surah is clamped to its end', () => {
    expect(pagePos('النبأ', 999)).toBeCloseTo(pagePos('النبأ')!, 6);
    expect(pagePos('النبأ', -5)).toBeCloseTo(pagePos('النبأ', 0)!, 6);
  });
  it('a review of one surah is that surah', () => {
    expect(reviewPages('الملك')).toBeCloseTo(surahPages('الملك'), 6);
    expect(reviewPages('الملك', 'لا شيء')).toBeCloseTo(surahPages('الملك'), 6);
  });
  it('the whole mushaf reviewed is 604 pages', () => {
    expect(reviewPages('الفاتحة', 'الناس')).toBeCloseTo(604, 5);
  });
});

import { rangePages } from './mushaf';
describe('rangePages (special track)', () => {
  it('a whole surah equals its length', () => {
    expect(rangePages('الملك', 1, 'الملك', 30)).toBeCloseTo(surahPages('الملك'), 5);
  });
  it('either order is the same passage', () => {
    expect(rangePages('الناس', null, 'النبأ', null)).toBeGreaterThan(0);
    expect(rangePages('البقرة', 1, 'البقرة', 5)).toBeGreaterThan(0);
    expect(rangePages('البقرة', 5, 'البقرة', 1)).toBeCloseTo(rangePages('البقرة', 1, 'البقرة', 5), 5);
  });
  it('unknown surah is zero', () => { expect(rangePages('x', 1, 'y', 2)).toBe(0); });
});
