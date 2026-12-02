'use client';
/* رسائل المعلمين الجديدة — في الصفحة الأولى، وتغيب حين لا جديد. */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { MessageSquareText } from 'lucide-react';
import { Sheet } from '@/components/Sheet';
import { Num } from '@/components/Num';

export function TeacherInboxAlert() {
  const [rows, setRows] = useState<{ from: string; read: boolean }[]>([]);
  useEffect(() => {
    const load = () => fetch('/api/admin/messages').then((r) => (r.ok ? r.json() : null))
      .then((j) => j && setRows(j.inbox ?? [])).catch(() => { /* the alert stays away */ });
    load();
    window.addEventListener('halqah:inbox-read', load);
    return () => window.removeEventListener('halqah:inbox-read', load);
  }, []);
  const unread = rows.filter((r) => !r.read);
  if (!unread.length) return null;
  const names = [...new Set(unread.map((r) => r.from))];
  return (
    <Sheet className="rise mb-4 border-brand-200 bg-brand-50/60">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-800">
            <MessageSquareText size={16} />
          </span>
          <div>
            <p className="text-lg2 font-medium text-ink-900">
              <Num>{unread.length}</Num> {unread.length === 1 ? 'رسالة جديدة' : 'رسائل جديدة'} من المعلمين
            </p>
            <p className="mt-0.5 text-panel text-ink-600">{names.slice(0, 4).join(' · ')}</p>
          </div>
        </div>
        <Link href="/admin/settings?s=messages"
          className="inline-flex h-9 items-center rounded-md bg-brand-800 px-3.5 text-body font-medium text-white shadow-card transition-colors hover:bg-brand-900">
          اقرأها
        </Link>
      </div>
    </Sheet>
  );
}
