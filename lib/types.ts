/* Domain types — SPEC.md §1 (glossary) and §3.1 (schema). */
export type Track = 'TALQEEN' | 'SILVER' | 'GOLDEN' | 'SPECIAL';
export type StudentStatus = 'ACTIVE' | 'INACTIVE' | 'GRADUATED';
export type IdFlag = 'SHORT' | 'LONG' | 'DUPLICATE' | null;

export const TRACK_AR: Record<Track, string> = { TALQEEN: 'تلقين', SILVER: 'فضي', GOLDEN: 'ذهبي', SPECIAL: 'خاص' };
export const AR_TRACK: Record<string, Track> = { 'تلقين': 'TALQEEN', 'فضي': 'SILVER', 'ذهبي': 'GOLDEN' };
export const STATUS_AR: Record<StudentStatus, string> = {
  ACTIVE: 'نشط', INACTIVE: 'منقطع', GRADUATED: 'متخرّج',
};

export type Halaqa = {
  id: string;
  name: string;        // «تحفيظ حسن محمد ماهر علي (العصر)»
  teacher: string;
  mosque: string;
  timeSlot: string;    // العصر · المغرب …
  /** A DEFAULT ONLY — what a student newly added to this halaqa starts on.
      The track belongs to the student, not to the teacher: one halaqa may
      legitimately hold golden, silver and talqeen students side by side.
      Nothing here is ever pushed onto a roster that already exists. */
  track?: Track | null;
  notes?: string;
  /** The teacher ACCOUNT bound to it — read from the server, written only by
      /api/admin/teachers (ASSIGN). The save never sends it back. */
  teacherId?: string | null;
};

export type Student = {
  id: string;
  fullName: string;
  nationalId: string | null;
  nationalIdFlag: IdFlag;
  track: Track | null;
  halaqaId: string | null;   // null ⇒ «طالب بلا حلقة» → alert
  grade: string;
  stage: string;
  nationality: string;
  guardianPhone: string;
  /** تاريخ الميلاد الميلادي، `YYYY-MM-DD`. Optional like the roster fields
      around it: most of the client's own rows do not carry one. */
  birthDate?: string | null;
  /**
   * «يحتاج مراجعة قبل الاختبار» — what his teacher decided, READ-ONLY here.
   *
   * It is written in بوابة المعلم and travels down with `GET /api/state`; the
   * PUT whitelist has no column for it, so no browser sync can overwrite a
   * teacher's judgement with a stale copy of it. Absent when he is not held.
   */
  examHold?: { at: string; by: string; note: string } | null;
  status: StudentStatus;
  currentLevel: number | null;
  /** Stable identity across re-imports. Normally the national id; suffixed when
      one file legitimately carries the same id on two different rows. */
  dedupeKey?: string;
  // last Ratel snapshot
  /** «الحضور» in the roster is a COUNT OF DAYS — the file holds 0, 1, 2, 3 —
      and was being read as a yes/no, so a boy present three days out of three
      came back «غائب». Kept as the number it is. */
  attendedDays?: number;
  hifzPages?: number;
  reviewPages?: number;
};

/**
 * Two, because two is what the halaqa uses.
 *
 * The list carried thirteen — يمني، سوداني، مصري… — and the client's own files
 * only ever record سعودي or غير سعودي. Offering the breakdown invited an entry
 * nothing reports on, and split one figure into a dozen. Anything else already
 * in the data is still offered (StudentDialog adds what it finds) and still
 * counted; this is what the picker leads with.
 */
export const BASE_NATIONALITIES = ['سعودي', 'غير سعودي'];

/** «مصري» in an old row is «غير سعودي» in every figure — the reports ask
    whether he is Saudi, not where else he is from. */
export const isSaudi = (n: string | null | undefined) =>
  String(n ?? '').replace(/\s+/g, ' ').trim() === 'سعودي';
export const nationalityBand = (n: string | null | undefined): string | null =>
  !String(n ?? '').trim() ? null : (isSaudi(n) ? 'سعودي' : 'غير سعودي');

/** School stages, and the grades that belong to each. Derived from the client's
    own roster: the young ones sit under «تلقين» (التمهيدي and the first three
    primary years), while «ابتدائي» in his file carries the older primary years.
    We offer all six there, since he asked for أول…سادس. */
export const STAGES = ['تلقين', 'ابتدائي', 'متوسط', 'ثانوي'] as const;

