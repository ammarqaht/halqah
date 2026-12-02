'use client';
/* أنواع الاختبارات — إضافة وحذف وتعديل، ونقاط كل نوع، ويومه في الخطة.
   «امكانية تعديل انواع الاختبارات اضافة وحذف من خلال الاعدادات وتحديد النقاط
   الخاصة به وظهوره في خطة الطالب مع اختيار اليوم الخاص به من عدمه» (client,
   Dec 2026). See lib/examTypes for what stays fixed and why. */
import { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { Sheet, SheetHead } from '@/components/Sheet';
import { Btn, Chip, INPUT_BARE } from '@/components/ui';
import { EXAM_TYPES_KEY, readExamTypes, type CustomExamType, type ExamTypesConfig } from '@/lib/examTypes';
import { loadExamTypes } from '@/components/ExamTypesLoader';
import { cx } from '@/lib/cx';

const BUILT_IN: { id: string; name: string; note: string; hideable?: boolean }[] = [
  { id: 'BADGE_GOLDEN', name: 'الوسام الذهبي', note: 'يوم ١٢ في الخطة — ينقل الطالب في خطته' },
  { id: 'BADGE_DIAMOND', name: 'الوسام الماسي', note: 'يوم ٢٤ في الخطة — ينقل الطالب في خطته' },
  { id: 'ASSOCIATION', name: 'اختبار الجمعية', note: 'تعدّه إحصاءات الجمعية' },
  { id: 'MOCK', name: 'اختبار تجريبي', note: 'بلا نقاط', hideable: true },
  { id: 'TAJWEED', name: 'اختبار تجويد', note: 'النقاط تُكتب عند التسجيل', hideable: true },
];

const newId = () => `CUSTOM_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export function ExamTypesSettingsCard() {
  const [cfg, setCfg] = useState<ExamTypesConfig | null>(null);
  const [draft, setDraft] = useState<ExamTypesConfig | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    fetch('/api/settings').then((r) => (r.ok ? r.json() : {})).then((all) => {
      const c = readExamTypes((all as Record<string, unknown>)[EXAM_TYPES_KEY]);
      setCfg(c); setDraft(c);
    }).catch(() => setMsg('تعذّر التحميل.'));
  }, []);

  if (!draft || !cfg) return <Sheet className="rise"><p className="text-panel text-ink-500">…</p></Sheet>;

  const live = draft.custom.filter((c) => !c.deleted);
  const dirty = JSON.stringify(draft) !== JSON.stringify(cfg);
  const put = (id: string, patch: Partial<CustomExamType>) =>
    setDraft({ ...draft, custom: draft.custom.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const usedDays = new Set([12, 24, ...live.map((c) => c.planDay).filter((d): d is number => d != null)]);

  const save = async () => {
    const bad = live.find((c) => !c.name.trim());
    if (bad) { setMsg('اكتب اسم كل نوع.'); return; }
    setBusy(true); setMsg('');
    try {
      const res = await fetch('/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [EXAM_TYPES_KEY]: draft }) });
      if (!res.ok) throw new Error();
      setCfg(draft); setMsg('حُفظ.');
      loadExamTypes(true);
    } catch { setMsg('تعذّر الحفظ.'); }
    setBusy(false);
  };

  const NUM = cx('h-9 w-20 text-center tabular-nums', INPUT_BARE);

  return (
    <Sheet className="rise mb-4">
      <SheetHead title="أنواع الاختبارات"
        meta="أضف نوعًا، وحدّد نقاطه، ويومه في خطة الطالب إن أردت" />

      <ul className="mb-4 divide-y divide-ink-150 rounded-lg border border-ink-150">
        {BUILT_IN.map((b) => {
          const hidden = draft.hidden.includes(b.id as 'MOCK' | 'TAJWEED');
          return (
            <li key={b.id} className={cx('flex flex-wrap items-center gap-3 px-3 py-2.5', hidden && 'opacity-55')}>
              <span className="min-w-[9rem] font-medium text-ink-900">{b.name}</span>
              <span className="flex-1 text-panel text-ink-500">{b.note}</span>
              <Chip tone="ink">أساسي</Chip>
              {b.hideable && (
                <Btn size="sm" variant="ghost" icon={hidden ? Eye : EyeOff}
                  onClick={() => setDraft({ ...draft, hidden: hidden
                    ? draft.hidden.filter((h) => h !== b.id)
                    : [...draft.hidden, b.id as 'MOCK' | 'TAJWEED'] })}>
                  {hidden ? 'إظهار' : 'إخفاء'}
                </Btn>
              )}
            </li>
          );
        })}
      </ul>

      {live.length > 0 && (
        <div className="mb-3 overflow-x-auto">
          <table className="w-full min-w-[40rem] border-collapse text-body">
            <thead>
              <tr className="border-b border-ink-200 text-cap text-ink-500">
                <th className="px-2 py-2 text-start font-medium">الاسم</th>
                <th className="px-2 py-2 font-medium">نقاط الفضي</th>
                <th className="px-2 py-2 font-medium">نقاط الذهبي</th>
                <th className="px-2 py-2 font-medium">يومه في الخطة</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {live.map((c) => (
                <tr key={c.id} className="border-b border-ink-150 last:border-0">
                  <td className="px-2 py-2">
                    <input aria-label="اسم الاختبار" value={c.name} maxLength={40}
                      onChange={(e) => put(c.id, { name: e.target.value })}
                      className={cx('h-9 w-full min-w-[12rem]', INPUT_BARE)} placeholder="مثال: اختبار نصف الجزء" />
                  </td>
                  <td className="px-2 py-2 text-center">
                    <input aria-label="نقاط الفضي" inputMode="numeric" className={NUM} value={c.points.SILVER}
                      onChange={(e) => put(c.id, { points: { ...c.points, SILVER: Number(e.target.value.replace(/\D/g, '')) || 0 } })} />
                  </td>
                  <td className="px-2 py-2 text-center">
                    <input aria-label="نقاط الذهبي" inputMode="numeric" className={NUM} value={c.points.GOLDEN}
                      onChange={(e) => put(c.id, { points: { ...c.points, GOLDEN: Number(e.target.value.replace(/\D/g, '')) || 0 } })} />
                  </td>
                  <td className="px-2 py-2 text-center">
                    <select aria-label="يومه في الخطة" value={c.planDay ?? ''}
                      onChange={(e) => put(c.id, { planDay: e.target.value ? Number(e.target.value) : null })}
                      className={cx('h-9 w-32', INPUT_BARE)}>
                      <option value="">لا يظهر في الخطة</option>
                      {Array.from({ length: 24 }, (_, i) => i + 1)
                        .filter((d) => d === c.planDay || !usedDays.has(d))
                        .map((d) => <option key={d} value={d}>اليوم {d}</option>)}
                    </select>
                  </td>
                  <td className="px-2 py-2 text-end">
                    <Btn size="sm" variant="ghost" icon={Trash2} title="حذف النوع"
                      onClick={() => put(c.id, { deleted: true })}>حذف</Btn>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Btn icon={Plus} onClick={() => setDraft({ ...draft, custom: [...draft.custom,
          { id: newId(), name: '', points: { SILVER: 50, GOLDEN: 100 }, planDay: null }] })}>
          إضافة نوع
        </Btn>
        <span className="flex-1" />
        {msg && <span className="flex items-center gap-1 text-panel text-ink-600">{msg === 'حُفظ.' && <Check size={14} />}{msg}</span>}
        <Btn variant="primary" disabled={!dirty || busy} onClick={save}>حفظ</Btn>
      </div>
      <p className="mt-3 text-micro text-ink-500">
        الحذف يخفي النوع من تسجيل الاختبار، وتبقى الاختبارات المسجّلة به محفوظة باسمه. والتلقين خارج النقاط كما هو.
      </p>
    </Sheet>
  );
}
