import type { Metadata } from 'next';
import { Noto_Sans_Ethiopic, Plus_Jakarta_Sans } from 'next/font/google';
import DirectSmsOwnerApp from '@/components/DirectSmsOwnerApp';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
});

const ethiopic = Noto_Sans_Ethiopic({
  subsets: ['ethiopic'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ethiopic',
});

export const metadata: Metadata = {
  title: 'DirectSMS Hub — Owner Sender Console',
  description:
    'One-way company messaging hub for registered Android companion devices with PostgreSQL persistence and optional FCM HTTP v1 push.',
};

export default function DirectSmsPage() {
  return (
    <div
      className={`${jakarta.variable} ${ethiopic.variable}`}
      style={{ fontFamily: 'var(--font-jakarta), var(--font-ethiopic), sans-serif' }}
    >
      <DirectSmsOwnerApp />
    </div>
  );
}
