import { describe, expect, it } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import {
  CURRENT_SCHEMA_VERSION,
  exportDuskloomBundle,
  importDuskloomBundle,
  type CreationRecord
} from "../../src/lib/bundle";
import {
  clearAllLocalVault,
  computeQuotaSummary,
  deleteCreation,
  estimateStorageUsage,
  getPocket,
  listCollections,
  listCreations,
  listStamps,
  loadBlob,
  migrateCreationRecord,
  resolveSyncConflict,
  saveBlob,
  saveCollection,
  saveCreation,
  savePocket,
  saveStamp
} from "../../src/lib/storage";

const sampleCreation: CreationRecord = {
  id: "lantern-fox-1",
  kind: "sprite",
  title: "Lantern Fox",
  version: 2,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  contentHash: "abc123",
  createdAt: 1700000000000,
  updatedAt: 1700000005000,
  recipe: { pixelSize: 16, outline: true },
  palette: ["#120d1d", "#f07b42", "#f6c453"],
  license: "CC-BY-4.0"
};

describe(".duskloom bundle round-trip & vault storage", () => {
  it("exports and imports a .duskloom ZIP bundle with verified SHA-256 hashes", async () => {
    const assetBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    const stillBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

    const zip = await exportDuskloomBundle({
      creation: sampleCreation,
      assets: { "sprite.png": assetBytes },
      postcard: { title: "Lantern Fox Card", credits: "Emberloom", stillPng: stillBytes }
    });

    const restored = await importDuskloomBundle(zip);
    expect(restored.creation.id).toBe(sampleCreation.id);
    expect(restored.creation.title).toBe(sampleCreation.title);
    expect(Array.from(restored.assets["sprite.png"] ?? [])).toEqual(Array.from(assetBytes));
    expect(Array.from(restored.postcardStillPng ?? [])).toEqual(Array.from(stillBytes));
    expect(restored.postcardMeta.title).toBe("Lantern Fox Card");
    expect(restored.licenseText).toContain("CC-BY-4.0");
  });

  it("rejects corrupted ZIPs, missing manifests, tampered hashes, and unknown future major versions", async () => {
    await expect(importDuskloomBundle(new Uint8Array([0, 1, 2, 3]))).rejects.toThrow(/valid ZIP/);

    const noManifest = zipSync({ "creation.json": strToU8("{}") });
    await expect(importDuskloomBundle(noManifest)).rejects.toThrow(/missing manifest/);

    const validZip = await exportDuskloomBundle({
      creation: sampleCreation,
      assets: { "sheet.png": new Uint8Array([9, 9, 9]) },
      postcard: { title: "Card", credits: "Emberloom" }
    });

    // Tamper with an asset byte
    const entries = unzipSync(validZip);
    entries["assets/sheet.png"] = new Uint8Array([9, 9, 0]);
    const tampered = zipSync(entries);
    await expect(importDuskloomBundle(tampered)).rejects.toThrow(/hash mismatch/);

    // Future major schema version
    const futureEntries = unzipSync(validZip);
    futureEntries["manifest.json"] = strToU8(
      JSON.stringify({
        schemaVersion: "9.0.0",
        appVersion: "9.0.0",
        creationId: "x",
        createdAt: 1,
        hashes: {}
      })
    );
    await expect(importDuskloomBundle(zipSync(futureEntries))).rejects.toThrow(
      /Unsupported bundle schema version/
    );

    // Missing file listed in manifest
    const missingFileEntries = unzipSync(validZip);
    delete missingFileEntries["assets/sheet.png"];
    await expect(importDuskloomBundle(zipSync(missingFileEntries))).rejects.toThrow(
      /missing expected file/
    );

    // Missing required file when hashes empty
    const bareManifest = zipSync({
      "manifest.json": strToU8(
        JSON.stringify({
          schemaVersion: "1.0.0",
          appVersion: "0.1.1",
          creationId: "x",
          createdAt: 1,
          hashes: {}
        })
      )
    });
    await expect(importDuskloomBundle(bareManifest)).rejects.toThrow(/missing required creation/);
  });

  it("resolves sync conflicts without data loss using conflict copies", () => {
    const local: CreationRecord = { ...sampleCreation, contentHash: "h-local", updatedAt: 100 };
    const remote: CreationRecord = { ...sampleCreation, contentHash: "h-remote", updatedAt: 200 };

    const merged = resolveSyncConflict(local, remote);
    expect(merged.primary.contentHash).toBe("h-remote");
    expect(merged.conflictCopy).toBeDefined();
    expect(merged.conflictCopy?.conflictOf).toBe(sampleCreation.id);
    expect(merged.conflictCopy?.title).toContain("Conflict copy");

    const sameHash = resolveSyncConflict(local, { ...local, updatedAt: 250, version: 3 });
    expect(sameHash.conflictCopy).toBeUndefined();
    expect(sameHash.primary.version).toBe(3);
  });

  it("migrates legacy records, computes quota maths, and persists vault data", async () => {
    const migrated = migrateCreationRecord({ title: "Legacy" });
    expect(migrated.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.kind).toBe("sprite");

    const quota = computeQuotaSummary(1024, 2048);
    expect(quota.percentUsed).toBe(50);
    expect(quota.remainingBytes).toBe(1024);

    await clearAllLocalVault();
    await saveCreation(sampleCreation);
    const list = await listCreations();
    expect(list.some((c) => c.id === sampleCreation.id)).toBe(true);

    const hash = await saveBlob(new Uint8Array([42, 43, 44]));
    const loaded = await loadBlob(hash);
    expect(Array.from(loaded ?? [])).toEqual([42, 43, 44]);

    await saveCollection({
      id: "c1",
      name: "Shelf",
      creationIds: [sampleCreation.id],
      updatedAt: 1
    });
    expect((await listCollections()).length).toBeGreaterThanOrEqual(1);

    await saveStamp({
      id: "s1",
      name: "Dusk",
      kind: "palette",
      data: { palette: ["#120d1d"] },
      createdAt: 1
    });
    expect((await listStamps()).length).toBeGreaterThanOrEqual(1);

    await savePocket({ characterId: sampleCreation.id, palette: ["#f6c453"] });
    expect((await getPocket()).characterId).toBe(sampleCreation.id);

    const est = await estimateStorageUsage();
    expect(est.quotaBytes).toBeGreaterThan(0);

    await deleteCreation(sampleCreation.id);
    expect((await listCreations()).some((c) => c.id === sampleCreation.id)).toBe(false);
  });
});
