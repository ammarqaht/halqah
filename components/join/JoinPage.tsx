'use client';
/* ─────────────────────────────────────────────────────────────────────────────
   التسجيل — صفحة عامّة لوليّ الأمر.

   «اذا قدرت تخليها صفحة تسجيل عامة تعرف عن الحلقة وشعارها وموقعها في اي حي كم
   حلقة وكم طالب وفيه مسارين وشرح بسيط عن المسارين ثم التسجيل، بس مابيه مليان
   معلومات» (ديسمبر ٢٠٢٦).

   So: one deep band that says who we are, three numbers, two tracks in a line
   each — and then the form, which is what he came for. Nothing he has to read
   twice.

   And on success he is TOLD his number and his password on the spot: «اهم شي
   تعطي الطالب رقم وباسوورده وتعلمه وش باسوورده الي هو هويته». The number is
   reserved for him now and starts working when a supervisor accepts him.
   ───────────────────────────────────────────────────────────────────────── */
import { cloneElement, isValidElement, useId, useState, type ReactElement } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, BookOpenText, Check, Loader2, MapPin, Mic2, Users, Layers, KeyRound,
} from 'lucide-react';
import { LogoFull } from '@/components/Logo';
import { Lattice } from '@/components/Lattice';
import { MedadFoot } from '@/components/MedadFoot';
import { Num } from '@/components/Num';
import { INPUT } from '@/components/ui';
import { cx } from '@/lib/cx';
import { MOSQUE, NEIGHBOURHOOD } from '@/content/student';
import { GRADES_BY_STAGE, STAGES } from '@/lib/types';
import {
  EMPTY_JOIN, digitsOnly, validateJoin, type JoinErrors, type JoinInput,
} from '@/lib/join';
import { BirthDatePicker } from './BirthDatePicker';

type Done = { loginNo: string; firstName: string; again?: boolean };

export function JoinPage({ halaqat, students, timeSlot }: {
  halaqat: number; students: number; timeSlot: string;
}) {
  const [done, setDone] = useState<Done | null>(null);

  return (
    <div className="min-h-screen bg-page">
      <Hero halaqat={halaqat} students={students} timeSlot={timeSlot} compact={!!done} />
      <main className="relative z-10 mx-auto -mt-10 w-full max-w-[40rem] px-4 pb-6 sm:px-6">
        {done ? <Success done={done} /> : (
          <>
            <Tracks />
            <JoinForm onDone={setDone} />
          </>
        )}
        <MedadFoot className="pt-10" />
      </main>
    </div>
  );
}

/* ── من نحن ─────────────────────────────────────────────────────────────── */
function Hero({ halaqat, students, timeSlot, compact }: {
  halaqat: number; students: number; timeSlot: string; compact: boolean;
}) {
  return (
    <header className="relative overflow-hidden bg-brand-900 text-white">
      <Lattice className="pointer-events-none absolute inset-0 h-full w-full text-white" opacity={0.07} />
      <div className="pointer-events-none absolute -start-32 -top-32 h-[26rem] w-[26rem] rounded-full bg-white/[.035]" />
      <div className={cx('relative mx-auto w-full max-w-[40rem] px-5 sm:px-6', compact ? 'pb-16 pt-8' : 'pb-20 pt-10')}>
        <div className="flex items-center justify-between gap-4">
          <LogoFull height={48} white />
          <Link href="/student/login"
            className="press inline-flex h-11 items-center rounded-lg border border-white/20 px-4 text-panel text-white/85 transition-colors hover:border-white/50 hover:text-white">
            دخول طالب
          </Link>
        </div>

        {!compact && (
          <>
            <p className="mt-10 text-micro uppercase tracking-[.16em] text-brand-200">التسجيل مفتوح</p>
            <h1 className="mt-2 font-display text-d2 leading-[1.5] sm:text-d1">
              سجّل ابنك في حلقات {MOSQUE}
            </h1>
            <p className="mt-3 flex items-center gap-1.5 text-base2 text-white/75">
              <MapPin size={16} strokeWidth={1.9} className="text-brand-300" />
              {NEIGHBOURHOOD} — بعد صلاة {timeSlot}
            </p>

            <dl className="mt-8 grid grid-cols-3 divide-x divide-x-reverse divide-white/12 rounded-xl border border-white/12 bg-white/[.04]">
              <Fact icon={Layers} n={halaqat} label="حلقات" />
              <Fact icon={Users} n={students} label="طالبًا" />
              <Fact icon={BookOpenText} n={2} label="مساران" />
            </dl>
          </>
        )}
      </div>
    </header>
  );
}

