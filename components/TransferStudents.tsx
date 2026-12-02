'use client';
/* ─────────────────────────────────────────────────────────────────────────────
   نقل الطلاب بين الحلقات.

   «اضافة خانة نقل الطلاب بين الحلقات بحيث يتم اختيار الحلقة ويظهر اسماء الطلاب
   فقط وبجانبه عامود خانة قائمة منسدلة فيها اسماء الحلقات للانتقال ومن ثم زر حفظ
   للاعتماد» (client, Dec 2026).

   Exactly that: pick a halaqa, its boys by name, a halaqa list beside each, and
   one «حفظ» that applies every change at once. Nothing moves until it is
   pressed, and a boy left on his own halaqa is not touched.
   ───────────────────────────────────────────────────────────────────────── */
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Save } from 'lucide-react';
import { Sheet, SheetHead } from '@/components/Sheet';
import { Btn, Empty, INPUT_BARE } from '@/components/ui';
import { Num } from '@/components/Num';
import { store, useDB } from '@/lib/store';
import { shortName } from '@/lib/normalise';
import { cx } from '@/lib/cx';

export function TransferStudents() {
  const db = useDB();
  const [from, setFrom] = useState('');
  /* studentId → the halaqa he is going to. */
  const [to, setTo] = useState<Record<string, string>>({});
  const [done, setDone] = useState(0);

  useEffect(() => { setTo({}); setDone(0); }, [from]);

  const boys = useMemo(() => db.students
    .filter((s) => s.status === 'ACTIVE' && (from === 'none' ? !s.halaqaId : s.halaqaId === from))
    .sort((a, b) => a.fullName.localeCompare(b.fullName, 'ar')), [db.students, from]);

  const changes = boys.filter((s) => to[s.id] !== undefined && to[s.id] !== (s.halaqaId ?? ''));

  const save = () => {
    const byTarget = new Map<string, string[]>();
    for (const s of changes) byTarget.set(to[s.id], [...(byTarget.get(to[s.id]) ?? []), s.id]);
    for (const [target, ids] of byTarget) store.moveStudents(ids, target || null);
    setDone(changes.length);
    setTo({});
  };

  const SEL = cx('h-10 w-full text-body', INPUT_BARE);
  const orphans = db.students.filter((s) => s.status === 'ACTIVE' && !s.halaqaId).length;

  return (
    <Sheet className="rise">
      <SheetHead title="نقل الطلاب بين الحلقات"
        meta="اختر الحلقة، ثم الحلقة الجديدة بجانب كل طالب، ثم «حفظ»" />

      <div className="mb-4 max-w-sm" data-tour="transfer-from">
        <select aria-label="الحلقة" className={SEL} value={from} onChange={(e) => setFrom(e.target.value)}>
          <option value="">اختر الحلقة…</option>
          {db.halaqat.map((h) => (
            <option key={h.id} value={h.id}>
              {shortName(h.teacher)} ({db.students.filter((s) => s.status === 'ACTIVE' && s.halaqaId === h.id).length})
            </option>
          ))}
          {orphans > 0 && <option value="none">بلا حلقة ({orphans})</option>}
        </select>
      </div>

      {done > 0 && (
        <p className="fade mb-4 flex items-center gap-2 rounded-lg bg-ok-100 px-3 py-2 text-panel text-ok-700">
          <Check size={15} /> نُقل <Num>{done}</Num> {done === 1 ? 'طالب' : 'طلاب'}.
        </p>
      )}

      {!from ? (
        <Empty icon={ArrowLeftRight} title="اختر الحلقة" body="تظهر أسماء طلابها، وبجانب كل اسم قائمة الحلقات." />
      ) : boys.length === 0 ? (
        <Empty icon={ArrowLeftRight} title="لا طلاب في هذه الحلقة" />
      ) : (
        <>
          <table className="w-full border-collapse text-body">
            <thead>
              <tr className="border-b border-ink-200 text-cap text-ink-500">
                <th className="w-10 px-3 py-2.5 text-start font-medium">#</th>
                <th className="px-3 py-2.5 text-start font-medium">الطالب</th>
                <th className="w-[40%] px-3 py-2.5 text-start font-medium">ينتقل إلى</th>
              </tr>
            </thead>
            <tbody>
              {boys.map((s, i) => {
                const v = to[s.id] ?? (s.halaqaId ?? '');
                const moved = v !== (s.halaqaId ?? '');
                return (
                  <tr key={s.id} className={cx('border-b border-ink-150 last:border-0', moved && 'bg-brand-50')}>
                    <td className="px-3 py-2"><Num className="text-ink-500">{i + 1}</Num></td>
                    <td className="px-3 py-2 font-medium text-ink-900">{s.fullName}</td>
                    <td className="px-3 py-2">
                      <select aria-label={`حلقة ${s.fullName}`} className={SEL} value={v}
                        onChange={(e) => setTo((m) => ({ ...m, [s.id]: e.target.value }))}>
                        {db.halaqat.map((h) => (
                          <option key={h.id} value={h.id}>
                            {shortName(h.teacher)}{h.id === s.halaqaId ? ' (حلقته الحالية)' : ''}
                          </option>
                        ))}
                        <option value="">بلا حلقة</option>
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-4 flex items-center justify-end gap-3">
            {changes.length > 0 && (
              <span className="text-panel text-ink-600"><Num>{changes.length}</Num> تغيير لم يُحفظ</span>
            )}
            <Btn variant="primary" icon={Save} disabled={!changes.length} onClick={save} data-tour="transfer-save">
              حفظ
            </Btn>
          </div>
        </>
      )}
    </Sheet>
  );
}
