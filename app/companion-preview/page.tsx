import type { Metadata } from 'next';
import { Noto_Sans_Ethiopic, Plus_Jakarta_Sans } from 'next/font/google';
import CompanionAppPreview from '@/components/CompanionAppPreview';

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
  title: 'RamChat — Message App UI Preview',
  description: 'Interactive UI preview of the RamChat messaging companion app.',
};

export default function CompanionPreviewPage() {
  return (
    <div
      className={`${jakarta.variable} ${ethiopic.variable}`}
      style={{ fontFamily: 'var(--font-jakarta), var(--font-ethiopic), sans-serif' }}
    >
      <CompanionAppPreview />
    </div>
  );
}