function Fact({ icon: Ico, n, label }: { icon: typeof Users; n: number; label: string }) {
  return (
    <div className="flex flex-col items-center gap-1 px-2 py-4">
      <Ico size={16} strokeWidth={1.8} className="text-brand-300" />
      <dd className="font-display text-t1 leading-none text-white">{n ? <Num>{n}</Num> : '—'}</dd>
      <dt className="text-micro text-white/65">{label}</dt>
    </div>
  );
}

/* ── المساران ───────────────────────────────────────────────────────────────
   «تلقين و تحفيظ (يندرج تحتها الفضي والذهبي)» — the client's own grouping. */
function Tracks() {
  const items = [
    { icon: Mic2, title: 'التلقين', body: 'للصغار قبل إتقان القراءة: يقرأ المعلم والطالب يردّد خلفه حتى يحفظ.' },
    { icon: BookOpenText, title: 'التحفيظ', body: 'حفظ بخطة يومية: درس جديد ومراجعة صغرى وكبرى، بمستويين: الفضي والذهبي.' },
  ];
  return (
    <section aria-label="المساران" className="grid gap-3 sm:grid-cols-2">
      {items.map((t) => (
        <div key={t.title} className="rounded-xl border border-ink-150 bg-paper p-4 shadow-card">
          <div className="flex items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-800">
              <t.icon size={16} strokeWidth={1.9} />
            </span>
            <h2 className="font-display text-h3 text-ink-900">مسار {t.title}</h2>
          </div>
          <p className="mt-2 text-body leading-relaxed text-ink-600">{t.body}</p>
        </div>
      ))}
    </section>
  );
}

