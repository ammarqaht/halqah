'use client';
/* حالة الطلب — بالهوية وتاريخ الميلاد معًا. */
import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Clock, Loader2, X } from 'lucide-react';
import { LogoFull } from '@/components/Logo';
import { MedadFoot } from '@/components/MedadFoot';
import { Num } from '@/components/Num';
import { INPUT } from '@/components/ui';
import { cx } from '@/lib/cx';
import { digitsOnly } from '@/lib/join';
import { BirthDatePicker } from './BirthDatePicker';

type Result = {
  status: 'PENDING' | 'APPROVED' | 'REJECTED'; firstName: string;
  loginNo: string | null; halaqa: string | null; note: string;
};

export function JoinStatus() {
  const [nationalId, setNationalId] = useState('');
  const [birthDate, setBirthDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [r, setR] = useState<Result | null>(null);
  const ready = nationalId.length === 10 && /^\d{4}-\d{2}-\d{2}$/.test(birthDate);

  const go = async () => {
    if (!ready || busy) return;
    setBusy(true); setErr(''); setR(null);
    try {
      const res = await fetch('/api/join/status', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nationalId, birthDate }) });
      const b = await res.json().catch(() => ({}));
      if (res.ok) setR(b); else setErr(b.error ?? 'تعذّر الاستعلام.');
    } catch { setErr('تعذّر الاتصال. تأكّد من الشبكة ثم أعد المحاولة.'); }
    setBusy(false);
  };

  const tone = r?.status === 'APPROVED' ? 'ok' : r?.status === 'REJECTED' ? 'risk' : 'brand';
  return (
    <div className="min-h-screen bg-page">
      <main className="mx-auto w-full max-w-[28rem] px-5 py-10">
        <div className="flex items-center justify-between">
          <LogoFull height={44} />
          <Link href="/register" className="inline-flex min-h-11 items-center gap-1 text-panel text-ink-600 hover:text-brand-800">
            <ArrowRight size={15} /> التسجيل
          </Link>
        </div>
        <h1 className="mt-8 font-display text-d2 text-ink-900">حالة طلب التسجيل</h1>
        <p className="mt-1.5 text-base2 text-ink-500">اكتب هوية الطالب وتاريخ ميلاده كما في الطلب.</p>

        <form className="mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); go(); }}>
          <label className="block">
            <span className="mb-1.5 block text-xs2 font-medium text-ink-700">رقم الهوية أو الإقامة</span>
            <input className={cx(INPUT, 'tabular-nums')} inputMode="numeric" dir="ltr" value={nationalId}
              onChange={(e) => setNationalId(digitsOnly(e.target.value).slice(0, 10))} placeholder="1xxxxxxxxx" />
          </label>
          <div role="group" aria-labelledby="bd-label">
            <span id="bd-label" className="mb-1.5 block text-xs2 font-medium text-ink-700">تاريخ الميلاد</span>
            <BirthDatePicker value={birthDate} onChange={setBirthDate} />
          </div>
          <button type="submit" disabled={!ready || busy}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-brand-800 text-base2 font-medium text-white hover:bg-brand-900 disabled:opacity-50">
            {busy && <Loader2 size={17} className="animate-spin" />} اعرض الحالة
          </button>
        </form>

        {err && <p role="alert" className="mt-4 rounded-lg bg-risk-100 px-4 py-3 text-body text-risk-700">{err}</p>}

        {r && (
          <section className={cx('mt-6 rounded-xl border p-5',
            tone === 'ok' ? 'border-ok-200 bg-ok-100' : tone === 'risk' ? 'border-risk-200 bg-risk-100' : 'border-brand-200 bg-brand-50')}>
            <p className="flex items-center gap-2 font-display text-h3 text-ink-900">
              {r.status === 'APPROVED' ? <Check size={18} className="text-ok-700" />
                : r.status === 'REJECTED' ? <X size={18} className="text-risk-700" />
                : <Clock size={18} className="text-brand-800" />}
              {r.status === 'APPROVED' ? `قُبل طلبك يا ${r.firstName}`
                : r.status === 'REJECTED' ? 'لم يُقبل الطلب' : 'طلبك عند المشرف'}
            </p>
            {r.status === 'APPROVED' && r.halaqa && (
              <p className="mt-1 text-body text-ink-700">حلقتك: حلقة {r.halaqa}</p>
            )}
            {r.status === 'REJECTED' && r.note && <p className="mt-1 text-body text-ink-700">{r.note}</p>}
            {r.loginNo && (
              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-lg bg-paper p-3">
                  <p className="text-micro text-ink-500">رقم الدخول</p>
                  <p className="font-display text-t1 tracking-[.1em] text-brand-900" dir="ltr"><Num>{r.loginNo}</Num></p>
                </div>
                <div className="rounded-lg bg-paper p-3">
                  <p className="text-micro text-ink-500">كلمة المرور</p>
                  <p className="mt-1 text-body font-medium text-ink-900">رقم هويتك</p>
                </div>
              </div>
            )}
            {r.status === 'APPROVED' && (
              <Link href={`/student/login?u=${r.loginNo ?? ''}`}
                className="mt-4 flex h-11 items-center justify-center rounded-lg bg-brand-800 text-body font-medium text-white hover:bg-brand-900">
                ادخل المنصة
              </Link>
            )}
          </section>
        )}
        <MedadFoot className="pt-10" />
      </main>
    </div>
  );
}
