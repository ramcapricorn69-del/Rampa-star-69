import type { Metadata } from 'next';
import DirectSmsPage from './directsms/page';

export const metadata: Metadata = {
  title: 'DirectSMS Hub — Owner Sender Console',
  description:
    'One-way company messaging hub for registered Android RamChat devices with PostgreSQL persistence and optional FCM push.',
};

export default function HomePage() {
  return <DirectSmsPage />;
}
