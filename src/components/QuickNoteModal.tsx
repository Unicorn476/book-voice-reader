"use client";

import { useState } from "react";
import { Check, FileText, X } from "lucide-react";
import type { NoteType } from "@/types/book";

interface QuickNoteModalProps {
  open: boolean;
  type: NoteType;
  pageNumber: number;
  defaultSnippet: string;
  chapterTitle?: string;
  onClose: () => void;
  onSave: (payload: {
    snippet: string;
    textContent: string;
    chapterTitle?: string;
  }) => Promise<void>;
}

export function QuickNoteModal(props: QuickNoteModalProps) {
  if (!props.open) return null;
  return (
    <QuickNoteDialog
      key={`${props.type}-${props.pageNumber}-${props.defaultSnippet}`}
      {...props}
    />
  );
}

function QuickNoteDialog({
  type,
  pageNumber,
  defaultSnippet,
  chapterTitle: initialChapterTitle,
  onClose,
  onSave,
}: QuickNoteModalProps) {
  const [snippet, setSnippet] = useState(defaultSnippet);
  const [textContent, setTextContent] = useState("");
  const [chapterTitle, setChapterTitle] = useState(initialChapterTitle || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    if (!textContent.trim()) {
      setError("Please type your note before saving.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({
        snippet: snippet.trim() || (type === "chapter-gist" ? "Chapter Gist" : `Page ${pageNumber}`),
        textContent: textContent.trim(),
        chapterTitle: type === "chapter-gist" ? chapterTitle.trim() || undefined : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save note");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-4">
      <div className="w-full max-w-md rounded-t-2xl bg-white p-5 shadow-2xl sm:rounded-2xl dark:bg-stone-900">
        <div className="flex items-center justify-between">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300">
              <FileText className="h-3 w-3" />
              {type === "chapter-gist" ? "Chapter Quick Note" : `Quick Text Note · Page ${pageNumber}`}
            </span>
            <h3 className="mt-1.5 text-base font-semibold text-stone-900 dark:text-stone-100">
              Write your quick explanation
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {type === "chapter-gist" && (
          <div className="mt-3">
            <label className="block text-xs font-medium text-stone-600 dark:text-stone-400">
              Chapter Name
            </label>
            <input
              type="text"
              value={chapterTitle}
              onChange={(e) => setChapterTitle(e.target.value)}
              placeholder="e.g., Chapter 4: Thermodynamics"
              className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
            />
          </div>
        )}

        <div className="mt-3">
          <label className="block text-xs font-medium text-stone-600 dark:text-stone-400">
            Selected Line / Word / Concept
          </label>
          <input
            type="text"
            value={snippet}
            onChange={(e) => setSnippet(e.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
          />
        </div>

        <div className="mt-3">
          <label className="block text-xs font-medium text-stone-600 dark:text-stone-400">
            Your Quick Note
          </label>
          <textarea
            rows={4}
            autoFocus
            value={textContent}
            onChange={(e) => setTextContent(e.target.value)}
            placeholder="Type your note in Tamil, Tanglish, or English..."
            className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-900 focus:border-emerald-500 focus:outline-none dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
          />
        </div>

        {error && (
          <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow hover:bg-emerald-700 disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            {saving ? "Saving..." : "Save Quick Note"}
          </button>
        </div>
      </div>
    </div>
  );
}
