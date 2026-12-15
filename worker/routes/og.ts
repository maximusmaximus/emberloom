import type { Env } from "../types";
import { findShareById } from "../lib/db";
import { renderOgPng, type OgCardData } from "../lib/ogRenderer";

function ogR2Key(contentHash: string, templateVersion: string): string {
  return `og/${contentHash}-${templateVersion}.png`;
}

export async function preRenderAndCacheOg(
  env: Env,
  contentHash: string,
  card: OgCardData
): Promise<Uint8Array> {
  const key = ogR2Key(contentHash, env.TEMPLATE_VERSION || "v1");
  const png = await renderOgPng(card);
  await env.BLOBS.put(key, png, {
    httpMetadata: { contentType: "image/png", cacheControl: "public, max-age=31536000, immutable" }
  });
  return png;
}

export async function purgeOgCache(
  env: Env,
  origin: string,
  shareId: string,
  contentHash: string
): Promise<void> {
  const key = ogR2Key(contentHash, env.TEMPLATE_VERSION || "v1");
  await env.BLOBS.delete(key);
  try {
    const cache = (caches as unknown as { default?: Cache }).default;
    if (cache) {
      await cache.delete(new Request(`${origin}/og/${shareId}.png`));
      await cache.delete(new Request(`${origin}/s/${shareId}`));
    }
  } catch {
    // Cache API unavailable in some local runs
  }
}

export async function handleOgRoute(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/og\/([A-Za-z0-9_-]+)\.png$/);
  if (!match) return new Response("Not Found", { status: 404 });
  const shareId = match[1]!;

  const row = await findShareById(env, shareId);
  if (!row || row.visibility === "private") {
    return new Response("Share not found", { status: 404 });
  }

  const key = ogR2Key(row.content_hash, env.TEMPLATE_VERSION || "v1");
  const cachedObj = await env.BLOBS.get(key);
  if (cachedObj) {
    const bytes = new Uint8Array(await cachedObj.arrayBuffer());
    return new Response(bytes, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=31536000, immutable",
        "x-og-cache": "HIT"
      }
    });
  }

  let recipe: { palette?: string[]; stillDataUrl?: string };
  try {
    recipe = JSON.parse(row.recipe_json) as { palette?: string[]; stillDataUrl?: string };
  } catch {
    recipe = {};
  }

  try {
    const png = await preRenderAndCacheOg(env, row.content_hash, {
      title: row.title || "Emberloom Creation",
      moduleKind: row.kind,
      palette: Array.isArray(recipe.palette) ? recipe.palette : [],
      stillDataUrl: typeof recipe.stillDataUrl === "string" ? recipe.stillDataUrl : undefined
    });
    const copy = new Uint8Array(png.byteLength);
    copy.set(png);
    return new Response(copy, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=31536000, immutable",
        "x-og-cache": "MISS"
      }
    });
  } catch {
    // Plain fallback OG PNG if primary render fails
    const fallback = await renderOgPng({
      title: "Emberloom",
      moduleKind: "POSTCARD",
      palette: ["#120d1d", "#f07b42", "#f6c453"]
    });
    const copy = new Uint8Array(fallback.byteLength);
    copy.set(fallback);
    return new Response(copy, {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=300",
        "x-og-cache": "FALLBACK"
      }
    });
  }
}
