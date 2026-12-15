/* Generated from tokens/design-tokens.json — do not edit manually. */
export const DUSK_PALETTE = {
  "ink": "#120d1d",
  "inkElevated": "#1c152c",
  "plum": "#35214d",
  "rose": "#d95b7a",
  "ember": "#f07b42",
  "gold": "#f6c453",
  "haze": "#b9a7d6",
  "mist": "#f6f0fa"
} as const;

export const MODULE_ACCENTS = {
  "atelier": "#f07b42",
  "puppet": "#d95b7a",
  "score": "#9b7bf2",
  "skyline": "#f6c453",
  "postcard": "#f29263",
  "vault": "#7ec8e3"
} as const;

export const THEME_COLORS = {
  "dark": {
    "bg": "#120d1d",
    "surface": "#1c152c",
    "surfaceRaised": "#271d3d",
    "border": "#5c487d",
    "text": "#f6f0fa",
    "textMuted": "#cbbde3",
    "accent": "#f6c453",
    "accentText": "#120d1d",
    "secondary": "#f07b42",
    "danger": "#ff7a8a",
    "success": "#6ee7b7",
    "focus": "#ffd97d"
  },
  "light": {
    "bg": "#faf5f2",
    "surface": "#ffffff",
    "surfaceRaised": "#f2e9f7",
    "border": "#6f598f",
    "text": "#1b122b",
    "textMuted": "#4b3b63",
    "accent": "#8f2448",
    "accentText": "#ffffff",
    "secondary": "#a14312",
    "danger": "#b01c37",
    "success": "#0f6b4a",
    "focus": "#5c1b8a"
  },
  "highContrast": {
    "bg": "#000000",
    "surface": "#0c0a12",
    "surfaceRaised": "#181424",
    "border": "#ffffff",
    "text": "#ffffff",
    "textMuted": "#e8e3f5",
    "accent": "#ffe156",
    "accentText": "#000000",
    "secondary": "#ff9e5e",
    "danger": "#ff8fa3",
    "success": "#7ef7c9",
    "focus": "#ffffff"
  }
} as const;

export type ThemeMode = "dark" | "light" | "high-contrast";
export type ModuleId = "atelier" | "puppet" | "score" | "skyline" | "vault";
