'use client';
/* الرئيسية — نظرة عامة  (SPEC.md §6.1 · إد-٢)
   Every figure is computed from what the supervisor imported. Nothing seeded. */
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Users, CircleDot, UploadCloud, AlertTriangle, FileText, ClipboardCheck, Ticket,
  ArrowLeft, Inbox, Printer,
} from 'lucide-react';
import { TopBar } from '@/components/TopBar';
import { Sheet, SheetHead } from '@/components/Sheet';
import { KPI, Split } from '@/components/Stat';
import { Btn, Empty } from '@/components/ui';
import { Num } from '@/components/Num';
import { usePanel } from '@/components/PanelState';
import { useDB } from '@/lib/store';
import { isoDate } from '@/lib/dates';
import { derive } from '@/lib/derive';
import { cx } from '@/lib/cx';
import { TodayProgress } from '@/components/TodayProgress';
import { AssignmentRequestsAlert } from '@/components/AssignmentRequestsAlert';
import { JoinRequestsAlert } from '@/components/JoinRequests';
import { TeacherInboxAlert } from '@/components/TeacherInboxAlert';
import { useMyName, greeting, shortGreetingName } from '@/lib/useMe';

const TRACK_TONE: Record<string, string> = {
  'ذهبي': 'bg-warn-500', 'فضي': 'bg-sage-500', 'تلقين': 'bg-info-500',
};

