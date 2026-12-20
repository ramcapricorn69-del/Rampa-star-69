'use client';

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en" className="h-full w-full">
      <body className="h-full w-full m-0 bg-slate-950 text-slate-100 flex items-center justify-center p-4 font-sans">
        <div className="flex flex-col items-center text-center max-w-sm">
          <h2 className="text-xl font-bold mb-2">Something went wrong</h2>
          <p className="text-sm text-slate-400 mb-5">
            An unexpected error occurred. Please try again.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-500"
          >
            Try Again
          </button>
        </div>
      </body>
    </html>
  );
}
