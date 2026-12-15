import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Resvg } from "@cf-wasm/resvg/node";
import { render as renderOg } from "@cf-wasm/og/node";

const root = process.cwd();

// Single source SVG for the favicon & app icon (Sun + Loom Thread + Skyline horizon)
const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" role="img" aria-label="Emberloom mark">
  <defs>
    <radialGradient id="g" cx="50%" cy="62%" r="46%">
      <stop offset="0%" stop-color="#f6c453"/>
      <stop offset="55%" stop-color="#f07b42"/>
      <stop offset="100%" stop-color="#120d1d" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="t" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#d95b7a"/>
      <stop offset="100%" stop-color="#f6c453"/>
    </linearGradient>
  </defs>
  <rect width="128" height="128" rx="28" fill="#120d1d"/>
  <circle cx="64" cy="72" r="46" fill="url(#g)" opacity="0.55"/>
  <circle cx="64" cy="70" r="24" fill="#f6c453"/>
  <path d="M18 22 C 30 78, 56 88, 64 76 C 72 64, 92 86, 110 86" fill="none" stroke="url(#t)" stroke-width="5.5" stroke-linecap="round"/>
  <path d="M16 96 H112 M26 96 V82 H36 V96 M44 96 V74 H54 V96 M62 96 V79 H72 V96 M80 96 V72 H92 V96 M98 96 V84 H106 V96" stroke="#35214d" stroke-width="2" fill="#271d3d"/>
</svg>`;

// Static composed logo preview SVG for README & documentation
const logoPreviewSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 320" width="640" height="320" role="img" aria-label="Emberloom animated loading logo — The thread and the sun">
  <defs>
    <radialGradient id="sunGlow" cx="50%" cy="46%" r="36%">
      <stop offset="0%" stop-color="#f6c453" stop-opacity="0.72"/>
      <stop offset="48%" stop-color="#f07b42" stop-opacity="0.32"/>
      <stop offset="100%" stop-color="#120d1d" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="sunDisc" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#f6c453"/>
      <stop offset="65%" stop-color="#f07b42"/>
      <stop offset="100%" stop-color="#d95b7a"/>
    </linearGradient>
    <linearGradient id="threadGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#d95b7a"/>
      <stop offset="50%" stop-color="#f07b42"/>
      <stop offset="100%" stop-color="#f6c453"/>
    </linearGradient>
  </defs>
  <rect width="640" height="320" rx="20" fill="#120d1d"/>
  <circle cx="320" cy="140" r="140" fill="url(#sunGlow)"/>
  <circle cx="320" cy="140" r="52" fill="url(#sunDisc)"/>
  <path d="M120 42 C 175 162, 265 186, 320 154 C 375 122, 445 184, 520 184" fill="none" stroke="url(#threadGrad)" stroke-width="4.5" stroke-linecap="round"/>
  <g fill="#271d3d" stroke="#d95b7a" stroke-opacity="0.45" stroke-width="1.5">
    <rect x="218" y="160" width="22" height="32" rx="2"/>
    <rect x="252" y="146" width="26" height="46" rx="2"/>
    <rect x="290" y="154" width="24" height="38" rx="2"/>
    <rect x="330" y="140" width="28" height="52" rx="2"/>
    <rect x="372" y="156" width="24" height="36" rx="2"/>
  </g>
  <line x1="170" y1="194" x2="470" y2="194" stroke="url(#threadGrad)" stroke-width="2" stroke-linecap="round"/>
  <text x="320" y="252" text-anchor="middle" fill="#f6f0fa" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="38" font-weight="700" letter-spacing="6">EMBERLOOM</text>
  <text x="320" y="280" text-anchor="middle" fill="#cbbde3" font-family="system-ui, -apple-system, Segoe UI, sans-serif" font-size="14" letter-spacing="1.5">THE THREAD AND THE SUN · DUSKLOOM SPEC 0.1.1</text>
</svg>`;

const publicIconsDir = resolve(root, "public/icons");
const docsDir = resolve(root, "docs");
mkdirSync(publicIconsDir, { recursive: true });
mkdirSync(docsDir, { recursive: true });
mkdirSync(resolve(root, "pages-src"), { recursive: true });

