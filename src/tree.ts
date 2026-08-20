import { readDir } from "./ipc";
import { fileIcon, folderIcon } from "./fileicons";
import { specForFile } from "./languages";
import { iconChevron, iconClose } from "./icons";

/*
 * Árvore de pastas com várias raízes.
 *
 * Cada pasta aberta vira uma raiz independente, então dá para trabalhar em
 * projetos diferentes sem abrir outra janela. Ao abrir uma pasta que contém
 * (ou está contida em) alguma raiz existente, as duas são unificadas — nunca
 * fica a mesma pasta representada duas vezes.
 *
 * Os filhos só são lidos do disco quando a pasta é expandida: abrir a raiz de
 * um projeto grande não custa nada.
 *
 * O arraste é feito com eventos de ponteiro, e não com o drag-and-drop do HTML.
 * O Tauri intercepta o arraste nativo da janela para receber arquivos vindos do
 * Explorer, e isso desliga o HTML5 dentro da página; com ponteiro, as duas
 * coisas convivem.
 */

export interface TreeNode {
  path: string;
  name: string;
  dir: boolean;
  expanded: boolean;
  /** null enquanto os filhos ainda não foram lidos. */
  children: TreeNode[] | null;
  loading: boolean;
}

export interface TreeTarget {
  path: string;
  name: string;
  dir: boolean;
  root: boolean;
  /** Pasta onde o item vive: nele mesmo, se for pasta. */
  container: string;
}

export interface TreeHandlers {
  onOpenFile: (path: string) => void;
  /** Nome confirmado no campo de edição; quem chama executa a gravação. */
  onRename: (path: string, name: string) => void;
  onRenameCancel: () => void;
  onContext: (target: TreeTarget, x: number, y: number) => void;
  onMove: (from: string, destDir: string) => void;
}

const KEY_ROOTS = "quickcode.roots";
const KEY_EXPANDED = "quickcode.expanded";
/** Distância a partir da qual o movimento vira arraste, e não um clique. */
const DRAG_THRESHOLD = 5;

let rootsEl: HTMLDivElement;
let handlers: TreeHandlers;
let roots: TreeNode[] = [];

/** Pastas que o usuário deixou abertas, para restaurar entre sessões. */
let expanded = new Set<string>();
/** Item em edição de nome, se houver. */
let renamingPath: string | null = null;

/* ------------------------------------------------------------------ */
/* Caminhos                                                            */
/* ------------------------------------------------------------------ */

const norm = (path: string): string => path.replace(/\//g, "\\").replace(/\\+$/, "").toLowerCase();

/** `parent` contém `child` (ou é o próprio)? Compara segmento a segmento. */
function contains(parent: string, child: string): boolean {
  const a = norm(parent);
  const b = norm(child);
  return b === a || b.startsWith(a + "\\");
}

function baseName(path: string): string {
  const clean = path.replace(/[\\/]+$/, "");
  const cut = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
  return cut < 0 ? clean : clean.slice(cut + 1) || clean;
}

export function parentDir(path: string): string {
  const clean = path.replace(/[\\/]+$/, "");
  const cut = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
  return cut <= 0 ? clean : clean.slice(0, cut);
}

/* ------------------------------------------------------------------ */
/* Estado                                                              */
/* ------------------------------------------------------------------ */

function makeNode(path: string, name: string, dir: boolean): TreeNode {
  return { path, name, dir, expanded: false, children: null, loading: false };
}

export function rootPaths(): string[] {
  return roots.map((r) => r.path);
}

function persist(): void {
  localStorage.setItem(KEY_ROOTS, JSON.stringify(rootPaths()));
  localStorage.setItem(KEY_EXPANDED, JSON.stringify([...expanded]));
}

/**
 * Decide o que fazer ao abrir uma pasta, dadas as raízes já presentes.
 *
 * - `skip`: a pasta já está visível dentro de alguma raiz; basta revelá-la.
 * - `absorb`: raízes que a nova pasta engloba e que devem sair da lista,
 *   passando a aparecer dentro dela.
 *
 * Separado do resto para que a regra possa ser conferida sem tocar no disco.
 */
export function planRoot(
  existing: string[],
  incoming: string,
): { clean: string; skip: boolean; absorb: string[] } {
  const clean = incoming.replace(/[\\/]+$/, "");
  if (existing.some((r) => contains(r, clean))) {
    return { clean, skip: true, absorb: [] };
  }
  return { clean, skip: false, absorb: existing.filter((r) => contains(clean, r)) };
}

/**
 * Acrescenta uma pasta à árvore, unificando com o que já existe.
 * Devolve false quando nada mudou (a pasta já estava visível).
 */
export async function addRoot(path: string): Promise<boolean> {
  const plan = planRoot(rootPaths(), path);
  const clean = plan.clean;

  if (plan.skip) {
    await revealPath(clean);
    return false;
  }

  const absorbed = plan.absorb;
  roots = roots.filter((r) => !absorbed.includes(r.path));

  const node = makeNode(clean, baseName(clean), true);
  roots.push(node);
  roots.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));

  await toggle(node, true);
  // As pastas que estavam abertas continuam abertas, agora dentro da nova raiz.
  for (const path of absorbed) await revealPath(path);

  persist();
  render();
  updateSidebarVisibility();
  return true;
}

