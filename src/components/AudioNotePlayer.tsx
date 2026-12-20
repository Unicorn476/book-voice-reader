"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, Pause, Play, Trash2, Volume2 } from "lucide-react";
import { formatDuration } from "@/lib/audio";
import { getAudioBlob } from "@/lib/storage";
import type { AudioNote } from "@/types/book";

interface AudioNotePlayerProps {
  note: AudioNote;
  selected?: boolean;
  onDelete?: (note: AudioNote) => void;
  onJumpToPage?: (page: number) => void;
  compact?: boolean;
}

const SPEEDS = [1, 1.25, 1.5, 2] as const;

export function AudioNotePlayer({
  note,
  selected = false,
  onDelete,
  onJumpToPage,
  compact = false,
}: AudioNotePlayerProps) {
  const isText = note.mode === "text";
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);
  const [missingBlob, setMissingBlob] = useState(false);

  useEffect(() => {
    if (isText) return;
    let active = true;
    let url: string | null = null;
    getAudioBlob(note.audioId).then((blob) => {
      if (!active) return;
      if (!blob) {
        setMissingBlob(true);
        return;
      }
      setMissingBlob(false);
      url = URL.createObjectURL(blob);
      setObjectUrl(url);
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [note.audioId, isText]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEEDS[speedIdx];
    }
  }, [speedIdx]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  const cycleSpeed = () => {
    setSpeedIdx((prev) => (prev + 1) % SPEEDS.length);
  };

  const progress =
    note.durationSec > 0 ? Math.min(100, (currentTime / note.durationSec) * 100) : 0;

  return (
    <div
      className={`rounded-xl border bg-white shadow-xs transition dark:bg-stone-900 ${
        selected
          ? "border-amber-500 ring-2 ring-amber-400/50"
          : "border-stone-200 dark:border-stone-800"
      } ${compact ? "p-2.5" : "p-3.5"}`}
    >
      {!isText && objectUrl && (
        <audio
          ref={audioRef}
          src={objectUrl}
          preload="metadata"
          onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
        />
      )}

      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div
            className={`flex items-center gap-1.5 text-xs font-medium ${
              isText
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-amber-700 dark:text-amber-400"
            }`}
          >
            {isText ? (
              <FileText className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {note.type === "chapter-gist"
                ? `Chapter Gist${note.chapterTitle ? `: ${note.chapterTitle}` : ""}`
                : isText
                ? `Quick Note · Page ${note.pageNumber}`
                : `Audio Note · Page ${note.pageNumber}`}
            </span>
            {!note.synced && (
              <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] text-stone-500 dark:bg-stone-800 dark:text-stone-400">
                Local
              </span>
            )}
          </div>
          <p className="mt-1 line-clamp-2 text-xs text-stone-500 dark:text-stone-400">
            “{note.paragraphSnippet}”
          </p>
        </div>

        <div className="flex items-center gap-1">
          {onJumpToPage && (
            <button
              type="button"
              onClick={() => onJumpToPage(note.pageNumber)}
              className="shrink-0 rounded-md bg-stone-100 px-2 py-1 text-[11px] font-medium text-stone-700 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-200 dark:hover:bg-stone-700"
            >
              p.{note.pageNumber}
            </button>
          )}
          {isText && onDelete && (
            <button
              type="button"
              onClick={() => onDelete(note)}
              className="rounded-md p-1 text-stone-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
              aria-label="Delete note"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {isText ? (
        <div className="mt-2 rounded-lg bg-emerald-50/60 px-3 py-2 text-xs whitespace-pre-wrap text-stone-800 dark:bg-emerald-950/30 dark:text-stone-200">
          {note.textContent}
        </div>
      ) : (
        <div className="mt-2.5 flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlay}
            disabled={!objectUrl || missingBlob}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-600 text-white transition hover:bg-amber-700 disabled:opacity-40"
            aria-label={playing ? "Pause audio note" : "Play audio note"}
          >
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
          </button>

          <div className="flex-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-stone-200 dark:bg-stone-700">
              <div
                className="h-full rounded-full bg-amber-600 transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="mt-1 flex justify-between text-[11px] text-stone-500 dark:text-stone-400">
              <span>{formatDuration(currentTime)}</span>
              <span>{missingBlob ? "Sync from Drive to play" : formatDuration(note.durationSec)}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={cycleSpeed}
            className="rounded-md border border-stone-200 px-1.5 py-1 text-[11px] font-semibold text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
            title="Playback speed"
          >
            {SPEEDS[speedIdx]}x
          </button>

          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(note)}
              className="rounded-md p-1.5 text-stone-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
              aria-label="Delete note"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
