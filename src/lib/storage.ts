import type { AudioNote, BookMeta, ChapterMarker } from "@/types/book";

const DB_NAME = "book-voice-reader-db";
const DB_VERSION = 1;

const STORES = {
  books: "books",
  pdfFiles: "pdfFiles",
  notes: "notes",
  chapters: "chapters",
  audioBlobs: "audioBlobs",
} as const;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.books)) {
        db.createObjectStore(STORES.books, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.pdfFiles)) {
        db.createObjectStore(STORES.pdfFiles);
      }
      if (!db.objectStoreNames.contains(STORES.notes)) {
        const noteStore = db.createObjectStore(STORES.notes, { keyPath: "id" });
        noteStore.createIndex("byBook", "bookId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.chapters)) {
        const chStore = db.createObjectStore(STORES.chapters, { keyPath: "id" });
        chStore.createIndex("byBook", "bookId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.audioBlobs)) {
        db.createObjectStore(STORES.audioBlobs);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listBooks(): Promise<BookMeta[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.books, "readonly");
  const all = await txPromise(tx.objectStore(STORES.books).getAll());
  return (all as BookMeta[]).sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
}

export async function getBook(id: string): Promise<BookMeta | undefined> {
  const db = await openDB();
  const tx = db.transaction(STORES.books, "readonly");
  return txPromise(tx.objectStore(STORES.books).get(id));
}

export async function saveBook(book: BookMeta, pdfBuffer?: ArrayBuffer): Promise<void> {
  const db = await openDB();
  const storeNames = pdfBuffer ? [STORES.books, STORES.pdfFiles] : [STORES.books];
  const tx = db.transaction(storeNames, "readwrite");
  tx.objectStore(STORES.books).put(book);
  if (pdfBuffer) {
    tx.objectStore(STORES.pdfFiles).put(pdfBuffer, book.id);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getBookPdf(id: string): Promise<ArrayBuffer | undefined> {
  const db = await openDB();
  const tx = db.transaction(STORES.pdfFiles, "readonly");
  return txPromise(tx.objectStore(STORES.pdfFiles).get(id));
}

export async function deleteBook(id: string): Promise<void> {
  const notes = await getNotesForBook(id);
  const chapters = await getChaptersForBook(id);
  const db = await openDB();
  const tx = db.transaction(
    [STORES.books, STORES.pdfFiles, STORES.notes, STORES.chapters, STORES.audioBlobs],
    "readwrite"
  );
  tx.objectStore(STORES.books).delete(id);
  tx.objectStore(STORES.pdfFiles).delete(id);
  for (const n of notes) {
    tx.objectStore(STORES.notes).delete(n.id);
    tx.objectStore(STORES.audioBlobs).delete(n.audioId);
  }
  for (const c of chapters) {
    tx.objectStore(STORES.chapters).delete(c.id);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getNotesForBook(bookId: string): Promise<AudioNote[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.notes, "readonly");
  const idx = tx.objectStore(STORES.notes).index("byBook");
  const notes = (await txPromise(idx.getAll(bookId))) as AudioNote[];
  return notes.sort((a, b) =>
    a.pageNumber !== b.pageNumber ? a.pageNumber - b.pageNumber : a.yRatio - b.yRatio
  );
}

export async function saveAudioNote(note: AudioNote, blob?: Blob): Promise<void> {
  const db = await openDB();
  const stores = blob ? [STORES.notes, STORES.audioBlobs] : [STORES.notes];
  const tx = db.transaction(stores, "readwrite");
  tx.objectStore(STORES.notes).put(note);
  if (blob) {
    tx.objectStore(STORES.audioBlobs).put(blob, note.audioId);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteAudioNote(note: AudioNote): Promise<void> {
  const db = await openDB();
  const tx = db.transaction([STORES.notes, STORES.audioBlobs], "readwrite");
  tx.objectStore(STORES.notes).delete(note.id);
  tx.objectStore(STORES.audioBlobs).delete(note.audioId);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function getAudioBlob(audioId: string): Promise<Blob | undefined> {
  const db = await openDB();
  const tx = db.transaction(STORES.audioBlobs, "readonly");
  return txPromise(tx.objectStore(STORES.audioBlobs).get(audioId));
}

export async function getChaptersForBook(bookId: string): Promise<ChapterMarker[]> {
  const db = await openDB();
  const tx = db.transaction(STORES.chapters, "readonly");
  const idx = tx.objectStore(STORES.chapters).index("byBook");
  const chapters = (await txPromise(idx.getAll(bookId))) as ChapterMarker[];
  return chapters.sort((a, b) => a.startPage - b.startPage);
}

export async function saveChapterMarker(chapter: ChapterMarker): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.chapters, "readwrite");
  tx.objectStore(STORES.chapters).put(chapter);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteChapterMarker(id: string): Promise<void> {
  const db = await openDB();
  const tx = db.transaction(STORES.chapters, "readwrite");
  tx.objectStore(STORES.chapters).delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
