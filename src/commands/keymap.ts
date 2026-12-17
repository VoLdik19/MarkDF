import { isEditableTarget } from "../core/dom";
import type { CommandRegistry } from "./registry";

export interface ParsedBinding {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

export function parseBinding(binding: string): ParsedBinding {
  const parts = binding.split("+").map((p) => p.trim());
  const key = (parts.pop() ?? "").toLowerCase();
  const mods = parts.map((p) => p.toLowerCase());
  return {
    ctrl: mods.includes("ctrl") || mods.includes("cmd"),
    shift: mods.includes("shift"),
    alt: mods.includes("alt"),
    key: key === "space" ? " " : key,
  };
}

export function matchesBinding(
  e: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "key" | "code">,
  b: ParsedBinding,
): boolean {
  if ((e.ctrlKey || e.metaKey) !== b.ctrl || e.shiftKey !== b.shift || e.altKey !== b.alt) return false;
  const key = e.key.toLowerCase();
  if (key === b.key) return true;
  // Shifted punctuation (e.g. Ctrl+Shift+= reports "+"): fall back to the physical key.
  const code = e.code.toLowerCase().replace(/^key|^digit/, "");
  return code === b.key;
}

export class KeyBinder {
  private cache = new Map<string, ParsedBinding>();

  constructor(private registry: CommandRegistry) {}

  attach(target: Window = window): () => void {
    const handler = (e: KeyboardEvent) => this.handle(e);
    target.addEventListener("keydown", handler, true);
    return () => target.removeEventListener("keydown", handler, true);
  }

  handle(e: KeyboardEvent): boolean {
    const editable = isEditableTarget(e.target);
    for (const cmd of this.registry.all()) {
      if (!cmd.keybinding) continue;
      let parsed = this.cache.get(cmd.keybinding);
      if (!parsed) this.cache.set(cmd.keybinding, (parsed = parseBinding(cmd.keybinding)));
      if (!matchesBinding(e, parsed)) continue;
      if (editable && cmd.inEditable === false) continue;
      if (cmd.enabled && !cmd.enabled()) continue;
      e.preventDefault();
      e.stopPropagation();
      void Promise.resolve(cmd.run()).catch((err) => console.error(`Command ${cmd.id} failed`, err));
      return true;
    }
    return false;
  }
}

export function formatBinding(binding: string): string {
  return binding.replace(/\bcmd\b/i, "Ctrl");
}
