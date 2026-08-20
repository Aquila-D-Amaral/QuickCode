import { list, getActiveId } from "./model";
import { fileIcon } from "./fileicons";
import { iconClose } from "./icons";

/*
 * Barra de abas dos arquivos abertos, acima do editor.
 *
 * A barra rola na horizontal quando as abas não cabem — sem quebrar em duas
 * linhas, que faria a área do editor pular de altura a cada arquivo aberto.
 * A aba ativa é sempre trazida para dentro da vista.
 */

export interface TabHandlers {
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  /** Nome confirmado no campo de edição (já validado). */
  onRename: (id: string, name: string) => void;
  /** Edição abandonada: quem criou o arquivo decide se o descarta. */
  onRenameCancel: (id: string) => void;
  onContext: (id: string, x: number, y: number) => void;
  /** Aba solta em outra posição. `insertAt` é medido na ordem atual. */
  onReorder: (id: string, insertAt: number) => void;
}

/** Caracteres que o Windows não aceita em nome de arquivo. */
const INVALID = /[\\/:*?"<>|]/;

let barEl: HTMLDivElement;
let handlers: TabHandlers;
/** Aba em modo de edição de nome, se houver. */
let renamingId: string | null = null;
/** Ao criar, o nome padrão é descartável e vai selecionado por inteiro. */
let renameSelectAll = false;

export function initTabs(h: TabHandlers): void {
  handlers = h;
  barEl = document.getElementById("tabs") as HTMLDivElement;

  // Um ouvinte só na barra atende todas as abas, inclusive as futuras.
  barEl.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement;
    const tab = target.closest<HTMLElement>(".tab");
    if (!tab || tab.dataset.id === renamingId) return;

    const id = tab.dataset.id as string;
    if (target.closest(".tab-close")) {
      ev.stopPropagation();
      handlers.onClose(id);
    } else {
      handlers.onSelect(id);
    }
  });

  barEl.addEventListener("contextmenu", (ev) => {
    const tab = (ev.target as HTMLElement).closest<HTMLElement>(".tab");
    if (!tab) return;
    ev.preventDefault();
    ev.stopPropagation();
    handlers.onContext(tab.dataset.id as string, ev.clientX, ev.clientY);
  });

  // Botão do meio fecha, como no VS Code.
  barEl.addEventListener("auxclick", (ev) => {
    if (ev.button !== 1) return;
    const tab = (ev.target as HTMLElement).closest<HTMLElement>(".tab");
    if (!tab) return;
    ev.preventDefault();
    handlers.onClose(tab.dataset.id as string);
  });

  // A roda do mouse rola a barra na horizontal: é o eixo que ela tem.
  barEl.addEventListener(
    "wheel",
    (ev) => {
      if (ev.deltaY === 0) return;
      ev.preventDefault();
      barEl.scrollLeft += ev.deltaY;
    },
    { passive: false },
  );

  initReorder();
}

/* ------------------------------------------------------------------ */
/* Reordenar arrastando                                                */
/* ------------------------------------------------------------------ */

/*
 * Por evento de ponteiro, e não pelo drag-and-drop do HTML: o Tauri intercepta
 * o arraste nativo da janela para receber arquivos do Explorer, e isso desliga
 * o HTML5 dentro da página.
 *
 * A aba arrastada fica esmaecida no lugar e uma barra vertical mostra onde ela
 * vai cair. Mover as abas ao vivo daria um efeito mais bonito, mas exigiria
 * refazer o cálculo a cada quadro por pouco ganho de clareza.
 */

/** Distância a partir da qual o movimento vira arraste, e não um clique. */
const DRAG_THRESHOLD = 5;

interface TabDrag {
  id: string;
  startX: number;
  active: boolean;
  /** Posição de inserção medida na ordem atual das abas. */
  insertAt: number;
}

let drag: TabDrag | null = null;
let marker: HTMLDivElement | null = null;
/** Um redesenho pedido no meio do arraste espera o fim dele. */
let renderPending = false;

function initReorder(): void {
  barEl.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    const target = ev.target as HTMLElement;
    if (target.closest(".tab-close") || target.closest(".tab-rename")) return;

    const tab = target.closest<HTMLElement>(".tab");
    if (!tab || barEl.children.length < 2) return;

    drag = { id: tab.dataset.id as string, startX: ev.clientX, active: false, insertAt: -1 };
  });

  window.addEventListener("pointermove", (ev) => {
    if (!drag) return;
    if (!drag.active) {
      if (Math.abs(ev.clientX - drag.startX) < DRAG_THRESHOLD) return;
      startDragging();
    }
    updateInsertion(ev.clientX);
    autoScroll(ev.clientX);
  });

  window.addEventListener("pointerup", () => {
    if (!drag) return;
    const { active, id, insertAt } = drag;
    finishDragging();
    if (active && insertAt >= 0) handlers.onReorder(id, insertAt);
  });

  // Perder o foco no meio do arraste não pode deixar a marca na tela.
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
  document.body.classList.add("tabs-dragging");
  barEl.querySelector<HTMLElement>(`.tab[data-id="${drag.id}"]`)?.classList.add("dragging");

  marker = document.createElement("div");
  marker.className = "tab-marker";
  barEl.append(marker);
}

