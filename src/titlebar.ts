import {
  iconPlus,
  iconFolderOpen,
  iconFolderAdd,
  iconSearch,
  iconSun,
  iconMoon,
  iconWinMinimize,
  iconWinMaximize,
  iconWinRestore,
  iconWinClose,
  logoMark,
} from "./icons";
import { currentTheme, toggleTheme, onThemeChange } from "./appearance";
import type { ThemeName } from "./appearance";
import { openSettings } from "./settings";
import { inTauri } from "./ipc";

/*
 * Barra de título própria: a janela roda sem decoração do sistema.
 *
 * Os botões ficam à esquerda, com o logotipo à frente. Ele abre direto a janela
 * de configurações — sem menu intermediário, que só somava um clique.
 */

export interface TitlebarHandlers {
  onNewFile: () => void;
  onOpenFile: () => void;
  onOpenFolder: () => void;
  onFind: () => void;
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

let btnTheme: HTMLButtonElement;
let btnMax: HTMLButtonElement;

/** O ícone do botão de tema mostra para onde o clique leva. */
function paintThemeButton(theme: ThemeName): void {
  btnTheme.innerHTML = theme === "dark" ? iconSun() : iconMoon();
  btnTheme.title = theme === "dark" ? "Tema claro" : "Tema escuro";
}

export function initTitlebar(handlers: TitlebarHandlers): void {
  const btnSettings = $<HTMLButtonElement>("btn-settings");
  const btnNew = $<HTMLButtonElement>("btn-new");
  const btnOpenFile = $<HTMLButtonElement>("btn-open-file");
  const btnOpenFolder = $<HTMLButtonElement>("btn-open-folder");
  const btnFind = $<HTMLButtonElement>("btn-find");
  btnTheme = $<HTMLButtonElement>("btn-theme");

  btnSettings.innerHTML = logoMark(18, "qc-titlebar");
  btnSettings.title = "Configurações";
  btnSettings.onclick = () => openSettings();

  btnNew.innerHTML = iconPlus();
  btnNew.title = "Novo arquivo (Ctrl+N)";
  btnNew.onclick = handlers.onNewFile;

  btnOpenFile.innerHTML = iconFolderOpen();
  btnOpenFile.title = "Abrir arquivo (Ctrl+O)";
  btnOpenFile.onclick = handlers.onOpenFile;

  btnOpenFolder.innerHTML = iconFolderAdd();
  btnOpenFolder.title = "Abrir pasta (Ctrl+K)";
  btnOpenFolder.onclick = handlers.onOpenFolder;

  btnFind.innerHTML = iconSearch();
  btnFind.title = "Buscar arquivo (Ctrl+P)";
  btnFind.onclick = handlers.onFind;

  paintThemeButton(currentTheme());
  onThemeChange(paintThemeButton);
  btnTheme.onclick = () => void toggleTheme();

  void initWindowControls();
}

/* ------------------------------------------------------------------ */
/* Controles da janela                                                 */
/* ------------------------------------------------------------------ */

async function initWindowControls(): Promise<void> {
  const btnMin = $<HTMLButtonElement>("win-min");
  btnMax = $<HTMLButtonElement>("win-max");
  const btnClose = $<HTMLButtonElement>("win-close");

  btnMin.innerHTML = iconWinMinimize();
  btnMax.innerHTML = iconWinMaximize();
  btnClose.innerHTML = iconWinClose();
  btnMin.title = "Minimizar";
  btnMax.title = "Maximizar";
  btnClose.title = "Fechar";

  if (!inTauri) return;

  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const win = getCurrentWindow();

  const paintMax = async () => {
    const maximized = await win.isMaximized();
    btnMax.innerHTML = maximized ? iconWinRestore() : iconWinMaximize();
    btnMax.title = maximized ? "Restaurar" : "Maximizar";
  };

  btnMin.onclick = () => void win.minimize();
  // Consultar o estado e chamar maximize/unmaximize explicitamente é mais
  // confiável que toggleMaximize numa janela sem decoração do sistema.
  btnMax.onclick = async () => {
    if (await win.isMaximized()) await win.unmaximize();
    else await win.maximize();
    await paintMax();
  };
  btnClose.onclick = () => void win.close();

  await paintMax();
  // Arrastar a janela para a borda também maximiza; o ícone precisa acompanhar.
  await win.onResized(() => void paintMax());
}
