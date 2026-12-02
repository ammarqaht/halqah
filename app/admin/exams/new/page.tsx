'use client';
/* تسجيل اختبار — SPEC.md §6.8, approved PDF §9 (إد-٥-ب).
   «شاشة إدخال واحدة تُغني عن ملف الاختبارات، وتُحدّث كل الشاشات فور الحفظ».

   The fields are his file's fields, in his order. What the screen adds is the
   arithmetic he does by hand today: the halaqa and track fill themselves from
   the student, the juz count from the level, the score from the counters, the
   pass from the score, and the points from the table in §8 — every one of them
   a **suggestion** he can overrule, because §11 is explicit that «النظام
   يقترح، وأنت تقرّر».

   The one thing that is not a suggestion is the join to the ledger: ticking
   «صُرفت» writes the points movement in the same commit as the exam, so there
   is «لا سجلّ منفصل ولا نسيان». */
import { Suspense, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ClipboardCheck, AlertTriangle, ArrowRight, Check, Coins, FileText, Minus, Plus,
  Trash2, X, CalendarCheck, Pencil,
} from 'lucide-react';
import { TopBar } from '@/components/TopBar';
import { Sheet, SheetHead } from '@/components/Sheet';
import { Btn, Empty, Chip, Field, INPUT } from '@/components/ui';
import { Combobox } from '@/components/Combobox';
import { DateField } from '@/components/DateField';
import { TrackPicker } from '@/components/TrackPicker';
import { Num, pointWord } from '@/components/Num';
import { usePanel } from '@/components/PanelState';
import { store, useDB, ensureCurriculum } from '@/lib/store';
import { earnsPoints, examPoints, EXAM_TYPE_AR, type ExamType } from '@/lib/points';
import { useExamTypes } from '@/components/ExamTypesLoader';
import { DEFAULT_POINTS, POINTS_KEY, readPoints } from '@/lib/settings';
import {
  ajzaExact, ajzaForExam, ajzaForLevel, isMidJuz, scoreFromCounters, isPassingFor, scoreMax, passMarkFor,
  suggestionAfter,
} from '@/lib/exams';
import { type Exam, type Track } from '@/lib/types';
import { SURAHS } from '@/lib/surahs';
import { shortName } from '@/lib/normalise';
import { formatDate, isoDate } from '@/lib/dates';
import { cx } from '@/lib/cx';

const TYPES: ExamType[] = ['BADGE_GOLDEN', 'BADGE_DIAMOND', 'ASSOCIATION', 'MOCK', 'TAJWEED'];

/* Silver runs 60→1 and Golden 30→1, so 60 is the widest a level can be and 1
   the narrowest. The track's own ceiling is tighter than this and is warned
   about separately — a warning rather than a block, because the supervisor may
   be recording history from a file whose numbers we cannot second-guess. */
const LEVEL_MIN = 1;
const LEVEL_MAX = 60;
const TRACK_MAX_LEVEL: Record<string, number> = { SILVER: 60, GOLDEN: 30 };

/** Keep a typed figure inside its bounds as it is typed, not after the fact. */
function clampDigits(raw: string, max: number, opts: { decimal?: boolean } = {}) {
  const cleaned = opts.decimal
    ? raw.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1')
    : raw.replace(/[^\d]/g, '');
  if (cleaned === '' || cleaned === '.') return cleaned;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return '';
  return n > max ? String(max) : cleaned;
}

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/* ── the questions he asked ────────────────────────────────────────────────
   The sheet he fills at the desk: one line per question, and the THREE
   counters that decide the score are counted per question rather than tallied
   in his head. The totals below add them up, so «إجمالي الأخطاء» is a sum he
   can see the working of instead of a number he arrived at with a pen.

   Tajweed errors belong on the line too. They were only a total, so a mistake
   in the second passage and one in the fifth arrived as «٢» with nothing
   saying where — and «ألّا تُعيد عليه المواضع نفسها» needs to know where.

   Five blank lines to start — the usual sitting — and «إضافة سؤال» for a
   longer one. A line nobody typed anything into is not a question and is
   dropped on save rather than stored as an empty row. */
type QRow = {
  id: string; surah: string; ayahFrom: string;
  errors: string; warnings: string; tajweed: string; note: string;
};

/** The three counters, named once so a label and its aria-label cannot drift. */
const COUNTER_AR = {
  errors: 'الأخطاء', warnings: 'التنبيهات', tajweed: 'الأخطاء التجويدية',
} as const;

const STARTING_ROWS = 5;
const blankRow = (): QRow =>
  ({ id: uid(), surah: '', ayahFrom: '', errors: '', warnings: '', tajweed: '', note: '' });
const freshRows = () => Array.from({ length: STARTING_ROWS }, blankRow);
/* A line is blank until something is actually on it. The counters are tapped,
   so a row he raised to one and put back to zero reads «0» rather than «» —
   and a zero is not a question any more than an empty box is. */
const isBlankRow = (q: QRow) =>
  !q.surah.trim() && !q.ayahFrom.trim() && !q.note.trim()
  && !(Number(q.errors) > 0) && !(Number(q.warnings) > 0) && !(Number(q.tajweed) > 0);

type Saved = { exam: Exam; studentName: string; nextLevel: number | null };

