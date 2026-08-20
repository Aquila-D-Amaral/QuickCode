import { iconTerminal, iconPlay, iconStop, iconTrash, iconChevronDown } from "./icons";
import { ensureStarted, focusTerminal, resize as resizeTerminal, clearTerminal } from "./terminal";
import { clearOutput, isRunning, onRunStateChange } from "./output";

/*
 * Painel inferior com duas abas: TERMINAL (shell de verdade) e SAÍDA (resultado
 * de rodar o arquivo em foco). As abas são ícones com dica de ferramenta — o
 * programa evita texto para não precisar de tradução.
 */

export type PanelTab = "terminal" | "output";

export interface PanelHandlers {
  onRun: () => void;
  onStop: () => void;
}

const KEY_HEIGHT = "quickcode.panelHeight";
const MIN_HEIGHT = 80;

let panelEl: HTMLElement;
let splitterEl: HTMLElement;
let btnRun: HTMLButtonElement;
let btnStop: HTMLButtonElement;
let handlers: PanelHandlers;
let tab: PanelTab = "terminal";

export function isPanelVisible(): boolean {
  return !panelEl.classList.contains("hidden");
}

export function activeTab(): PanelTab {
  return tab;
}

export function initPanel(h: PanelHandlers): void {
  handlers = h;
  panelEl = document.getElementById("panel") as HTMLElement;
  splitterEl = document.getElementById("panel-splitter") as HTMLElement;

  const stored = Number(localStorage.getItem(KEY_HEIGHT));
  if (stored >= MIN_HEIGHT) panelEl.style.height = `${stored}px`;

  const tabs = document.getElementById("panel-tabs") as HTMLElement;
  const tabTerminal = tabs.querySelector<HTMLButtonElement>('[data-tab="terminal"]') as HTMLButtonElement;
  const tabOutput = tabs.querySelector<HTMLButtonElement>('[data-tab="output"]') as HTMLButtonElement;

  tabTerminal.innerHTML = iconTerminal();
  tabTerminal.title = "Terminal (Ctrl+`)";
  tabOutput.innerHTML = iconPlay();
  tabOutput.title = "Saída da execução (F5)";

  tabs.addEventListener("click", (ev) => {
    const button = (ev.target as HTMLElement).closest<HTMLButtonElement>(".panel-tab");
    if (button) showPanel(button.dataset.tab as PanelTab);
  });

  btnRun = document.getElementById("panel-run") as HTMLButtonElement;
  btnStop = document.getElementById("panel-stop") as HTMLButtonElement;
  const btnClear = document.getElementById("panel-clear") as HTMLButtonElement;
  const btnClose = document.getElementById("panel-close") as HTMLButtonElement;

  btnRun.innerHTML = iconPlay();
  btnRun.title = "Executar o arquivo (F5)";
  btnRun.onclick = handlers.onRun;

  btnStop.innerHTML = iconStop();
  btnStop.title = "Interromper";
  btnStop.onclick = handlers.onStop;

  btnClear.innerHTML = iconTrash();
  btnClear.title = "Limpar";
  btnClear.onclick = () => (tab === "terminal" ? clearTerminal() : clearOutput());

  btnClose.innerHTML = iconChevronDown();
  btnClose.title = "Ocultar painel (Ctrl+`)";
  btnClose.onclick = hidePanel;

  onRunStateChange(paintRunButtons);
  paintRunButtons(false);
  initPanelSplitter();
}

/** Executar e interromper se revezam: só um faz sentido por vez. */
function paintRunButtons(running: boolean): void {
  btnRun.classList.toggle("hidden", running);
  btnStop.classList.toggle("hidden", !running);
}

export function showPanel(next: PanelTab = tab): void {
  tab = next;
  panelEl.classList.remove("hidden");
  splitterEl.classList.remove("hidden");

  for (const button of document.querySelectorAll<HTMLElement>(".panel-tab")) {
    button.classList.toggle("active", button.dataset.tab === tab);
  }
  (document.getElementById("terminal-host") as HTMLElement).classList.toggle(
    "hidden",
    tab !== "terminal",
  );
  (document.getElementById("output-host") as HTMLElement).classList.toggle(
    "hidden",
    tab !== "output",
  );

  if (tab === "terminal") {
    void ensureStarted().then(() => {
      resizeTerminal();
      focusTerminal();
    });
  }
}

export function hidePanel(): void {
  panelEl.classList.add("hidden");
  splitterEl.classList.add("hidden");
}

export function togglePanel(next?: PanelTab): void {
  if (isPanelVisible() && (next === undefined || next === tab)) hidePanel();
  else showPanel(next);
}

/** Arrastar a divisória horizontal para mudar a altura do painel. */
function initPanelSplitter(): void {
  splitterEl.addEventListener("pointerdown", (ev) => {
    ev.preventDefault();
    splitterEl.setPointerCapture(ev.pointerId);
    splitterEl.classList.add("dragging");

    const move = (e: PointerEvent) => {
      const bottom = panelEl.getBoundingClientRect().bottom;
      const height = Math.min(Math.max(bottom - e.clientY, MIN_HEIGHT), window.innerHeight * 0.8);
      panelEl.style.height = `${Math.round(height)}px`;
      resizeTerminal();
    };
    const up = () => {
      splitterEl.classList.remove("dragging");
      splitterEl.releasePointerCapture(ev.pointerId);
      splitterEl.removeEventListener("pointermove", move);
      splitterEl.removeEventListener("pointerup", up);
      localStorage.setItem(KEY_HEIGHT, String(parseInt(panelEl.style.height, 10)));
      resizeTerminal();
    };

    splitterEl.addEventListener("pointermove", move);
    splitterEl.addEventListener("pointerup", up);
  });

  window.addEventListener("resize", () => {
    if (isPanelVisible()) resizeTerminal();
  });
}

export { isRunning };
