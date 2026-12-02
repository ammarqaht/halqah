'use client';
/* Loads «أنواع الاختبارات» once per page so every label and every points
   figure knows the types the supervisor added (lib/examTypes). */
import { useEffect, useState } from 'react';
import { EXAM_TYPES_KEY, readExamTypes, registerExamTypes, examTypesConfig, type ExamTypesConfig } from '@/lib/examTypes';

const subs = new Set<() => void>();
let loaded = false;

export function loadExamTypes(force = false) {
  if (loaded && !force) return;
  loaded = true;
  fetch('/api/settings').then((r) => (r.ok ? r.json() : null)).then((all) => {
    if (!all) return;
    registerExamTypes(readExamTypes(all[EXAM_TYPES_KEY]));
    subs.forEach((f) => f());
  }).catch(() => { loaded = false; });
}

/** The current config, re-rendering when it loads or changes. */
export function useExamTypes(): ExamTypesConfig {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f); loadExamTypes();
    return () => { subs.delete(f); };
  }, []);
  return examTypesConfig();
}

export function ExamTypesLoader() { useExamTypes(); return null; }
