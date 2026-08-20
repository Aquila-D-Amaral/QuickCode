import type { Terminal } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import { terminalStart, terminalWrite, terminalResize, inTauri } from "./ipc";
import { onThemeChange } from "./appearance";
import { rootPaths } from "./tree";

/*
 * Terminal embutido.
 *
 * O shell roda de verdade, num pseudo-console do Windows (ConPTY) criado pelo
 * lado Rust; aqui só desenhamos os bytes que ele devolve e mandamos as teclas
 * de volta.
 *
 * O xterm.js é o maior pedaço de código do frontend — sozinho, mais que dobra
 * o bundle. Por isso ele só é buscado quando o terminal é aberto pela primeira
 * vez: abrir um arquivo para uma edição rápida não paga esse custo.
 *
 * As cores saem das variáveis do tema; como o xterm exige valores concretos,
 * elas são lidas e reaplicadas a cada troca de tema.
 */

let hostEl: HTMLDivElement;
let term: Terminal | null = null;
let fit: FitAddon | null = null;
let starting: Promise<void> | null = null;

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function buildTheme(): Record<string, string> {
  return {
    background: cssVar("--bg-panel"),
    foreground: cssVar("--fg"),
    cursor: cssVar("--fg"),
    cursorAccent: cssVar("--bg-panel"),
    selectionBackground: cssVar("--selection"),

    black: cssVar("--bg-title"),
    red: cssVar("--syn-keyword"),
    green: cssVar("--syn-function"),
    yellow: cssVar("--syn-string"),
    blue: cssVar("--syn-type"),
    magenta: cssVar("--syn-constant"),
    cyan: cssVar("--syn-type"),
    white: cssVar("--fg-dim"),

    brightBlack: cssVar("--fg-mute"),
    brightRed: cssVar("--syn-keyword"),
    brightGreen: cssVar("--syn-function"),
    brightYellow: cssVar("--syn-param"),
    brightBlue: cssVar("--syn-type"),
    brightMagenta: cssVar("--syn-constant"),
    brightCyan: cssVar("--syn-type"),
    brightWhite: cssVar("--fg"),
  };
}

export function initTerminal(host: HTMLDivElement): void {
  hostEl = host;
}

/** Busca o xterm, desenha o terminal e sobe o shell. Roda uma vez só. */
export function ensureStarted(): Promise<void> {
  if (starting) return starting;

  starting = (async () => {
    const [{ Terminal: XTerm }, { FitAddon: Fit }] = await Promise.all([
      import("@xterm/xterm"),
      import("@xterm/addon-fit"),
      import("@xterm/xterm/css/xterm.css"),
    ]);

    term = new XTerm({
      fontFamily: cssVar("--font-code") || "Consolas, monospace",
      fontSize: 12.5,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      theme: buildTheme(),
    });

    fit = new Fit();
    term.loadAddon(fit);
    term.open(hostEl);

    onThemeChange(() => {
      if (term) term.options.theme = buildTheme();
    });
    term.onData((data) => void terminalWrite(data));
    term.onResize(({ cols, rows }) => void terminalResize(cols, rows));

    resize();
    if (!inTauri) return;

    try {
      // Começa na pasta do projeto aberto, não na pasta do usuário.
      await terminalStart(term.cols, term.rows, rootPaths()[0]);
    } catch (err) {
      term.writeln(`\x1b[31m${String(err)}\x1b[0m`);
    }
  })();

  return starting;
}

export function writeToTerminal(data: string): void {
  term?.write(data);
}

export function resize(): void {
  if (!fit) return;
  try {
    fit.fit();
  } catch {
    // O painel pode estar oculto no momento; a próxima exibição refaz a conta.
  }
}

export function focusTerminal(): void {
  term?.focus();
}

export function clearTerminal(): void {
  term?.clear();
}
