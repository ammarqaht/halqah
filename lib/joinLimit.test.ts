import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOUR, over, take } from './joinLimit';

let k = 0;
const key = () => `test:${++k}:${Math.random()}`;

describe('joinLimit', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-02T10:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('should allow exactly max hits in the window', () => {
    const kk = key();
    for (let i = 0; i < 3; i++) expect(take(kk, 3, HOUR)).toBe(true);
    expect(take(kk, 3, HOUR)).toBe(false);
    expect(take(kk, 3, HOUR)).toBe(false);
  });

  it('should reset after the window passes', () => {
    const kk = key();
    take(kk, 1, HOUR);
    expect(take(kk, 1, HOUR)).toBe(false);
    vi.advanceTimersByTime(HOUR - 1);
    expect(take(kk, 1, HOUR)).toBe(false);
    vi.advanceTimersByTime(1);
    expect(take(kk, 1, HOUR)).toBe(true);
  });

  it('should not extend the window on refused hits', () => {
    const kk = key();
    take(kk, 1, 1000);
    vi.advanceTimersByTime(900);
    expect(take(kk, 1, 1000)).toBe(false);
    vi.advanceTimersByTime(100);
    expect(take(kk, 1, 1000)).toBe(true);
  });

  it('should keep keys independent', () => {
    const a = key(); const b = key();
    take(a, 1, HOUR);
    expect(take(a, 1, HOUR)).toBe(false);
    expect(take(b, 1, HOUR)).toBe(true);
  });

  it('over should peek without counting', () => {
    const kk = key();
    expect(over(kk, 2)).toBe(false);
    take(kk, 2, HOUR);
    expect(over(kk, 2)).toBe(false);
    expect(over(kk, 2)).toBe(false);
    take(kk, 2, HOUR);
    expect(over(kk, 2)).toBe(true);
    vi.advanceTimersByTime(HOUR);
    expect(over(kk, 2)).toBe(false);
  });

  it('should evict expired buckets once the map is large and still work', () => {
    for (let i = 0; i < 5005; i++) take(`bulk:${i}`, 1, 1000);
    vi.advanceTimersByTime(1000);
    const kk = key();
    expect(take(kk, 1, HOUR)).toBe(true);
    expect(take('bulk:0', 1, 1000)).toBe(true);
  });
});
