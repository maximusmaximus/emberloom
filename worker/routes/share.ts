import type { Env } from "../types";
import { findShareById } from "../lib/db";
import { escapeHtml } from "../lib/security";

export async function handleSharePageRoute(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const match = url.pathname.match(/^\/s\/([A-Za-z0-9_-]+)$/);
  if (!match) return new Response("Not Found", { status: 404 });
  const shareId = match[1]!;

  const row = await findShareById(env, shareId);
  if (!row || row.visibility === "private") {
    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Link unavailable — Emberloom</title></head><body style="background:#120d1d;color:#f6f0fa;font-family:system-ui,sans-serif;padding:2rem"><h1>This share link is unavailable</h1><p>It may have been unshared by its creator.</p><p><a href="/" style="color:#f6c453">Open Emberloom</a></p></body></html>`,
      { status: 404, headers: { "content-type": "text/html; charset=utf-8" } }
    );
  }

  let palette = ["#120d1d", "#35214d", "#d95b7a", "#f07b42", "#f6c453"];
  try {
    const rec = JSON.parse(row.recipe_json) as { palette?: string[] };
    if (Array.isArray(rec.palette) && rec.palette.length > 0) palette = rec.palette.slice(0, 8);
  } catch {
    // use default dusk ramp
  }

  const safeTitle = escapeHtml(row.title || "Emberloom Creation");
  const safeKind = escapeHtml(row.kind);
  const shareUrl = `${url.origin}/s/${encodeURIComponent(shareId)}`;
  const ogUrl = `${url.origin}/og/${encodeURIComponent(shareId)}.png`;
  const altText = escapeHtml(`${row.title || "Creation"} (${row.kind}) made with Emberloom`);

  const swatchesHtml = palette
    .map(
      (hex) =>
        `<span style="display:inline-block;width:36px;height:20px;border-radius:4px;background:${escapeHtml(hex)};border:1px solid rgba(255,255,255,.25)"></span>`
    )
    .join("");

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>${safeTitle} — Emberloom</title>
    <meta name="description" content="Made with Emberloom (${safeKind})" />
    <meta property="og:title" content="${safeTitle}" />
    <meta property="og:description" content="Made with Emberloom" />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${escapeHtml(shareUrl)}" />
    <meta property="og:image" content="${escapeHtml(ogUrl)}" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${altText}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${safeTitle}" />
    <meta name="twitter:image" content="${escapeHtml(ogUrl)}" />
    <style>
      body{margin:0;min-height:100dvh;background:#120d1d;color:#f6f0fa;font:16px/1.5 system-ui,sans-serif;display:grid;place-items:center;padding:24px}
      main{max-width:760px;width:100%;background:#1c152c;border:1px solid #5c487d;border-radius:18px;padding:24px}
      img{width:100%;height:auto;border-radius:12px;border:1px solid #5c487d;display:block;margin:16px 0}
      .row{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
      .btn{display:inline-flex;align-items:center;padding:10px 18px;border-radius:12px;text-decoration:none;font-weight:700}
      .btn-p{background:#f6c453;color:#120d1d}.btn-s{border:1px solid #5c487d;color:#f6f0fa}
    </style>
  </head>
  <body>
    <main>
      <div class="row">
        <span style="display:inline-flex;align-items:center;gap:8px;font-weight:800;letter-spacing:.12em;text-transform:uppercase">
          <svg viewBox="0 0 32 32" width="24" height="24" aria-hidden="true"><circle cx="16" cy="18" r="8" fill="#f6c453"/><path d="M4 6 C 9 22, 15 24, 16 19 C 17 14, 23 22, 28 22" fill="none" stroke="#d95b7a" stroke-width="2.5" stroke-linecap="round"/></svg>
          Emberloom
        </span>
        <span style="padding:4px 12px;border-radius:999px;background:#35214d;color:#f6c453;font-weight:700;font-size:.85rem">${safeKind}</span>
      </div>
      <h1 style="margin:12px 0 4px">${safeTitle}</h1>
      <p style="margin:0;color:#cbbde3">Shared Postcard from Emberloom (Duskloom spec 0.1.1).</p>
      <img src="${escapeHtml(ogUrl)}" alt="${altText}" width="1200" height="630" />
      <div style="display:flex;gap:8px;margin-bottom:16px" aria-label="Palette swatches">${swatchesHtml}</div>
      <div class="row">
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <a class="btn btn-p" href="/atelier?remix=${encodeURIComponent(shareId)}">Remix in Emberloom</a>
          <a class="btn btn-s" href="/">Open Emberloom</a>
        </div>
        <a href="/privacy" style="color:#cbbde3;font-size:.9rem">Privacy &amp; Terms</a>
      </div>
    </main>
  </body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300"
    }
  });
}
