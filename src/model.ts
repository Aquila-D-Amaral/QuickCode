import type { EditorState, Text } from "@codemirror/state";
import type { LangSpec } from "./languages";
import type { IndentStyle } from "./editor";

export interface OpenFile {
  id: string;
  /** null enquanto o arquivo nunca foi salvo em disco. */
  path: string | null;
  name: string;
  /** Pasta do arquivo, exibida em cinza ao lado do nome. */
  dir: string;
  spec: LangSpec;
  indent: IndentStyle;
  /** Preserva a convenção de quebra de linha original ao salvar. */
  crlf: boolean;
  /** Quebra de linha da última gravação, para detectar troca pendente. */
  savedCrlf: boolean;
  /** Cada arquivo mantém o próprio estado: cursor, seleção e histórico de undo. */
  state: EditorState;
  /** Conteúdo da última gravação, usado para saber se há alterações. */
  savedDoc: Text | null;
  dirty: boolean;
  /** A gramática já foi carregada e aplicada a este documento. */
  langApplied: boolean;
  /** Quebra de linha automática, alternada por Alt+Z. */
  wrap: boolean;
}

const files: OpenFile[] = [];
let activeId: string | null = null;
let counter = 0;
let untitledCounter = 0;

export function nextId(): string {
  return `f${++counter}`;
}

export function nextUntitledName(): string {
  untitledCounter++;
  return untitledCounter === 1 ? "novo.txt" : `novo-${untitledCounter}.txt`;
}

export function list(): readonly OpenFile[] {
  return files;
}

export function count(): number {
  return files.length;
}

export function active(): OpenFile | null {
  return files.find((f) => f.id === activeId) ?? null;
}

export function activeIndex(): number {
  return files.findIndex((f) => f.id === activeId);
}

export function byId(id: string): OpenFile | null {
  return files.find((f) => f.id === id) ?? null;
}

export function byPath(path: string): OpenFile | null {
  const target = normalizePath(path);
  return files.find((f) => f.path && normalizePath(f.path) === target) ?? null;
}

export function add(file: OpenFile): void {
  files.push(file);
}

export function setActiveId(id: string | null): void {
  activeId = id;
}

export function getActiveId(): string | null {
  return activeId;
}

/**
 * Muda um arquivo de lugar na ordem das abas.
 *
 * `insertAt` é a posição da barra de inserção medida na lista original — o
 * ajuste de índice ao tirar o item de onde estava fica aqui, e não em quem
 * desenha, que só sabe de coordenadas na tela.
 */
export function move(id: string, insertAt: number): boolean {
  const from = files.findIndex((f) => f.id === id);
  if (from < 0) return false;

  const to = insertAt > from ? insertAt - 1 : insertAt;
  const destino = Math.max(0, Math.min(to, files.length - 1));
  if (destino === from) return false;

  const [file] = files.splice(from, 1);
  files.splice(destino, 0, file);
  return true;
}

export function remove(id: string): number {
  const index = files.findIndex((f) => f.id === id);
  if (index >= 0) files.splice(index, 1);
  return index;
}

export function at(index: number): OpenFile | null {
  return files[index] ?? null;
}

/** Arquivos abertos que estão em, ou abaixo de, um caminho. */
export function filesUnder(path: string): OpenFile[] {
  const alvo = normalizePath(path);
  return files.filter((f) => {
    if (!f.path) return false;
    const atual = normalizePath(f.path);
    return atual === alvo || atual.startsWith(alvo + "\\");
  });
}

export function dirtyFiles(): OpenFile[] {
  return files.filter((f) => f.dirty);
}

/** Caminhos dos arquivos salvos em disco, na ordem da lista, para a sessão. */
export function savedPaths(): string[] {
  return files.filter((f) => f.path).map((f) => f.path as string);
}

/** No Windows os caminhos não diferenciam maiúsculas nem o tipo de barra. */
function normalizePath(path: string): string {
  return path.replace(/\//g, "\\").toLowerCase();
}