function RecordExam() {
  const { panelOpen, setPanelOpen } = usePanel();
  const db = useDB();
  /* المنهج يُطلب عند الحاجة لا مع كل صفحة — راجع lib/store.ts */
  useEffect(() => { void ensureCurriculum(); }, []);
  const router = useRouter();
  const sp = useSearchParams();

  const [studentId, setStudentId] = useState('');
  const [type, setType] = useState<ExamType>('BADGE_GOLDEN');
  /* The built-ins the supervisor kept, then the types he added
     (settings ← أنواع الاختبارات). The current one always stays listed, so
     editing an old exam of a since-hidden type still shows it selected. */
  const examTypes = useExamTypes();
  const typeChoices = [
    ...TYPES.filter((t) => !examTypes.hidden.includes(t as 'MOCK' | 'TAJWEED') || t === type),
    ...examTypes.custom.filter((c) => !c.deleted || c.id === type).map((c) => c.id as ExamType),
  ];
  const [takenOn, setTakenOn] = useState(isoDate(new Date()));
  const [level, setLevel] = useState('');
  const [ajza, setAjza] = useState('');
  const [questions, setQuestions] = useState<QRow[]>(freshRows);
  /** Null while a total is following the questions; a string once he types. */
  const [errorsOverride, setErrorsOverride] = useState<string | null>(null);
  const [warningsOverride, setWarningsOverride] = useState<string | null>(null);
  const [tajweedOverride, setTajweedOverride] = useState<string | null>(null);
  /** Null while the score is following the counters; a number once he types. */
  const [scoreOverride, setScoreOverride] = useState<string | null>(null);
  const [passOverride, setPassOverride] = useState<boolean | null>(null);
  const [pointsOverride, setPointsOverride] = useState<string | null>(null);
  const [pointsPaid, setPointsPaid] = useState(true);
  const [topics, setTopics] = useState<string[]>([]);
  /* «تخصيص النقاط» — the approved figures until the client changes them, and
     read here so the change reaches the form that awards them. */
  const [pointsTable, setPointsTable] = useState<Record<string, Record<string, number>>>(DEFAULT_POINTS);
  useEffect(() => {
    fetch('/api/settings')
      .then((r) => (r.ok ? r.json() : {}))
      .then((all) => setPointsTable(readPoints((all as Record<string, unknown>)?.[POINTS_KEY])))
      .catch(() => { /* the approved defaults stand */ });
  }, []);
  const [note, setNote] = useState('');
  const [examiner, setExaminer] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);

  /* ── arriving from a booking ──────────────────────────────────────────────
     «ابدأ الاختبار» on the booking list lands here rather than on a screen of
     its own: recording is recording, and one form is easier to trust than two
     that drift. The appointment carries the student, the badge, the day and the
     level, so the form opens already filled in and he starts at the questions.
     Every field stays editable — the booking is a plan, and plans get changed
     at the desk. */
  const bookingId = sp.get('booking');
  const booking = bookingId
    ? db.bookings.find((b) => b.id === bookingId && b.status === 'BOOKED') ?? null : null;

  /* Applied ONCE per booking. Re-applying on every render would fight the
     supervisor for the cursor: he corrects the level, the effect puts it back. */
  const [appliedBooking, setAppliedBooking] = useState<string | null>(null);
  useEffect(() => {
    if (!booking || appliedBooking === booking.id) return;
    setAppliedBooking(booking.id);
    setStudentId(booking.studentId);
    setType(booking.badge);
    setTakenOn(booking.scheduledOn);
    if (booking.level !== null) setLevel(String(booking.level));
  }, [booking, appliedBooking]);

  /* ── editing a sitting already recorded ───────────────────────────────────
     «المشرف يبي يعدل على الاختبار تم اجراءه بدون ما يحذفه» (client, 10 Nov
     2026). The same form, opened on the record: every field filled from it,
     and saving writes the SAME exam back — same id, so `store.saveExam`
     reconciles its points against what the ledger already paid instead of
     paying twice. Deleting and re-entering lost the questions and the date
     it was first written. */
  const editId = sp.get('edit');
  const editing = editId ? db.exams.find((e) => e.id === editId) ?? null : null;
  const [appliedEdit, setAppliedEdit] = useState<string | null>(null);
  useEffect(() => {
    if (!editing || appliedEdit === editing.id) return;
    setAppliedEdit(editing.id);
    setStudentId(editing.studentId);
    setType(editing.type as ExamType);
    setTakenOn(editing.takenOn);
    setLevel(editing.level !== null ? String(editing.level) : '');
    setAjza(editing.ajza !== null ? String(editing.ajza) : '');
    const rows = db.examQuestions
      .filter((q) => q.examId === editing.id)
      .sort((a, b) => a.seq - b.seq)
      .map((q): QRow => ({
        id: q.id, surah: q.surah, ayahFrom: q.ayahFrom,
        errors: q.errors ? String(q.errors) : '', warnings: q.warnings ? String(q.warnings) : '',
        tajweed: q.tajweedErrors ? String(q.tajweedErrors) : '', note: q.note,
      }));
    setQuestions(rows.length ? rows : freshRows());
    setErrorsOverride(editing.errors !== null ? String(editing.errors) : null);
    setWarningsOverride(editing.warnings !== null ? String(editing.warnings) : null);
    setTajweedOverride(editing.tajweedErrors !== null ? String(editing.tajweedErrors) : null);
    setScoreOverride(editing.score !== null ? String(editing.score) : null);
    setPassOverride(editing.passed);
    setPointsOverride(String(editing.pointsAwarded));
    setPointsPaid(editing.pointsPaid);
    setTopics(editing.tajweedTopics);
    setNote(editing.note);
    setExaminer(editing.examiner);
  }, [editing, appliedEdit, db.examQuestions]);
  /* While the form still shows the record as it was loaded, the suggestion
     chain below must not overwrite it with today's figures. */
  const asLoaded = !!editing && appliedEdit === editing.id;
  /* The render that FIRST sees the record (a client-side arrival from the
     pencil, where the store is already in memory) is also the mount, and every
     effect runs on mount in declaration order — so the suggestion effects
     below would fire after the load above in the same pass and their setState
     would win: ajza back to '', score/pass/points overrides back to null. That
     left the button disabled («عدد الأجزاء مطلوب» / «الدرجة مطلوبة»). Until
     the record has been applied, none of them may touch the form. */
  const pendingEdit = !!editing && appliedEdit !== editing.id;

  const student = db.students.find((s) => s.id === studentId) ?? null;
  const halaqa = student?.halaqaId ? db.halaqat.find((h) => h.id === student.halaqaId) ?? null : null;
  /* A talqeen student can be EXAMINED — the client records his association
     results — he simply earns nothing (§13.1). So the form stays open and only
     the points are held at zero, which `examPoints` already does. */
  const talqeen = student?.track === 'TALQEEN';
  const blocked = false;

  /* ── the chain of suggestions ─────────────────────────────────────────────
     Each link fills itself from the one before it and stays editable. */

  // level ← the student's current level
  useEffect(() => {
    if (!student || pendingEdit) return;
    if (asLoaded && editing && student.id === editing.studentId) return;
    /* …unless a booking already said which level this sitting is on. It was
       fixed when the appointment was made, and the roster may have moved since;
       the appointment is what the boy came to sit. */
    if (booking && booking.studentId === student.id && booking.level !== null) return;
    setLevel(student.currentLevel !== null ? String(student.currentLevel) : '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student, booking]);

  const levelNum = level === '' ? null : Number(level);
  const suggestedAjza = useMemo(
    /* Every level suggests a figure now, the half ones included: level 56 is
       two and a half juz and he sits three, exactly as the boy on 55 does. */
    () => ajzaForExam(student?.track ?? null, levelNum), [student, levelNum]);

  // ajza ← the level, via §4.2
  useEffect(() => {
    if (pendingEdit) return;
    if (asLoaded && editing && studentId === editing.studentId
      && level === (editing.level !== null ? String(editing.level) : '')) return;
    setAjza(suggestedAjza !== null ? String(suggestedAjza) : '');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestedAjza]);

  /* ── the questions, and the totals they add up to ─────────────────────────
     A row he typed nothing into is not a question. Everything below counts
     `asked`, so five untouched lines cost nothing and change nothing. */
  const asked = useMemo(() => questions.filter((q) => !isBlankRow(q)), [questions]);
  const askedTotals = useMemo(() => asked.reduce(
    (a, q) => ({
      errors: a.errors + (Number(q.errors) || 0),
      warnings: a.warnings + (Number(q.warnings) || 0),
      tajweed: a.tajweed + (Number(q.tajweed) || 0),
    }),
    { errors: 0, warnings: 0, tajweed: 0 }), [asked]);

  /* Editing any question re-syncs the totals: touching a row is the clearest
     statement that the sum is what he means, so it takes the override back. */
  const patchQuestion = (id: string, p: Partial<QRow>) => {
    setQuestions((rows) => rows.map((q) => (q.id === id ? { ...q, ...p } : q)));
    setErrorsOverride(null); setWarningsOverride(null); setTajweedOverride(null);
    setScoreOverride(null);
  };
  const dropQuestion = (id: string) => {
    setQuestions((rows) => (rows.length > 1 ? rows.filter((q) => q.id !== id) : rows));
    setErrorsOverride(null); setWarningsOverride(null); setTajweedOverride(null);
    setScoreOverride(null);
  };

  /* The totals follow the questions and stay typable — §11, «النظام يقترح،
     وأنت تقرّر». That matters for a sitting recorded later from a paper that
     kept only the two totals and not the questions behind them. */
  const errors = errorsOverride ?? (asked.length ? String(askedTotals.errors) : '');
  const warnings = warningsOverride ?? (asked.length ? String(askedTotals.warnings) : '');
  const tajweedErrors = tajweedOverride ?? (asked.length ? String(askedTotals.tajweed) : '');

  const counts = {
    errors: Number(errors) || 0,
    warnings: Number(warnings) || 0,
    tajweedErrors: Number(tajweedErrors) || 0,
  };
  /* The association runs its own exam and hands back ONE number. There is no
     question sheet to fill and no errors to count on this side of it, so the
     screen asks for the score and nothing else — a page of empty counters
     invited an entry the association never gave us.
     A tajweed sitting is scored out of ten the same way. */
  const counted = type !== 'TAJWEED' && type !== 'ASSOCIATION';
  const anyCounter = errors !== '' || warnings !== '' || tajweedErrors !== '';

  /* Tajweed is entered out of 10 and has no error counters in the client's
     sheet, so the computed score only applies to the other four types. */
  const computedScore = !counted || !anyCounter ? null : scoreFromCounters(counts);
  const score = scoreOverride !== null && scoreOverride !== ''
    ? Number(scoreOverride)
    : computedScore;

  const suggestedPass = score !== null ? isPassingFor(type, score) : null;
  const passed = passOverride ?? suggestedPass;

  const suggestedPoints = useMemo(() => {
    if (!student || blocked) return 0;
    if (passed !== true) return 0;               // points follow a pass, §9
    return examPoints(student.track, type, pointsTable);  // null ⇒ TAJWEED, he types it
  }, [student, blocked, passed, type, pointsTable]);

  const points = pointsOverride !== null && pointsOverride !== ''
    ? Number(pointsOverride)
    : (suggestedPoints ?? 0);

  // a type change invalidates every override downstream of it
  useEffect(() => {
    if (pendingEdit) return;
    if (asLoaded && editing && type === editing.type) return;
    setScoreOverride(null); setPassOverride(null); setPointsOverride(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  /* Talqeen students are not offered at all. They have no level and no
     curriculum (§13.1), so a levelled exam on one of them is not a mistake to
     warn about after the fact — it is a choice that should never be on the
     list. The count of who was left out is stated below the field instead. */
  /* Every student, talqeen included. He sits association exams like anyone
     else — the client records their results — and leaving him off the list
     meant there was no way to enter one. What talqeen is exempt from is the
     POINTS (§13.1), and `examPoints` already returns zero for him, so the
     record can be kept without the exemption being touched. */
  /* Track first, then the name. A hundred and two names in one box is a
     search pretending to be a choice; he knows the track before the name. */
  const [track, setTrack] = useState<Track | null>(null);
  const eligible = useMemo(
    () => (track ? db.students.filter((s) => s.track === track) : [...db.students]),
    [db.students, track]);
  const talqeenCount = db.students.filter((s) => s.track === 'TALQEEN').length;

  const studentOptions = useMemo(() => eligible.map((s) => ({
    value: s.id,
    label: s.fullName,
    hint: [s.halaqaId ? shortName(db.halaqat.find((h) => h.id === s.halaqaId)?.teacher ?? '') : 'بلا حلقة',
           s.currentLevel !== null ? `المستوى ${s.currentLevel}` : 'بلا مستوى'].filter(Boolean).join(' · '),
  })).sort((a, b) => a.label.localeCompare(b.label, 'ar')), [eligible, db.halaqat]);

  const topicOptions = db.tajweedTopics.filter((t) => t.active)
    .map((t) => ({ value: t.name, label: t.name }));

  /* «يقترح النظام السور الداخلة في مستواه لتختار منها بدل الكتابة» — the
     level's own surahs first and marked as such, then the rest of the mushaf,
     because an examiner may well ask outside the level to test retention. */
  const surahOptions = useMemo(() => {
    const inLevel = new Set<string>();
    if (student?.track && levelNum !== null) {
      for (const d of db.curriculum) {
        if (d.track !== student.track || d.level !== levelNum) continue;
        if (d.fromSurah) inLevel.add(d.fromSurah);
        if (d.toSurah) inLevel.add(d.toSurah);
      }
    }
    return [
      ...[...inLevel].map((n) => ({ value: n, label: n, hint: 'في مستواه' })),
      ...SURAHS.map((s) => s.name).filter((n) => !inLevel.has(n))
        .map((n) => ({ value: n, label: n })),
    ];
  }, [db.curriculum, student, levelNum]);

  /* Level and juz come straight from the database when a student is chosen, and
     the record is worthless without them: the level is what tells us later which
     levels he has been examined on, and the juz count is what §4.8 gates
     association readiness on. So they are required, not merely suggested. */
  /* …but a tajweed sitting is examined on a RULE, not on a level or a number
     of ajza — the file records neither. Demanding them turned a two-field form
     into a four-field one and invented data the sheet never carried. */
  /* Talqeen has no level and no curriculum (§13.1), so neither field can be
     demanded of him — the same reasoning that exempts a tajweed sitting. */
  const levelled = type !== 'TAJWEED' && student?.track !== 'TALQEEN';
  /* An edit does not demand what the record never had: an imported sitting
     with a blank level, or «لم يحضر» with no score, is saved as it stands —
     the supervisor came to correct one thing, not to invent the rest. */
  const keepBlank = (f: 'level' | 'ajza' | 'score') => !!editing && editing[f] === null;
  const levelValid = !levelled || (level === '' && keepBlank('level'))
    || (levelNum !== null && levelNum >= LEVEL_MIN && levelNum <= LEVEL_MAX);
  const ajzaValid = !levelled || (ajza === '' && keepBlank('ajza')) || (ajza !== '' && Number(ajza) > 0);
  const scoreValid = (score === null && keepBlank('score'))
    || (score !== null && score >= 0 && score <= scoreMax(type));

  const valid = !!student && !blocked && takenOn !== ''
    && (type !== 'TAJWEED' || topics.length > 0)
    && levelValid && ajzaValid && scoreValid;

  /** What is still missing, named — a disabled button with no reason is a wall. */
  const missing = !student ? 'اختر الطالب'
    : type === 'TAJWEED' && topics.length === 0 ? 'اختر موضوع التجويد — أو أكثر'
    : !levelValid ? `المستوى مطلوب، بين ${LEVEL_MIN} و${LEVEL_MAX}`
    : !ajzaValid ? 'عدد الأجزاء مطلوب'
    : !scoreValid ? `الدرجة مطلوبة، ولا تتجاوز ${scoreMax(type)}`
    : null;

  const reset = () => {
    /* «سجّل اختبارًا آخر» after an edit is a NEW exam: leave the edit link,
       or the next save would write over the one just corrected. */
    if (editId) router.replace('/admin/exams/new');
    setStudentId(''); setType('BADGE_GOLDEN'); setTakenOn(isoDate(new Date()));
    setLevel(''); setAjza(''); setQuestions(freshRows());
    setErrorsOverride(null); setWarningsOverride(null); setTajweedOverride(null);
    setScoreOverride(null); setPassOverride(null); setPointsOverride(null);
    setPointsPaid(true); setTopics([]); setNote(''); setExaminer(''); setSaved(null);
  };

  const save = () => {
    if (!valid || !student) return;
    /* An edit keeps the record's identity: its id (the ledger points at it),
       when it was first written, where it came from, and — for the same
       student — the halaqa he sat it in, which a later move must not rewrite. */
    const same = editing && editing.studentId === student.id ? editing : null;
    const exam: Exam = {
      id: editing?.id ?? uid(),
      studentId: student.id,
      halaqaId: same ? same.halaqaId : student.halaqaId,
      track: same?.track ?? student.track,
      type,
      takenOn,
      level: levelled ? levelNum : null,
      ajza: levelled && ajza !== '' ? Number(ajza) : null,
      errors: counted ? counts.errors : null,
      warnings: counted ? counts.warnings : null,
      tajweedErrors: counted ? counts.tajweedErrors : null,
      score,
      passed,
      pointsAwarded: Math.max(0, Math.round(points)),
      pointsPaid: pointsPaid && points > 0,
      note: note.trim(),
      examiner: examiner.trim(),
      tajweedTopics: type === 'TAJWEED' ? topics : [],
      source: editing?.source ?? 'MANUAL',
      createdAt: editing?.createdAt ?? new Date().toISOString(),
    };
    store.saveExam(exam);
    /* The questions belong to the exam, so they are written with it and under
       its id. Blank rows never become records — an empty line is a line he did
       not use, not a question with no answer. A tajweed sitting has none. */
    store.setQuestions(exam.id, type === 'TAJWEED' ? [] : asked.map((q, i) => ({
      id: q.id, examId: exam.id, seq: i + 1,
      surah: q.surah.trim(), ayahFrom: q.ayahFrom.trim(), ayahTo: '',
      errors: Number(q.errors) || 0,
      warnings: Number(q.warnings) || 0,
      tajweedErrors: Number(q.tajweed) || 0,
      note: q.note.trim(),
    })));
    /* Settle the appointment in the same action. Without this the sitting is in
       the log and the booking is still «محجوز», so the overview goes on calling
       for a boy who has already been heard. */
    if (booking && !editing) store.closeBooking(booking.id, exam.id);
    const after = suggestionAfter(exam, exam.level);
    setSaved({ exam, studentName: student.fullName, nextLevel: after?.printLevel ?? null });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (!db.students.length) {
    return (
      <>
        <TopBar title="تسجيل اختبار" crumbs={['الاختبارات']} panelOpen={panelOpen}
          onOpenPanel={() => setPanelOpen(true)} />
        <div className="mx-auto max-w-column px-6 py-8">
          <Sheet className="rise">
            <Empty icon={ClipboardCheck} title="لا يوجد طلاب بعد"
              body="الاختبار يُسجَّل على طالب. ارفع ملفاتك من الصفحة الرئيسية أولًا."
              action={<Link href="/admin"><Btn variant="primary" size="lg">الصفحة الرئيسية</Btn></Link>} />
          </Sheet>
        </div>
      </>
    );
  }

  /* ── what happened after the save — §9's four automatic consequences ────── */
  if (saved) {
    return (
      <>
        <TopBar title="تسجيل اختبار" crumbs={['الاختبارات']} panelOpen={panelOpen}
          onOpenPanel={() => setPanelOpen(true)} />
        <div className="mx-auto max-w-column px-6 py-8">
          <Sheet className="rise border-ok-200 bg-ok-100/40">
            <div className="flex items-start gap-4">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ok-200 text-ok-700">
                <Check size={20} strokeWidth={2.4} />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-t1 text-ink-900">
                  {editing ? 'عُدِّل' : 'سُجِّل'} {EXAM_TYPE_AR[saved.exam.type as ExamType]} للطالب {saved.studentName}
                </h2>
                <p className="mt-1.5 text-base2 text-ink-700">
                  الدرجة <Num className="font-medium">{saved.exam.score}</Num> من{' '}
                  <Num>{scoreMax(saved.exam.type)}</Num> ·{' '}
                  {saved.exam.passed
                    ? <span className="font-medium text-ok-700">اجتاز</span>
                    : <span className="font-medium text-risk-700">لم يجتز</span>}
                  {saved.exam.pointsPaid && saved.exam.pointsAwarded > 0 && (
                    <> · أُضيفت <Num className="font-medium text-brand-800">{saved.exam.pointsAwarded}</Num>{' '}
                      {pointWord(saved.exam.pointsAwarded)} إلى رصيده</>
                  )}
                </p>
                {saved.exam.passed && saved.exam.pointsAwarded > 0 && !saved.exam.pointsPaid && (
                  <p className="mt-1 text-panel text-warn-700">
                    لم تُصرف نقاطه بعد — يظهر في تنبيه «اجتاز ولم تُصرف نقاطه».
                  </p>
                )}

                {/* «اجتاز ٢٦، المفروض أطبع له ٢٥» — his own sentence, §9 */}
                {saved.nextLevel !== null && (
                  <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-brand-200 bg-brand-50 px-4 py-3">
                    <FileText size={17} className="shrink-0 text-brand-800" />
                    <p className="min-w-0 flex-1 text-base2 text-ink-800">
                      اجتاز المستوى <Num className="font-medium">{saved.exam.level}</Num>، فالمفروض
                      أن تطبع له المستوى <Num className="font-medium text-brand-800">{saved.nextLevel}</Num>.
                    </p>
                    <Link href="/admin/plans"><Btn size="sm">طباعة الخطة</Btn></Link>
                  </div>
                )}

                {/* A passed GOLDEN badge does not advance anyone, so it gets no
                    print offer — §13.8: «الذهبي عند نصف المستوى، والماسي عند
                    المستوى كاملًا **ثم ينتقل الطالب إلى الجزء التالي**». Saying
                    so is better than saying nothing: without a line here the
                    supervisor is left wondering why the offer did not appear. */}
                {saved.exam.type === 'BADGE_GOLDEN' && saved.exam.passed && (
                  <p className="mt-3 rounded-lg bg-info-100 px-3.5 py-2.5 text-panel text-info-700">
                    الوسام الذهبي عند نصف المستوى، فلا ينتقل به الطالب —
                    يبقى على المستوى <Num className="font-medium">{saved.exam.level}</Num> حتى
                    يجتاز الوسام الماسي في اليوم الرابع والعشرين، وعندها تُطبع له ورقة المستوى التالي.
                  </p>
                )}

                {saved.exam.type === 'ASSOCIATION' && (
                  <p className="mt-3 text-panel text-ink-600">
                    اختبار جمعية — سيظهر الطالب مظلَّلًا في تقرير معلّمه.
                  </p>
                )}

                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <Btn variant="primary" icon={Plus} onClick={reset}>سجّل اختبارًا آخر</Btn>
                  <Btn icon={ArrowRight} onClick={() => router.push('/admin/exams')}>سجلّ الاختبارات</Btn>
                </div>
              </div>
            </div>
          </Sheet>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar title={editing ? 'تعديل اختبار' : 'تسجيل اختبار'} crumbs={['الاختبارات']}
        panelOpen={panelOpen} onOpenPanel={() => setPanelOpen(true)}
        action={<Link href="/admin/exams"><Btn>سجلّ الاختبارات</Btn></Link>} />

      <div className="mx-auto max-w-column px-6 py-8 pb-16">
        {/* Where this form came from, when it came from an appointment — so the
            prefilled fields are explained rather than merely surprising, and so
            he knows the booking will close itself when he saves. */}
        {editing && (
          <div className="rise mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-warn-200 bg-warn-100/50 px-4 py-3">
            <Pencil size={17} className="shrink-0 text-warn-700" />
            <p className="min-w-0 flex-1 text-base2 text-ink-800">
              تعديل اختبار مسجَّل في <Num>{formatDate(editing.takenOn)}</Num> — غيّر ما تريد ثم احفظ.
              إن تغيّرت النقاط صُحِّح رصيد الطالب بالفرق وحده.
            </p>
          </div>
        )}
        {booking && !editing && (
          <div className="rise mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-brand-200 bg-brand-50 px-4 py-3">
            <CalendarCheck size={17} className="shrink-0 text-brand-800" />
            <p className="min-w-0 flex-1 text-base2 text-ink-800">
              اختبار محجوز — عُبِّئت بياناته من الحجز، وكلها قابلة للتعديل.
              يُغلَق الحجز من نفسه عند الحفظ.
            </p>
            <Link href="/admin/exams/onsite"
              className="text-panel text-brand-800 hover:underline">قائمة الحجوزات</Link>
          </div>
        )}

        <Sheet className="rise mb-4">
          <SheetHead title="الطالب والاختبار"
            meta="اختر الطالب، فتظهر حلقته ومساره ومستواه من نفسها" />

          <div className="mb-4">
            <p className="mb-2 text-xs2 font-medium text-ink-600">المسار</p>
            <TrackPicker value={track} students={db.students}
              tracks={['SILVER', 'GOLDEN', 'TALQEEN']}
              onChange={(t) => { setTrack(t); setStudentId(''); }} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="اسم الطالب"
              hint={talqeenCount > 0
                ? `${talqeenCount} من طلاب التلقين ضمن القائمة — تُسجَّل اختباراتهم بلا مستوى ولا نقاط`
                : 'ابحث بالاسم'}>
              <Combobox value={studentId} onChange={setStudentId} options={studentOptions}
                placeholder="اختر الطالب" searchPlaceholder="ابحث بالاسم…"
                emptyText="لا طالب بهذا الاسم" />
            </Field>
            <Field label="التاريخ" hint="تاريخ اليوم افتراضيًا">
              {/* The site's calendar, not the operating system's — §7.2. */}
              <DateField value={takenOn} onChange={setTakenOn} label="تاريخ الاختبار" chrome="field" />
            </Field>
          </div>

          {/* what the student brings with him — filled, not asked */}
          {student && (
            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg bg-page px-4 py-3 text-panel">
              <span className="text-ink-600">الحلقة{' '}
                <span className="font-medium text-ink-900">{halaqa ? shortName(halaqa.teacher) : 'بلا حلقة'}</span>
              </span>
              <span className="text-ink-600">المعلّم{' '}
                <span className="font-medium text-ink-900">{halaqa?.teacher ?? '—'}</span>
              </span>
              <span className="text-ink-600">المسار{' '}
                <span className="font-medium text-ink-900">
                  {student.track ? { SILVER: 'فضي', GOLDEN: 'ذهبي', TALQEEN: 'تلقين', SPECIAL: 'خاص' }[student.track] : '—'}
                </span>
              </span>
            </div>
          )}

          {talqeen && (
            <div className="mt-4 flex items-start gap-2.5 rounded-lg border border-info-200 bg-info-100 px-4 py-3">
              <AlertTriangle size={17} className="mt-0.5 shrink-0 text-info-700" />
              <p className="text-base2 text-info-700">
                طالب تلقين: يُسجَّل اختباره ودرجته كاملةً، بلا مستوى ولا أجزاء ولا نقاط —
                القرار الأول في القسم ١٣ من الوثيقة.
              </p>
            </div>
          )}
        </Sheet>

        {student && (
          <>
            <Sheet className="rise mb-4">
              <SheetHead title="نوع الاختبار" />
              <div className="flex flex-wrap gap-2">
                {typeChoices.map((t) => (
                  <button key={t} onClick={() => setType(t)}
                    className={cx('rounded-lg border px-3.5 py-2 text-body transition-colors',
                      type === t
                        ? 'border-brand-700 bg-brand-50 font-medium text-brand-800'
                        : 'border-ink-200 text-ink-700 hover:border-ink-300 hover:bg-page')}>
                    {EXAM_TYPE_AR[t]}
                  </button>
                ))}
              </div>
              {type === 'MOCK' && (
                <p className="mt-3 rounded-lg bg-info-100 px-3.5 py-2.5 text-panel text-info-700">
                  الاختبار التجريبي بروفة قبل الجمعية، ولا نقاط عليه — القرار الثامن في القسم ١٣ من الوثيقة.
                </p>
              )}
              {type === 'TAJWEED' && (
                <div className="mt-4">
                  <Field label="مواضيع التجويد · مطلوب"
                    hint="اختر ما اختُبر عليه — أكثر من موضوع في الجلسة الواحدة. اكتب اسمًا جديدًا لإضافته.">
                    <TopicPicker chosen={topics} onChange={setTopics} options={topicOptions} />
                  </Field>
                </div>
              )}
            </Sheet>

            <Sheet className="rise mb-4">
              <SheetHead title={levelled ? 'المستوى والدرجة' : 'الدرجة'}
                meta={type === 'TAJWEED'
                  ? 'اختبار التجويد يُسجَّل بدرجة من ١٠ كما في ملفكم — بلا مستوى ولا أجزاء'
                  : type === 'ASSOCIATION'
                  ? 'اختبار الجمعية يُجرى عندهم وتُسجَّل درجته النهائية هنا — بلا أسئلة ولا عدّادات'
                  : 'الأسئلة تُجمَع في الإجماليّين، والإجماليّان يحسبان الدرجة — وكلها قابلة للتعديل'} />

              {levelled && <div className="grid gap-4 sm:grid-cols-2">
                <Field label="المستوى · مطلوب"
                  hint={`من قاعدة البيانات — بين ${LEVEL_MIN} و${LEVEL_MAX}`}>
                  <input className={cx(INPUT, !levelValid && level !== '' && 'border-risk-500')}
                    inputMode="numeric" value={level}
                    onChange={(e) => setLevel(clampDigits(e.target.value, LEVEL_MAX))} />
                </Field>
                <Field label="عدد الأجزاء · مطلوب"
                  hint={isMidJuz(student.track, levelNum)
                    ? 'هذا المستوى في منتصف جزء — والمقترح الجزء الذي يعمل عليه، وقابل للتعديل'
                    : 'يُقترح من المستوى، وقابل للتعديل'}>
                  <input className={cx(INPUT, !ajzaValid && ajza !== '' && 'border-risk-500')}
                    inputMode="numeric" value={ajza}
                    onChange={(e) => setAjza(clampDigits(e.target.value, 30))} />
                </Field>
              </div>}

              {/* The track's own ceiling is tighter than 60. A warning, not a
                  block: he may be entering history from a file we cannot judge. */}
              {levelled && levelValid && student.track && levelNum !== null
                && levelNum > (TRACK_MAX_LEVEL[student.track] ?? LEVEL_MAX) && (
                <p className="mt-3 rounded-lg bg-warn-100 px-3.5 py-2.5 text-panel text-warn-700">
                  المسار {student.track === 'GOLDEN' ? 'الذهبي' : 'الفضي'} ينتهي عند المستوى{' '}
                  <Num className="font-medium">{TRACK_MAX_LEVEL[student.track]}</Num>، فراجع الرقم قبل الحفظ.
                </p>
              )}

              {levelled && isMidJuz(student.track, levelNum) && (
                <p className="mt-3 rounded-lg bg-info-100 px-3.5 py-2.5 text-panel text-info-700">
                  المستوى <Num className="font-medium">{levelNum}</Num> في المسار الفضي يقع في منتصف جزء —
                  يقابله <Num className="font-medium">{ajzaExact(student.track, levelNum)}</Num> جزءًا،
                  والمقترح <Num className="font-medium">{ajzaForExam(student.track, levelNum)}</Num> وهو
                  الجزء الذي يعمل عليه. عدّله إن اختُبر على غيره.
                </p>
              )}

              {/* ── الأسئلة ─────────────────────────────────────────────────
                  One line per question, and the two counters that decide the
                  score counted where they happened. The totals underneath are
                  their sum, so the arithmetic is on screen rather than in his
                  head — and the questions are kept, so next time he can avoid
                  «أن تُعيد عليه المواضع نفسها». */}
              {counted && (
                <div className="mt-5">
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-xs2 font-medium text-ink-600">أسئلة الاختبار</span>
                    <span className="text-micro text-ink-500">
                      {asked.length === 0
                        ? 'اترك الأسطر فارغة إن كنت تسجّل الإجمالي وحده'
                        : <><Num className="font-medium text-ink-800">{asked.length}</Num> سؤالًا مُدخلًا</>}
                    </span>
                  </div>

                  <div className="overflow-x-auto rounded-xl border border-ink-200">
                    <table className="w-full min-w-[52rem] border-collapse text-body">
                      <thead>
                        <tr className="border-b border-ink-200 bg-page/50 text-cap text-ink-500">
                          {['#', 'السورة', 'من آية', 'الأخطاء', 'التنبيهات', 'تجويد', 'ملاحظة', ''].map((h) => (
                            <th key={h} className="px-2.5 py-2.5 text-start font-medium">{h}</th>))}
                        </tr>
                      </thead>
                      <tbody>
                        {questions.map((q, i) => (
                          <tr key={q.id} className="border-b border-ink-150 last:border-0">
                            <td className="px-2.5 py-2 text-panel text-ink-500"><Num>{i + 1}</Num></td>
                            <td className="min-w-[10rem] px-1.5 py-1.5">
                              <Combobox value={q.surah} onChange={(v) => patchQuestion(q.id, { surah: v })}
                                options={surahOptions} creatable createLabel="سورة"
                                placeholder="السورة" searchPlaceholder="اكتب اسم السورة…" />
                            </td>
                            <td className="w-24 px-1.5 py-1.5">
                              <input className={cx(INPUT, 'h-9 px-2 text-panel')} inputMode="numeric"
                                value={q.ayahFrom} placeholder="الآية"
                                onChange={(e) => patchQuestion(q.id, { ayahFrom: e.target.value.replace(/[^\d]/g, '') })} />
                            </td>
                            {/* Tapped, never typed — the same counters as the
                                on-site sheet, for the same reason: he is
                                listening, and a hand that is following a
                                recitation cannot go hunting for a keyboard. */}
                            {(['errors', 'warnings', 'tajweed'] as const).map((f) => (
                              <td key={f} className="px-1.5 py-1.5">
                                <div className="flex items-center gap-1">
                                  <button type="button"
                                    onClick={() => patchQuestion(q.id, { [f]: String((Number(q[f]) || 0) + 1) })}
                                    aria-label={`زيادة ${COUNTER_AR[f]} للسؤال ${i + 1}`}
                                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-ink-100 text-ink-700 transition-colors hover:bg-brand-100 hover:text-brand-800 active:scale-95">
                                    <Plus size={16} strokeWidth={2.4} />
                                  </button>
                                  <span className={cx('w-6 text-center font-display text-lg2',
                                    Number(q[f]) > 0 ? 'text-ink-900' : 'text-ink-300')}>
                                    <Num>{Number(q[f]) || 0}</Num>
                                  </span>
                                  <button type="button" disabled={!(Number(q[f]) > 0)}
                                    onClick={() => patchQuestion(q.id, { [f]: String(Math.max(0, (Number(q[f]) || 0) - 1)) })}
                                    aria-label={`إنقاص ${COUNTER_AR[f]} للسؤال ${i + 1}`}
                                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-ink-100 hover:text-ink-800 active:scale-95 disabled:opacity-30">
                                    <Minus size={16} strokeWidth={2.4} />
                                  </button>
                                </div>
                              </td>
                            ))}
                            <td className="min-w-[10rem] px-1.5 py-1.5">
                              <input className={cx(INPUT, 'h-9 px-2 text-panel')} value={q.note}
                                placeholder="…"
                                onChange={(e) => patchQuestion(q.id, { note: e.target.value })} />
                            </td>
                            <td className="px-1.5 py-1.5 text-end">
                              {questions.length > 1 && (
                                <button type="button" onClick={() => dropQuestion(q.id)}
                                  title="حذف السؤال" aria-label={`حذف السؤال ${i + 1}`}
                                  className="rounded p-1.5 text-ink-400 transition-colors hover:bg-risk-100 hover:text-risk-700">
                                  <Trash2 size={15} />
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <button type="button" onClick={() => setQuestions((r) => [...r, blankRow()])}
                    className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-ink-300 px-3 py-2.5 text-panel text-ink-600 transition-colors hover:border-brand-400 hover:bg-brand-50 hover:text-brand-800">
                    <Plus size={16} strokeWidth={2.2} /> إضافة سؤال
                  </button>
                </div>
              )}

              {counted && (
                <div className="mt-5 grid gap-4 sm:grid-cols-3">
                  {([
                    ['إجمالي الأخطاء', errors, setErrorsOverride, '٢ درجة لكل خطأ', true],
                    ['إجمالي التنبيهات', warnings, setWarningsOverride, 'نصف درجة لكل تنبيه', true],
                    ['الأخطاء التجويدية', tajweedErrors, setTajweedOverride, 'درجة واحدة لكل خطأ', true],
                  ] as const).map(([label, val, set, hint, summed]) => (
                    <Field key={label} label={label}
                      hint={summed && asked.length > 0
                        ? `مجموع الأسئلة — اكتب فوقه لتتجاوزه · ${hint}`
                        : hint}>
                      <input className={INPUT} inputMode="numeric" value={val} placeholder="0"
                        onChange={(e) => { set(e.target.value.replace(/[^\d]/g, '')); setScoreOverride(null); }} />
                    </Field>
                  ))}
                </div>
              )}

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Field label={`الدرجة النهائية من ${scoreMax(type)}`}
                  hint={computedScore !== null && scoreOverride === null
                    ? 'محسوبة من العدّادات — اكتب فوقها لتتجاوزها'
                    : undefined}>
                  <input className={INPUT} inputMode="decimal"
                    value={scoreOverride ?? (computedScore !== null ? String(computedScore) : '')}
                    onChange={(e) => {
                      setScoreOverride(clampDigits(e.target.value, scoreMax(type), { decimal: true }));
                      setPassOverride(null);
                    }}
                    placeholder={type === 'TAJWEED' ? '٨' : '١٠٠'} />
                </Field>

                <div>
                  <span className="mb-1.5 block text-xs2 font-medium text-ink-600">النتيجة</span>
                  <div className="inline-flex rounded-md border border-ink-200 bg-paper p-0.5">
                    {([[true, 'اجتاز'], [false, 'لم يجتز']] as const).map(([v, label]) => (
                      <button key={label} type="button" onClick={() => setPassOverride(v)}
                        className={cx('h-9 rounded px-4 text-body font-medium transition-colors',
                          passed === v
                            ? (v ? 'bg-ok-100 text-ok-700' : 'bg-risk-100 text-risk-700')
                            : 'text-ink-600 hover:bg-ink-100')}>
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="mt-1 text-micro text-ink-500">
                    {score === null
                      ? 'أدخل الدرجة أولًا'
                      : passOverride === null
                        ? `مقترحة من الدرجة — حدّ النجاح ${passMarkFor(type)}`
                        : 'تجاوزتَ الاقتراح يدويًا'}
                  </p>
                </div>
              </div>
            </Sheet>

            <Sheet className="rise mb-4">
              <SheetHead title="نقاط التحفيز"
                meta="تُقترح من جدول القسم الثامن حسب نوع الاختبار ومسار الطالب" />

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="النقاط"
                  hint={suggestedPoints === null
                    ? 'اختبار التجويد يأخذ رقمًا حرًّا كما في ملفكم'
                    : passed !== true ? 'لا نقاط دون اجتياز' : undefined}>
                  <input className={INPUT} inputMode="numeric"
                    value={pointsOverride ?? String(suggestedPoints ?? '')}
                    onChange={(e) => setPointsOverride(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="0" />
                </Field>

                <label className={cx('flex cursor-pointer items-start gap-2.5 self-end rounded-lg px-3.5 py-3 text-panel transition-colors',
                  pointsPaid && points > 0 ? 'bg-brand-50' : 'bg-page')}>
                  <input type="checkbox" checked={pointsPaid} disabled={points <= 0}
                    onChange={(e) => setPointsPaid(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 rounded-sm border-ink-300 accent-brand-800 disabled:opacity-40" />
                  <span className="text-ink-700">
                    <strong className="text-ink-900">صُرفت.</strong>{' '}
                    {points > 0
                      ? <>تُضاف <Num className="font-medium text-brand-800">{points}</Num>{' '}
                          {pointWord(points)} إلى رصيده مع الحفظ، في الحركة نفسها.</>
                      : 'لا نقاط على هذا الاختبار.'}
                  </span>
                </label>
              </div>
            </Sheet>

            <Sheet className="rise mb-4">
              <SheetHead title="ملاحظات" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="ملاحظة" hint="نصّ حرّ، مثل «عنده ضعف في المدّ»">
                  <input className={INPUT} value={note} onChange={(e) => setNote(e.target.value)} />
                </Field>
                <Field label="اسم المختبِر" hint="خاصةً في اختبارات الجمعية">
                  <input className={INPUT} value={examiner} onChange={(e) => setExaminer(e.target.value)} />
                </Field>
              </div>
            </Sheet>

            <div className="rise sticky bottom-0 -mx-6 flex items-center justify-between gap-4 border-t border-ink-150 bg-page/90 px-6 py-3.5 backdrop-blur-md">
              <p className="text-panel text-ink-500">
                {valid
                  ? <>جاهز للحفظ{points > 0 && pointsPaid && <> — ومعه <Coins size={13} className="inline" />{' '}
                      <Num className="font-medium text-brand-800">{points}</Num> {pointWord(points)}</>}</>
                  : missing}
              </p>
              <Btn variant="primary" size="lg" icon={Check} onClick={save} disabled={!valid}>
                {editing ? 'حفظ التعديل' : 'حفظ الاختبار'}
              </Btn>
            </div>
          </>
        )}
      </div>
    </>
  );
}

/* ── tajweed topics ───────────────────────────────────────────────────────
   One sitting, several rules. A single-choice box forced the examiner either
   to record only one of them or to open the form again for the same student on
   the same day — and the second reading is a different exam, which it was not.
   Chosen topics stay visible as removable chips; a name not on the list is
   added by typing it, because the list of rules is the examiner's, not ours. */
function TopicPicker({ chosen, onChange, options }: {
  chosen: string[];
  onChange: (v: string[]) => void;
  options: { value: string; label: string }[];
}) {
  const [pick, setPick] = useState('');
  const add = (name: string) => {
    const n = name.trim();
    if (!n || chosen.includes(n)) { setPick(''); return; }
    /* A topic typed here is a topic the halaqa uses, so it joins the list for
       next time rather than living inside this one exam. */
    if (!options.some((o) => o.value === n)) {
      store.upsertTajweedTopic({ id: uid(), name: n, active: true });
    }
    onChange([...chosen, n]);
    setPick('');
  };

  const remaining = options.filter((o) => !chosen.includes(o.value));

  return (
    <div>
      <Combobox value={pick} onChange={add} options={remaining}
        creatable createLabel="موضوع جديد"
        placeholder={chosen.length ? 'أضف موضوعًا آخر' : 'اختر الموضوع'}
        searchPlaceholder="ابحث أو اكتب موضوعًا جديدًا…"
        emptyText={options.length ? 'اختير كل المواضيع' : 'لا مواضيع بعد — اكتب اسم الموضوع'} />

      {chosen.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-2">
          {chosen.map((t) => (
            <li key={t}>
              <button type="button" onClick={() => onChange(chosen.filter((x) => x !== t))}
                className="group flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 py-1.5 pe-2 ps-3 text-panel text-brand-800 transition-colors hover:border-risk-200 hover:bg-risk-100 hover:text-risk-700">
                {t}
                <X size={13} className="opacity-60 transition-opacity group-hover:opacity-100" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function Page() {
  return <Suspense><RecordExam /></Suspense>;
}
