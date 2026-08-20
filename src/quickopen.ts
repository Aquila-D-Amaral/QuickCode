import { indexFiles } from "./ipc";
import { fileIcon } from "./fileicons";
import { specForFile } from "./languages";
import { iconSearch } from "./icons";
import { rootPaths } from "./tree";

/*
 * Busca de arquivos (Ctrl+P).
 *
 * O índice de cada pasta aberta é lido uma vez em Rust (que já pula node_modules,
 * .git e afins) e fica em memória. A filtragem por dígito é feita aqui, com
 * casamento difuso: as letras digitadas só precisam aparecer na ordem certa.
 */

export interface QuickOpenHandlers {
  onOpen: (path: string) => void;
}

interface Entry {
  /** Caminho completo, usado para abrir. */
  path: string;
  /** Caminho relativo à raiz, usado para exibir e pontuar. */
  rel: string;
  name: string;
  root: string;
}

const MAX_RESULTS = 40;

let handlers: QuickOpenHandlers;
let overlay: HTMLDivElement | null = null;

/** Índice por raiz. Invalidado quando a lista de raízes muda. */
const index = new Map<string, Entry[]>();

export function isQuickOpenVisible(): boolean {
  return overlay !== null;
}

export function invalidateIndex(root?: string): void {
  if (root) index.delete(root);
  else index.clear();
}

export function initQuickOpen(h: QuickOpenHandlers): void {
  handlers = h;
}

async function collect(): Promise<Entry[]> {
  const all: Entry[] = [];

  for (const root of rootPaths()) {
    let entries = index.get(root);
    if (!entries) {
      try {
        const rels = await indexFiles(root);
        entries = rels.map((rel) => ({
          path: `${root}\\${rel}`,
          rel,
          name: rel.slice(rel.lastIndexOf("\\") + 1),
          root,
        }));
      } catch {
        entries = [];
      }
      index.set(root, entries);
    }
    all.push(...entries);
  }
  return all;
}

/* ------------------------------------------------------------------ */
/* Pontuação                                                           */
/* ------------------------------------------------------------------ */

/**
 * Casamento difuso: devolve a pontuação, ou -1 se as letras não aparecem na
 * ordem digitada. Letras seguidas e começos de palavra valem mais, e o nome do
 * arquivo pesa mais que a pasta — digitar "mainrs" acha "src\main.rs".
 */
function score(text: string, query: string, nameStart: number): number {
  const lower = text.toLowerCase();
  let total = 0;
  let at = 0;
  let previous = -2;

  for (const ch of query) {
    const hit = lower.indexOf(ch, at);
    if (hit < 0) return -1;

    let points = 1;
    if (hit === previous + 1) points += 5; // sequência contínua
    if (hit === 0 || /[\\/._-]/.test(lower[hit - 1])) points += 3; // início de palavra
    if (hit >= nameStart) points += 2; // está no nome, não na pasta

    total += points;
    previous = hit;
    at = hit + 1;
  }

  // Caminhos curtos ganham no desempate.
  return total - text.length * 0.05;
}

function filter(entries: Entry[], query: string): Entry[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, "");
  if (!q) return entries.slice(0, MAX_RESULTS);

  const scored: Array<{ entry: Entry; value: number }> = [];
  for (const entry of entries) {
    const value = score(entry.rel, q, entry.rel.length - entry.name.length);
    if (value >= 0) scored.push({ entry, value });
  }
  scored.sort((a, b) => b.value - a.value);
  return scored.slice(0, MAX_RESULTS).map((s) => s.entry);
}

/* ------------------------------------------------------------------ */
/* Interface                                                           */
/* ------------------------------------------------------------------ */

export function closeQuickOpen(): void {
  if (!overlay) return;
  overlay.remove();
  overlay = null;
  document.removeEventListener("keydown", onKey, true);
}

let results: Entry[] = [];
let selected = 0;

function onKey(ev: KeyboardEvent): void {
  if (!overlay) return;

  switch (ev.key) {
    case "Escape":
      ev.preventDefault();
      ev.stopPropagation();
      closeQuickOpen();
      return;
    case "ArrowDown":
      ev.preventDefault();
      ev.stopPropagation();
      move(1);
      return;
    case "ArrowUp":
      ev.preventDefault();
      ev.stopPropagation();
      move(-1);
      return;
    case "Enter": {
      ev.preventDefault();
      ev.stopPropagation();
      const entry = results[selected];
      closeQuickOpen();
      if (entry) handlers.onOpen(entry.path);
      return;
    }
    default:
      // As demais teclas pertencem ao campo; só impedimos os atalhos globais.
      ev.stopPropagation();
  }
}

function move(step: number): void {
  if (results.length === 0) return;
  selected = (selected + step + results.length) % results.length;
  paintSelection();
}

function paintSelection(): void {
  const rows = overlay?.querySelectorAll<HTMLElement>(".palette-row") ?? [];
  rows.forEach((row, i) => {
    row.classList.toggle("selected", i === selected);
    if (i === selected) row.scrollIntoView({ block: "nearest" });
  });
}

export async function openQuickOpen(): Promise<void> {
  if (overlay) {
    closeQuickOpen();
    return;
  }

  overlay = document.createElement("div");
  overlay.className = "palette-overlay";

  const box = document.createElement("div");
  box.className = "palette";

  const field = document.createElement("div");
  field.className = "palette-field";
  field.innerHTML = `<span class="palette-icon">${iconSearch()}</span>`;

  const input = document.createElement("input");
  input.className = "palette-input";
  input.type = "text";
  input.spellcheck = false;
  input.setAttribute("aria-label", "Buscar arquivo");
  field.append(input);

  const listEl = document.createElement("ul");
  listEl.className = "palette-list";

  box.append(field, listEl);
  overlay.append(box);
  document.body.append(overlay);

  overlay.addEventListener("pointerdown", (ev) => {
    if (ev.target === overlay) closeQuickOpen();
  });

  listEl.addEventListener("click", (ev) => {
    const row = (ev.target as HTMLElement).closest<HTMLElement>(".palette-row");
    if (!row) return;
    const entry = results[Number(row.dataset.i)];
    closeQuickOpen();
    if (entry) handlers.onOpen(entry.path);
  });

  document.addEventListener("keydown", onKey, true);
  input.focus();

  const entries = await collect();
  const paint = () => {
    results = filter(entries, input.value);
    selected = 0;
    listEl.replaceChildren(...results.map(buildRow));
    paintSelection();
  };

  input.addEventListener("input", paint);
  paint();
}

function buildRow(entry: Entry, i: number): HTMLLIElement {
  const row = document.createElement("li");
  row.className = "palette-row";
  row.dataset.i = String(i);

  const icon = document.createElement("span");
  icon.className = "palette-row-icon";
  icon.innerHTML = fileIcon(specForFile(entry.name).id);

  const name = document.createElement("span");
  name.className = "palette-row-name";
  name.textContent = entry.name;

  const dir = document.createElement("span");
  dir.className = "palette-row-dir";
  dir.textContent = entry.rel.slice(0, Math.max(0, entry.rel.length - entry.name.length - 1));

  row.append(icon, name, dir);
  return row;
}
