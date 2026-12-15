import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  CURRENT_SCHEMA_MAJOR,
  CURRENT_SCHEMA_VERSION,
  sha256Hex,
  type CreationKind,
  type CreationRecord
} from "./cryptoHash";

export {
  CURRENT_SCHEMA_MAJOR,
  CURRENT_SCHEMA_VERSION,
  sha256Hex,
  type CreationKind,
  type CreationRecord
};

export interface BundleManifest {
  schemaVersion: string;
  appVersion: string;
  creationId: string;
  createdAt: number;
  hashes: Record<string, string>;
}

export interface DuskloomBundleInput {
  creation: CreationRecord;
  assets: Record<string, Uint8Array>;
  postcard: {
    title: string;
    credits: string;
    stillPng?: Uint8Array;
  };
}

export interface DuskloomBundleOutput {
  manifest: BundleManifest;
  creation: CreationRecord;
  assets: Record<string, Uint8Array>;
  postcardMeta: { title: string; credits: string };
  postcardStillPng?: Uint8Array;
  licenseText: string;
}

/**
 * Exports a creation and its assets to a documented .duskloom ZIP archive.
 */
export async function exportDuskloomBundle(input: DuskloomBundleInput): Promise<Uint8Array> {
  const files: Record<string, Uint8Array> = {};
  const hashes: Record<string, string> = {};

  const creationBytes = strToU8(JSON.stringify(input.creation, null, 2));
  files["creation.json"] = creationBytes;
  hashes["creation.json"] = await sha256Hex(creationBytes);

  for (const [name, bytes] of Object.entries(input.assets)) {
    const safeName = name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const path = `assets/${safeName}`;
    files[path] = bytes;
    hashes[path] = await sha256Hex(bytes);
  }

  const postcardMetaBytes = strToU8(
    JSON.stringify({ title: input.postcard.title, credits: input.postcard.credits }, null, 2)
  );
  files["postcard/meta.json"] = postcardMetaBytes;
  hashes["postcard/meta.json"] = await sha256Hex(postcardMetaBytes);

  if (input.postcard.stillPng) {
    files["postcard/still.png"] = input.postcard.stillPng;
    hashes["postcard/still.png"] = await sha256Hex(input.postcard.stillPng);
  }

  const licenseBytes = strToU8(
    `${input.creation.license || "CC-BY-4.0"}\nCreated with Emberloom (Duskloom spec 0.1.1).\n`
  );
  files["LICENSE.txt"] = licenseBytes;
  hashes["LICENSE.txt"] = await sha256Hex(licenseBytes);

  const manifest: BundleManifest = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    appVersion: "0.1.1",
    creationId: input.creation.id,
    createdAt: input.creation.createdAt,
    hashes
  };
  files["manifest.json"] = strToU8(JSON.stringify(manifest, null, 2));

  return zipSync(files, { level: 6 });
}

/**
 * Imports and strictly validates a .duskloom ZIP bundle (schema major version + every SHA-256 hash).
 */
export async function importDuskloomBundle(zipBytes: Uint8Array): Promise<DuskloomBundleOutput> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(zipBytes);
  } catch {
    throw new Error("Could not read .duskloom archive: file is not a valid ZIP.");
  }

  const manifestRaw = entries["manifest.json"];
  if (!manifestRaw) {
    throw new Error("Invalid .duskloom bundle: missing manifest.json.");
  }

  const manifest = JSON.parse(strFromU8(manifestRaw)) as BundleManifest;
  const major = Number(String(manifest.schemaVersion ?? "").split(".")[0]);
  if (!Number.isInteger(major) || major > CURRENT_SCHEMA_MAJOR) {
    throw new Error(
      `Unsupported bundle schema version "${manifest.schemaVersion}". Update Emberloom to open bundles newer than v${CURRENT_SCHEMA_MAJOR}.x.`
    );
  }

  // Verify every listed hash before trusting any payload
  for (const [path, expectedHash] of Object.entries(manifest.hashes ?? {})) {
    const payload = entries[path];
    if (!payload) {
      throw new Error(`Invalid .duskloom bundle: missing expected file "${path}".`);
    }
    const actualHash = await sha256Hex(payload);
    if (actualHash !== expectedHash) {
      throw new Error(`Integrity check failed for "${path}": content hash mismatch.`);
    }
  }

  const creationRaw = entries["creation.json"];
  const postcardMetaRaw = entries["postcard/meta.json"];
  const licenseRaw = entries["LICENSE.txt"];
  if (!creationRaw || !postcardMetaRaw || !licenseRaw) {
    throw new Error(
      "Invalid .duskloom bundle: missing required creation, postcard or licence file."
    );
  }

  const creation = JSON.parse(strFromU8(creationRaw)) as CreationRecord;
  const postcardMeta = JSON.parse(strFromU8(postcardMetaRaw)) as { title: string; credits: string };
  const assets: Record<string, Uint8Array> = {};
  for (const [path, bytes] of Object.entries(entries)) {
    if (path.startsWith("assets/")) {
      assets[path.slice("assets/".length)] = bytes;
    }
  }

  return {
    manifest,
    creation,
    assets,
    postcardMeta,
    postcardStillPng: entries["postcard/still.png"],
    licenseText: strFromU8(licenseRaw)
  };
}
