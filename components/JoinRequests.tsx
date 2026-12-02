'use client';
/* ─────────────────────────────────────────────────────────────────────────────
   طلبات التسجيل — ما وصل من صفحة `/register`.
   «يوصل الطلب الى صفحة الاشراف ويتم قبول الطلب من المشرف وتحويله للحلقة».

   One row per request: who he is, and two choices — the halaqa and the track —
   then «قبول». Accepting makes him a student with the login number he was
   already told, and his password is his national id. Rejecting can carry a
   reason, which the family sees on the status page.
   ───────────────────────────────────────────────────────────────────────── */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Inbox, Loader2, UserPlus, X } from 'lucide-react';
import { Sheet, SheetHead } from '@/components/Sheet';
import { Btn, Chip, Empty, INPUT_BARE } from '@/components/ui';
import { Num } from '@/components/Num';
import { useDB, pullFromServer } from '@/lib/store';
import { shortName } from '@/lib/normalise';
import { formatDate } from '@/lib/dates';
import { ageOn } from '@/lib/join';
import { TRACK_AR, type Track } from '@/lib/types';
import { cx } from '@/lib/cx';

export type JoinReq = {
  id: string; fullName: string; nationalId: string; birthDate: string; guardianPhone: string;
  stage: string; grade: string; loginNo: string; status: string; studentId: string | null;
  decidedByName: string; decidedAt: string | null; decisionNote: string; at: string;
  enrolled?: boolean; twins?: number;
};

/** How many are waiting — for the side panel and the home alert. */
export function useJoinCount() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const load = () => fetch('/api/admin/join-requests')
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setN(j.count ?? 0); })
      .catch(() => { /* the badge simply stays away */ });
    load();
    window.addEventListener('halqah:join-changed', load);
    return () => window.removeEventListener('halqah:join-changed', load);
  }, []);
  return n;
}

