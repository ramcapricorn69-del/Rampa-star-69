import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DirectSMS Hub & RamChat',
  description:
    'One-way company messaging owner console and RamChat companion messaging app backed by PostgreSQL.',
  openGraph: {
    title: 'DirectSMS Hub & RamChat',
    description:
      'One-way company messaging owner console and RamChat companion messaging app backed by PostgreSQL.',
    type: 'website',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0f172a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="h-full w-full">
      <body className="h-full w-full overflow-hidden bg-slate-950 text-slate-100 antialiased">
        {children}
      </body>
    </html>
  );
}
