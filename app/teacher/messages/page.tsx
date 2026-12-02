'use client';
/* مراسلة — «امكانية ارسال رسالة خاصة داخل النظام ل جميع المشرفين، مشرف معين،
   لجميع الطلاب، طالب معين» (client, Dec 2026).

   Four choices, in the order he said them. The students are his own halaqa's —
   the server resolves them, not this page. What he sent stays listed below. */
import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Send } from 'lucide-react';
import { Num } from '@/components/Num';
import { Combobox } from '@/components/Combobox';
import { cx } from '@/lib/cx';

type To = 'ADMINS_ALL' | 'ADMIN' | 'STUDENTS_ALL' | 'STUDENT';
type Payload = {
  admins: { id: string; fullName: string }[];
  students: { id: string; fullName: string }[];
  sent: { id: string; body: string; to: string; at: string; n: number }[];
};

const CARD = 'rounded-2xl border border-ink-150 bg-paper shadow-soft';
const CHOICES: { id: To; label: string }[] = [
  { id: 'ADMINS_ALL', label: 'كل المشرفين' },
  { id: 'ADMIN', label: 'مشرف بعينه' },
  { id: 'STUDENTS_ALL', label: 'كل طلابي' },
  { id: 'STUDENT', label: 'طالب بعينه' },
];
const MAX = 500;

export default function TeacherMessages() {
  const [d, setD] = useState<Payload | null>(null);
  const [to, setTo] = useState<To>('ADMINS_ALL');
  const [id, setId] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState(0);

  const load = useCallback(() => {
    fetch('/api/teacher/messages').then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error ?? 'تعذّر التحميل.'); return; }
      setD(j);
    }).catch(() => setErr('تعذّر الاتصال.'));
  }, []);
  useEffect(load, [load]);

  const needsPick = to === 'ADMIN' || to === 'STUDENT';
  const ready = body.trim().length > 0 && (!needsPick || !!id);

  const send = async () => {
    if (!ready || busy) return;
    setBusy(true); setErr(''); setOk(0);
    try {
      const r = await fetch('/api/teacher/messages', { method: 'POST',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to, id, body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error ?? 'تعذّر الإرسال.'); setBusy(false); return; }
      setOk(j.sent ?? 1); setBody(''); setId('');
      load();
    } catch { setErr('تعذّر الاتصال.'); }
    setBusy(false);
  };

  const people = to === 'ADMIN' ? d?.admins ?? [] : d?.students ?? [];

  return (
    <div className="space-y-3.5 pt-4">
      <section className={cx(CARD, 'rise p-[18px]')}>
        <h1 className="text-lg2 font-bold text-ink-900">رسالة جديدة</h1>
        <p className="mt-0.5 text-xs2 text-ink-500">تصل في التنبيهات عند من ترسل إليه.</p>

        <div className="mt-4 grid grid-cols-2 gap-2" role="radiogroup" aria-label="إلى من">
          {CHOICES.map((c) => (
            <button key={c.id} type="button" role="radio" aria-checked={to === c.id}
              onClick={() => { setTo(c.id); setId(''); setOk(0); }}
              className={cx('press flex h-11 items-center justify-center gap-1.5 rounded-xl border text-body transition-colors',
                to === c.id ? 'border-brand-700 bg-brand-100 font-medium text-brand-900'
                  : 'border-ink-200 bg-paper text-ink-700 hover:border-ink-300')}>
              {to === c.id && <Check size={14} strokeWidth={2.2} />}{c.label}
            </button>
          ))}
        </div>

        {needsPick && (
          <div className="mt-3">
            <Combobox value={id} onChange={setId}
              options={people.map((p) => ({ value: p.id, label: p.fullName }))}
              placeholder={to === 'ADMIN' ? 'اختر المشرف' : 'اختر الطالب'}
              searchPlaceholder="ابحث بالاسم…" />
          </div>
        )}

        <label className="mt-3 block">
          <span className="sr-only">نص الرسالة</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value.slice(0, MAX))} rows={4}
            placeholder="اكتب رسالتك…"
            className="w-full resize-y rounded-xl border border-ink-200 bg-paper px-3.5 py-3 text-base2 text-ink-900 placeholder:text-ink-400 focus:border-brand-700 focus:outline-none" />
        </label>
        <div className="mt-1 flex items-center justify-between text-micro text-ink-500">
          <span>{to === 'STUDENTS_ALL' && d ? <>تصل إلى <Num>{d.students.length}</Num> طالبًا</> : ''}</span>
          <span><Num>{body.length}</Num>/<Num>{MAX}</Num></span>
        </div>

        {err && <p role="alert" className="mt-2 text-panel text-risk-700">{err}</p>}
        {ok > 0 && (
          <p className="fade mt-2 flex items-center gap-1.5 text-panel text-ok-700">
            <Check size={14} /> أُرسلت{ok > 1 && <> إلى <Num>{ok}</Num></>}.
          </p>
        )}

        <button type="button" disabled={!ready || busy} onClick={send}
          className="press mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-brand-800 text-base2 font-medium text-white transition-colors hover:bg-brand-900 disabled:opacity-50">
          {busy ? <Loader2 size={17} className="animate-spin" /> : <Send size={16} />} إرسال
        </button>
      </section>

      <section className={cx(CARD, 'rise p-[18px]')} style={{ animationDelay: '80ms' }}>
        <h2 className="text-base2 font-bold text-ink-900">ما أرسلته</h2>
        {!d ? (
          <p className="mt-3 text-panel text-ink-500">…</p>
        ) : d.sent.length === 0 ? (
          <p className="mt-3 text-panel text-ink-500">لم ترسل رسالة بعد.</p>
        ) : (
          <ul className="mt-2 divide-y divide-ink-150">
            {d.sent.map((m) => (
              <li key={m.id} className="py-3">
                <p className="flex items-center gap-2 text-micro text-ink-500">
                  <span className="font-medium text-ink-700">إلى {m.to}</span>
                  <span className="ms-auto"><Num>{m.at.slice(0, 10).replaceAll('-', '/')}</Num></span>
                </p>
                <p className="mt-1 whitespace-pre-wrap text-body text-ink-800">{m.body}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