export function removeRoot(path: string): void {
  roots = roots.filter((r) => r.path !== path);
  for (const key of [...expanded]) {
    if (contains(path, key)) expanded.delete(key);
  }
  persist();
  render();
  updateSidebarVisibility();
}

/** Expande a árvore até deixar um caminho visível. */
export async function revealPath(target: string): Promise<void> {
  const root = roots.find((r) => contains(r.path, target));
  if (!root) return;

  let node: TreeNode | undefined = root;
  while (node) {
    if (!node.expanded) await toggle(node, true);
    if (norm(node.path) === norm(target)) break;
    node = node.children?.find((c) => c.dir && contains(c.path, target));
  }
  render();
}

async function loadChildren(node: TreeNode, force = false): Promise<void> {
  if (node.loading) return;
  if (node.children !== null && !force) return;
  node.loading = true;
  render();
  try {
    const entries = await readDir(node.path);
    node.children = entries.map((e) => {
      // Uma pasta já aberta continua aberta depois de uma releitura.
      const existente = node.children?.find((c) => norm(c.path) === norm(e.path));
      const novo = makeNode(e.path, e.name, e.dir);
      if (existente && existente.dir && e.dir) {
        novo.expanded = existente.expanded;
        novo.children = existente.children;
      }
      return novo;
    });
  } catch {
    // Pasta sem permissão ou removida: mostra vazia em vez de quebrar a árvore.
    node.children = [];
  } finally {
    node.loading = false;
  }
}

async function toggle(node: TreeNode, force?: boolean): Promise<void> {
  const open = force ?? !node.expanded;
  node.expanded = open;
  if (open) {
    expanded.add(norm(node.path));
    await loadChildren(node);
  } else {
    expanded.delete(norm(node.path));
  }
  persist();
  render();
}

/** Relê uma pasta do disco. Chamado depois de criar, renomear, mover ou excluir. */
export async function refreshDir(dirPath: string): Promise<void> {
  const alvos = roots.filter((r) => contains(r.path, dirPath));
  for (const root of alvos) {
    const node = findNode(dirPath) ?? root;
    if (node.dir && node.expanded) await loadChildren(node, true);
    else if (node.dir) node.children = null;
  }
  render();
}

/**
 * Reflete na árvore um item que mudou de nome ou de lugar, sem reler tudo:
 * raízes e pastas expandidas seguem o caminho novo.
 */
export function applyPathChange(oldPath: string, newPath: string): void {
  const de = norm(oldPath);

  roots = roots.map((r) => {
    if (norm(r.path) === de) return { ...r, path: newPath, name: baseName(newPath) };
    return r;
  });

  const atualizado = new Set<string>();
  for (const key of expanded) {
    if (key === de) atualizado.add(norm(newPath));
    else if (key.startsWith(de + "\\")) atualizado.add(norm(newPath) + key.slice(de.length));
    else atualizado.add(key);
  }
  expanded = atualizado;
  persist();
}

/* ------------------------------------------------------------------ */
/* Renomear no lugar                                                   */
/* ------------------------------------------------------------------ */

