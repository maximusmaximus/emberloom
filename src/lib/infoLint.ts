import infoRegistry from "../registry/info.json";

export interface InfoEntry {
  label: string;
  info: string;
  learnMore?: string;
}

export type InfoKey = keyof typeof infoRegistry;

export const REQUIRED_MODULES = [
  "module.atelier",
  "module.puppet",
  "module.score",
  "module.skyline",
  "module.vault",
  "module.postcard"
] as const;

export interface ControlDescriptor {
  id: string;
  label: string;
  needsExplanationWords?: number;
}

export function wordCount(label: string): number {
  return label
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
}

export function getInfoEntry(id: string): InfoEntry | undefined {
  const map = infoRegistry as Record<string, InfoEntry>;
  return map[id];
}

export function validateInfoRegistry(
  registry: Record<string, InfoEntry> = infoRegistry as Record<string, InfoEntry>,
  controls: ControlDescriptor[] = []
): string[] {
  const errors: string[] = [];

  // 1. Every module must have a top-right "i" entry
  for (const modKey of REQUIRED_MODULES) {
    const entry = registry[modKey];
    if (!entry) {
      errors.push(`Missing corner info entry for module: ${modKey}`);
    } else if (!entry.info || entry.info.trim().length < 10) {
      errors.push(`Empty or too-short info text for module: ${modKey}`);
    }
  }

  // 2. No entry in the registry may have an empty label or empty info, and visible labels stay <= 3 words
  for (const [id, entry] of Object.entries(registry)) {
    if (!entry.label || entry.label.trim().length === 0) {
      errors.push(`Registry entry ${id} has empty label`);
    } else if (wordCount(entry.label) > 3) {
      errors.push(`Registry entry ${id} visible label exceeds 3 words: "${entry.label}"`);
    }
    if (!entry.info || entry.info.trim().length === 0) {
      errors.push(`Registry entry ${id} has empty info`);
    }
  }

  // 3. Any control needing >3 words to describe (or whose label has >3 words) must have a registry entry
  for (const ctrl of controls) {
    const needsInfo = wordCount(ctrl.label) > 3 || (ctrl.needsExplanationWords ?? 0) > 3;
    if (needsInfo && !registry[ctrl.id]) {
      errors.push(
        `Control "${ctrl.id}" ("${ctrl.label}") exceeds three words and has no info.json entry`
      );
    }
  }

  return errors;
}