export const GRADES_BY_STAGE: Record<string, string[]> = {
  'تلقين':   ['التمهيدي', 'أول ابتدائي', 'ثاني ابتدائي', 'ثالث ابتدائي'],
  'ابتدائي': ['أول ابتدائي', 'ثاني ابتدائي', 'ثالث ابتدائي', 'رابع ابتدائي', 'خامس ابتدائي', 'سادس ابتدائي'],
  'متوسط':   ['أول متوسط', 'ثاني متوسط', 'ثالث متوسط'],
  'ثانوي':   ['أول ثانوي', 'ثاني ثانوي', 'ثالث ثانوي'],
};

export const ALL_GRADES = [...new Set(Object.values(GRADES_BY_STAGE).flat())];

/* ── Points — SPEC.md §3.5, requirements PDF §8 (إد-٤-أ · إد-٤-ب) ─────────────
   The ledger is append-only. A balance is never a stored number: it is the sum
   of its movements, so it cannot drift from its own record («الرصيد ليس رقمًا
   مخزَّنًا، بل مجموع الحركات»). A mistake is corrected by a new, opposite row. */

/** `DAILY` arrived with the teacher's portal: the fixed حضور · ثوب · تسميع
    points the system computes from a saved card, as against `MANUAL`, which is
    a supervisor's own decision. They are separated because the teacher has no
    discretionary points at all — «ليس في يد المعلم نقاط يمنحها بتقديره» — and a
    ledger that could not tell the two apart could not show that. */
export type TxnKind =
  'MANUAL' | 'CODE' | 'EXAM' | 'DAILY' | 'PURCHASE' | 'REFUND' | 'CORRECTION';

export const TXN_KIND_AR: Record<TxnKind, string> = {
  MANUAL: 'يدوي', CODE: 'كود', EXAM: 'اختبار', DAILY: 'يومية',
  PURCHASE: 'شراء', REFUND: 'استرجاع', CORRECTION: 'تصحيح',
};

/** The reason list the client dictated, §8: «اختبار · حضور · تسميع · مسابقة ·
    مكافأة خاصة · أخرى». It is required — it is what makes the reports useful. */
export const POINT_REASONS = ['اختبار', 'حضور', 'تسميع', 'مسابقة', 'مكافأة خاصة', 'أخرى'] as const;

/** What a printed card is handed out for, §8 (إد-٤-ب). Free text is allowed. */
export const CODE_PURPOSES = ['حضور', 'تسميع', 'اختبار', 'عام'] as const;

export type PointTxn = {
  id: string;
  studentId: string;
  /** Signed. Deductions are negative rows, never edits to an earlier one. */
  delta: number;
  kind: TxnKind;
  reason: string;
  refType?: 'exam' | 'order' | 'code' | 'day' | null;
  refId?: string | null;
  /** null ⇒ the student redeemed a card himself, with nobody at the keyboard. */
  createdBy: string | null;
  createdAt: string;
};

export type PointCodeBatch = {
  id: string;
  value: number;
  purpose: string;
  quantity: number;
  expiresAt: string | null;
  /** Revoking a batch kills every card of it that has not been redeemed yet. */
  revokedAt: string | null;
  createdBy: string | null;
  createdAt: string;
};

export type PointCode = {
  id: string;
  batchId: string;
  /** Ten characters, random — never sequential, or the next card is guessable. */
  code: string;
  redeemedBy: string | null;
  redeemedAt: string | null;
};

/* ── Store — SPEC.md §3.6, requirements PDF §8 (إد-٤-ج) ───────────────────────
   The gift is the reason the points exist. «الخصم تلقائي وفوري، ولا يمكن
   للطالب الشراء برصيد لا يكفي» — so a purchase is one indivisible act: check
   the balance, take the stock, write the order, write the movement. */

export type GiftStatus = 'VISIBLE' | 'HIDDEN';
export type OrderStatus = 'PENDING' | 'DELIVERED' | 'CANCELLED';

export const GIFT_STATUS_AR: Record<GiftStatus, string> = { VISIBLE: 'معروضة', HIDDEN: 'مخفيّة' };
export const ORDER_STATUS_AR: Record<OrderStatus, string> = {
  PENDING: 'بانتظار التسليم', DELIVERED: 'سُلِّمت', CANCELLED: 'ملغاة',
};

/** Categories order the shop in front of the student, §8. Free text; these are
    only what the first supervisor is offered before he types his own. */
