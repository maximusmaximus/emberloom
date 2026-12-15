import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const root = process.cwd();
const raw = JSON.parse(readFileSync(resolve(root, "tokens/design-tokens.json"), "utf8"));

const toKebab = (s) => s.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();

const emitBlock = (selector, pairs) => {
  const lines = pairs.map(([k, v]) => `  --${k}: ${v};`);
  return `${selector} {\n${lines.join("\n")}\n}`;
};

const baseVars = [
  ...Object.entries(raw.color.dusk).map(([k, v]) => [`dusk-${toKebab(k)}`, v.$value]),
  ...Object.entries(raw.color.moduleAccent).map(([k, v]) => [`accent-${toKebab(k)}`, v.$value]),
  ...Object.entries(raw.typography).map(([k, v]) => [`type-${toKebab(k)}`, v.$value]),
  ...Object.entries(raw.space).map(([k, v]) => [`space-${k}`, v.$value]),
  ...Object.entries(raw.radius).map(([k, v]) => [`radius-${k}`, v.$value]),
  ...Object.entries(raw.motion).map(([k, v]) => [`motion-${toKebab(k)}`, v.$value]),
  ...Object.entries(raw.layer).map(([k, v]) => [`z-${k}`, v.$value]),
  ["motion-scale", "1"]
];

const themeVars = (theme) =>
  Object.entries(raw.color[theme]).map(([k, v]) => [`color-${toKebab(k)}`, v.$value]);

const css = [
  "/* Generated from tokens/design-tokens.json — do not edit manually. */",
  emitBlock(":root", [...baseVars, ...themeVars("dark")]),
  emitBlock(':root[data-theme="dark"]', themeVars("dark")),
  emitBlock(':root[data-theme="light"]', themeVars("light")),
  emitBlock(':root[data-theme="high-contrast"]', themeVars("highContrast")),
  "@media (prefers-color-scheme: light) {",
  `  ${emitBlock(":root:not([data-theme])", themeVars("light")).replace(/\n/g, "\n  ")}`,
  "}",
  "@media (prefers-contrast: more) {",
  `  ${emitBlock(':root:not([data-theme="light"]):not([data-theme="dark"])', themeVars("highContrast")).replace(/\n/g, "\n  ")}`,
  "}",
  "@media (prefers-reduced-motion: reduce) {",
  "  :root { --motion-scale: 0; }",
  "}",
  ':root[data-reduced-motion="true"] { --motion-scale: 0; }',
  ""
].join("\n\n");

const ts = `/* Generated from tokens/design-tokens.json — do not edit manually. */
export const DUSK_PALETTE = ${JSON.stringify(
  Object.fromEntries(Object.entries(raw.color.dusk).map(([k, v]) => [k, v.$value])),
  null,
  2
)} as const;

export const MODULE_ACCENTS = ${JSON.stringify(
  Object.fromEntries(Object.entries(raw.color.moduleAccent).map(([k, v]) => [k, v.$value])),
  null,
  2
)} as const;

export const THEME_COLORS = ${JSON.stringify(
  {
    dark: Object.fromEntries(Object.entries(raw.color.dark).map(([k, v]) => [k, v.$value])),
    light: Object.fromEntries(Object.entries(raw.color.light).map(([k, v]) => [k, v.$value])),
    highContrast: Object.fromEntries(
      Object.entries(raw.color.highContrast).map(([k, v]) => [k, v.$value])
    )
  },
  null,
  2
)} as const;

export type ThemeMode = "dark" | "light" | "high-contrast";
export type ModuleId = "atelier" | "puppet" | "score" | "skyline" | "vault";
`;

const cssPath = resolve(root, "src/styles/tokens.css");
const tsPath = resolve(root, "src/generated/tokens.ts");
mkdirSync(dirname(cssPath), { recursive: true });
mkdirSync(dirname(tsPath), { recursive: true });
writeFileSync(cssPath, css, "utf8");
writeFileSync(tsPath, ts, "utf8");
console.log("Compiled design tokens to src/styles/tokens.css and src/generated/tokens.ts");
