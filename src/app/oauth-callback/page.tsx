"use client";

import { useEffect, useState } from "react";

export default function OAuthCallbackPage() {
  const [appUrl] = useState(() => {
    if (typeof window === "undefined") return "com.bookvoice.reader://oauth";
    return `com.bookvoice.reader://oauth${window.location.hash || window.location.search || ""}`;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.location.replace(appUrl);
  }, [appUrl]);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-stone-50 p-6 text-center dark:bg-stone-950">
      <div className="max-w-sm rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900">
        <h1 className="text-lg font-bold text-stone-900 dark:text-stone-100">
          Returning to BookVoice…
        </h1>
        <p className="mt-2 text-xs text-stone-600 dark:text-stone-400">
          If the app didn’t open automatically, tap the button below.
        </p>
        <a
          href={appUrl}
          className="mt-4 inline-block rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-amber-700"
        >
          Open BookVoice
        </a>
      </div>
    </main>
  );
}