export const GIFT_CATEGORIES = ['أدوات مدرسية', 'ألعاب', 'كتب', 'إلكترونيات', 'حلويات', 'أخرى'] as const;

export type Gift = {
  id: string;
  name: string;
  description: string;
  /** A data URL until CranL's S3 bucket exists — see `lib/image.ts` for the
      downscaling that keeps a browser store from filling up. */
  image: string | null;
  pointsCost: number;
  quantity: number;
  /** Below this, the overview raises «هدية قاربت على النفاد». */
  lowStockThreshold: number;
  category: string;
  status: GiftStatus;
  createdAt: string;
};

export type Order = {
  id: string;
  /** Short, human, and quotable at the desk: «رقم طلبي ٧٣». */
  number: number;
  studentId: string;
  giftId: string;
  /** Snapshots. The gift's price and name may change; what he paid may not. */
  pointsSpent: number;
  giftNameSnapshot: string;
  status: OrderStatus;
  createdAt: string;
  deliveredAt: string | null;
  cancelledReason: string | null;
};

/* ── Exams — SPEC.md §3.4, requirements PDF §9 (إد-٥-ب · إد-٥-ج) ──────────────
   «شاشة إدخال واحدة تُغني عن ملف الاختبارات، وتُحدّث كل الشاشات فور الحفظ». */

export type ExamSource = 'MANUAL' | 'QIYAS_IMPORT' | 'ONSITE';

export const EXAM_SOURCE_AR: Record<ExamSource, string> = {
  MANUAL: 'إدخال يدوي', QIYAS_IMPORT: 'استيراد من قياس', ONSITE: 'اختبار على الشاشة',
};

/** The reasons the client's own sheet records for a manual grant of points. */
export type Exam = {
  id: string;
  studentId: string;
  /** Denormalised at the time of the exam — a student may move halaqa later,
      and the record of who examined him must not move with him. */
  halaqaId: string | null;
  track: Track | null;
  type: string;                    // ExamType from lib/points.ts
  takenOn: string;                 // ISO date
  /** The student's level at the moment of the exam, so we know later which
      levels he has actually been examined on. */
  level: number | null;
  ajza: number | null;
  errors: number | null;
  warnings: number | null;
  tajweedErrors: number | null;
  score: number | null;            // out of 100
  passed: boolean | null;
  pointsAwarded: number;
  /** «نقاط تحفيز» — the tick in the client's sheet. Points reach the ledger
      only when this is true, and the ledger row is written with the exam. */
  pointsPaid: boolean;
  note: string;
  examiner: string;
  /* A tajweed sitting covers as many rules as the examiner chose to test;
     one exam, several topics. Empty on every other kind of exam. */
  tajweedTopics: string[];
  source: ExamSource;
  createdAt: string;
};

/** §9: «تُضيفون أنواعًا أخرى بأنفسكم من الإعدادات … دون أن نعدّل النظام». */
export type TajweedTopic = { id: string; name: string; active: boolean };

export const SEED_TAJWEED_TOPIC = 'النون الساكنة والتنوين';

/* ── Curriculum & plans — SPEC.md §3.2/§3.3, PDF §9 (إد-٥-أ) ──────────────────
   The curriculum is reference data, loaded once from «منهج الحفظ.xlsx» and
   edited per LEVEL. A plan is a THIN layer over it: it records which level was
   issued to whom and when, and nothing about the days themselves.

   There is no per-student edit. A level's sheet is one sheet, the same for
   everyone who takes it, so there is exactly one place a day can be changed —
   «تعديل خطة كاملة للطلاب كلهم». Changing it there reaches every student who
   takes that level from then on; sheets already printed are paper and do not
   change. */

export type PlanKind = 'DARS' | 'MURAJAA_SUGHRA' | 'MURAJAA_KUBRA';

export const PLAN_KIND_AR: Record<PlanKind, string> = {
  DARS: 'درس', MURAJAA_SUGHRA: 'م.ص', MURAJAA_KUBRA: 'م.ك',
};

/** The order they appear in on the printed sheet, top to bottom. */
export const PLAN_KIND_ORDER: PlanKind[] = ['MURAJAA_KUBRA', 'MURAJAA_SUGHRA', 'DARS'];

export const AR_PLAN_KIND: Record<string, PlanKind> = {
  'درس': 'DARS', 'م.ص': 'MURAJAA_SUGHRA', 'م.ك': 'MURAJAA_KUBRA',
};

