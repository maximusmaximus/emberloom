export const CURRENT_SCHEMA_MAJOR = 1;
export const CURRENT_SCHEMA_VERSION = "1.0.0";

export type CreationKind = "sprite" | "puppet" | "score" | "run" | "postcard";

export interface CreationRecord {
  id: string;
  kind: CreationKind;
  title: string;
  version: number;
  schemaVersion: string;
  contentHash: string;
  createdAt: number;
  updatedAt: number;
  recipe: Record<string, unknown>;
  palette: string[];
  license: string;
  remixedFrom?: { id: string; title: string };
  conflictOf?: string;
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
