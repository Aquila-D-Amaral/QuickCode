import { invoke } from "@tauri-apps/api/core";
import { open as openDialog, save as saveDialog, message } from "@tauri-apps/plugin-dialog";
import { getCurrentWindow } from "@tauri-apps/api/window";

/** Dentro do app real isso é verdadeiro; num navegador comum, falso. */
export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export interface FileData {
  path: string;
  name: string;
  dir: string;
  contents: string;
  /** O arquivo original usava quebras de linha CRLF (padrão do Windows). */
  crlf: boolean;
  /** O conteúdo não era UTF-8 válido e foi lido com substituições. */
  lossy: boolean;
}

const FILTERS = [
  { name: "Todos os arquivos", extensions: ["*"] },
  {
    name: "Código",
    extensions: [
      "py", "pyw", "js", "mjs", "cjs", "jsx", "ts", "mts", "cts", "tsx",
      "html", "htm", "css", "scss", "less", "json", "jsonc", "md",
      "xml", "svg", "yml", "yaml", "txt",
    ],
  },
  { name: "Python", extensions: ["py", "pyw", "pyi"] },
  { name: "Web", extensions: ["html", "htm", "css", "js", "ts", "tsx", "jsx"] },
  { name: "Texto", extensions: ["txt", "log", "md", "csv"] },
];

export function readFile(path: string): Promise<FileData> {
  return invoke<FileData>("read_text_file", { path });
}

export function writeFile(path: string, contents: string, crlf: boolean): Promise<void> {
  return invoke<void>("write_text_file", { path, contents, crlf });
}

export interface DirEntryInfo {
  name: string;
  path: string;
  dir: boolean;
}

export function readDir(path: string): Promise<DirEntryInfo[]> {
  return invoke<DirEntryInfo[]>("read_dir", { path });
}

/** Caminhos relativos de todos os arquivos sob uma pasta, para a busca. */
export function indexFiles(root: string): Promise<string[]> {
  return invoke<string[]>("index_files", { root });
}

export async function pickFolder(): Promise<string | null> {
  const picked = await openDialog({ directory: true, multiple: false, title: "Abrir pasta" });
  return typeof picked === "string" ? picked : null;
}

/* ---------------- Operações sobre arquivos ---------------- */

/** Renomeia no lugar. Devolve o novo caminho completo. */
export function renamePath(path: string, name: string): Promise<string> {
  return invoke<string>("rename_path", { path, name });
}

/** Move para outra pasta. Devolve o novo caminho completo. */
export function movePath(path: string, destDir: string): Promise<string> {
  return invoke<string>("move_path", { path, destDir });
}

export function createEntry(dir: string, name: string, directory: boolean): Promise<string> {
  return invoke<string>("create_entry", { dir, name, directory });
}

/** Manda para a Lixeira do Windows, não apaga de vez. */
export function deletePath(path: string): Promise<void> {
  return invoke<void>("delete_path", { path });
}

export function revealPath(path: string): Promise<void> {
  return invoke<void>("reveal_path", { path });
}

/* ---------------- Terminal e execução ---------------- */

export function terminalStart(cols: number, rows: number, cwd?: string): Promise<void> {
  return invoke<void>("terminal_start", { cols, rows, cwd: cwd ?? null });
}

export function terminalWrite(data: string): Promise<void> {
  return invoke<void>("terminal_write", { data });
}

export function terminalResize(cols: number, rows: number): Promise<void> {
  return invoke<void>("terminal_resize", { cols, rows });
}

export function terminalStop(): Promise<void> {
  return invoke<void>("terminal_stop");
}

export function runFile(id: number, cmd: string, args: string[], cwd: string): Promise<void> {
  return invoke<void>("run_file", { id, cmd, args, cwd });
}

export function stopRun(_id: number): Promise<void> {
  return invoke<void>("stop_run");
}

/* ---------------- Live Server ---------------- */

export interface LiveInfo {
  port: number;
  root: string;
}

export function liveStart(root: string): Promise<LiveInfo> {
  return invoke<LiveInfo>("live_start", { root });
}

export function liveStop(): Promise<void> {
  return invoke<void>("live_stop");
}

/** Abre uma URL no navegador padrão do sistema. */
export function openExternal(url: string): Promise<void> {
  return invoke<void>("open_external", { url });
}

export function loadSession(): Promise<string[]> {
  return invoke<string[]>("load_session");
}

export function saveSession(paths: string[]): Promise<void> {
  return invoke<void>("save_session", { paths });
}

/** Caminhos passados na linha de comando (ex.: "Abrir com..." no Explorer). */
export function startupArgs(): Promise<string[]> {
  return invoke<string[]>("startup_args");
}

export async function pickFilesToOpen(): Promise<string[]> {
  const picked = await openDialog({ multiple: true, filters: FILTERS, title: "Abrir arquivo" });
  if (!picked) return [];
  return Array.isArray(picked) ? picked : [picked];
}

export async function pickPathToSave(suggestedName: string): Promise<string | null> {
  return await saveDialog({ defaultPath: suggestedName, filters: FILTERS, title: "Salvar como" });
}

export async function showError(text: string): Promise<void> {
  if (!inTauri) {
    console.error(text);
    return;
  }
  await message(text, { title: "QuickCode", kind: "error" });
}

export async function setWindowTitle(title: string): Promise<void> {
  if (!inTauri) {
    document.title = title;
    return;
  }
  try {
    await getCurrentWindow().setTitle(title);
  } catch {
    /* a janela pode já ter sido fechada */
  }
}
