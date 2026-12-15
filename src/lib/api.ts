import type { CreationRecord } from "./bundle";

const CSRF_HEADER = { "X-Emberloom-CSRF": "1" };

export interface SessionInfo {
  signedIn: boolean;
  accountId?: string;
  displayName?: string;
  quotaBytes?: number;
  usedBytes?: number;
  googleClientId?: string;
  turnstileSiteKey?: string;
  turnstileTestMode?: boolean;
}

export interface ShareResponse {
  id: string;
  url: string;
  ogUrl: string;
  visibility: "unlisted" | "private";
}

export async function fetchMe(): Promise<SessionInfo> {
  try {
    const res = await fetch("/api/me", { credentials: "same-origin" });
    if (!res.ok) return { signedIn: false };
    return (await res.json()) as SessionInfo;
  } catch {
    return { signedIn: false };
  }
}

export async function requestAuthNonce(): Promise<string> {
  const res = await fetch("/api/auth/nonce", {
    method: "POST",
    credentials: "same-origin",
    headers: { ...CSRF_HEADER }
  });
  if (!res.ok) throw new Error("Failed to start sign-in nonce");
  const data = (await res.json()) as { nonce: string };
  return data.nonce;
}

export async function verifyGoogleIdToken(idToken: string, nonce: string): Promise<SessionInfo> {
  const res = await fetch("/api/auth/google", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...CSRF_HEADER },
    body: JSON.stringify({ idToken, nonce })
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: "Sign-in failed" }))) as { error?: string };
    throw new Error(err.error ?? "Google sign-in failed");
  }
  return (await res.json()) as SessionInfo;
}

export async function signOutAccount(): Promise<void> {
  await fetch("/api/auth/signout", {
    method: "POST",
    credentials: "same-origin",
    headers: { ...CSRF_HEADER }
  });
}

export async function deleteCloudAccount(): Promise<void> {
  const res = await fetch("/api/account/delete", {
    method: "POST",
    credentials: "same-origin",
    headers: { ...CSRF_HEADER }
  });
  if (!res.ok) throw new Error("Failed to delete cloud data");
}

export async function upsertRemoteCreation(creation: CreationRecord): Promise<void> {
  const res = await fetch(`/api/creations/${encodeURIComponent(creation.id)}`, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...CSRF_HEADER },
    body: JSON.stringify(creation)
  });
  if (!res.ok) throw new Error("Could not sync creation metadata");
}

export async function uploadRemoteBlob(hash: string, bytes: Uint8Array): Promise<void> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const res = await fetch(`/api/blobs/${encodeURIComponent(hash)}`, {
    method: "PUT",
    credentials: "same-origin",
    headers: { "content-type": "application/octet-stream", ...CSRF_HEADER },
    body: copy
  });
  if (!res.ok) throw new Error("Could not upload creation asset");
}

export async function fetchSyncChanges(since = 0): Promise<CreationRecord[]> {
  const res = await fetch(`/api/sync?since=${encodeURIComponent(String(since))}`, {
    credentials: "same-origin"
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { creations: CreationRecord[] };
  return data.creations ?? [];
}

export async function createOnlineShare(params: {
  creationId: string;
  visibility: "unlisted" | "private";
  turnstileToken: string;
  title: string;
  moduleKind: string;
  palette: string[];
  stillDataUrl?: string;
}): Promise<ShareResponse> {
  const res = await fetch("/api/shares", {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json", ...CSRF_HEADER },
    body: JSON.stringify(params)
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({ error: "Share failed" }))) as { error?: string };
    throw new Error(err.error ?? "Could not create share link");
  }
  return (await res.json()) as ShareResponse;
}

export async function revokeOnlineShare(shareId: string): Promise<void> {
  const res = await fetch(`/api/shares/${encodeURIComponent(shareId)}`, {
    method: "DELETE",
    credentials: "same-origin",
    headers: { ...CSRF_HEADER }
  });
  if (!res.ok) throw new Error("Could not unshare link");
}

/**
 * Loads Google Identity Services strictly on user gesture — NEVER on page load.
 */
let gisPromise: Promise<void> | null = null;
export function loadGoogleIdentityScript(): Promise<void> {
  if (typeof document === "undefined") return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisPromise = null;
      reject(new Error("Could not load Google Sign-In script"));
    };
    document.head.appendChild(script);
  });
  return gisPromise;
}