function finishDragging(): void {
  marker?.remove();
  marker = null;
  document.body.classList.remove("tabs-dragging");
  barEl.querySelector(".tab.dragging")?.classList.remove("dragging");
  drag = null;

  if (renderPending) {
    renderPending = false;
    renderTabs();
  }
}

/** Descobre entre quais abas o ponteiro está e move a marca para lá. */
function updateInsertion(x: number): void {
  if (!drag || !marker) return;
  const tabs = [...barEl.querySelectorAll<HTMLElement>(".tab")];

  let index = tabs.length;
  for (let i = 0; i < tabs.length; i++) {
    const rect = tabs[i].getBoundingClientRect();
    if (x < rect.left + rect.width / 2) {
      index = i;
      break;
    }
  }
  drag.insertAt = index;

  // offsetLeft é medido no conteúdo da barra, então a marca acompanha a rolagem.
  const ultima = tabs[tabs.length - 1];
  const left =
    index < tabs.length ? tabs[index].offsetLeft : ultima.offsetLeft + ultima.offsetWidth;
  marker.style.left = `${left}px`;
}

/** Rolagem automática quando o ponteiro chega perto das bordas da barra. */
function autoScroll(x: number): void {
  const caixa = barEl.getBoundingClientRect();
  const margem = 28;
  if (x < caixa.left + margem) barEl.scrollLeft -= 10;
  else if (x > caixa.right - margem) barEl.scrollLeft += 10;
}

/**
 * Coloca a aba em edição de nome.
 *
 * `selectAll` distingue os dois casos: ao criar, o nome sugerido não interessa
 * e a extensão também deve ser fácil de trocar, então tudo vem selecionado; ao
 * renomear um arquivo existente, só a base é selecionada e a extensão é
 * preservada, como no Explorer.
 */
export function startRename(id: string, selectAll = false): void {
  renamingId = id;
  renameSelectAll = selectAll;
  renderTabs();
}

export function isRenaming(): boolean {
  return renamingId !== null;
}

export function renderTabs(): void {
  // Refazer a barra no meio de um arraste jogaria fora a aba sendo arrastada;
  // o auto-save, por exemplo, pede redesenho a qualquer momento.
  if (drag?.active) {
    renderPending = true;
    return;
  }

  const activeId = getActiveId();
  const frag = document.createDocumentFragment();

  for (const file of list()) {
    const tab = document.createElement("div");
    tab.className = "tab";
    tab.dataset.id = file.id;
    tab.setAttribute("role", "tab");
    if (file.id === activeId) {
      tab.classList.add("active");
      tab.setAttribute("aria-selected", "true");
    }
    if (file.dirty) tab.classList.add("dirty");
    tab.title = file.path ?? file.name;

    const icon = document.createElement("span");
    icon.className = "tab-icon";
    icon.innerHTML = fileIcon(file.spec.id);
    tab.append(icon);

    if (file.id === renamingId) {
      tab.append(buildRenameInput(file.id, file.name));
      frag.append(tab);
      continue;
    }

    const name = document.createElement("span");
    name.className = "tab-name";
    name.textContent = file.name;

    const close = document.createElement("button");
    close.className = "tab-close";
    close.type = "button";
    close.innerHTML = iconClose();
    close.title = file.dirty ? "Não salvo" : "Fechar (Ctrl+W)";
    close.setAttribute("aria-label", `Fechar ${file.name}`);

    tab.append(name, close);
    frag.append(tab);
  }

  barEl.replaceChildren(frag);
  barEl.classList.toggle("hidden", list().length === 0);

  const input = barEl.querySelector<HTMLInputElement>(".tab-rename");
  if (input) {
    input.focus();
    const dot = input.value.lastIndexOf(".");
    const end = renameSelectAll || dot <= 0 ? input.value.length : dot;
    input.setSelectionRange(0, end);
  } else {
    barEl.querySelector<HTMLElement>(".tab.active")?.scrollIntoView({
      block: "nearest",
      inline: "nearest",
    });
  }
}

function buildRenameInput(id: string, initial: string): HTMLInputElement {
  const input = document.createElement("input");
  input.className = "tab-rename";
  input.type = "text";
  input.value = initial;
  input.spellcheck = false;
  input.setAttribute("aria-label", "Nome do arquivo");
  // A aba acompanha o que está sendo digitado, em vez de ficar num campo fixo.
  input.style.width = `${Math.max(initial.length, 8)}ch`;

  let settled = false;

  const finish = (commit: boolean) => {
    if (settled) return;
    settled = true;
    renamingId = null;

    const name = input.value.trim();
    if (commit && name && !INVALID.test(name)) handlers.onRename(id, name);
    else handlers.onRenameCancel(id);
  };

  input.addEventListener("input", () => {
    const name = input.value.trim();
    input.classList.toggle("invalid", name !== "" && INVALID.test(name));
    input.style.width = `${Math.max(input.value.length, 8)}ch`;
  });

  input.addEventListener("keydown", (ev) => {
    // O campo trata o próprio teclado; os atalhos globais ficam de fora.
    ev.stopPropagation();
    if (ev.key === "Enter") {
      ev.preventDefault();
      finish(true);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      finish(false);
    }
  });

  // Clicar fora confirma, que é o comportamento esperado de um campo de nome.
  input.addEventListener("blur", () => finish(true));

  return input;
}