export type CurriculumDay = {
  track: Track;
  level: number;
  dayNo: number;                   // 1..24 by default
  kind: PlanKind;
  /** Text, not numbers: the file carries «آخر» for the end of a surah. */
  fromSurah: string;
  fromAyah: string;
  toSurah: string;
  toAyah: string;
  note: string;
};

/** «الوسام الذهبي» on day 12, «الوسام الماسي» on day 24 — these rows carry a
    date box on the sheet, not a memorisation range (§9). Movable per plan. */
export type ExamDayMap = { BADGE_GOLDEN: number; BADGE_DIAMOND: number };

export type StudentPlan = {
  id: string;
  studentId: string;
  track: Track;
  level: number;
  /** «متى أعطيته الورقة» — written by the act of printing, and what the
      «تأخّر في مستواه» alert measures from. */
  issuedAt: string;
  issuedBy: string | null;
  /** How many working days the sheet runs to — taken from the level's own
      curriculum when the plan is made, 24 when that level says nothing. */
  dayCount: number;
  examDays: ExamDayMap;
  /** Half a page for Silver, a page for Golden. */
  dailyAmount: string;
  printedCount: number;
  createdAt: string;
};

/* ── On-site exam — SPEC.md §3.4, PDF §9 (إد-٥-ج) ─────────────────────────────
   The two sheets the client keeps today, «حجز اختبار» and «صفحة الاختبار»,
   moved onto the screen. And the sentence that governs the whole feature:
   «النظام لا يصحّح التسميع — أنتم من يستمع ويحكم. دور النظام أن يعدّ الأخطاء
   ويحسب الدرجة ويحفظ النتيجة، بدل الورقة والقلم والآلة الحاسبة.» */

export type BookingStatus = 'BOOKED' | 'DONE' | 'CANCELLED';

export const BOOKING_STATUS_AR: Record<BookingStatus, string> = {
  BOOKED: 'محجوز', DONE: 'أُجري', CANCELLED: 'أُلغي',
};

/**
 * What a booking can be FOR.
 *
 * The two badges are sat in front of the supervisor. الجمعية is examined
 * elsewhere and its result arrives from قياس — but the appointment is still
 * his to keep, and «متى يُحجز اختبار جمعية للطالب؟ بعد الوسام الماسي للمستويات
 * الذهبية جميعها، أو بعد الوسام الماسي للمستويات الفردية للمسار الفضي»
 * (client, 18 Sep 2026) is §4.8 said from the other end: the diamond is the
 * proof a whole juz was completed, and only a golden level or an ODD silver one
 * completes one. `readyForAssociation` is the one place that judges it.
 */
export type BookingBadge = 'BADGE_GOLDEN' | 'BADGE_DIAMOND' | 'ASSOCIATION';

/** «تُسجّل من سيُختبر ومتى وفي أي مستوى ولأي وسام». */
export type ExamBooking = {
  id: string;
  studentId: string;
  /** ISO date — the day's list is built from this. */
  scheduledOn: string;
  level: number | null;
  badge: BookingBadge;
  status: BookingStatus;
  /** Set once the sheet is approved and an exam record exists. */
  examId: string | null;
  note: string;
  createdAt: string;
};

/**
 * One row of the on-site sheet.
 *
 * `examId` holds the BOOKING's id while the sheet is still a draft — an exam
 * that was never sat must not exist as a record — and `approveBooking` rewrites
 * every row to the real exam id in the same commit. That keeps SPEC §3.4's
 * single `exam_id` column and still lets the supervisor close the laptop
 * mid-exam without losing his counters.
 */
export type ExamQuestion = {
  id: string;
  examId: string;
  seq: number;
  /** «السورة، ويمكن معها رقم الآية» — kept so the same passages are not set
      again next time: «ألّا تُعيد عليه المواضع نفسها في اختباره القادم». */
  surah: string;
  ayahFrom: string;
  ayahTo: string;
  errors: number;
  warnings: number;
  tajweedErrors: number;
  note: string;
};

/** Levels count DOWN: Silver 60→1, Golden 30→1. Talqeen has none — it is a
    classification, not a curriculum (القرار المعتمد ١). */
export const LEVEL_MAX: Record<Track, number | null> = {
  SILVER: 60, GOLDEN: 30, TALQEEN: null, SPECIAL: null,
};

export function levelsFor(track: Track | null): number[] {
  const max = track ? LEVEL_MAX[track] : null;
  if (!max) return [];
  return Array.from({ length: max }, (_, i) => max - i);
}
