"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as pdfjsLib from "pdfjs-dist";
import {
  ArrowLeft,
  BookmarkPlus,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudUpload,
  CornerDownRight,
  FileText,
  Headphones,
  ListMusic,
  ListTree,
  Mic,
  Plus,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { AudioNotePlayer } from "@/components/AudioNotePlayer";
import { AudioRecorderModal } from "@/components/AudioRecorderModal";
import { QuickNoteModal } from "@/components/QuickNoteModal";
import {
  deleteAudioNote,
  deleteChapterMarker,
  getAudioBlob,
  getChaptersForBook,
  getNotesForBook,
  saveAudioNote,
  saveBook,
  saveChapterMarker,
} from "@/lib/storage";
import { loadBookNotesFromDrive, syncBookNotesToDrive } from "@/lib/googleDrive";
import type { AudioNote, BookMeta, ChapterMarker, NoteScope, NoteType } from "@/types/book";

pdfjsLib.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

interface TextSpanBox {
  text: string;
  xRatio: number;
  yRatio: number;
  wRatio: number;
  hRatio: number;
}

interface PinTarget {
  snippet: string;
  xRatio: number;
  yRatio: number;
  wRatio: number;
  hRatio: number;
}

interface ActionPopupState {
  open: boolean;
  scope: NoteScope;
  wordTarget: PinTarget;
  paragraphTarget: PinTarget;
}

interface PdfReaderProps {
  book: BookMeta;
  pdfBuffer: ArrayBuffer;
  driveToken: string | null;
  onBack: () => void;
  onRequestDriveLogin?: () => Promise<string | null>;
}

export function PdfReader({
  book,
  pdfBuffer,
  driveToken,
  onBack,
  onRequestDriveLogin,
}: PdfReaderProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pageWrapRef = useRef<HTMLDivElement | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const syncInFlightRef = useRef(false);
  const deletedNoteIdsRef = useRef<Set<string>>(new Set());
  const deletedChapterIdsRef = useRef<Set<string>>(new Set());

  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(book.pageCount || 1);
  const [pageNumber, setPageNumber] = useState(book.lastPage || 1);
  const [scale, setScale] = useState(1.2);
  const [textSpans, setTextSpans] = useState<TextSpanBox[]>([]);

  const [notes, setNotes] = useState<AudioNote[]>([]);
  const [chapters, setChapters] = useState<ChapterMarker[]>([]);
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [showSidebar, setShowSidebar] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<"notes" | "chapters">("notes");
  const [notesFilter, setNotesFilter] = useState<"page" | "audio" | "text" | "gists" | "all">(
    "page"
  );
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  // Floating long-press / double-tap action popup
  const [actionPopup, setActionPopup] = useState<ActionPopupState>({
    open: false,
    scope: "word",
    wordTarget: { snippet: "", xRatio: 0.5, yRatio: 0.3, wRatio: 0.06, hRatio: 0.022 },
    paragraphTarget: { snippet: "", xRatio: 0.3, yRatio: 0.25, wRatio: 0.5, hRatio: 0.1 },
  });

  // Audio Recorder & Quick Text Note modal state
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [noteType, setNoteType] = useState<NoteType>("paragraph");
  const [noteScope, setNoteScope] = useState<NoteScope>("word");
  const [noteSnippet, setNoteSnippet] = useState("");
  const [noteXRatio, setNoteXRatio] = useState(0.5);
  const [noteYRatio, setNoteYRatio] = useState(0.2);
  const [noteWRatio, setNoteWRatio] = useState<number | undefined>(undefined);
  const [noteHRatio, setNoteHRatio] = useState<number | undefined>(undefined);
  const [noteChapterTitle, setNoteChapterTitle] = useState<string | undefined>(undefined);

  // Chapter / Sub-chapter creator
  const [markingChapter, setMarkingChapter] = useState(false);
  const [newChapterTitle, setNewChapterTitle] = useState("");
  const [newChapterPage, setNewChapterPage] = useState(1);
  const [newChapterParentId, setNewChapterParentId] = useState<string>("");

  // Load PDF document
  useEffect(() => {
    let cancelled = false;
    const copy = pdfBuffer.slice(0);
    const loadingTask = pdfjsLib.getDocument({ data: copy });
    loadingTask.promise
      .then(async (doc) => {
        if (cancelled) return;
        setPdfDoc(doc);
        setNumPages(doc.numPages);
        if (book.pageCount !== doc.numPages) {
          await saveBook({
            ...book,
            pageCount: doc.numPages,
            updatedAt: new Date().toISOString(),
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.error("Failed to load PDF:", err);
        }
      });
    return () => {
      cancelled = true;
      loadingTask.destroy().catch(() => {});
    };
  }, [pdfBuffer, book]);

  // Load notes & chapters from IndexedDB
  const refreshLocalData = useCallback(async () => {
    const [loadedNotes, loadedChapters] = await Promise.all([
      getNotesForBook(book.id),
      getChaptersForBook(book.id),
    ]);
    setNotes(loadedNotes);
    setChapters(loadedChapters);
  }, [book.id]);

  useEffect(() => {
    let active = true;
    Promise.all([getNotesForBook(book.id), getChaptersForBook(book.id)]).then(
      ([loadedNotes, loadedChapters]) => {
        if (!active) return;
        setNotes(loadedNotes);
        setChapters(loadedChapters);
      }
    );
    return () => {
      active = false;
    };
  }, [book.id]);

  // Keyboard arrow navigation on PC
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "ArrowRight") {
        setPageNumber((p) => Math.min(numPages, p + 1));
      } else if (e.key === "ArrowLeft") {
        setPageNumber((p) => Math.max(1, p - 1));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [numPages]);

  // Render current PDF page + extract word/line boxes
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;

    const renderPage = async () => {
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
        }
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const containerWidth = pageWrapRef.current?.clientWidth || 720;
        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = Math.min(scale, (containerWidth - 16) / baseViewport.width);
        const effectiveScale = window.innerWidth < 640 ? fitScale : scale;

        const viewport = page.getViewport({ scale: effectiveScale });
        const dpr = window.devicePixelRatio || 1;
        const canvas = canvasRef.current!;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const task = page.render({ canvasContext: ctx, viewport, canvas });
        renderTaskRef.current = task;
        await task.promise;
        if (cancelled) return;

        const textContent = await page.getTextContent();
        if (cancelled) return;

        const spans: TextSpanBox[] = [];
        for (const item of textContent.items) {
          if (!("str" in item) || !item.str.trim()) continue;
          const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
          const x = tx[4];
          const y = tx[5];
          const w = (item.width || 20) * effectiveScale;
          const h = Math.max(11, Math.abs(tx[3]) || 13);
          const raw = item.str;
          const totalLen = Math.max(1, raw.length);

          // Split multi-word items into individual word bounding boxes so single-word pinning is exact
          const regex = /\S+/g;
          let match: RegExpExecArray | null;
          while ((match = regex.exec(raw)) !== null) {
            const word = match[0];
            const wordX = x + (match.index / totalLen) * w;
            const wordW = (word.length / totalLen) * w;
            spans.push({
              text: word,
              xRatio: Math.max(0, Math.min(1, wordX / viewport.width)),
              yRatio: Math.max(0, Math.min(1, (y - h) / viewport.height)),
              wRatio: Math.max(0.012, Math.min(1, wordW / viewport.width)),
              hRatio: Math.max(0.016, Math.min(0.12, h / viewport.height)),
            });
          }
        }
        setTextSpans(spans);

        saveBook({
          ...book,
          pageCount: pdfDoc.numPages,
          lastPage: pageNumber,
          updatedAt: new Date().toISOString(),
        }).catch(() => {});
      } catch {
        // Ignore cancelled render
      }
    };

    renderPage();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pageNumber, scale, book]);

  const topChapters = useMemo(
    () =>
      chapters
        .filter((c) => !c.parentId)
        .sort((a, b) => a.startPage - b.startPage),
    [chapters]
  );

  const subChaptersByParent = useMemo(() => {
    const map = new Map<string, ChapterMarker[]>();
    for (const c of chapters) {
      if (!c.parentId) continue;
      const list = map.get(c.parentId) || [];
      list.push(c);
      map.set(c.parentId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startPage - b.startPage);
    }
    return map;
  }, [chapters]);

  const currentChapter = useMemo(() => {
    const matching = chapters
      .filter((c) => c.startPage <= pageNumber)
      .sort((a, b) => a.startPage - b.startPage);
    return matching[matching.length - 1] || null;
  }, [chapters, pageNumber]);

  const isChapterStartPage = useMemo(
    () => chapters.some((c) => c.startPage === pageNumber),
    [chapters, pageNumber]
  );

  const pagePinNotes = useMemo(
    () => notes.filter((n) => n.type === "paragraph" && n.pageNumber === pageNumber),
    [notes, pageNumber]
  );

  const pageGistNotes = useMemo(
    () => notes.filter((n) => n.type === "chapter-gist" && n.pageNumber === pageNumber),
    [notes, pageNumber]
  );

  const filteredNotes = useMemo(() => {
    if (notesFilter === "page") return notes.filter((n) => n.pageNumber === pageNumber);
    if (notesFilter === "audio") return notes.filter((n) => n.mode !== "text");
    if (notesFilter === "text") return notes.filter((n) => n.mode === "text");
    if (notesFilter === "gists") return notes.filter((n) => n.type === "chapter-gist");
    return notes;
  }, [notes, notesFilter, pageNumber]);

  // Compute exact word target + column-aware whole-paragraph target at (xRatio, yRatio)
  const findTargetsAtPoint = useCallback(
    (xRatio: number, yRatio: number): { wordTarget: PinTarget; paragraphTarget: PinTarget } => {
      const selected = window.getSelection()?.toString().trim();

      // 1. Find closest word span
      let bestSpan: TextSpanBox | null = null;
      let bestDist = Infinity;
      for (const s of textSpans) {
        const cx = s.xRatio + s.wRatio * 0.5;
        const cy = s.yRatio + s.hRatio * 0.5;
        const dx = Math.max(0, Math.abs(xRatio - cx) - s.wRatio * 0.5);
        const dy = Math.max(0, Math.abs(yRatio - cy) - s.hRatio * 0.5);
        const dist = dx + dy * 2.5;
        if (dist < bestDist && dy < 0.025 && dx < 0.04) {
          bestDist = dist;
          bestSpan = s;
        }
      }

      const wordTarget: PinTarget = bestSpan
        ? {
            snippet: selected ? selected.slice(0, 180) : bestSpan.text,
            xRatio: bestSpan.xRatio,
            yRatio: bestSpan.yRatio,
            wRatio: bestSpan.wRatio,
            hRatio: bestSpan.hRatio,
          }
        : {
            snippet: selected ? selected.slice(0, 180) : `Page ${pageNumber} spot`,
            xRatio: Math.max(0.02, xRatio - 0.03),
            yRatio: Math.max(0.02, yRatio - 0.01),
            wRatio: 0.06,
            hRatio: 0.022,
          };

      // 2. Group contiguous lines in the same column into a Whole Paragraph
      if (!bestSpan) {
        return {
          wordTarget,
          paragraphTarget: {
            snippet: selected ? selected.slice(0, 220) : `Page ${pageNumber} paragraph`,
            xRatio: Math.max(0.05, xRatio - 0.25),
            yRatio: Math.max(0.03, yRatio - 0.05),
            wRatio: 0.5,
            hRatio: 0.1,
          },
        };
      }

      // Group spans into visual lines, keeping only spans in the same column as bestSpan
      const anchorX = bestSpan.xRatio + bestSpan.wRatio * 0.5;
      const lineMap = new Map<number, TextSpanBox[]>();
      for (const s of textSpans) {
        const key = Math.round((s.yRatio + s.hRatio * 0.5) * 120);
        const arr = lineMap.get(key) || [];
        arr.push(s);
        lineMap.set(key, arr);
      }

      // For each line, keep only the horizontal segment connected to anchorX (no >0.08 column gap)
      interface LineSegment {
        yMid: number;
        minX: number;
        maxX: number;
        minY: number;
        maxY: number;
        text: string;
      }
      const segments: LineSegment[] = [];
      for (const arr of lineMap.values()) {
        const sorted = arr.sort((a, b) => a.xRatio - b.xRatio);
        // Split into column segments separated by gap > 0.06
        const groups: TextSpanBox[][] = [];
        for (const s of sorted) {
          const cur = groups[groups.length - 1];
          if (!cur) {
            groups.push([s]);
          } else {
            const prev = cur[cur.length - 1];
            if (s.xRatio - (prev.xRatio + prev.wRatio) > 0.06) {
              groups.push([s]);
            } else {
              cur.push(s);
            }
          }
        }
        // Pick the segment overlapping or nearest anchorX within column bounds
        const colSeg = groups.find((g) => {
          const gMin = g[0].xRatio;
          const gMax = g[g.length - 1].xRatio + g[g.length - 1].wRatio;
          return anchorX >= gMin - 0.15 && anchorX <= gMax + 0.15;
        });
        if (!colSeg) continue;
        const minX = colSeg[0].xRatio;
        const maxX = Math.max(...colSeg.map((s) => s.xRatio + s.wRatio));
        const minY = Math.min(...colSeg.map((s) => s.yRatio));
        const maxY = Math.max(...colSeg.map((s) => s.yRatio + s.hRatio));
        segments.push({
          yMid: (minY + maxY) * 0.5,
          minX,
          maxX,
          minY,
          maxY,
          text: colSeg.map((s) => s.text).join(" "),
        });
      }

      segments.sort((a, b) => a.yMid - b.yMid);
      const anchorY = bestSpan.yRatio + bestSpan.hRatio * 0.5;
      let anchorIdx = segments.findIndex((seg) => Math.abs(seg.yMid - anchorY) < 0.015);
      if (anchorIdx < 0) anchorIdx = 0;

      let startIdx = anchorIdx;
      while (startIdx > 0 && segments[startIdx].yMid - segments[startIdx - 1].yMid < 0.026) {
        startIdx--;
      }
      let endIdx = anchorIdx;
      while (
        endIdx < segments.length - 1 &&
        segments[endIdx + 1].yMid - segments[endIdx].yMid < 0.026
      ) {
        endIdx++;
      }

      const paraLines = segments.slice(startIdx, endIdx + 1);
      if (paraLines.length === 0) {
        return { wordTarget, paragraphTarget: wordTarget };
      }

      const pMinX = Math.min(...paraLines.map((l) => l.minX));
      const pMaxX = Math.max(...paraLines.map((l) => l.maxX));
      const pMinY = Math.min(...paraLines.map((l) => l.minY));
      const pMaxY = Math.max(...paraLines.map((l) => l.maxY));
      const pText = paraLines.map((l) => l.text).join(" ").slice(0, 240);

      return {
        wordTarget,
        paragraphTarget: {
          snippet: selected ? selected.slice(0, 240) : pText,
          xRatio: pMinX,
          yRatio: pMinY,
          wRatio: Math.max(0.1, pMaxX - pMinX),
          hRatio: Math.max(0.03, pMaxY - pMinY),
        },
      };
    },
    [textSpans, pageNumber]
  );

  const triggerActionMenuAt = useCallback(
    (clientX: number, clientY: number, rect: DOMRect) => {
      const xRatio = Math.max(0.04, Math.min(0.96, (clientX - rect.left) / rect.width));
      const yRatio = Math.max(0.04, Math.min(0.94, (clientY - rect.top) / rect.height));
      const { wordTarget, paragraphTarget } = findTargetsAtPoint(xRatio, yRatio);
      setActionPopup({
        open: true,
        scope: "word",
        wordTarget,
        paragraphTarget,
      });
    },
    [findTargetsAtPoint]
  );

  const openNoteModalFromPopup = (mode: "audio" | "text") => {
    const target =
      actionPopup.scope === "paragraph" ? actionPopup.paragraphTarget : actionPopup.wordTarget;
    setNoteType("paragraph");
    setNoteScope(actionPopup.scope);
    setNoteSnippet(target.snippet);
    setNoteXRatio(target.xRatio);
    setNoteYRatio(target.yRatio);
    setNoteWRatio(target.wRatio);
    setNoteHRatio(target.hRatio);
    setNoteChapterTitle(currentChapter?.title);
    setActionPopup((p) => ({ ...p, open: false }));
    if (mode === "audio") {
      setRecorderOpen(true);
    } else {
      setQuickNoteOpen(true);
    }
  };

  const openChapterGist = (mode: "audio" | "text") => {
    setNoteType("chapter-gist");
    setNoteScope("paragraph");
    setNoteChapterTitle(currentChapter?.title || `Chapter (Page ${pageNumber})`);
    setNoteSnippet(
      currentChapter?.title
        ? `Gist of ${currentChapter.title}`
        : `Chapter Gist starting at Page ${pageNumber}`
    );
    setNoteXRatio(0.5);
    setNoteYRatio(0.05);
    setNoteWRatio(undefined);
    setNoteHRatio(undefined);
    if (mode === "audio") {
      setRecorderOpen(true);
    } else {
      setQuickNoteOpen(true);
    }
  };

  const syncWithDrive = useCallback(
    async ({
      pullRemote = true,
      interactive = true,
    }: { pullRemote?: boolean; interactive?: boolean } = {}) => {
      if (syncInFlightRef.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        if (interactive) setSyncMessage("Offline — notes will auto-sync when online.");
        return;
      }

      let token = driveToken;
      if (!token && interactive && onRequestDriveLogin) {
        token = await onRequestDriveLogin();
      }
      if (!token) {
        if (interactive) setSyncMessage("Sign in with Google Drive to sync.");
        return;
      }

      syncInFlightRef.current = true;
      setSyncing(true);
      if (interactive) setSyncMessage(null);
      try {
        if (pullRemote) {
          const remote = await loadBookNotesFromDrive(token, book.id);
          if (remote) {
            const currentLocal = await getNotesForBook(book.id);
            const localIds = new Set(currentLocal.map((n) => n.id));
            for (const rNote of remote.notes) {
              if (!localIds.has(rNote.id) && !deletedNoteIdsRef.current.has(rNote.id)) {
                let blob: Blob | undefined;
                if (rNote.mode !== "text" && rNote.driveAudioFileId) {
                  blob = await remote.downloadAudio(rNote.driveAudioFileId);
                }
                await saveAudioNote({ ...rNote, synced: true }, blob);
              }
            }
            for (const ch of remote.chapters) {
              if (!deletedChapterIdsRef.current.has(ch.id)) {
                await saveChapterMarker(ch);
              }
            }
          }
        }

        const latestNotes = await getNotesForBook(book.id);
        const latestChapters = await getChaptersForBook(book.id);
        const syncedNotes = await syncBookNotesToDrive(
          token,
          book.id,
          latestNotes,
          latestChapters,
          getAudioBlob
        );
        for (const n of syncedNotes) {
          await saveAudioNote(n);
        }
        await refreshLocalData();
        if (interactive) setSyncMessage("Synced with Google Drive!");
      } catch (err) {
        if (interactive) {
          setSyncMessage(err instanceof Error ? err.message : "Sync failed");
        }
      } finally {
        syncInFlightRef.current = false;
        setSyncing(false);
      }
    },
    [book.id, driveToken, onRequestDriveLogin, refreshLocalData]
  );

  // Auto-pull & sync when book opens (if Drive is connected) and when internet reconnects
  useEffect(() => {
    if (!driveToken) return;
    let active = true;
    Promise.resolve().then(() => {
      if (active) syncWithDrive({ pullRemote: true, interactive: false });
    });

    const onOnline = () => {
      syncWithDrive({ pullRemote: true, interactive: false });
    };
    window.addEventListener("online", onOnline);
    return () => {
      active = false;
      window.removeEventListener("online", onOnline);
    };
  }, [driveToken, syncWithDrive]);

  const handleSyncDrive = () => syncWithDrive({ pullRemote: true, interactive: true });

  const handleSaveAudioNote = async ({
    blob,
    mimeType,
    durationSec,
    snippet,
    chapterTitle,
  }: {
    blob: Blob;
    mimeType: string;
    durationSec: number;
    snippet: string;
    chapterTitle?: string;
  }) => {
    const id = createId("note");
    const newNote: AudioNote = {
      id,
      bookId: book.id,
      type: noteType,
      mode: "audio",
      scope: noteScope,
      pageNumber,
      chapterTitle: chapterTitle || currentChapter?.title,
      paragraphSnippet: snippet,
      xRatio: noteXRatio,
      yRatio: noteYRatio,
      wRatio: noteWRatio,
      hRatio: noteHRatio,
      audioId: `audio-${id}`,
      mimeType,
      durationSec,
      createdAt: new Date().toISOString(),
      synced: false,
    };
    await saveAudioNote(newNote, blob);
    await refreshLocalData();
    setActiveNoteId(newNote.id);
    setNotesFilter("page");
    syncWithDrive({ pullRemote: false, interactive: false });
  };

  const handleSaveQuickTextNote = async ({
    snippet,
    textContent,
    chapterTitle,
  }: {
    snippet: string;
    textContent: string;
    chapterTitle?: string;
  }) => {
    const id = createId("note");
    const newNote: AudioNote = {
      id,
      bookId: book.id,
      type: noteType,
      mode: "text",
      scope: noteScope,
      pageNumber,
      chapterTitle: chapterTitle || currentChapter?.title,
      paragraphSnippet: snippet,
      textContent,
      xRatio: noteXRatio,
      yRatio: noteYRatio,
      wRatio: noteWRatio,
      hRatio: noteHRatio,
      audioId: `text-${id}`,
      mimeType: "text/plain",
      durationSec: 0,
      createdAt: new Date().toISOString(),
      synced: false,
    };
    await saveAudioNote(newNote);
    await refreshLocalData();
    setActiveNoteId(newNote.id);
    setNotesFilter("page");
    syncWithDrive({ pullRemote: false, interactive: false });
  };

  const handleDeleteNote = async (note: AudioNote) => {
    deletedNoteIdsRef.current.add(note.id);
    await deleteAudioNote(note);
    if (activeNoteId === note.id) setActiveNoteId(null);
    await refreshLocalData();
    syncWithDrive({ pullRemote: false, interactive: false });
  };

  const handleSaveChapter = async () => {
    if (!newChapterTitle.trim()) return;
    await saveChapterMarker({
      id: createId("ch"),
      bookId: book.id,
      title: newChapterTitle.trim(),
      startPage: Math.max(1, Math.min(numPages, newChapterPage || pageNumber)),
      parentId: newChapterParentId || null,
    });
    setNewChapterTitle("");
    setNewChapterParentId("");
    setMarkingChapter(false);
    await refreshLocalData();
    syncWithDrive({ pullRemote: false, interactive: false });
  };

  const handleDeleteChapter = async (id: string) => {
    deletedChapterIdsRef.current.add(id);
    await deleteChapterMarker(id);
    await refreshLocalData();
    syncWithDrive({ pullRemote: false, interactive: false });
  };

  // Touch handlers: Long-press (450ms) to add note + Swipe Left/Right to change page
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    const targetEl = e.currentTarget;
    touchStartRef.current = { x: t.clientX, y: t.clientY, time: Date.now() };
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    const rect = targetEl.getBoundingClientRect();
    longPressTimerRef.current = window.setTimeout(() => {
      triggerActionMenuAt(t.clientX, t.clientY, rect);
      touchStartRef.current = null;
    }, 450);
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!touchStartRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = Math.abs(t.clientX - touchStartRef.current.x);
    const dy = Math.abs(t.clientY - touchStartRef.current.y);
    if (dx > 12 || dy > 12) {
      if (longPressTimerRef.current) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    if (!touchStartRef.current || e.changedTouches.length !== 1) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touchStartRef.current.x;
    const dy = t.clientY - touchStartRef.current.y;
    const elapsed = Date.now() - touchStartRef.current.time;
    touchStartRef.current = null;

    if (elapsed < 500 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) {
        setPageNumber((p) => Math.min(numPages, p + 1));
      } else {
        setPageNumber((p) => Math.max(1, p - 1));
      }
    }
  };

  return (
    <div className="flex h-screen flex-col bg-stone-100 dark:bg-stone-950">
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 bg-white px-3 py-2.5 shadow-2xs dark:border-stone-800 dark:bg-stone-900">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg p-1.5 text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
            aria-label="Back to library"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold text-stone-900 dark:text-stone-100">
              {book.title}
            </h1>
            <p className="text-[11px] text-stone-500 dark:text-stone-400">
              Page {pageNumber} of {numPages}
              {currentChapter ? ` · ${currentChapter.title}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Page navigation */}
          <div className="flex items-center rounded-lg border border-stone-200 bg-stone-50 dark:border-stone-700 dark:bg-stone-800">
            <button
              type="button"
              disabled={pageNumber <= 1}
              onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
              className="p-1.5 text-stone-700 disabled:opacity-30 dark:text-stone-200"
              aria-label="Previous page"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 text-xs font-medium text-stone-700 dark:text-stone-200">
              {pageNumber}/{numPages}
            </span>
            <button
              type="button"
              disabled={pageNumber >= numPages}
              onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
              className="p-1.5 text-stone-700 disabled:opacity-30 dark:text-stone-200"
              aria-label="Next page"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Zoom (desktop) */}
          <div className="hidden items-center gap-1 sm:flex">
            <button
              type="button"
              onClick={() => setScale((s) => Math.max(0.8, +(s - 0.15).toFixed(2)))}
              className="rounded-lg p-1.5 text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setScale((s) => Math.min(2.2, +(s + 0.15).toFixed(2)))}
              className="rounded-lg p-1.5 text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setNewChapterPage(pageNumber);
              setMarkingChapter((v) => !v);
            }}
            className="flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
            title="Create Chapter or Sub-chapter"
          >
            <BookmarkPlus className="h-4 w-4 text-amber-600" />
            <span className="hidden md:inline">Chapter</span>
          </button>

          <button
            type="button"
            onClick={() => openChapterGist("audio")}
            className="flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            title="Record Chapter Gist audio"
          >
            <Mic className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Gist</span>
          </button>

          <button
            type="button"
            onClick={handleSyncDrive}
            disabled={syncing}
            className="flex items-center gap-1 rounded-lg border border-stone-200 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-700 dark:text-stone-200 dark:hover:bg-stone-800"
            title="Sync notes with Google Drive"
          >
            {syncing ? (
              <CloudUpload className="h-4 w-4 animate-bounce text-amber-600" />
            ) : (
              <Cloud className="h-4 w-4 text-amber-600" />
            )}
            <span className="hidden md:inline">
              {syncing
                ? "Syncing..."
                : notes.some((n) => !n.synced)
                ? `Sync (${notes.filter((n) => !n.synced).length})`
                : driveToken
                ? "Synced ✓"
                : "Sync"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowSidebar((v) => !v)}
            className="flex items-center gap-1 rounded-lg bg-stone-900 px-2.5 py-1.5 text-xs font-medium text-white lg:hidden dark:bg-stone-100 dark:text-stone-900"
          >
            <ListMusic className="h-4 w-4" />
            <span>{notes.length}</span>
          </button>
        </div>
      </header>

      {syncMessage && (
        <div className="bg-amber-50 px-4 py-1.5 text-center text-xs text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
          {syncMessage}
        </div>
      )}

      {markingChapter && (
        <div className="flex flex-wrap items-center justify-center gap-2 border-b border-stone-200 bg-amber-50/70 px-3 py-2 dark:border-stone-800 dark:bg-stone-900">
          <select
            value={newChapterParentId}
            onChange={(e) => setNewChapterParentId(e.target.value)}
            className="rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
          >
            <option value="">Top-level Chapter</option>
            {topChapters.map((c) => (
              <option key={c.id} value={c.id}>
                Sub-chapter of: {c.title}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={newChapterTitle}
            onChange={(e) => setNewChapterTitle(e.target.value)}
            placeholder="e.g., Chapter 2 or 2.1 Newton's Law"
            className="w-52 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-xs dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
          />
          <input
            type="number"
            min={1}
            max={numPages}
            value={newChapterPage}
            onChange={(e) => setNewChapterPage(Number(e.target.value) || 1)}
            className="w-16 rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs dark:border-stone-700 dark:bg-stone-800 dark:text-stone-100"
            title="Start page"
          />
          <button
            type="button"
            onClick={handleSaveChapter}
            className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
          >
            Save
          </button>
          <button
            type="button"
            onClick={() => setMarkingChapter(false)}
            className="text-xs text-stone-500 hover:text-stone-800"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Main Content: PDF + Sidebar */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* PDF Canvas Area */}
        <div
          ref={pageWrapRef}
          className="relative flex-1 overflow-y-auto px-2 py-4 sm:px-6"
        >
          <div className="mx-auto max-w-3xl">
            {/* Chapter Start / Chapter Gist Banner */}
            {(isChapterStartPage || pageGistNotes.length > 0) && (
              <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <BookOpen className="h-4 w-4" />
                    <span>
                      {currentChapter ? currentChapter.title : `Chapter Start · Page ${pageNumber}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openChapterGist("audio")}
                      className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                    >
                      + Audio Gist
                    </button>
                    <button
                      type="button"
                      onClick={() => openChapterGist("text")}
                      className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                    >
                      + Text Gist
                    </button>
                  </div>
                </div>
                {pageGistNotes.length > 0 && (
                  <div className="mt-2.5 space-y-2">
                    {pageGistNotes.map((gist) => (
                      <AudioNotePlayer
                        key={gist.id}
                        note={gist}
                        compact
                        onDelete={handleDeleteNote}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Helper hint bar */}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-stone-500 dark:text-stone-400">
              <span>
                Long-press (mobile) or double-click (PC) anywhere on a word/line to add Audio or Quick Note · Swipe left/right for pages
              </span>
            </div>

            {/* PDF Page Container */}
            <div
              className="relative mx-auto w-fit select-text overflow-hidden rounded-lg bg-white shadow-md"
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              onDoubleClick={(e) => {
                triggerActionMenuAt(e.clientX, e.clientY, e.currentTarget.getBoundingClientRect());
              }}
            >
              <canvas ref={canvasRef} className="block" />

              {/* Pinned Notes: exact word highlight OR whole-paragraph highlight + margin badge */}
              {pagePinNotes.map((note) => {
                const isSelected = activeNoteId === note.id;
                const isText = note.mode === "text";
                const isParagraph = note.scope === "paragraph";
                const leftPct = Math.max(1, Math.min(95, (note.xRatio ?? 0.85) * 100));
                const topPct = Math.max(1, Math.min(95, note.yRatio * 100));
                const widthPct = Math.max(1.5, Math.min(96, (note.wRatio ?? 0.06) * 100));
                const heightPct = Math.max(1.8, Math.min(85, (note.hRatio ?? 0.022) * 100));
                const badgeTopPct = isParagraph
                  ? Math.min(94, topPct + heightPct * 0.5)
                  : Math.min(94, topPct + heightPct * 0.5);

                const selectThisNote = (e: React.MouseEvent) => {
                  e.stopPropagation();
                  setActiveNoteId(note.id);
                  setSidebarTab("notes");
                  setShowSidebar(true);
                };
                return (
                  <div key={note.id}>
                    {/* Exact word box OR whole-paragraph translucent highlight (never blocks text) */}
                    <button
                      type="button"
                      onClick={selectThisNote}
                      style={{
                        left: `${leftPct}%`,
                        top: `${topPct}%`,
                        width: `${widthPct}%`,
                        height: `${heightPct}%`,
                      }}
                      title={note.paragraphSnippet}
                      aria-label={`View note: ${note.paragraphSnippet}`}
                      className={`absolute z-10 rounded-xs transition ${
                        isParagraph ? "border-l-4" : "border-b-2"
                      } ${
                        isSelected
                          ? "border-amber-600 bg-amber-300/35 ring-1 ring-amber-500/60"
                          : isText
                          ? "border-emerald-600 bg-emerald-300/25 hover:bg-emerald-300/40"
                          : "border-amber-600 bg-amber-300/25 hover:bg-amber-300/40"
                      }`}
                    />

                    {/* Clickable badge placed cleanly in the right margin */}
                    <button
                      type="button"
                      onClick={selectThisNote}
                      style={{ top: `${badgeTopPct}%` }}
                      className={`absolute right-1.5 z-10 -translate-y-1/2 flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold shadow-md transition ${
                        isSelected
                          ? "bg-stone-900 text-white ring-2 ring-amber-400 dark:bg-amber-400 dark:text-stone-950"
                          : isText
                          ? "bg-emerald-600/90 text-white hover:bg-emerald-700"
                          : "bg-amber-600/90 text-white hover:bg-amber-700"
                      }`}
                      title={note.paragraphSnippet}
                    >
                      {isText ? (
                        <FileText className="h-3 w-3" />
                      ) : (
                        <>
                          <Headphones className="h-3 w-3" />
                          <span>{note.durationSec}s</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}

              {/* Floating Action Popup at Long-Press / Double-Click Location */}
              {actionPopup.open && (
                <div
                  style={{
                    left: `${Math.max(
                      22,
                      Math.min(
                        78,
                        (actionPopup.scope === "paragraph"
                          ? actionPopup.paragraphTarget.xRatio + actionPopup.paragraphTarget.wRatio * 0.5
                          : actionPopup.wordTarget.xRatio) * 100
                      )
                    )}%`,
                    top: `${Math.max(
                      18,
                      Math.min(
                        82,
                        (actionPopup.scope === "paragraph"
                          ? actionPopup.paragraphTarget.yRatio
                          : actionPopup.wordTarget.yRatio) * 100
                      )
                    )}%`,
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="absolute z-30 w-64 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-stone-200 bg-white p-3 shadow-2xl dark:border-stone-700 dark:bg-stone-900"
                >
                  <div className="flex items-center justify-between gap-2">
                    {/* Scope Toggle: This Word vs Whole Paragraph */}
                    <div className="flex flex-1 gap-1 rounded-lg bg-stone-100 p-0.5 dark:bg-stone-800">
                      <button
                        type="button"
                        onClick={() => setActionPopup((p) => ({ ...p, scope: "word" }))}
                        className={`flex-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                          actionPopup.scope === "word"
                            ? "bg-white text-stone-900 shadow-2xs dark:bg-stone-700 dark:text-stone-100"
                            : "text-stone-500 dark:text-stone-400"
                        }`}
                      >
                        This Word
                      </button>
                      <button
                        type="button"
                        onClick={() => setActionPopup((p) => ({ ...p, scope: "paragraph" }))}
                        className={`flex-1 rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                          actionPopup.scope === "paragraph"
                            ? "bg-white text-stone-900 shadow-2xs dark:bg-stone-700 dark:text-stone-100"
                            : "text-stone-500 dark:text-stone-400"
                        }`}
                      >
                        Paragraph
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActionPopup((p) => ({ ...p, open: false }))}
                      className="rounded p-1 text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <p className="mt-2 line-clamp-3 rounded-lg bg-stone-50 px-2.5 py-1.5 text-[11px] text-stone-700 dark:bg-stone-800/60 dark:text-stone-300">
                    “
                    {actionPopup.scope === "paragraph"
                      ? actionPopup.paragraphTarget.snippet
                      : actionPopup.wordTarget.snippet}
                    ”
                  </p>

                  <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => openNoteModalFromPopup("audio")}
                      className="flex items-center justify-center gap-1 rounded-xl bg-amber-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                    >
                      <Mic className="h-3.5 w-3.5" />
                      Audio
                    </button>
                    <button
                      type="button"
                      onClick={() => openNoteModalFromPopup("text")}
                      className="flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Quick Note
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Desktop Sidebar / Mobile Drawer */}
        <aside
          className={`${
            showSidebar ? "fixed inset-y-0 right-0 z-40 flex w-80 sm:w-96" : "hidden"
          } flex-col border-l border-stone-200 bg-white lg:static lg:flex lg:w-96 dark:border-stone-800 dark:bg-stone-900`}
        >
          {/* Top Sidebar Switcher: Notes vs Chapters */}
          <div className="flex items-center justify-between border-b border-stone-200 px-3 py-2.5 dark:border-stone-800">
            <div className="flex gap-1 rounded-lg bg-stone-100 p-1 dark:bg-stone-800">
              <button
                type="button"
                onClick={() => setSidebarTab("notes")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition ${
                  sidebarTab === "notes"
                    ? "bg-white text-stone-900 shadow-2xs dark:bg-stone-700 dark:text-stone-100"
                    : "text-stone-600 dark:text-stone-400"
                }`}
              >
                <ListMusic className="h-3.5 w-3.5" />
                Notes ({notes.length})
              </button>
              <button
                type="button"
                onClick={() => setSidebarTab("chapters")}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold transition ${
                  sidebarTab === "chapters"
                    ? "bg-white text-stone-900 shadow-2xs dark:bg-stone-700 dark:text-stone-100"
                    : "text-stone-600 dark:text-stone-400"
                }`}
              >
                <ListTree className="h-3.5 w-3.5" />
                Chapters ({chapters.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowSidebar(false)}
              className="text-xs font-medium text-stone-500 lg:hidden"
            >
              Close
            </button>
          </div>

          {sidebarTab === "notes" ? (
            <>
              {/* Filter Tabs */}
              <div className="flex flex-wrap gap-1 border-b border-stone-200 px-3 py-2 dark:border-stone-800">
                {(
                  [
                    { id: "page", label: `Page ${pageNumber}` },
                    { id: "audio", label: "Audio" },
                    { id: "text", label: "Quick" },
                    { id: "gists", label: "Gists" },
                    { id: "all", label: "All" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setNotesFilter(tab.id)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                      notesFilter === tab.id
                        ? "bg-amber-600 text-white"
                        : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Notes List (single list, no duplicate Selected card) */}
              <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
                {filteredNotes.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-xs text-stone-500 dark:border-stone-700 dark:text-stone-400">
                    No notes here yet. Long-press (mobile) or double-click (PC) anywhere on the PDF to add an Audio Note or Quick Text Note!
                  </div>
                ) : (
                  filteredNotes.map((note) => (
                    <AudioNotePlayer
                      key={note.id}
                      note={note}
                      selected={activeNoteId === note.id}
                      onDelete={handleDeleteNote}
                      onJumpToPage={
                        note.pageNumber !== pageNumber
                          ? (p) => {
                              setPageNumber(p);
                              setShowSidebar(false);
                            }
                          : undefined
                      }
                    />
                  ))
                )}
              </div>
            </>
          ) : (
            /* Chapters & Sub-chapters Tree (start to end) */
            <div className="flex-1 overflow-y-auto p-3">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-medium text-stone-500 dark:text-stone-400">
                  Book Outline (Tap to jump)
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setNewChapterPage(pageNumber);
                    setNewChapterParentId("");
                    setMarkingChapter(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Chapter
                </button>
              </div>

              {topChapters.length === 0 ? (
                <div className="rounded-xl border border-dashed border-stone-300 p-6 text-center text-xs text-stone-500 dark:border-stone-700 dark:text-stone-400">
                  No chapters yet. Click <strong>+ Add Chapter</strong> to create chapters and sub-chapters from start to end.
                </div>
              ) : (
                <div className="space-y-2">
                  {topChapters.map((ch) => {
                    const subs = subChaptersByParent.get(ch.id) || [];
                    return (
                      <div
                        key={ch.id}
                        className="rounded-xl border border-stone-200 bg-stone-50/70 p-2.5 dark:border-stone-800 dark:bg-stone-800/40"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPageNumber(ch.startPage);
                              setShowSidebar(false);
                            }}
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <BookOpen className="h-4 w-4 shrink-0 text-amber-600" />
                            <span className="truncate text-xs font-semibold text-stone-900 dark:text-stone-100">
                              {ch.title}
                            </span>
                            <span className="ml-auto shrink-0 rounded bg-stone-200 px-1.5 py-0.5 text-[10px] font-medium text-stone-700 dark:bg-stone-700 dark:text-stone-200">
                              p.{ch.startPage}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setNewChapterParentId(ch.id);
                              setNewChapterPage(pageNumber);
                              setMarkingChapter(true);
                            }}
                            className="rounded p-1 text-stone-400 hover:bg-stone-200 hover:text-amber-700 dark:hover:bg-stone-700"
                            title="Add sub-chapter"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteChapter(ch.id)}
                            className="rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                            title="Delete chapter"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {subs.length > 0 && (
                          <div className="mt-2 space-y-1 border-l-2 border-amber-300 pl-3 dark:border-amber-800">
                            {subs.map((sub) => (
                              <div
                                key={sub.id}
                                className="flex items-center justify-between gap-2"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPageNumber(sub.startPage);
                                    setShowSidebar(false);
                                  }}
                                  className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
                                >
                                  <CornerDownRight className="h-3 w-3 shrink-0 text-stone-400" />
                                  <span className="truncate text-xs text-stone-700 dark:text-stone-300">
                                    {sub.title}
                                  </span>
                                  <span className="ml-auto shrink-0 text-[10px] text-stone-500">
                                    p.{sub.startPage}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteChapter(sub.id)}
                                  className="rounded p-1 text-stone-400 hover:text-red-600"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </aside>
      </div>

      {/* Audio Recorder Modal */}
      <AudioRecorderModal
        open={recorderOpen}
        type={noteType}
        pageNumber={pageNumber}
        defaultSnippet={noteSnippet}
        chapterTitle={noteChapterTitle}
        onClose={() => setRecorderOpen(false)}
        onSave={handleSaveAudioNote}
      />

      {/* Quick Text Note Modal */}
      <QuickNoteModal
        open={quickNoteOpen}
        type={noteType}
        pageNumber={pageNumber}
        defaultSnippet={noteSnippet}
        chapterTitle={noteChapterTitle}
        onClose={() => setQuickNoteOpen(false)}
        onSave={handleSaveQuickTextNote}
      />
    </div>
  );
}
