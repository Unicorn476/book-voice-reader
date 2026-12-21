"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  ChevronDown,
  ChevronUp,
  Cloud,
  FileUp,
  Headphones,
  Loader2,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { PdfReader } from "@/components/PdfReader";
import {
  downloadDrivePdf,
  getSavedDriveSession,
  listDrivePdfs,
  requestDriveAccessToken,
  type DrivePdfFile,
} from "@/lib/googleDrive";
import { createSampleBookPdf } from "@/lib/samplePdf";
import { deleteBook, getBookPdf, listBooks, saveBook } from "@/lib/storage";
import type { BookMeta } from "@/types/book";

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";

export default function HomePage() {
  const [books, setBooks] = useState<BookMeta[]>([]);
  const [activeBook, setActiveBook] = useState<BookMeta | null>(null);
  const [activePdfBuffer, setActivePdfBuffer] = useState<ArrayBuffer | null>(null);

  const [driveToken, setDriveToken] = useState<string | null>(null);
  const [driveFiles, setDriveFiles] = useState<DrivePdfFile[]>([]);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [driveOpen, setDriveOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [driveSearch, setDriveSearch] = useState("");

  const refreshLibrary = useCallback(async () => {
    const saved = await listBooks();
    setBooks(saved);
  }, []);

  useEffect(() => {
    let active = true;
    listBooks().then((saved) => {
      if (!active) return;
      setBooks(saved);

      // Restore Google Drive session automatically so user doesn't have to reconnect every time
      const savedSession = getSavedDriveSession();
      if (savedSession.cachedFiles.length > 0) {
        setDriveFiles(savedSession.cachedFiles);
      }
      if (savedSession.token) {
        setDriveToken(savedSession.token);
        listDrivePdfs(savedSession.token)
          .then((files) => {
            if (active) setDriveFiles(files);
          })
          .catch(() => {});
      } else if (savedSession.wasConnected && GOOGLE_CLIENT_ID && navigator.onLine) {
        requestDriveAccessToken(GOOGLE_CLIENT_ID, { silent: true })
          .then(async (token) => {
            if (!active) return;
            setDriveToken(token);
            const files = await listDrivePdfs(token);
            if (active) setDriveFiles(files);
          })
          .catch(() => {});
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const handleDriveLogin = useCallback(async (): Promise<string | null> => {
    setError(null);
    if (!GOOGLE_CLIENT_ID) {
      setError(
        "Google Drive Client ID is not configured yet. Add NEXT_PUBLIC_GOOGLE_CLIENT_ID in .env.local to connect your Drive, or upload a PDF from your device below!"
      );
      return null;
    }
    try {
      setLoadingDrive(true);
      const token = await requestDriveAccessToken(GOOGLE_CLIENT_ID);
      setDriveToken(token);
      const files = await listDrivePdfs(token);
      setDriveFiles(files);
      return token;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google Drive sign-in failed");
      return null;
    } finally {
      setLoadingDrive(false);
    }
  }, []);

  const handleOpenDrivePdf = async (file: DrivePdfFile) => {
    if (!driveToken) return;
    setError(null);
    setOpeningId(file.id);
    try {
      let buffer = await getBookPdf(file.id);
      if (!buffer) {
        buffer = await downloadDrivePdf(driveToken, file.id);
      }
      const meta: BookMeta = {
        id: file.id,
        title: file.name.replace(/\.pdf$/i, ""),
        source: "drive",
        driveFileId: file.id,
        updatedAt: new Date().toISOString(),
      };
      await saveBook(meta, buffer);
      await refreshLibrary();
      setActiveBook(meta);
      setActivePdfBuffer(buffer);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to open Drive PDF");
    } finally {
      setOpeningId(null);
    }
  };

  const handleLocalUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const buffer = await file.arrayBuffer();
      const id = `local-${file.name}-${file.size}`;
      const meta: BookMeta = {
        id,
        title: file.name.replace(/\.pdf$/i, ""),
        source: "local",
        updatedAt: new Date().toISOString(),
      };
      await saveBook(meta, buffer);
      await refreshLibrary();
      setActiveBook(meta);
      setActivePdfBuffer(buffer);
    } catch {
      setError("Could not read that PDF file.");
    }
  };

  const handleOpenSample = async () => {
    const buffer = createSampleBookPdf();
    const meta: BookMeta = {
      id: "sample-active-recall",
      title: "Sample Book: Active Recall & Voice Notes",
      source: "local",
      updatedAt: new Date().toISOString(),
    };
    await saveBook(meta, buffer);
    await refreshLibrary();
    setActiveBook(meta);
    setActivePdfBuffer(buffer);
  };

  const handleOpenCachedBook = async (book: BookMeta) => {
    setOpeningId(book.id);
    setError(null);
    try {
      let buffer = await getBookPdf(book.id);
      if (!buffer && book.source === "drive" && book.driveFileId && driveToken) {
        buffer = await downloadDrivePdf(driveToken, book.driveFileId);
        await saveBook(book, buffer);
      }
      if (!buffer) {
        setError("PDF not cached offline. Connect to Google Drive to download it.");
        return;
      }
      setActiveBook(book);
      setActivePdfBuffer(buffer);
    } finally {
      setOpeningId(null);
    }
  };

  const handleDeleteBook = async (id: string) => {
    await deleteBook(id);
    await refreshLibrary();
  };

  if (activeBook && activePdfBuffer) {
    return (
      <PdfReader
        book={activeBook}
        pdfBuffer={activePdfBuffer}
        driveToken={driveToken}
        onRequestDriveLogin={handleDriveLogin}
        onBack={() => {
          setActiveBook(null);
          setActivePdfBuffer(null);
          refreshLibrary();
        }}
      />
    );
  }

  return (
    <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-amber-600">
            <Headphones className="h-6 w-6" />
            <span className="text-sm font-bold uppercase tracking-wider">BookVoice</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100">
            Your Books, Explained in Your Own Voice
          </h1>
          <p className="mt-1 text-sm text-stone-600 dark:text-stone-400">
            Attach audio notes to any paragraph and record Chapter Gists at the start of each chapter.
          </p>
        </div>

        <button
          type="button"
          onClick={handleDriveLogin}
          disabled={loadingDrive}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-800 disabled:opacity-50 dark:bg-amber-600 dark:hover:bg-amber-700"
        >
          {loadingDrive ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Cloud className="h-4 w-4" />
          )}
          {driveToken ? "Refresh Google Drive" : "Connect Google Drive"}
        </button>
      </div>

      {error && (
        <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {error}
        </div>
      )}

      {/* Quick Actions */}
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-stone-200 bg-white p-4 shadow-2xs transition hover:border-amber-400 dark:border-stone-800 dark:bg-stone-900">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
            <FileUp className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Open PDF from Device
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400">
              Works offline on phone &amp; PC
            </div>
          </div>
          <input
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleLocalUpload}
            className="hidden"
          />
        </label>

        <button
          type="button"
          onClick={handleOpenSample}
          className="flex items-center gap-3 rounded-2xl border border-stone-200 bg-white p-4 text-left shadow-2xs transition hover:border-amber-400 dark:border-stone-800 dark:bg-stone-900"
        >
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-200">
            <Sparkles className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Try Sample Book
            </div>
            <div className="text-xs text-stone-500 dark:text-stone-400">
              Test paragraph notes &amp; chapter gists right now
            </div>
          </div>
        </button>
      </div>

      {/* Google Drive PDFs (Collapsible) */}
      {driveFiles.length > 0 && (
        <section className="mt-6 rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          <button
            type="button"
            onClick={() => setDriveOpen((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <Cloud className="h-4 w-4 text-amber-600" />
              <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Google Drive PDFs ({driveFiles.length})
              </span>
            </div>
            {driveOpen ? (
              <ChevronUp className="h-4 w-4 text-stone-500" />
            ) : (
              <ChevronDown className="h-4 w-4 text-stone-500" />
            )}
          </button>

          {driveOpen && (
            <div className="border-t border-stone-200 p-4 dark:border-stone-800">
              <div className="relative mb-3">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  type="text"
                  value={driveSearch}
                  onChange={(e) => setDriveSearch(e.target.value)}
                  placeholder="Search your Drive PDFs..."
                  className="w-full rounded-xl border border-stone-200 bg-stone-50 py-2 pl-9 pr-3 text-sm text-stone-900 focus:border-amber-500 focus:outline-none dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
                />
              </div>
              <div className="grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
                {driveFiles
                  .filter((f) =>
                    f.name.toLowerCase().includes(driveSearch.trim().toLowerCase())
                  )
                  .map((file) => (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => handleOpenDrivePdf(file)}
                      disabled={openingId === file.id}
                      className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50/70 p-3 text-left transition hover:border-amber-400 dark:border-stone-700 dark:bg-stone-800/60"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Cloud className="h-4 w-4 shrink-0 text-amber-600" />
                        <span className="truncate text-xs font-medium text-stone-900 dark:text-stone-100">
                          {file.name}
                        </span>
                      </div>
                      {openingId === file.id && (
                        <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
                      )}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Offline / Recent Library (Collapsible) */}
      <section className="mt-6 rounded-2xl border border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
        <button
          type="button"
          onClick={() => setLibraryOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3.5 text-left"
        >
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-amber-600" />
            <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
              Your Library ({books.length})
            </span>
          </div>
          {libraryOpen ? (
            <ChevronUp className="h-4 w-4 text-stone-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-stone-500" />
          )}
        </button>

        {libraryOpen && (
          <div className="border-t border-stone-200 p-4 dark:border-stone-800">
            {books.length === 0 ? (
              <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-sm text-stone-500 dark:border-stone-700 dark:text-stone-400">
                No books opened yet. Expand Google Drive PDFs above, upload a PDF, or try the Sample Book.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {books.map((book) => (
                  <div
                    key={book.id}
                    className="flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50/70 p-3.5 dark:border-stone-700 dark:bg-stone-800/60"
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenCachedBook(book)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
                        <BookOpen className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
                          {book.title}
                        </div>
                        <div className="text-xs text-stone-500 dark:text-stone-400">
                          {book.source === "drive" ? "Google Drive · Cached" : "Local PDF"}
                          {book.lastPage ? ` · Page ${book.lastPage}` : ""}
                          {book.pageCount ? `/${book.pageCount}` : ""}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteBook(book.id)}
                      className="ml-2 rounded-lg p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                      aria-label="Remove book from library"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
