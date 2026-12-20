"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Mic, RotateCcw, Square, X } from "lucide-react";
import { formatDuration, getBestAudioMimeType } from "@/lib/audio";
import type { NoteType } from "@/types/book";

interface AudioRecorderModalProps {
  open: boolean;
  type: NoteType;
  pageNumber: number;
  defaultSnippet: string;
  chapterTitle?: string;
  onClose: () => void;
  onSave: (payload: {
    blob: Blob;
    mimeType: string;
    durationSec: number;
    snippet: string;
    chapterTitle?: string;
  }) => Promise<void>;
}

export function AudioRecorderModal(props: AudioRecorderModalProps) {
  if (!props.open) return null;
  return (
    <AudioRecorderDialog
      key={`${props.type}-${props.pageNumber}-${props.defaultSnippet}`}
      {...props}
    />
  );
}

function AudioRecorderDialog({
  type,
  pageNumber,
  defaultSnippet,
  chapterTitle: initialChapterTitle,
  onClose,
  onSave,
}: AudioRecorderModalProps) {
  const [snippet, setSnippet] = useState(defaultSnippet);
  const [chapterTitle, setChapterTitle] = useState(initialChapterTitle || "");
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState("audio/webm");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      stopStream();
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [stopStream]);

  useEffect(() => {
    return () => {
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Microphone access requires HTTPS or localhost.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const chosenMime = getBestAudioMimeType();
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      const activeMime = recorder.mimeType || chosenMime || "audio/webm";
      setMimeType(activeMime);
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: activeMime });
        setRecordedBlob(blob);
        const url = URL.createObjectURL(blob);
        setRecordedUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return url;
        });
        stopStream();
      };

      recorder.start(250);
      mediaRecorderRef.current = recorder;
      setRecording(true);
      setSeconds(0);
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not access microphone. Check permissions."
      );
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  };

  const handleSave = async () => {
    if (!recordedBlob) return;
    setSaving(true);
    try {
      await onSave({
        blob: recordedBlob,
        mimeType,
        durationSec: Math.max(1, seconds),
        snippet: snippet.trim() || (type === "chapter-gist" ? "Chapter Gist" : `Page ${pageNumber}`),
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
            <span className="inline-block rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-900/50 dark:text-amber-300">
              {type === "chapter-gist" ? "Chapter Gist Audio" : `Paragraph Note · Page ${pageNumber}`}
            </span>
            <h3 className="mt-1.5 text-base font-semibold text-stone-900 dark:text-stone-100">
              {type === "chapter-gist"
                ? "Record your chapter summary"
                : "Explain this concept in your words"}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              if (recording) stopRecording();
              onClose();
            }}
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
              className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-none dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
            />
          </div>
        )}

        <div className="mt-3">
          <label className="block text-xs font-medium text-stone-600 dark:text-stone-400">
            {type === "chapter-gist" ? "Short Gist Label" : "Paragraph / Concept Reference"}
          </label>
          <textarea
            rows={2}
            value={snippet}
            onChange={(e) => setSnippet(e.target.value)}
            className="mt-1 w-full rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-sm text-stone-900 focus:border-amber-500 focus:outline-none dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
          />
        </div>

        {error && (
          <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-col items-center rounded-xl bg-stone-50 p-4 dark:bg-stone-800/60">
          <div className="font-mono text-2xl font-bold text-stone-900 dark:text-stone-100">
            {formatDuration(seconds)}
          </div>
          <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            {recording
              ? "Recording... tap stop when done"
              : recordedBlob
              ? "Preview your recording below"
              : "Tap mic to start recording"}
          </p>

          <div className="mt-4 flex items-center gap-3">
            {!recording && !recordedBlob && (
              <button
                type="button"
                onClick={startRecording}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition hover:bg-red-700 active:scale-95"
                aria-label="Start recording"
              >
                <Mic className="h-6 w-6" />
              </button>
            )}

            {recording && (
              <button
                type="button"
                onClick={stopRecording}
                className="flex h-14 w-14 animate-pulse items-center justify-center rounded-full bg-stone-900 text-white shadow-lg dark:bg-stone-100 dark:text-stone-900"
                aria-label="Stop recording"
              >
                <Square className="h-5 w-5 fill-current" />
              </button>
            )}

            {!recording && recordedBlob && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setRecordedBlob(null);
                    setRecordedUrl(null);
                    setSeconds(0);
                  }}
                  className="flex items-center gap-1.5 rounded-xl border border-stone-300 px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-700"
                >
                  <RotateCcw className="h-4 w-4" />
                  Re-record
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white shadow hover:bg-amber-700 disabled:opacity-50"
                >
                  <Check className="h-4 w-4" />
                  {saving ? "Saving..." : "Save Note"}
                </button>
              </>
            )}
          </div>

          {recordedUrl && !recording && (
            <audio controls src={recordedUrl} className="mt-4 w-full" />
          )}
        </div>
      </div>
    </div>
  );
}
