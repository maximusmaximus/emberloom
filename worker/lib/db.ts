import type { Env, SessionRecord } from "../types";
import { parseCookieHeader } from "./security";

let schemaInitialized = false;

export async function ensureSchema(db: D1Database): Promise<void> {
  if (schemaInitialized) return;
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      google_sub_hash TEXT UNIQUE,
      display_name TEXT,
      created_at INTEGER NOT NULL,
      quota_bytes INTEGER NOT NULL DEFAULT 524288000
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS creations (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      title TEXT,
      version INTEGER NOT NULL,
      content_hash TEXT NOT NULL,
      recipe_json TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      deleted_at INTEGER
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS shares (
      id TEXT PRIMARY KEY,
      creation_id TEXT NOT NULL REFERENCES creations(id) ON DELETE CASCADE,
      visibility TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      revoked_at INTEGER
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      share_id TEXT NOT NULL,
      reason TEXT,
      created_at INTEGER NOT NULL
    )`)
  ]);
  schemaInitialized = true;
}

export async function getSession(
  request: Request,
  env: Env
): Promise<{
  sessionId: string;
  session: SessionRecord;
} | null> {
  const cookies = parseCookieHeader(request.headers.get("cookie"));
  const sessionId = cookies.dl_session;
  if (!sessionId) return null;
  const raw = await env.CONFIG.get(`sess:${sessionId}`);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as SessionRecord;
    if (parsed.expiresAt < Date.now()) {
      await env.CONFIG.delete(`sess:${sessionId}`);
      return null;
    }
    return { sessionId, session: parsed };
  } catch {
    return null;
  }
}

export interface ShareJoinedRow {
  share_id: string;
  creation_id: string;
  visibility: string;
  created_at: number;
  revoked_at: number | null;
  kind: string;
  title: string | null;
  content_hash: string;
  recipe_json: string;
}

export async function findShareById(env: Env, shareId: string): Promise<ShareJoinedRow | null> {
  if (shareId === "sample") {
    return {
      share_id: "sample",
      creation_id: "sample-lantern-fox",
      visibility: "unlisted",
      created_at: 1797206400000,
      revoked_at: null,
      kind: "sprite",
      title: "Lantern Fox at Dusk",
      content_hash: "sample-v1",
      recipe_json: JSON.stringify({
        palette: ["#120d1d", "#35214d", "#d95b7a", "#f07b42", "#f6c453", "#f6f0fa"],
        course: "Amber Bridge Run"
      })
    };
  }

  await ensureSchema(env.DB);
  const row = await env.DB.prepare(
    `SELECT s.id AS share_id, s.creation_id, s.visibility, s.created_at, s.revoked_at,
            c.kind, c.title, c.content_hash, c.recipe_json
     FROM shares s
     JOIN creations c ON c.id = s.creation_id
     WHERE s.id = ? AND s.revoked_at IS NULL`
  )
    .bind(shareId)
    .first<ShareJoinedRow>();

  return row ?? null;
}
