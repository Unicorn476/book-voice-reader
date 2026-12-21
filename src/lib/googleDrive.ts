import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import type { AudioNote, ChapterMarker } from "@/types/book";
import { getExtensionForMime } from "@/lib/audio";

export interface DrivePdfFile {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
}

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const NOTES_ROOT_FOLDER = "BookReader_Notes";

const STORAGE_TOKEN_KEY = "bookvoice_drive_token";
const STORAGE_EXPIRES_KEY = "bookvoice_drive_expires_at";
const STORAGE_CONNECTED_KEY = "bookvoice_drive_connected";
const STORAGE_FILES_KEY = "bookvoice_drive_files";

interface TokenClient {
  requestAccessToken: (opts?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: {
              access_token?: string;
              expires_in?: number;
              error?: string;
            }) => void;
          }) => TokenClient;
        };
      };
    };
  }
}

export function getSavedDriveSession(): {
  token: string | null;
  wasConnected: boolean;
  cachedFiles: DrivePdfFile[];
} {
  if (typeof window === "undefined") {
    return { token: null, wasConnected: false, cachedFiles: [] };
  }
  const token = localStorage.getItem(STORAGE_TOKEN_KEY);
  const expiresAt = Number(localStorage.getItem(STORAGE_EXPIRES_KEY) || "0");
  const wasConnected = localStorage.getItem(STORAGE_CONNECTED_KEY) === "1";
  let cachedFiles: DrivePdfFile[] = [];
  try {
    const raw = localStorage.getItem(STORAGE_FILES_KEY);
    if (raw) cachedFiles = JSON.parse(raw) as DrivePdfFile[];
  } catch {
    cachedFiles = [];
  }

  if (token && expiresAt > Date.now() + 30_000) {
    return { token, wasConnected, cachedFiles };
  }
  return { token: null, wasConnected, cachedFiles };
}

export function saveDriveFilesCache(files: DrivePdfFile[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(STORAGE_FILES_KEY, JSON.stringify(files));
  } catch {
    // ignore storage quota
  }
}

function saveDriveToken(token: string, expiresInSec = 3500): void {
  if (typeof window === "undefined") return;
  const expiresAt = Date.now() + Math.max(60, expiresInSec - 60) * 1000;
  localStorage.setItem(STORAGE_TOKEN_KEY, token);
  localStorage.setItem(STORAGE_EXPIRES_KEY, String(expiresAt));
  localStorage.setItem(STORAGE_CONNECTED_KEY, "1");
}

export function clearDriveSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(STORAGE_TOKEN_KEY);
  localStorage.removeItem(STORAGE_EXPIRES_KEY);
  localStorage.removeItem(STORAGE_CONNECTED_KEY);
}

export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.google?.accounts?.oauth2) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Failed to load Google Sign-In")));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Google Sign-In"));
    document.head.appendChild(script);
  });
}

const NATIVE_OAUTH_REDIRECT = "https://book-voice-reader.vercel.app/oauth-callback";

export async function requestDriveAccessToken(
  clientId: string,
  opts?: { silent?: boolean }
): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    if (opts?.silent) {
      throw new Error("Silent refresh skipped on native");
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let handle: { remove: () => Promise<void> } | null = null;

      const cleanup = () => {
        handle?.remove().catch(() => {});
        Browser.close().catch(() => {});
      };

      App.addListener("appUrlOpen", ({ url }) => {
        if (settled || !url.startsWith("com.bookvoice.reader://oauth")) return;
        const hashIdx = url.indexOf("#");
        const queryIdx = url.indexOf("?");
        const rawParams =
          hashIdx >= 0
            ? url.slice(hashIdx + 1)
            : queryIdx >= 0
            ? url.slice(queryIdx + 1)
            : "";
        const params = new URLSearchParams(rawParams);
        const token = params.get("access_token");
        const expiresIn = Number(params.get("expires_in") || "3500");
        const error = params.get("error");

        settled = true;
        cleanup();
        if (error || !token) {
          reject(new Error(error || "Google sign-in cancelled"));
        } else {
          saveDriveToken(token, expiresIn);
          resolve(token);
        }
      }).then((listener) => {
        handle = listener;
      });

      const authUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      authUrl.searchParams.set("client_id", clientId);
      authUrl.searchParams.set("redirect_uri", NATIVE_OAUTH_REDIRECT);
      authUrl.searchParams.set("response_type", "token");
      authUrl.searchParams.set(
        "scope",
        "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file"
      );
      authUrl.searchParams.set("include_granted_scopes", "true");
      authUrl.searchParams.set("prompt", "select_account");

      Browser.open({ url: authUrl.toString() }).catch((err) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(err instanceof Error ? err : new Error("Failed to open browser"));
        }
      });
    });
  }

  await loadGoogleIdentityScript();
  return new Promise((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      reject(new Error("Google Identity Services not available"));
      return;
    }
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope:
        "https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file",
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error || "Google sign-in cancelled"));
        } else {
          saveDriveToken(resp.access_token, resp.expires_in || 3500);
          resolve(resp.access_token);
        }
      },
    });
    client.requestAccessToken({ prompt: opts?.silent ? "none" : "" });
  });
}

