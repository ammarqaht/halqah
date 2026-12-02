'use client';
import { useEffect, useState } from 'react';

export type PageCounts = { dars: number; sughra: number; kubra: number; darsAjza: number; kubraAjza: number };
export type PagesPayload = { from: string | null; to: string | null; total: PageCounts; students: Record<string, PageCounts> };

/** أوجه الحفظ والمراجعة من /api/admin/pages — null while loading or on failure. */
export function usePages(opts: { halaqa?: string | null; student?: string | null;
  from?: string | null; to?: string | null; all?: boolean }): PagesPayload | null {
  const { halaqa, student, from, to } = opts;
  const [d, setD] = useState<PagesPayload | null>(null);
  useEffect(() => {
    /* A late answer for an older period must not overwrite the newer one. */
    let stale = false;
    setD(null);
    const q = new URLSearchParams();
    if (halaqa) q.set('halaqa', halaqa);
    if (student) q.set('student', student);
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    fetch(`/api/admin/pages?${q}`).then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!stale && j) setD(j); }).catch(() => { /* prints with dashes */ });
    return () => { stale = true; };
  }, [halaqa, student, from, to]);
  return d;
}
