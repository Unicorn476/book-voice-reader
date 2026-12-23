export type BookSource = "drive" | "local";

export interface BookMeta {
  id: string;
  title: string;
  source: BookSource;
  driveFileId?: string;
  pageCount?: number;
  lastPage?: number;
  updatedAt: string;
}

export type NoteType = "paragraph" | "chapter-gist";
export type NoteMode = "audio" | "text";
export type NoteScope = "word" | "paragraph";

export interface AudioNote {
  id: string;
  bookId: string;
  type: NoteType;
  mode?: NoteMode; // defaults to "audio" for backward compatibility
  scope?: NoteScope;
  pageNumber: number;
  chapterTitle?: string;
  paragraphSnippet: string;
  textContent?: string; // used when mode === "text"
  yRatio: number; // 0..1 vertical position on PDF page
  xRatio?: number; // 0..1 horizontal position on PDF page
  wRatio?: number; // 0..1 highlight width
  hRatio?: number; // 0..1 highlight height
  audioId: string;
  driveAudioFileId?: string;
  mimeType: string;
  durationSec: number;
  createdAt: string;
  synced: boolean;
}

export interface ChapterMarker {
  id: string;
  bookId: string;
  title: string;
  startPage: number;
  parentId?: string | null; // null/undefined = top-level Chapter, string = Sub-chapter
}