export default function OverviewPage() {
  const { panelOpen, setPanelOpen } = usePanel();
  const db = useDB();
  const d = derive(db);
  const myName = useMyName();

  /* Booked for today and not yet sat. */
  const todaysBookings = useMemo(() => {
    const today = isoDate(new Date());
    return db.bookings.filter((b) => b.scheduledOn === today && b.status === 'BOOKED');
  }, [db.bookings]);

  if (d.isEmpty) {
    return (
      <>
        <TopBar title="الرئيسية" panelOpen={panelOpen} onOpenPanel={() => setPanelOpen(true)} />
        <div className="mx-auto max-w-column px-6 py-8">
          <Sheet className="rise">
            <Empty icon={Inbox} title="لا توجد بيانات بعد"
              body="الرفع كلّه من هنا. اسحب ملفاتك — كشف الطلاب، قاعدة الحلقات، الاختبارات، منهج الحفظ — دفعة واحدة، ويقرأ النظام كل ورقة فيها بنفسه وينشرها على شاشات الموقع كلّها بعد أن تراجع المعاينة."
              action={<Link href="/admin/import">
                <Btn variant="primary" size="lg" icon={UploadCloud}>رفع ملف</Btn></Link>} />
          </Sheet>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar title="الرئيسية" crumbs={['حلقات جامع محمد العبدالكريم']} panelOpen={panelOpen}
        onOpenPanel={() => setPanelOpen(true)}
        /* The door to الرسائل moved into «اختصارات» on the panel — «أبي زرّ
           رسالة للمعلمين والطلاب تكون ضمن الاختصارات وليس في الترويسة» (client,
           18 Sep 2026). The bar carries the screen's own title and its search;
           a destination among those reads as an action ON this screen, which it
           is not. */ />

      <div className="mx-auto max-w-column px-6 py-8 pb-16">
        <header className="rise mb-9">
          <p className="text-micro uppercase tracking-[.14em] text-ink-500">الفصل الأول ١٤٤٨ هـ</p>
          <h2 className="mt-2 font-display text-d1 text-ink-900">
            {greeting()}{myName ? `، ${shortGreetingName(myName)}` : ''}
          </h2>
        </header>

        <div className="mb-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
          {/* العدد الحقيقي — من في الحلقات. والمنقطعون في خانتهم لا سطرًا
              تحت الرقم يُقرأ نقصًا فيه. */}
          <KPI label="الطلاب" value={d.students} unit="طالبًا" icon={Users} accent
            sub={d.inactiveStudents > 0
              ? `وَ${d.inactiveStudents} منقطع خارج الحلقات` : 'في الحلقات'} />
          <KPI label="الحلقات" value={d.halaqat} unit="حلقات" icon={CircleDot} delay={60}
            sub={d.byHalaqa[0] ? `أكبرها: ${d.byHalaqa[0].teacher}` : undefined} />
          <KPI label="بلا حلقة" value={d.orphans} unit="طالبًا" icon={AlertTriangle} delay={120}
            sub={d.orphans ? 'يحتاجون إسنادًا' : 'الجميع مُسنَدون'} />
          <KPI label="تحتاج مراجعة" value={d.flagged} unit="سجلًا" icon={AlertTriangle} delay={180}
            sub="أرقام هوية قصيرة أو مكرّرة" />
        </div>

        {/* طلبات المعلمين على المقرّرات — تظهر قبل كل شيء حين تكون، وتغيب
            حين لا تكون. */}
        <JoinRequestsAlert />
        <TeacherInboxAlert />
        <AssignmentRequestsAlert />

        {/* اختبارات اليوم — the panel counts them, but the panel is closed
            most of the time and a booking is a thing with a date on it. It
            belongs where the supervisor lands. Absent when there are none:
            an alert that shows a zero teaches him to stop reading it. */}
        {todaysBookings.length > 0 && (
          <Sheet className="rise mb-4 border-brand-200 bg-brand-50/40">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-800">
                  <ClipboardCheck size={17} />
                </span>
                <div>
                  <p className="text-lg2 font-medium text-ink-900">
                    <Num>{todaysBookings.length}</Num>{' '}
                    {todaysBookings.length === 1 ? 'اختبار اليوم'
                      : todaysBookings.length === 2 ? 'اختباران اليوم' : 'اختبارات اليوم'}
                  </p>
                  <p className="mt-1 max-w-[42rem] text-panel text-ink-600">
                    {todaysBookings.slice(0, 4).map((b) =>
                      db.students.find((s) => s.id === b.studentId)?.fullName ?? '—').join(' · ')}
                    {todaysBookings.length > 4 && <> وآخرون</>}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link href="/admin/exams/onsite"><Btn>الحجوزات</Btn></Link>
                <a href="/print/bookings" target="_blank" rel="noreferrer">
                  <Btn variant="primary" icon={Printer}>كشف اليوم</Btn>
                </a>
              </div>
            </div>
          </Sheet>
        )}

        {/* ── تقدّم الحلقات — اليوم ─────────────────────────────────────────
            «أبيك تعرض إحصائيات اليوم فقط، ولا تعرض متوسطات بل إجمالي،
            وإحصائيات الفترة تكون في التقارير» (client, 18 Sep 2026).

            This table used to be the last رتل file: a term's totals and their
            per-student averages, on the screen he opens every afternoon to ask
            what is happening NOW. The term's figures are a report — they moved
            to «تقدّم الحلقات — للفترة» — and this is the day itself, counted
            from what the teachers have registered. */}
        <TodayProgress />

        <div className="mb-4 grid gap-4 md:grid-cols-3">
          {[
            { t: 'المسارات', d: d.tracks, c: ['bg-sage-500', 'bg-info-500', 'bg-warn-500'] },
            { t: 'المراحل', d: d.stages, c: ['bg-brand-700', 'bg-brand-400', 'bg-sage-500', 'bg-ink-300'] },
            { t: 'الجنسية', d: d.nationalities, c: ['bg-brand-700', 'bg-ink-300'] },
          ].filter((b) => Object.keys(b.d).length).map((b, i) => (
            <Sheet key={b.t} className="rise">
              <h3 className="mb-4 text-xs2 font-medium text-ink-600">{b.t}</h3>
              <Split data={b.d} colors={b.c} />
            </Sheet>
          ))}
        </div>

        <div className="rise grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[
            { icon: FileText, label: 'طباعة خطة لطالب', href: '/admin/plans' },
            { icon: ClipboardCheck, label: 'تسجيل اختبار', href: '/admin/exams' },
            { icon: Printer, label: 'التقارير', href: '/admin/reports' },
            { icon: Ticket, label: 'إصدار أكواد نقاط', href: '/admin/points' },
          ].map((s) => (
            <Link key={s.label} href={s.href}
              className="group flex items-center gap-3 rounded-xl border border-ink-150 bg-paper p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-soft">
              <span className="rounded-lg bg-ink-100 p-2 text-ink-600 transition-colors group-hover:bg-brand-100 group-hover:text-brand-800">
                <s.icon size={17} strokeWidth={1.9} />
              </span>
              <span className="text-body font-medium text-ink-800">{s.label}</span>
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}
