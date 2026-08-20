/*
 * Menu de contexto próprio.
 *
 * O menu nativo do WebView foi desligado porque oferecia ações de navegador.
 * Este entra no lugar, com o que faz sentido num editor — e só aparece onde há
 * algo a fazer.
 */

export interface MenuItem {
  label: string;
  icon?: string;
  /** Atalho equivalente, exibido à direita. */
  hint?: string;
  danger?: boolean;
  run: () => void;
}

/** Um `null` na lista vira uma linha separadora. */
export type MenuEntry = MenuItem | null;

let menuEl: HTMLDivElement | null = null;

export function isContextMenuOpen(): boolean {
  return menuEl !== null;
}

export function closeContextMenu(): void {
  if (!menuEl) return;
  menuEl.remove();
  menuEl = null;
  document.removeEventListener("pointerdown", onPointerDown, true);
  document.removeEventListener("keydown", onKey, true);
  window.removeEventListener("blur", closeContextMenu);
}

function onPointerDown(ev: PointerEvent): void {
  if (menuEl && !menuEl.contains(ev.target as Node)) closeContextMenu();
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === "Escape") {
    ev.preventDefault();
    ev.stopPropagation();
    closeContextMenu();
  }
}

export function openContextMenu(x: number, y: number, entries: MenuEntry[]): void {
  closeContextMenu();
  if (entries.length === 0) return;

  menuEl = document.createElement("div");
  menuEl.className = "ctx-menu";
  menuEl.setAttribute("role", "menu");

  for (const entry of entries) {
    if (!entry) {
      const separator = document.createElement("div");
      separator.className = "ctx-sep";
      menuEl.append(separator);
      continue;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className = entry.danger ? "ctx-item danger" : "ctx-item";
    button.setAttribute("role", "menuitem");
    button.innerHTML =
      `<span class="ctx-icon">${entry.icon ?? ""}</span>` +
      `<span class="ctx-label"></span>` +
      `<span class="ctx-hint"></span>`;
    // O rótulo entra como texto: nomes de arquivo não podem virar marcação.
    (button.querySelector(".ctx-label") as HTMLElement).textContent = entry.label;
    (button.querySelector(".ctx-hint") as HTMLElement).textContent = entry.hint ?? "";

    button.onclick = () => {
      closeContextMenu();
      entry.run();
    };
    menuEl.append(button);
  }

  document.body.append(menuEl);

  // Reposiciona quando o menu não caberia na janela.
  const rect = menuEl.getBoundingClientRect();
  const left = x + rect.width > window.innerWidth ? Math.max(4, x - rect.width) : x;
  const top = y + rect.height > window.innerHeight ? Math.max(4, y - rect.height) : y;
  menuEl.style.left = `${left}px`;
  menuEl.style.top = `${top}px`;

  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", closeContextMenu);
}