writeFileSync(resolve(root, "public/favicon.svg"), iconSvg, "utf8");
writeFileSync(resolve(docsDir, "logo-preview.svg"), logoPreviewSvg, "utf8");

const renderPng = async (svg, width) => {
  const resvg = await Resvg.async(svg, { fitTo: { mode: "width", value: width } });
  return resvg.render().asPng();
};

const icon192 = await renderPng(iconSvg, 192);
writeFileSync(resolve(publicIconsDir, "icon-192.png"), icon192);
writeFileSync(resolve(publicIconsDir, "icon-512.png"), await renderPng(iconSvg, 512));

const iconDataUrl = `data:image/png;base64,${Buffer.from(icon192).toString("base64")}`;

// Render crisp text-enabled PNGs via @cf-wasm/og (bundled Noto Sans)
const ogResult = await renderOg(
  {
    type: "div",
    props: {
      style: {
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "56px 64px",
        background: "linear-gradient(135deg, #120d1d 0%, #271d3d 55%, #35214d 100%)",
        color: "#f6f0fa",
        fontFamily: "Noto Sans"
      },
      children: [
        {
          type: "div",
          props: {
            style: { display: "flex", flexDirection: "column", gap: "22px", width: "680px" },
            children: [
              {
                type: "div",
                props: {
                  style: {
                    display: "flex",
                    alignSelf: "flex-start",
                    padding: "8px 18px",
                    borderRadius: "999px",
                    background: "#35214d",
                    border: "2px solid #f6c453",
                    color: "#f6c453",
                    fontSize: "18px",
                    fontWeight: 700
                  },
                  children: "DUSKLOOM SPEC 0.1.1"
                }
              },
              {
                type: "div",
                props: {
                  style: { fontSize: "76px", fontWeight: 700, lineHeight: 1.05 },
                  children: "Emberloom"
                }
              },
              {
                type: "div",
                props: {
                  style: { fontSize: "28px", color: "#cbbde3", lineHeight: 1.35 },
                  children:
                    "Draw a character. Give it a voice. Swing it through a painted city at dusk."
                }
              },
              {
                type: "div",
                props: {
                  style: { display: "flex", gap: "10px", marginTop: "8px" },
                  children: ["#120d1d", "#35214d", "#d95b7a", "#f07b42", "#f6c453", "#b9a7d6"].map(
                    (hex) => ({
                      type: "div",
                      props: {
                        style: {
                          width: "64px",
                          height: "24px",
                          borderRadius: "6px",
                          background: hex,
                          border: "1px solid rgba(255,255,255,0.28)"
                        }
                      }
                    })
                  )
                }
              },
              {
                type: "div",
                props: {
                  style: { fontSize: "22px", color: "#f6c453", fontWeight: 700 },
                  children: "Atelier · Puppet · Score · Skyline · Postcard · Vault"
                }
              }
            ]
          }
        },
        {
          type: "img",
          props: {
            src: iconDataUrl,
            width: 280,
            height: 280,
            style: { borderRadius: "42px", border: "3px solid #f07b42", flexShrink: 0 }
          }
        }
      ]
    }
  },
  { width: 1200, height: 630 }
).asPng();

writeFileSync(resolve(root, "pages-src/og-pages.png"), ogResult.image);

const logoPreviewPng = await renderOg(
  {
    type: "div",
    props: {
      style: {
        width: "960px",
        height: "480px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "20px",
        background: "#120d1d",
        color: "#f6f0fa",
        fontFamily: "Noto Sans"
      },
      children: [
        {
          type: "img",
          props: { src: iconDataUrl, width: 220, height: 220 }
        },
        {
          type: "div",
          props: {
            style: { fontSize: "48px", fontWeight: 700, letterSpacing: "8px", color: "#f6f0fa" },
            children: "EMBERLOOM"
          }
        },
        {
          type: "div",
          props: {
            style: { fontSize: "20px", color: "#cbbde3" },
            children: "THE THREAD AND THE SUN · DUSKLOOM SPEC 0.1.1"
          }
        }
      ]
    }
  },
  { width: 960, height: 480 }
).asPng();

writeFileSync(resolve(docsDir, "logo-preview.png"), logoPreviewPng.image);
console.log("Generated logo favicon, icons, README preview PNG, and GitHub Pages 1200x630 OG PNG.");
