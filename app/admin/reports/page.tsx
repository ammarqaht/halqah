'use client';
/* التقارير — the panel chooses, this shows. §إد-٥-هـ
   The sheet is rendered inside an A4 frame at the size it will print, so what
   is on screen is what comes out of the printer. Choosing blind and printing
   to find out is how a supervisor ends up printing everything twice. */
import { Suspense, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { Printer, ExternalLink, Inbox, MousePointerClick } from 'lucide-react';
import Link from 'next/link';
import { TopBar } from '@/components/TopBar';
import { Sheet } from '@/components/Sheet';
import { Btn, Empty } from '@/components/ui';
import { usePanel } from '@/components/PanelState';
import { REPORTS, type ReportId } from '@/components/ReportsPanel';
import { useDB } from '@/lib/store';
import { shortName } from '@/lib/normalise';
import { cx } from '@/lib/cx';

/** Where each report actually lives, once its choices are filled in. */
function baseHref(id: ReportId, halaqa: string, student: string,
                  from = '', to = '', week = ''): string | null {
  /* The period rides along on every report that reads one. Empty means the
     whole record — each sheet says so in its own subtitle. */
  const q = (...xs: (string | false)[]) => {
    const s = xs.filter(Boolean).join('&');
    return s ? `?${s}` : '';
  };
  const range = [from && `from=${from}`, to && `to=${to}`] as const;
  switch (id) {
    case 'halaqa':      return halaqa ? `/print/halaqa/${halaqa}${q(...range)}` : null;
    case 'student':     return student ? `/print/student/${student}${q(...range)}` : null;
    case 'points':      return halaqa ? `/print/points/${halaqa}` : null;
    case 'association': return `/print/association${q(...range)}`;
    case 'ready':       return halaqa ? `/print/ready?halaqa=${halaqa}` : '/print/ready';
    case 'honour':      return halaqa ? `/print/honour?halaqa=${halaqa}` : '/print/honour';
    case 'knights':     return `/print/knights${q(halaqa && `halaqa=${halaqa}`, week && `week=${week}`)}`;
    case 'registration': return halaqa ? `/print/registration${q(`halaqa=${halaqa}`, ...range)}` : null;
    case 'period':      return `/print/period${q(...range)}`;
    case 'progress':    return `/print/progress${q(...range)}`;
    case 'pick-list':   return '/print/pick-list';
    case 'bookings':    return '/print/bookings';
    default:            return null;
  }
}

/** …and with the parts the supervisor chose riding along (lib/reportParts),
    so the preview and the print are the same sheet. */
function printHref(id: ReportId, halaqa: string, student: string, parts: string,
                   from = '', to = '', week = ''): string | null {
  const base = baseHref(id, halaqa, student, from, to, week);
  if (!base || !parts) return base;
  return `${base}${base.includes('?') ? '&' : '?'}parts=${encodeURIComponent(parts)}`;
}

/** Keep a same-origin frame exactly as tall as what it shows.
    The pages are dealt AFTER load — the report's data arrives later — and
    `body` is pinned to the frame's own height, so watching it saw nothing
    (11 Oct 2026: the preview stopped after the first row). Watch the document
    for the pages appearing, and the pages for changing size. */
function fitFrame(f: HTMLIFrameElement) {
  const doc = f.contentDocument;
  if (!doc?.body) return;
  let watched: Element | null = null;
  const ro = new ResizeObserver(() => set());
  function set() {
    /* The last `.pd-doc` holds the pages; an earlier one is the hidden probe. */
    const docs = doc!.querySelectorAll('.pd-doc');
    const d = docs[docs.length - 1] ?? doc!.querySelector('.sheet-a4');
    if (d && d !== watched) { if (watched) ro.unobserve(watched); ro.observe(d); watched = d; }
    /* No pages yet (the frame's first, blank document): leave its class height. */
    if (!d) return;
    const h = d.getBoundingClientRect().bottom + 48;
    f.style.height = `${Math.max(Math.ceil(h), 400)}px`;
  }
  set();
  new MutationObserver(set).observe(doc.body, { childList: true, subtree: true });
}

function ReportsScreen() {
  const { panelOpen, setPanelOpen } = usePanel();
  const db = useDB();
  const sp = useSearchParams();

  const id = (sp.get('r') as ReportId) || 'halaqa';
  const report = REPORTS.find((r) => r.id === id) ?? REPORTS[0];
  const halaqa = sp.get('halaqa') ?? '';
  const student = sp.get('student') ?? '';
  /* The sheets that print sideways get a frame that is sideways too. */
  const landscape = id === 'halaqa' || id === 'registration';
  const href = printHref(id, halaqa, student, sp.get('parts') ?? sp.get('sections') ?? '',
    sp.get('from') ?? '', sp.get('to') ?? '', sp.get('week') ?? '');

  const subject = useMemo(() => {
    if (report.needs === 'halaqa') {
      const h = db.halaqat.find((x) => x.id === halaqa);
      return h ? `حلقة ${shortName(h.teacher)}` : report.optional ? 'كل الحلقات' : null;
    }
    if (report.needs === 'student') {
      return db.students.find((x) => x.id === student)?.fullName ?? null;
    }
    if (report.needs === 'period') {
      const f = sp.get('from'), t = sp.get('to');
      return f && t ? `من ${f} إلى ${t}` : f ? `منذ ${f}` : t ? `حتى ${t}` : 'المدة كاملة';
    }
    return 'كل الحلقات';
  }, [report, halaqa, student, db]);

  if (!db.students.length) {
    return (
      <>
        <TopBar title="التقارير" panelOpen={panelOpen} onOpenPanel={() => setPanelOpen(true)} />
        <div className="mx-auto max-w-column px-6 py-8">
          <Sheet className="rise">
            <Empty icon={Inbox} title="لا توجد بيانات بعد"
              body="التقارير تُبنى من بياناتك — ارفع ملفًا من الصفحة الرئيسية أولًا."
              action={<Link href="/admin"><Btn variant="primary" size="lg">الصفحة الرئيسية</Btn></Link>} />
          </Sheet>
        </div>
      </>
    );
  }

  return (
    <>
      <TopBar title={report.label} crumbs={subject ? [subject] : undefined}
        panelOpen={panelOpen} onOpenPanel={() => setPanelOpen(true)}
        action={
          <div className="flex items-center gap-2">
            {href && (
              <a href={href} target="_blank" rel="noreferrer">
                <Btn icon={ExternalLink}>فتح في نافذة</Btn>
              </a>
            )}
            <Btn variant="primary" icon={Printer} disabled={!href}
              onClick={() => {
                const f = document.getElementById('report-frame') as HTMLIFrameElement | null;
                f?.contentWindow?.focus();
                f?.contentWindow?.print();
              }}>
              طباعة
            </Btn>
          </div>} />

      <div className="px-6 py-6 pb-16">
        {!href ? (
          <Sheet className="rise mx-auto max-w-column">
            <Empty icon={MousePointerClick}
              title={report.needs === 'student' ? 'اختر طالبًا' : 'اختر حلقة'}
              body={`«${report.label}» يحتاج ${report.needs === 'student' ? 'طالبًا بعينه' : 'حلقة بعينها'} — اختره من اللوحة على اليمين، فتظهر المعاينة هنا.`} />
          </Sheet>
        ) : (
          /* A4 at its real proportions (794 × 1123), scaled to fit the column.
             Rendering the print route itself means the preview cannot drift
             from the sheet: they are the same page. */
          <div className={cx('rise mx-auto w-full', landscape ? 'max-w-[1190px]' : 'max-w-[860px]')}>
            <div className="overflow-x-auto overflow-y-hidden rounded-xl border border-ink-200 bg-ink-100 shadow-soft">
              {/* As tall as the document: a report of three pages shows three
                  pages, one under the other, not a box to scroll inside. */}
              <iframe id="report-frame" key={href} src={href} title={report.label}
                ref={(f) => {
                  /* A frame can finish loading before React attaches
                     `onLoad`; listen ourselves, and catch up if it already has. */
                  if (!f || f.dataset.fit) return;
                  f.dataset.fit = '1';
                  f.addEventListener('load', () => fitFrame(f));
                  if (f.contentDocument?.readyState === 'complete') fitFrame(f);
                }}
                className={cx('block w-full border-0 bg-ink-100',
                  landscape ? 'h-[900px] min-w-[1140px]' : 'h-[1123px]')} />
            </div>
            <p className="mt-3 text-center text-micro text-ink-500">
              هذه الصفحة نفسها هي ما يُطبع — بمقاس A4.
            </p>
          </div>
        )}
      </div>
    </>
  );
}

export default function Page() { return <Suspense><ReportsScreen /></Suspense>; }
