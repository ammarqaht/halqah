/* طلب التسجيل — قواعد التحقق، ملف واحد يقرؤه المتصفح والخادم معًا.
   المسار `/api/join` عامّ يُطلب مباشرة بلا مرور على الصفحة، فلا يُعتمد على
   تحقق المتصفح: يُعاد كاملًا على الخادم بهذه القواعد نفسها. */
import { GRADES_BY_STAGE, STAGES } from './types';

export type JoinInput = {
  fullName: string;
  nationalId: string;
  birthDate: string;      // YYYY-MM-DD ميلادي
  guardianPhone: string;
  stage: string;
  grade: string;
};

export type JoinErrors = Partial<Record<keyof JoinInput, string>>;

export const EMPTY_JOIN: JoinInput = {
  fullName: '', nationalId: '', birthDate: '', guardianPhone: '', stage: '', grade: '',
};

const AR = '٠١٢٣٤٥٦٧٨٩';
export const toEn = (v: unknown) => String(v ?? '').replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)));
export const digitsOnly = (v: unknown) => toEn(v).replace(/\D/g, '');

/** «0512345678» أو «512345678» أو «966512345678» ← «0512345678». */
export function normalisePhone(v: unknown): string {
  let d = digitsOnly(v);
  if (d.startsWith('966')) d = d.slice(3);
  if (d.length === 9 && d.startsWith('5')) d = `0${d}`;
  return d;
}

const hasLetters = (v: string) => /\p{L}/u.test(v);
export const cleanName = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ');

/** عمر الطالب بالسنوات في تاريخ اليوم — للتنبيه لا للمنع. */
export function ageOn(birth: string, today = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(y, mo - 1, d));
  if (real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) return null;   // 2020-02-31
  let age = today.getFullYear() - y;
  if (today.getMonth() + 1 < mo || (today.getMonth() + 1 === mo && today.getDate() < d)) age--;
  return age;
}

export function validateJoin(d: JoinInput, today = new Date()): JoinErrors {
  const e: JoinErrors = {};

  const parts = cleanName(d.fullName).split(' ').filter(Boolean);
  if (parts.length < 4 || !parts.every(hasLetters)) e.fullName = 'اكتب الاسم رباعيًّا: اسمه واسم أبيه وجدّه والعائلة.';

  if (!/^[12]\d{9}$/.test(digitsOnly(d.nationalId))) e.nationalId = 'رقم الهوية أو الإقامة ١٠ أرقام، يبدأ بـ١ أو ٢.';

  const age = ageOn(String(d.birthDate ?? ''), today);
  if (age === null) e.birthDate = 'اختر تاريخ الميلاد.';
  else if (age < 3 || age > 25) e.birthDate = 'تأكّد من تاريخ الميلاد.';

  if (!/^05\d{8}$/.test(normalisePhone(d.guardianPhone))) e.guardianPhone = 'رقم جوال سعودي يبدأ بـ05، عشرة أرقام.';

  if (!(STAGES as readonly string[]).includes(d.stage)) e.stage = 'اختر المرحلة الدراسية.';
  else if (!(GRADES_BY_STAGE[d.stage] ?? []).includes(d.grade)) e.grade = 'اختر الصف.';

  return e;
}

/** ما يُحفظ فعلًا — بعد التنظيف. */
export function cleanJoin(d: JoinInput): JoinInput {
  return {
    fullName: cleanName(d.fullName),
    nationalId: digitsOnly(d.nationalId),
    birthDate: String(d.birthDate).slice(0, 10),
    guardianPhone: normalisePhone(d.guardianPhone),
    stage: d.stage,
    grade: d.grade,
  };
}