export function JoinRequests() {
  const [data, setData] = useState<{ pending: JoinReq[]; decided: JoinReq[] } | null>(null);
  const [err, setErr] = useState('');

  const load = useCallback(() => {
    fetch('/api/admin/join-requests', { cache: 'no-store' })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error); setData(j); })
      .catch((e) => setErr(e instanceof Error && e.message ? e.message : 'تعذّر التحميل.'));
  }, []);
  useEffect(load, [load]);

  const changed = () => { load(); window.dispatchEvent(new Event('halqah:join-changed')); };

  if (!data) {
    return <Sheet className="rise">{err
      ? <p className="text-body text-risk-700">{err}</p>
      : <div className="flex justify-center py-10"><Loader2 className="animate-spin text-ink-400" /></div>}</Sheet>;
  }

  return (
    <>
      <Sheet className="rise mb-4">
        <SheetHead title="طلبات التسجيل"
          meta="من صفحة التسجيل العامة — اختر الحلقة والمسار ثم اقبل" />
        <p className="text-panel text-ink-600">
          رابط الصفحة لأولياء الأمور:{' '}
          <Link href="/register" target="_blank" className="font-medium text-brand-800 underline-offset-4 hover:underline" dir="ltr">
            /register
          </Link>
        </p>
      </Sheet>

      {data.pending.length === 0 ? (
        <Sheet className="rise"><Empty icon={Inbox} title="لا طلبات جديدة"
          body="ما يصل من صفحة التسجيل يظهر هنا." /></Sheet>
      ) : (
        <div className="space-y-3">
          {data.pending.map((r) => <PendingRow key={r.id} r={r} onDone={changed} />)}
        </div>
      )}

      {data.decided.length > 0 && (
        <Sheet className="rise mt-6" pad={false}>
          <div className="px-5 pt-4"><SheetHead title="ما قُضي فيه مؤخرًا" /></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] border-collapse text-body">
              <thead>
                <tr className="border-b border-ink-200 bg-page/50 text-cap text-ink-500">
                  {['الطالب', 'رقم الدخول', 'القرار', 'بواسطة', 'التاريخ'].map((h) =>
                    <th key={h} className="px-3 py-2.5 text-start font-medium">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.decided.map((r) => (
                  <tr key={r.id} className="border-b border-ink-150 last:border-0">
                    <td className="px-3 py-2.5 text-ink-900">{r.fullName}</td>
                    <td className="px-3 py-2.5"><Num>{r.status === 'APPROVED' ? r.loginNo : '—'}</Num></td>
                    <td className="px-3 py-2.5">
                      {r.status === 'APPROVED' ? <Chip tone="ok">قُبل</Chip>
                        : <Chip tone="risk">رُفض{r.decisionNote ? ` — ${r.decisionNote}` : ''}</Chip>}
                    </td>
                    <td className="px-3 py-2.5 text-panel text-ink-600">{r.decidedByName || '—'}</td>
                    <td className="px-3 py-2.5 text-panel text-ink-600">
                      {r.decidedAt ? formatDate(r.decidedAt.slice(0, 10)) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Sheet>
      )}
    </>
  );
}

function PendingRow({ r, onDone }: { r: JoinReq; onDone: () => void }) {
  const db = useDB();
  const [halaqaId, setHalaqaId] = useState('');
  const [track, setTrack] = useState<Track | ''>(r.stage === 'تلقين' ? 'TALQEEN' : '');
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState<{ username: string; halaqa: string } | null>(null);

  /* The halaqa's own default track, once one is picked and none was chosen. */
  const pickHalaqa = (id: string) => {
    setHalaqaId(id);
    const h = db.halaqat.find((x) => x.id === id);
    if (!track && h?.track) setTrack(h.track);
  };

  const send = async (action: 'approve' | 'reject') => {
    setBusy(true); setErr('');
    try {
      const res = await fetch('/api/admin/join-requests', { method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: r.id, action, halaqaId, track, note }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) { setErr(j.error ?? 'تعذّر الحفظ.'); setBusy(false); return; }
      if (action === 'approve') {
        setOk({ username: j.username, halaqa: j.halaqa });
        setTimeout(onDone, 4000);
        await pullFromServer().catch(() => { /* the next load picks him up */ });
      } else onDone();
    } catch { setErr('تعذّر الاتصال.'); }
    setBusy(false);
  };

  const age = ageOn(r.birthDate);
  const SEL = cx('h-9 min-w-[10rem] text-body', INPUT_BARE);

  if (ok) {
    return (
      <Sheet className="fade border-ok-200 bg-ok-100/50">
        <p className="flex items-center gap-2 text-base2 text-ink-900">
          <Check size={17} className="text-ok-700" />
          قُبل <b className="font-medium">{r.fullName}</b> في حلقة {shortName(ok.halaqa)} —
          رقم دخوله <Num className="font-medium">{ok.username}</Num> وكلمة مروره هويته.
        </p>
      </Sheet>
    );
  }

  return (
    <Sheet className="rise">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-lg2 font-medium text-ink-900">
            {r.fullName}
            {r.enrolled && <Chip tone="risk">في الحلقات طالب بهذه الهوية</Chip>}
            {!!r.twins && <Chip tone="warn">طلب آخر بالهوية نفسها</Chip>}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-panel text-ink-600">
            <span>الهوية <Num className="text-ink-800">{r.nationalId}</Num></span>
            <span>الميلاد <Num className="text-ink-800">{r.birthDate}</Num>{age != null && <> (<Num>{age}</Num> سنة)</>}</span>
            <span>{r.stage} · {r.grade}</span>
            <span>وليّ الأمر <Num className="text-ink-800">{r.guardianPhone}</Num></span>
          </p>
        </div>
        <div className="text-end text-micro text-ink-500">
          <p>وصل {formatDate(r.at.slice(0, 10))}</p>
          <p>رقم الدخول المحجوز <Num className="text-ink-800">{r.loginNo}</Num></p>
        </div>
      </div>

      {rejecting ? (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} autoFocus
            placeholder="سبب الرفض (يراه وليّ الأمر) — اختياري"
            className={cx('h-9 min-w-[16rem] flex-1 text-body', INPUT_BARE)} />
          <Btn variant="danger" disabled={busy} onClick={() => send('reject')}>تأكيد الرفض</Btn>
          <Btn variant="ghost" onClick={() => setRejecting(false)}>تراجع</Btn>
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <select aria-label="الحلقة" className={SEL} value={halaqaId} onChange={(e) => pickHalaqa(e.target.value)}>
            <option value="">الحلقة…</option>
            {db.halaqat.map((h) =>
              <option key={h.id} value={h.id}>{shortName(h.teacher)}</option>)}
          </select>
          <select aria-label="المسار" className={SEL} value={track} onChange={(e) => setTrack(e.target.value as Track)}>
            <option value="">المسار…</option>
            {(['TALQEEN', 'SILVER', 'GOLDEN', 'SPECIAL'] as const).map((t) => <option key={t} value={t}>{TRACK_AR[t]}</option>)}
          </select>
          <Btn variant="primary" icon={UserPlus} disabled={busy || !halaqaId || !track} onClick={() => send('approve')}>
            قبول وإسناد
          </Btn>
          <Btn variant="ghost" icon={X} disabled={busy} onClick={() => setRejecting(true)}>رفض</Btn>
        </div>
      )}
      {err && <p role="alert" className="mt-2 text-panel text-risk-700">{err}</p>}
    </Sheet>
  );
}

/** The home page's nudge — absent when nothing waits. */
export function JoinRequestsAlert() {
  const n = useJoinCount();
  if (!n) return null;
  return (
    <Sheet className="rise mb-4 border-brand-200 bg-brand-50/60">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-800">
            <UserPlus size={16} />
          </span>
          <p className="text-lg2 font-medium text-ink-900">
            <Num>{n}</Num> {n === 1 ? 'طلب تسجيل جديد' : n === 2 ? 'طلبا تسجيل جديدان' : 'طلبات تسجيل جديدة'}
          </p>
        </div>
        <Link href="/admin/students?list=requests"
          className="inline-flex h-9 items-center rounded-md bg-brand-800 px-3.5 text-body font-medium text-white shadow-card transition-colors hover:bg-brand-900">
          اعرضها
        </Link>
      </div>
    </Sheet>
  );
}
