/* أنواع الاختبارات — ما يضيفه المشرف فوق الأنواع الأساسية.

   «نوع الاختبار: امكانية تعديل انواع الاختبارات اضافة وحذف من خلال الاعدادات
   وتحديد النقاط الخاصة به وظهوره في خطة الطالب مع اختيار اليوم الخاص به من
   عدمه» (client, Dec 2026).

   The five built-in types carry the system's own rules — the two badges move a
   boy along his plan, اختبار الجمعية is what the association counts — so they
   stay. What the supervisor adds sits beside them: a name, what passing it is
   worth on each track, and, if he wants, the plan day it falls on. The two
   built-ins that carry no rule of their own (تجريبي، تجويد) can be hidden.
   Stored in `settings` under `exam_types`; old exams keep their type id, so a
   deleted type still reads by name on the records that used it. */

export type CustomExamType = {
  id: string;                      // `CUSTOM_…`, never reused
  name: string;
  points: { SILVER: number; GOLDEN: number };
  /** The plan day (1–24) it is printed on, or null for «not in the plan». */
  planDay: number | null;
  /** Deleted: gone from the form, still named on the exams that used it. */
  deleted?: boolean;
};

export type ExamTypesConfig = { custom: CustomExamType[]; hidden: ('MOCK' | 'TAJWEED')[] };

export const EXAM_TYPES_KEY = 'exam_types';
export const EMPTY_EXAM_TYPES: ExamTypesConfig = { custom: [], hidden: [] };

const num = (v: unknown, d = 0) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : d);

export function readExamTypes(raw: unknown): ExamTypesConfig {
  const r = (raw ?? {}) as Partial<ExamTypesConfig>;
  const custom = Array.isArray(r.custom) ? r.custom : [];
  return {
    custom: custom
      .filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && c.name.trim())
      .map((c) => ({
        id: c.id, name: c.name.trim().slice(0, 40),
        points: { SILVER: num(c.points?.SILVER), GOLDEN: num(c.points?.GOLDEN) },
        planDay: c.planDay == null ? null : Math.min(24, Math.max(1, num(c.planDay, 1))),
        ...(c.deleted ? { deleted: true } : {}),
      })),
    hidden: (Array.isArray(r.hidden) ? r.hidden : []).filter((h): h is 'MOCK' | 'TAJWEED' =>
      h === 'MOCK' || h === 'TAJWEED'),
  };
}

/* ── the registry ──────────────────────────────────────────────────────────
   Labels are read in a hundred places through EXAM_TYPE_AR. Rather than thread
   the setting through each, the setting is registered once when it loads, and
   the label lookup falls back to it (lib/points). */
const names = new Map<string, string>();
const points = new Map<string, { SILVER: number; GOLDEN: number }>();
let current: ExamTypesConfig = EMPTY_EXAM_TYPES;

export function registerExamTypes(cfg: ExamTypesConfig) {
  current = cfg;
  names.clear(); points.clear();
  for (const c of cfg.custom) { names.set(c.id, c.name); points.set(c.id, c.points); }
}
export const customExamName = (id: string) => names.get(id);
export const customExamPoints = (id: string) => points.get(id);
export const examTypesConfig = () => current;
export const isCustomExam = (id: string) => id.startsWith('CUSTOM_');

/** Server side: read the setting and register it before naming any exam. */
export async function loadExamTypesFrom(
  db: { setting: { findUnique: (a: { where: { key: string } }) => Promise<{ value: unknown } | null> } },
): Promise<ExamTypesConfig> {
  const cfg = readExamTypes((await db.setting.findUnique({ where: { key: EXAM_TYPES_KEY } }))?.value);
  registerExamTypes(cfg);
  return cfg;
}
