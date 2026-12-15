import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

function preloadFirstModuleChunk(): Plugin {
  return {
    name: "preload-first-module-chunk",
    transformIndexHtml(html, ctx) {
      const bundle = ctx.bundle;
      if (!bundle) return html;
      const atelierFile = Object.keys(bundle).find(
        (file) => file.includes("AtelierView-") && file.endsWith(".js")
      );
      if (!atelierFile) return html;
      return html.replace(
        "</head>",
        `    <link rel="modulepreload" crossorigin href="/${atelierFile}" />\n  </head>`
      );
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), preloadFirstModuleChunk()],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    target: "es2022",
    sourcemap: false,
    cssCodeSplit: true
  },
  worker: {
    format: "es"
  }
});
