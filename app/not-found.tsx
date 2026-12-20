import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-slate-950 text-slate-100 p-4 text-center">
      <h2 className="text-2xl font-bold mb-2">404 — Page Not Found</h2>
      <p className="text-sm text-slate-400 mb-5">The requested page does not exist.</p>
      <Link
        href="/"
        className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-500"
      >
        Return Home
      </Link>
    </div>
  );
}
