import type { Metadata } from 'next';
import { JoinStatus } from '@/components/join/JoinStatus';

export const metadata: Metadata = {
  title: 'حالة طلب التسجيل — حلقات جامع محمد العبدالكريم',
  robots: { index: false },
};

export default function Page() { return <JoinStatus />; }
