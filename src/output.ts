import { runFile, stopRun, inTauri } from "./ipc";

/*
 * Aba SAÍDA: executa o arquivo em foco e mostra o resultado.
 *
 * A parte útil é reconhecer, no meio da saída, as referências a arquivo e
 * linha que os interpretadores imprimem quando algo quebra — elas viram links
 * que levam o cursor direto ao ponto do erro.
 */

export interface OutputHandlers {
  /** Abre o arquivo e posiciona o cursor na linha indicada. */
  onJump: (path: string, line: number) => void;
}

/** Padrões de erro dos interpretadores que este editor executa. */
const LOCATION_PATTERNS: RegExp[] = [
  // Python:  File "C:\projeto\app.py", line 12
  /File "([^"]+)", line (\d+)/g,
  // PHP:     in C:\projeto\app.php on line 12
  /\sin ([A-Za-z]:[^\s:]+(?:\\[^\s:]+)*) on line (\d+)/g,
  // Node:    at foo (C:\projeto\app.js:12:5)   |   C:\projeto\app.js:12
  /([A-Za-z]:\\[^\s():]+(?:\\[^\s():]+)*\.[A-Za-z0-9]+):(\d+)(?::\d+)?/g,
];

let hostEl: HTMLDivElement;
let handlers: OutputHandlers;
let runId = 0;
let running = false;

const listeners = new Set<(running: boolean) => void>();

export function onRunStateChange(fn: (running: boolean) => void): void {
  listeners.add(fn);
}

function setRunning(value: boolean): void {
  running = value;
  for (const fn of listeners) fn(value);
}

export function isRunning(): boolean {
  return running;
}

export function initOutput(el: HTMLDivElement, h: OutputHandlers): void {
  hostEl = el;
  handlers = h;

  hostEl.addEventListener("click", (ev) => {
    const link = (ev.target as HTMLElement).closest<HTMLElement>(".out-link");
    if (!link) return;
    handlers.onJump(link.dataset.path as string, Number(link.dataset.line));
  });
}

export function clearOutput(): void {
  hostEl.replaceChildren();
}

/** Uma linha de saída, com as referências a arquivo:linha transformadas em links. */
export function appendLine(text: string, stream: "out" | "err" | "meta"): void {
  const line = document.createElement("div");
  line.className = `out-line out-${stream}`;

  // Reúne as ocorrências de todos os padrões e as aplica da esquerda para a direita.
  const hits: Array<{ start: number; end: number; path: string; line: number }> = [];
  for (const pattern of LOCATION_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const start = match.index ?? 0;
      const end = start + match[0].length;
      // Padrões podem se sobrepor; o primeiro que casar num trecho vence.
      if (hits.some((h) => start < h.end && end > h.start)) continue;
      hits.push({ start, end, path: match[1], line: Number(match[2]) });
    }
  }
  hits.sort((a, b) => a.start - b.start);

  let at = 0;
  for (const hit of hits) {
    if (hit.start > at) line.append(text.slice(at, hit.start));
    const link = document.createElement("span");
    link.className = "out-link";
    link.dataset.path = hit.path;
    link.dataset.line = String(hit.line);
    link.textContent = text.slice(hit.start, hit.end);
    line.append(link);
    at = hit.end;
  }
  if (at < text.length) line.append(text.slice(at));

  const nearBottom = hostEl.scrollHeight - hostEl.scrollTop - hostEl.clientHeight < 40;
  hostEl.append(line);
  // Só acompanha o final se o usuário já estava lá; senão respeita a rolagem dele.
  if (nearBottom) hostEl.scrollTop = hostEl.scrollHeight;
}

export async function run(cmd: string, args: string[], path: string, cwd: string): Promise<void> {
  if (!inTauri || running) return;

  clearOutput();
  runId++;
  setRunning(true);
  appendLine(`${cmd} ${[...args, path].join(" ")}`, "meta");

  try {
    await runFile(runId, cmd, [...args, path], cwd);
  } catch (err) {
    appendLine(String(err), "err");
    setRunning(false);
  }
}

export async function stop(): Promise<void> {
  if (!running) return;
  await stopRun(runId).catch(() => undefined);
}

/** Chamado pelos eventos vindos do Rust. */
export function handleRunEvent(event: {
  id: number;
  kind: "out" | "err" | "exit";
  line?: string;
  code?: number | null;
}): void {
  if (event.id !== runId) return; // saída de uma execução já abandonada

  if (event.kind === "exit") {
    const code = event.code;
    appendLine(
      code === 0 ? "✓ concluído" : `✗ encerrado com código ${code ?? "?"}`,
      code === 0 ? "meta" : "err",
    );
    setRunning(false);
    return;
  }
  appendLine(event.line ?? "", event.kind);
}