/* ── النموذج ─────────────────────────────────────────────────────────────── */
function JoinForm({ onDone }: { onDone: (d: Done) => void }) {
  const [d, setD] = useState<JoinInput>(EMPTY_JOIN);
  const [errors, setErrors] = useState<JoinErrors>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = <K extends keyof JoinInput>(k: K, v: JoinInput[K]) => {
    setD((x) => ({ ...x, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const scrollToError = () => setTimeout(() =>
    document.querySelector('[data-err="1"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30);

  const submit = async () => {
    if (busy) return;
    const e = validateJoin(d);
    setErrors(e); setErr('');
    if (Object.keys(e).length) { scrollToError(); return; }
    setBusy(true);
    try {
      const res = await fetch('/api/join', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
      const body = await res.json().catch(() => ({}));
      if (res.ok) { onDone({ loginNo: body.loginNo, firstName: body.firstName, again: !!body.again }); window.scrollTo({ top: 0 }); return; }
      if (body.errors) { setErrors(body.errors); scrollToError(); }
      else setErr(body.error ?? 'تعذّر إرسال الطلب. حاول مرة أخرى.');
    } catch {
      setErr('تعذّر الاتصال. تأكّد من الشبكة ثم أعد المحاولة.');
    }
    setBusy(false);
  };

  const grades = GRADES_BY_STAGE[d.stage] ?? [];

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); submit(); }} className="mt-5 space-y-4">
      <Card n={1} title="بيانات الطالب">
        <Row label="الاسم رباعيًّا" error={errors.fullName}>
          <input className={INPUT} value={d.fullName} autoComplete="name"
            onChange={(e) => set('fullName', e.target.value)} placeholder="الاسم واسم الأب والجد والعائلة" />
        </Row>
        <Row label="رقم الهوية أو الإقامة" error={errors.nationalId} hint="وهو كلمة مرور الطالب في المنصة.">
          <input className={cx(INPUT, 'tabular-nums')} inputMode="numeric" dir="ltr" value={d.nationalId}
            onChange={(e) => set('nationalId', digitsOnly(e.target.value).slice(0, 10))} placeholder="1xxxxxxxxx" />
        </Row>
        <Row group label="تاريخ الميلاد (ميلادي)" error={errors.birthDate}>
          <BirthDatePicker value={d.birthDate} onChange={(v) => set('birthDate', v)} />
        </Row>
      </Card>

      <Card n={2} title="الدراسة">
        <Row group label="المرحلة الدراسية" error={errors.stage}>
          <Chips options={[...STAGES]} value={d.stage}
            onPick={(v) => { setD((x) => ({ ...x, stage: v, grade: '' })); setErrors((e) => ({ ...e, stage: undefined })); }} />
        </Row>
        {d.stage && (
          <Row group label="الصف الدراسي" error={errors.grade}>
            <Chips options={grades} value={d.grade} onPick={(v) => set('grade', v)} />
          </Row>
        )}
      </Card>

      <Card n={3} title="التواصل">
        <Row label="رقم جوال وليّ الأمر" error={errors.guardianPhone}>
          <input className={cx(INPUT, 'tabular-nums')} inputMode="tel" dir="ltr" value={d.guardianPhone}
            autoComplete="tel" placeholder="05xxxxxxxx"
            onChange={(e) => set('guardianPhone', digitsOnly(e.target.value).slice(0, 12))} />
        </Row>
      </Card>

      {err && (
        <p role="alert" className="rounded-lg border border-risk-200 bg-risk-100 px-4 py-3 text-body text-risk-700">{err}</p>
      )}

      <button type="submit" disabled={busy}
        className="press flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-800 text-base2 font-medium text-white shadow-card transition-colors hover:bg-brand-900 disabled:opacity-60">
        {busy ? <Loader2 size={18} className="animate-spin" /> : null}
        {busy ? 'جارٍ الإرسال…' : 'إرسال طلب التسجيل'}
        {!busy && <ArrowLeft size={17} strokeWidth={2} />}
      </button>

      <p className="text-center text-panel text-ink-500">
        سجّلت من قبل؟{' '}
        <Link href="/register/status" className="inline-flex min-h-11 items-center font-medium text-brand-800 underline-offset-4 hover:underline">
          اعرف حالة طلبك
        </Link>
      </p>
    </form>
  );
}

function Card({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-ink-150 bg-paper p-5 shadow-card sm:p-6">
      <div className="mb-4 flex items-center gap-2.5">
        <span className="grid h-6 w-6 place-items-center rounded-full bg-brand-800 text-2xs font-medium text-white">
          <Num>{n}</Num>
        </span>
        <h2 className="font-display text-h3 text-ink-900">{title}</h2>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Row({ label, hint, error, group, children }: {
  label: string; hint?: string; error?: string; group?: boolean; children: React.ReactNode;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error || hint;
  /* A single field gets a real <label for>; a set of chips or selects is a
     named group instead. Either way the error or hint is described-by. */
  const field = !group && isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id, 'aria-invalid': error ? true : undefined, 'aria-describedby': note ? noteId : undefined })
    : children;
  return (
    <div data-err={error ? '1' : undefined}>
      {group
        ? <span id={`${id}-l`} className="mb-1.5 block text-xs2 font-medium text-ink-700">{label}</span>
        : <label htmlFor={id} className="mb-1.5 block text-xs2 font-medium text-ink-700">{label}</label>}
      {group
        ? <div role="group" aria-labelledby={`${id}-l`} aria-describedby={note ? noteId : undefined}>{field}</div>
        : field}
      {error ? <p id={noteId} role="alert" className="mt-1.5 text-xs2 text-risk-700">{error}</p>
        : hint ? <p id={noteId} className="mt-1.5 text-micro text-ink-500">{hint}</p> : null}
    </div>
  );
}

function Chips({ options, value, onPick }: { options: string[]; value: string; onPick: (v: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o === value;
        return (
          <button key={o} type="button" onClick={() => onPick(o)} aria-pressed={on}
            className={cx('press flex h-11 items-center gap-1.5 rounded-lg border px-3.5 text-body transition-colors',
              on ? 'border-brand-700 bg-brand-100 font-medium text-brand-900'
                 : 'border-ink-200 bg-paper text-ink-700 hover:border-ink-300')}>
            {on && <Check size={14} strokeWidth={2.2} />}
            {o}
          </button>
        );
      })}
    </div>
  );
}

/* ── وصل الطلب ───────────────────────────────────────────────────────────── */
function Success({ done }: { done: Done }) {
  return (
    <section className="rounded-2xl border border-ink-150 bg-paper p-6 text-center shadow-card sm:p-8">
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-ok-100 text-ok-700">
        <Check size={28} strokeWidth={2.2} />
      </span>
      <h1 className="mt-4 font-display text-t1 text-ink-900">
        {done.again ? 'طلبك عندنا من قبل' : 'وصل طلبك'}{done.firstName ? ` يا ${done.firstName}` : ''}
      </h1>
      <p className="mt-2 text-base2 text-ink-600">
        يراجعه المشرف ويحدّد حلقتك. احفظ بيانات دخولك:
      </p>

      <div className="mt-6 grid gap-3 text-start sm:grid-cols-2">
        <div className="rounded-xl border border-brand-200 bg-brand-50 p-4">
          <p className="flex items-center gap-1.5 text-micro text-brand-800"><Users size={13} /> رقم الدخول</p>
          <p className="mt-1 font-display text-d1 leading-none tracking-[.12em] text-brand-900" dir="ltr">
            <Num>{done.loginNo}</Num>
          </p>
        </div>
        <div className="rounded-xl border border-ink-150 bg-page p-4">
          <p className="flex items-center gap-1.5 text-micro text-ink-600"><KeyRound size={13} /> كلمة المرور</p>
          <p className="mt-2 text-h3 font-medium text-ink-900">رقم هويتك</p>
          <p className="mt-0.5 text-micro text-ink-500">الذي كتبته في الطلب</p>
        </div>
      </div>

      <ol className="mt-6 space-y-2.5 text-start">
        {[
          { t: 'أرسلت الطلب', on: 'done' },
          { t: 'يقبله المشرف ويسندك إلى حلقة', on: 'now' },
          { t: 'تدخل المنصة برقمك وهويتك', on: '' },
        ].map((s) => (
          <li key={s.t} className="flex items-center gap-2.5 text-body">
            <span className={cx('h-2.5 w-2.5 shrink-0 rounded-full',
              s.on === 'done' ? 'bg-ok-500' : s.on === 'now' ? 'bg-brand-700 ring-4 ring-brand-100' : 'bg-ink-200')} />
            <span className={s.on ? 'text-ink-900' : 'text-ink-500'}>{s.t}</span>
          </li>
        ))}
      </ol>

      <p className="mt-6 rounded-lg bg-warn-100 px-4 py-2.5 text-panel text-warn-700">
        صوّر هذه الشاشة. الرقم لا يعمل حتى يُقبل الطلب.
      </p>

      <div className="mt-6 flex flex-col gap-2 sm:flex-row">
        <Link href="/register/status"
          className="press flex h-11 items-center sm:flex-1 justify-center rounded-lg border border-ink-200 bg-paper text-body font-medium text-ink-800 hover:bg-ink-100">
          حالة الطلب
        </Link>
        <a href="/register"
          className="press flex h-11 items-center sm:flex-1 justify-center rounded-lg bg-brand-800 text-body font-medium text-white hover:bg-brand-900">
          تسجيل طالب آخر
        </a>
      </div>
    </section>
  );
}