async function driveFetch(url: string, accessToken: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    if (typeof window !== "undefined") {
      localStorage.removeItem(STORAGE_TOKEN_KEY);
      localStorage.removeItem(STORAGE_EXPIRES_KEY);
    }
  }
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Google Drive error (${res.status}): ${text || res.statusText}`);
  }
  return res;
}

export async function listDrivePdfs(accessToken: string): Promise<DrivePdfFile[]> {
  const q = encodeURIComponent("mimeType='application/pdf' and trashed=false");
  const fields = encodeURIComponent("files(id,name,modifiedTime,size)");
  const res = await driveFetch(
    `${DRIVE_API}/files?q=${q}&fields=${fields}&orderBy=modifiedTime desc&pageSize=50`,
    accessToken
  );
  const data = (await res.json()) as { files?: DrivePdfFile[] };
  const files = data.files || [];
  saveDriveFilesCache(files);
  return files;
}

export async function downloadDrivePdf(
  accessToken: string,
  fileId: string
): Promise<ArrayBuffer> {
  const res = await driveFetch(`${DRIVE_API}/files/${fileId}?alt=media`, accessToken);
  return res.arrayBuffer();
}

async function findOrCreateFolder(
  accessToken: string,
  name: string,
  parentId?: string
): Promise<string> {
  const parentClause = parentId ? ` and '${parentId}' in parents` : "";
  const q = encodeURIComponent(
    `name='${name.replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false${parentClause}`
  );
  const res = await driveFetch(`${DRIVE_API}/files?q=${q}&fields=files(id,name)`, accessToken);
  const data = (await res.json()) as { files?: { id: string }[] };
  if (data.files && data.files.length > 0) {
    return data.files[0].id;
  }

  const createRes = await driveFetch(`${DRIVE_API}/files`, accessToken, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      mimeType: "application/vnd.google-apps.folder",
      ...(parentId ? { parents: [parentId] } : {}),
    }),
  });
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

async function uploadMultipartFile(
  accessToken: string,
  metadata: Record<string, unknown>,
  content: Blob,
  existingFileId?: string
): Promise<string> {
  const boundary = "-------bookvoicereaderboundary";
  const delimiter = `\r\n--${boundary}\r\n`;
  const closeDelim = `\r\n--${boundary}--`;

  const metaPart =
    delimiter +
    "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
    JSON.stringify(metadata);
  const mediaHeader =
    delimiter + `Content-Type: ${content.type || "application/octet-stream"}\r\n\r\n`;

  const body = new Blob([metaPart, mediaHeader, content, closeDelim]);
  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/files/${existingFileId}?uploadType=multipart`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart`;

  const res = await driveFetch(url, accessToken, {
    method: existingFileId ? "PATCH" : "POST",
    headers: { "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  const json = (await res.json()) as { id: string };
  return json.id;
}

export async function syncBookNotesToDrive(
  accessToken: string,
  bookId: string,
  notes: AudioNote[],
  chapters: ChapterMarker[],
  getBlob: (audioId: string) => Promise<Blob | undefined>
): Promise<AudioNote[]> {
  const rootId = await findOrCreateFolder(accessToken, NOTES_ROOT_FOLDER);
  const bookFolderId = await findOrCreateFolder(accessToken, bookId, rootId);

  const updatedNotes: AudioNote[] = [];
  for (const note of notes) {
    if (note.mode !== "text" && !note.driveAudioFileId) {
      const blob = await getBlob(note.audioId);
      if (blob) {
        const ext = getExtensionForMime(note.mimeType);
        const driveAudioFileId = await uploadMultipartFile(
          accessToken,
          {
            name: `${note.id}.${ext}`,
            parents: [bookFolderId],
          },
          blob
        );
        updatedNotes.push({ ...note, driveAudioFileId, synced: true });
        continue;
      }
    }
    updatedNotes.push({ ...note, synced: true });
  }

  // Upsert index.json
  const q = encodeURIComponent(
    `name='index.json' and '${bookFolderId}' in parents and trashed=false`
  );
  const existingRes = await driveFetch(`${DRIVE_API}/files?q=${q}&fields=files(id)`, accessToken);
  const existingData = (await existingRes.json()) as { files?: { id: string }[] };
  const existingIndexId = existingData.files?.[0]?.id;

  const indexBlob = new Blob([JSON.stringify({ notes: updatedNotes, chapters }, null, 2)], {
    type: "application/json",
  });

  await uploadMultipartFile(
    accessToken,
    existingIndexId
      ? { name: "index.json" }
      : { name: "index.json", parents: [bookFolderId] },
    indexBlob,
    existingIndexId
  );

  return updatedNotes;
}

export async function loadBookNotesFromDrive(
  accessToken: string,
  bookId: string
): Promise<{
  notes: AudioNote[];
  chapters: ChapterMarker[];
  downloadAudio: (fileId: string) => Promise<Blob>;
} | null> {
  const rootId = await findOrCreateFolder(accessToken, NOTES_ROOT_FOLDER);
  const bookFolderId = await findOrCreateFolder(accessToken, bookId, rootId);

  const q = encodeURIComponent(
    `name='index.json' and '${bookFolderId}' in parents and trashed=false`
  );
  const res = await driveFetch(`${DRIVE_API}/files?q=${q}&fields=files(id)`, accessToken);
  const data = (await res.json()) as { files?: { id: string }[] };
  const indexId = data.files?.[0]?.id;
  if (!indexId) return null;

  const indexRes = await driveFetch(`${DRIVE_API}/files/${indexId}?alt=media`, accessToken);
  const parsed = (await indexRes.json()) as {
    notes?: AudioNote[];
    chapters?: ChapterMarker[];
  };

  return {
    notes: parsed.notes || [],
    chapters: parsed.chapters || [],
    downloadAudio: async (fileId: string) => {
      const audioRes = await driveFetch(
        `${DRIVE_API}/files/${fileId}?alt=media`,
        accessToken
      );
      return audioRes.blob();
    },
  };
}
