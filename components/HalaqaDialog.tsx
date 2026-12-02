'use client';
import { useEffect, useState } from 'react';
import { Modal, Btn, Field, INPUT } from '@/components/ui';
import { Combobox } from '@/components/Combobox';
import { store, useDB, flushToServer, pullFromServer } from '@/lib/store';
import { shortName } from '@/lib/normalise';
import { TRACK_AR, type Halaqa, type Track } from '@/lib/types';
import { Num } from '@/components/Num';

const TIMES = ['الفجر', 'العصر', 'المغرب', 'العشاء'].map((t) => ({ value: t, label: t }));
const TRACKS = (['GOLDEN', 'SILVER', 'SPECIAL', 'TALQEEN'] as const).map((t) => ({ value: t, label: TRACK_AR[t] }));

const blank = (): Halaqa => ({
  id: Math.random().toString(36).slice(2, 10),
  name: '', teacher: '', mosque: 'جامع محمد العبدالكريم — حي أُحد',
  timeSlot: 'العصر', track: null, notes: '',
});

export function HalaqaDialog({ open, halaqa, onClose }:
  { open: boolean; halaqa: Halaqa | null; onClose: () => void }) {
  const db = useDB();
  const [f, setF] = useState<Halaqa>(blank);
  /* المعلم المسجّل — the account, not just the name. «عند اضافة حلقة جديدة يجب
     وجود خانة ل اسنادها لمعلم مسجل في النظام» (client, Dec 2026). */
  const [teachers, setTeachers] = useState<{ id: string; fullName: string; username: string;
    halaqa: { id: string; name: string } | null }[]>([]);
  const [teacherId, setTeacherId] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!open) return;
    setF(halaqa ? { ...halaqa } : blank());
    setTeacherId(halaqa?.teacherId ?? '');
    setErr('');
    fetch('/api/admin/teachers').then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setTeachers(j.teachers ?? []))
      .catch(() => setErr('تعذّر تحميل قائمة المعلمين — تقدر تكتب الاسم يدويًا.'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, halaqa?.id]);
  const picked = teachers.find((t) => t.id === teacherId) ?? null;
  const movesFrom = picked?.halaqa && picked.halaqa.id !== f.id ? picked.halaqa : null;

  const assign = async (body: { teacherId: string | null; halaqaId: string }) => {
    const res = await fetch('/api/admin/teachers', { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'ASSIGN', ...body }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'تعذّر الإسناد.');
    await pullFromServer();
  };

  /* «امكانية حذف المعلم من الحلقة وتكون الحلقة بلا معلم» — the home page then
     flags it until someone is assigned. */
  const unassign = async () => {
    if (!halaqa?.teacherId) return;
    setBusy(true); setErr('');
    try { await flushToServer(); await assign({ teacherId: null, halaqaId: f.id }); setTeacherId(''); onClose(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'تعذّر.'); }
    setBusy(false);
  };

  const students = db.students.filter((s) => s.halaqaId === f.id);
  const isNew = !halaqa;

  /* What the halaqa actually holds today, in the order the chips read. The
     default below is a starting point for the next student, not a claim about
     these ones — each of them carries his own track. */
  const present = (['GOLDEN', 'SILVER', 'SPECIAL', 'TALQEEN'] as const)
    .map((t) => [t, students.filter((s) => s.track === t).length] as const)
    .filter(([, n]) => n > 0);

  const save = async () => {
    const teacherName = picked?.fullName ?? f.teacher.trim();
    /* A name that was only ever derived from the old teacher follows the new one. */
    const wasDerived = !!halaqa && f.name.trim() === `تحفيظ ${halaqa.teacher} (${halaqa.timeSlot})`;
    const name = (!wasDerived && f.name.trim()) || (teacherName ? `تحفيظ ${teacherName} (${f.timeSlot})` : '');
    if (!name || !teacherName) { setErr('اختر المعلم أو اكتب اسمه.'); return; }
    store.upsertHalaqa({ ...f, teacher: teacherName, name, teacherId: f.teacherId ?? null });
    if (teacherId && teacherId !== (halaqa?.teacherId ?? '')) {
      /* The halaqa must exist on the server before an account can be bound to it. */
      setBusy(true); setErr('');
      try { await flushToServer(); await assign({ teacherId, halaqaId: f.id }); }
      catch (e) { setErr(e instanceof Error ? e.message : 'تعذّر الإسناد.'); setBusy(false); return; }
      setBusy(false);
    }
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={isNew ? 'إضافة حلقة' : `تعديل حلقة ${halaqa?.teacher ?? ''}`}
      footer={
        <>
          {!isNew && (
            <Btn variant="ghost" className="me-auto text-risk-700"
              onClick={() => { if (confirm('سيُفصل طلاب الحلقة عنها ولن تُحذف بياناتهم. متابعة؟')) { store.removeHalaqa(f.id); onClose(); } }}>
              حذف الحلقة
            </Btn>
          )}
          <Btn onClick={onClose}>إلغاء</Btn>
          <Btn variant="primary" disabled={busy} onClick={save}>حفظ</Btn>
        </>
      }>
      <div className="space-y-4">
        <Field label="المعلّم المسجّل في النظام" hint="حسابه الذي يدخل به بوابة المعلم">
          <Combobox value={teacherId} onChange={(v) => {
              setTeacherId(v);
              const t = teachers.find((x) => x.id === v);
              if (t) setF({ ...f, teacher: t.fullName });
            }}
            options={[{ value: '', label: '— بلا معلم مسجّل —' },
              ...teachers.map((t) => ({ value: t.id, label: t.fullName,
                hint: t.halaqa ? (t.halaqa.id === f.id ? 'هذه الحلقة' : `في ${shortName(t.halaqa.name)}`) : 'بلا حلقة' }))]}
            placeholder="اختر المعلم" searchPlaceholder="ابحث باسم المعلم…" />
        </Field>
        {movesFrom && (
          <p className="-mt-2 rounded-lg bg-warn-100 px-3 py-2 text-panel text-warn-700">
            سيُنقل من «{movesFrom.name}»، وتبقى تلك الحلقة بلا معلم حتى تُسند لغيره.
          </p>
        )}
        {!isNew && halaqa?.teacherId && (
          <Btn variant="danger" size="sm" disabled={busy} onClick={unassign}>
            إزالة المعلم من الحلقة
          </Btn>
        )}

        <Field label="اسم المعلّم كما يظهر" hint="يُملأ من المعلم المختار، ويظهر في القوائم والتقارير">
          <input className={INPUT} value={f.teacher} onChange={(e) => setF({ ...f, teacher: e.target.value })}
            placeholder="حسن محمد ماهر علي" />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="المسار الافتراضي" hint="يُقترح على الطالب الجديد فقط — والمسار يُعدَّل من بطاقة الطالب">
            <Combobox value={f.track ?? ''} onChange={(v) => setF({ ...f, track: (v || null) as Track | null })}
              options={[{ value: '', label: '— غير محدّد —' }, ...TRACKS]} placeholder="اختر المسار" />
          </Field>
          <Field label="الوقت">
            <Combobox value={f.timeSlot} onChange={(v) => setF({ ...f, timeSlot: v })} options={TIMES} />
          </Field>
        </div>

        <Field label="اسم الحلقة" hint="اتركه فارغًا ليُشتقّ من اسم المعلّم والوقت">
          <input className={INPUT} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })}
            placeholder={f.teacher ? `تحفيظ ${f.teacher} (${f.timeSlot})` : 'تحفيظ … (العصر)'} />
        </Field>

        <Field label="ملاحظات">
          <input className={INPUT} value={f.notes ?? ''} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>

        {err && <p role="alert" className="text-panel text-risk-700">{err}</p>}

        {!isNew && (
          <p className="rounded-lg bg-page px-3 py-2.5 text-panel text-ink-600">
            في هذه الحلقة <Num className="font-medium text-ink-900">{students.length}</Num> طالبًا
            {present.length > 0 && <>
              {' — '}
              {present.map(([t, n], i) => (
                <span key={t}>{i > 0 && ' · '}
                  <Num className="font-medium text-ink-900">{n}</Num> {TRACK_AR[t]}</span>
              ))}
            </>}.
            <br />
            مسار كل طالب يُعدَّل من بطاقته، ولا مانع من اجتماع مسارات مختلفة هنا.
            حذف الحلقة يفصل طلابها عنها ولا يحذف أحدًا.
          </p>
        )}
      </div>
    </Modal>
  );
}