export function startTreeRename(path: string): void {
  renamingPath = path;
  render();
}

export function isTreeRenaming(): boolean {
  return renamingPath !== null;
}

const INVALID = /[\\/:*?"<>|]/;

function buildRenameInput(node: TreeNode): HTMLInputElement {
  const input = document.createElement("input");
  input.className = "tree-rename";
  input.type = "text";
  input.value = node.name;
  input.spellcheck = false;
  input.setAttribute("aria-label", "Novo nome");

  let settled = false;
  const finish = (commit: boolean) => {
    if (settled) return;
    settled = true;
    const alvo = renamingPath as string;
    renamingPath = null;

    const nome = input.value.trim();
    if (commit && nome && nome !== node.name && !INVALID.test(nome)) {
      handlers.onRename(alvo, nome);
    } else {
      handlers.onRenameCancel();
      render();
    }
  };

  input.addEventListener("input", () => {
    const nome = input.value.trim();
    input.classList.toggle("invalid", nome !== "" && INVALID.test(nome));
  });
  input.addEventListener("keydown", (ev) => {
    ev.stopPropagation();
    if (ev.key === "Enter") {
      ev.preventDefault();
      finish(true);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
  input.addEventListener("pointerdown", (ev) => ev.stopPropagation());

  return input;
}

/* ------------------------------------------------------------------ */
/* Interação                                                           */
/* ------------------------------------------------------------------ */

function targetOf(node: TreeNode): TreeTarget {
  return {
    path: node.path,
    name: node.name,
    dir: node.dir,
    root: roots.some((r) => norm(r.path) === norm(node.path)),
    container: node.dir ? node.path : parentDir(node.path),
  };
}

export function initTree(el: HTMLDivElement, h: TreeHandlers): void {
  rootsEl = el;
  handlers = h;

  rootsEl.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement;

    const remove = target.closest<HTMLButtonElement>(".tree-remove");
    if (remove) {
      ev.stopPropagation();
      removeRoot(remove.dataset.path as string);
      return;
    }

    const row = target.closest<HTMLElement>(".tree-row");
    if (!row || row.querySelector(".tree-rename")) return;

    const node = findNode(row.dataset.path as string);
    if (!node) return;
    if (node.dir) void toggle(node);
    else handlers.onOpenFile(node.path);
  });

  rootsEl.addEventListener("contextmenu", (ev) => {
    const row = (ev.target as HTMLElement).closest<HTMLElement>(".tree-row");
    if (!row) return;
    const node = findNode(row.dataset.path as string);
    if (!node) return;
    ev.preventDefault();
    ev.stopPropagation();
    handlers.onContext(targetOf(node), ev.clientX, ev.clientY);
  });

  initDrag();
}

function findNode(path: string): TreeNode | null {
  const key = norm(path);
  const walk = (nodes: TreeNode[]): TreeNode | null => {
    for (const node of nodes) {
      if (norm(node.path) === key) return node;
      if (node.children) {
        const hit = walk(node.children);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(roots);
}

/* ------------------------------------------------------------------ */
/* Arrastar para outra pasta                                           */
/* ------------------------------------------------------------------ */

interface DragState {
  path: string;
  name: string;
  origin: string;
  startX: number;
  startY: number;
  active: boolean;
  ghost: HTMLElement | null;
  target: string | null;
}

let drag: DragState | null = null;

/**
 * A pasta pode receber este item?
 *
 * Recusa dois casos: soltar uma pasta dentro dela mesma (ou de uma subpasta
 * sua), que destruiria a árvore, e soltar na pasta onde o item já está, que
 * não faria nada.
 */
export function canDropInto(source: string, destDir: string): boolean {
  if (contains(source, destDir)) return false;
  return norm(parentDir(source)) !== norm(destDir);
}

function initDrag(): void {
  rootsEl.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    const target = ev.target as HTMLElement;
    if (target.closest(".tree-remove") || target.closest(".tree-rename")) return;

    const row = target.closest<HTMLElement>(".tree-row");
    if (!row) return;
    const node = findNode(row.dataset.path as string);
    if (!node) return;

    drag = {
      path: node.path,
      name: node.name,
      origin: parentDir(node.path),
      startX: ev.clientX,
      startY: ev.clientY,
      active: false,
      ghost: null,
      target: null,
    };
  });

  window.addEventListener("pointermove", (ev) => {
    if (!drag) return;

    if (!drag.active) {
      const distancia = Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY);
      if (distancia < DRAG_THRESHOLD) return;
      startDragging();
    }

    if (drag.ghost) {
      drag.ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 10}px)`;
    }
    highlightDropTarget(ev.clientX, ev.clientY);
    autoScroll(ev.clientY);
  });

  window.addEventListener("pointerup", () => {
    if (!drag) return;
    const { active, path, target } = drag;
    finishDragging();
    if (active && target && canDropInto(path, target)) handlers.onMove(path, target);
  });

  // Perder o foco no meio do arraste não pode deixar o fantasma na tela.
  window.addEventListener("blur", () => {
    if (drag) finishDragging();
  });
  window.addEventListener("keydown", (ev) => {
    if (drag && ev.key === "Escape") finishDragging();
  });
}

function startDragging(): void {
  if (!drag) return;
  drag.active = true;
  document.body.classList.add("tree-dragging");

  const ghost = document.createElement("div");
  ghost.className = "tree-ghost";
  ghost.textContent = drag.name;
  document.body.append(ghost);
  drag.ghost = ghost;
}

function finishDragging(): void {
  if (!drag) return;
  drag.ghost?.remove();
  document.body.classList.remove("tree-dragging");
  for (const el of rootsEl.querySelectorAll(".drop-target")) {
    el.classList.remove("drop-target");
  }
  drag = null;
}

function highlightDropTarget(x: number, y: number): void {
  if (!drag) return;
  for (const el of rootsEl.querySelectorAll(".drop-target")) {
    el.classList.remove("drop-target");
  }
  drag.target = null;

  const row = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>(
    ".tree-row",
  );
  if (!row) return;

  const node = findNode(row.dataset.path as string);
  if (!node) return;

  // Soltar sobre um arquivo significa soltar na pasta dele.
  const destino = node.dir ? node.path : parentDir(node.path);
  if (!canDropInto(drag.path, destino)) return;

  drag.target = destino;
  const linhaDestino = node.dir
    ? row
    : rootsEl.querySelector<HTMLElement>(`.tree-row[data-path="${cssEscape(destino)}"]`);
  linhaDestino?.classList.add("drop-target");
}

/** Rolagem automática quando o ponteiro chega perto das bordas da árvore. */
function autoScroll(y: number): void {
  const caixa = rootsEl.getBoundingClientRect();
  const margem = 24;
  if (y < caixa.top + margem) rootsEl.scrollTop -= 8;
  else if (y > caixa.bottom - margem) rootsEl.scrollTop += 8;
}

function cssEscape(value: string): string {
  return value.replace(/["\\]/g, "\\$&");
}

/* ------------------------------------------------------------------ */
/* Desenho                                                             */
/* ------------------------------------------------------------------ */

export function render(): void {
  const scroll = rootsEl.scrollTop;
  const frag = document.createDocumentFragment();

  for (const root of roots) {
    // A linha da raiz é o separador entre projetos: nome em destaque e um
    // botão para tirar a pasta da árvore.
    const header = buildRow(root, 0, true);
    if (root.path !== renamingPath) {
      const remove = document.createElement("button");
      remove.className = "tree-remove";
      remove.type = "button";
      remove.dataset.path = root.path;
      remove.innerHTML = iconClose();
      remove.title = "Remover pasta";
      remove.setAttribute("aria-label", `Remover ${root.name}`);
      header.append(remove);
    }
    frag.append(header);

    if (root.expanded && root.children) appendChildren(frag, root.children, 1);
  }

  rootsEl.replaceChildren(frag);
  rootsEl.scrollTop = scroll;

  const input = rootsEl.querySelector<HTMLInputElement>(".tree-rename");
  if (input) {
    input.focus();
    // Seleciona só o nome, preservando a extensão — como no Explorer.
    const dot = input.value.lastIndexOf(".");
    input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
  }
}

function appendChildren(parent: DocumentFragment, nodes: TreeNode[], depth: number): void {
  for (const node of nodes) {
    parent.append(buildRow(node, depth, false));
    if (node.dir && node.expanded && node.children) {
      appendChildren(parent, node.children, depth + 1);
    }
  }
}

function buildRow(node: TreeNode, depth: number, isRoot: boolean): HTMLElement {
  const row = document.createElement("div");
  row.className = isRoot ? "tree-row tree-root" : "tree-row";
  row.dataset.path = node.path;
  row.title = node.path;
  row.style.paddingLeft = `${6 + depth * 12}px`;

  const twisty = document.createElement("span");
  twisty.className = "tree-twisty";
  if (node.dir) {
    twisty.innerHTML = iconChevron();
    twisty.classList.toggle("open", node.expanded);
    twisty.classList.toggle("loading", node.loading);
  }

  const icon = document.createElement("span");
  icon.className = "tree-icon";
  icon.innerHTML = node.dir ? folderIcon(node.expanded) : fileIcon(specForFile(node.name).id);

  row.append(twisty, icon);

  if (node.path === renamingPath) {
    row.append(buildRenameInput(node));
    return row;
  }

  const name = document.createElement("span");
  name.className = "tree-name";
  name.textContent = node.name;
  row.append(name);
  return row;
}

/* ------------------------------------------------------------------ */
/* Largura da lateral                                                  */
/* ------------------------------------------------------------------ */

/** Escondida pelo usuário, mesmo havendo pastas abertas. */
let sidebarHidden = false;

/** Sem nenhuma pasta aberta, a lateral só ocuparia espaço à toa. */
export function updateSidebarVisibility(): void {
  const sidebar = document.getElementById("sidebar") as HTMLElement;
  const splitter = document.getElementById("splitter") as HTMLElement;
  const oculta = sidebarHidden || roots.length === 0;
  sidebar.classList.toggle("hidden", oculta);
  splitter.classList.toggle("hidden", oculta);
}

export function toggleSidebar(): void {
  if (roots.length === 0) return; // não há o que mostrar
  sidebarHidden = !sidebarHidden;
  updateSidebarVisibility();
}

/** Arrastar a divisória para redimensionar a lateral. */
export function initSplitter(): void {
  const splitter = document.getElementById("splitter") as HTMLDivElement;
  const sidebar = document.getElementById("sidebar") as HTMLElement;

  const stored = Number(localStorage.getItem("quickcode.sidebarWidth"));
  if (stored >= 150) sidebar.style.width = `${stored}px`;

  splitter.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    splitter.setPointerCapture(ev.pointerId);
    splitter.classList.add("dragging");

    const move = (e: PointerEvent) => {
      const width = Math.min(Math.max(e.clientX, 150), window.innerWidth * 0.6);
      sidebar.style.width = `${Math.round(width)}px`;
    };
    const up = () => {
      splitter.classList.remove("dragging");
      splitter.releasePointerCapture(ev.pointerId);
      splitter.removeEventListener("pointermove", move);
      splitter.removeEventListener("pointerup", up);
      localStorage.setItem("quickcode.sidebarWidth", String(parseInt(sidebar.style.width, 10)));
    };

    splitter.addEventListener("pointermove", move);
    splitter.addEventListener("pointerup", up);
  });
}

/* ------------------------------------------------------------------ */
/* Restauração                                                         */
/* ------------------------------------------------------------------ */

export async function restoreTree(): Promise<void> {
  try {
    expanded = new Set(JSON.parse(localStorage.getItem(KEY_EXPANDED) ?? "[]") as string[]);
    const saved = JSON.parse(localStorage.getItem(KEY_ROOTS) ?? "[]") as string[];
    for (const path of saved) {
      roots.push(makeNode(path, baseName(path), true));
    }
    render();
    // Reabre em segundo plano as pastas que estavam expandidas.
    for (const root of roots) await restoreExpanded(root);
  } catch {
    roots = [];
  }
  render();
}

async function restoreExpanded(node: TreeNode): Promise<void> {
  if (!expanded.has(norm(node.path))) return;
  node.expanded = true;
  await loadChildren(node);
  for (const child of node.children ?? []) {
    if (child.dir) await restoreExpanded(child);
  }
}
