import { currentTheme, setTheme, tokenValue, setTokenOverride, resetTheme } from "./appearance";
import type { ThemeName } from "./appearance";
import { iconSun, iconMoon, iconTrash, iconClose, iconPalette, iconSave } from "./icons";
import { isAutoSave, setAutoSave } from "./prefs";

/*
 * Editor de cores do tema.
 *
 * As duas paletas são editadas separadamente: o seletor no topo troca o tema
 * ativo, e o que estiver em edição é o que está na tela — assim cada ajuste é
 * visto no editor por trás, sem pré-visualização falsa.
 *
 * Os rótulos são amostras em vez de descrições: o quadrado da cor de "string"
 * fica ao lado da palavra "string" pintada com ela. Nada disso precisa de
 * tradução, e é mais direto de entender do que um nome.
 */

interface Token {
  name: string;
  /** Amostra exibida, pintada com a própria cor. */
  sample: string;
}

const UI_TOKENS: Token[] = [
  { name: "--bg", sample: "editor" },
  { name: "--bg-side", sample: "sidebar" },
  { name: "--bg-title", sample: "titlebar" },
  { name: "--bg-status", sample: "status" },
  { name: "--bg-panel", sample: "panel" },
  { name: "--fg", sample: "text" },
  { name: "--fg-dim", sample: "text dim" },
  { name: "--accent", sample: "accent" },
  { name: "--border", sample: "border" },
  { name: "--selection", sample: "selection" },
];

const SYNTAX_TOKENS: Token[] = [
  { name: "--syn-keyword", sample: "return" },
  { name: "--syn-string", sample: '"string"' },
  { name: "--syn-number", sample: "123" },
  { name: "--syn-constant", sample: "true" },
  { name: "--syn-comment", sample: "// nota" },
  { name: "--syn-function", sample: "func()" },
  { name: "--syn-variable", sample: "variavel" },
  { name: "--syn-param", sample: "param" },
  { name: "--syn-type", sample: "Tipo" },
  { name: "--syn-operator", sample: "+ =" },
  { name: "--syn-punct", sample: "{ ; }" },
  { name: "--syn-tag", sample: "<tag>" },
  { name: "--syn-attr", sample: "attr" },
];

let overlay: HTMLDivElement | null = null;

export function isSettingsOpen(): boolean {
  return overlay !== null;
}

export function closeSettings(): void {
  if (!overlay) return;
  overlay.remove();
  overlay = null;
  document.removeEventListener("keydown", onKey, true);
}

function onKey(ev: KeyboardEvent): void {
  if (ev.key === "Escape") {
    ev.preventDefault();
    ev.stopPropagation();
    closeSettings();
  } else {
    ev.stopPropagation();
  }
}

export function openSettings(): void {
  if (overlay) {
    closeSettings();
    return;
  }

  overlay = document.createElement("div");
  overlay.className = "settings-overlay";

  const box = document.createElement("div");
  box.className = "settings";

  box.append(buildHeader(), buildBody());
  overlay.append(box);
  document.body.append(overlay);

  overlay.addEventListener("pointerdown", (ev) => {
    if (ev.target === overlay) closeSettings();
  });
  document.addEventListener("keydown", onKey, true);
}

function buildHeader(): HTMLElement {
  const header = document.createElement("div");
  header.className = "settings-header";

  // Identifica a seção. Quando houver mais de uma, este é o lugar onde a
  // navegação entre elas entra.
  const secao = document.createElement("span");
  secao.className = "settings-section";
  secao.innerHTML = iconPalette();

  // Seletor de qual paleta está sendo editada.
  const picker = document.createElement("div");
  picker.className = "settings-themes";

  const themes: Array<[ThemeName, string]> = [
    ["dark", iconMoon()],
    ["light", iconSun()],
  ];
  for (const [name, icon] of themes) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "settings-theme";
    button.innerHTML = icon;
    button.title = name === "dark" ? "Editar o tema escuro" : "Editar o tema claro";
    button.classList.toggle("active", currentTheme() === name);
    button.onclick = () => {
      setTheme(name);
      redraw();
    };
    picker.append(button);
  }

  const spacer = document.createElement("span");
  spacer.className = "settings-spacer";

  const reset = document.createElement("button");
  reset.type = "button";
  reset.className = "settings-action";
  reset.innerHTML = iconTrash();
  reset.title = "Restaurar as cores originais desta paleta";
  reset.onclick = () => {
    resetTheme(currentTheme());
    redraw();
  };

  const close = document.createElement("button");
  close.type = "button";
  close.className = "settings-action";
  close.innerHTML = iconClose();
  close.title = "Fechar";
  close.onclick = closeSettings;

  header.append(secao, picker, spacer, reset, close);
  return header;
}

function buildBody(): HTMLElement {
  const body = document.createElement("div");
  body.className = "settings-body";
  body.append(buildBehavior(), buildGrid(UI_TOKENS), buildGrid(SYNTAX_TOKENS, true));
  return body;
}

/**
 * Ajustes de comportamento. Hoje é só um; ficam no topo porque não são cores,
 * e é aqui que os próximos entram.
 */
function buildBehavior(): HTMLElement {
  const row = document.createElement("label");
  row.className = "settings-toggle";
  row.title = "Grava o arquivo sozinho pouco depois de cada edição";

  const icon = document.createElement("span");
  icon.className = "settings-toggle-icon";
  icon.innerHTML = iconSave();

  const label = document.createElement("span");
  label.className = "settings-toggle-label";
  label.textContent = "Salvar automaticamente";

  const input = document.createElement("input");
  input.type = "checkbox";
  input.className = "settings-check";
  input.checked = isAutoSave();
  input.onchange = () => setAutoSave(input.checked);

  row.append(icon, label, input);
  return row;
}

function buildGrid(tokens: Token[], syntax = false): HTMLElement {
  const grid = document.createElement("div");
  grid.className = syntax ? "settings-grid settings-grid-syntax" : "settings-grid";

  for (const token of tokens) {
    const row = document.createElement("label");
    row.className = "settings-row";

    const input = document.createElement("input");
    input.type = "color";
    input.className = "settings-color";
    input.value = normalizeHex(tokenValue(token.name));
    // `input` dispara enquanto o seletor está aberto: a cor muda ao vivo.
    input.addEventListener("input", () => {
      setTokenOverride(currentTheme(), token.name, input.value);
      if (syntax) sample.style.color = input.value;
    });

    const sample = document.createElement("span");
    sample.className = "settings-sample";
    sample.textContent = token.sample;
    if (syntax) sample.style.color = tokenValue(token.name);

    row.append(input, sample);
    grid.append(row);
  }
  return grid;
}

/** `<input type="color">` só aceita #rrggbb; qualquer outra notação é ignorada. */
function normalizeHex(value: string): string {
  const text = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(text)) return text;
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    return `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`;
  }
  if (/^#[0-9a-f]{8}$/i.test(text)) return text.slice(0, 7);
  return "#000000";
}

function redraw(): void {
  if (!overlay) return;
  const box = overlay.querySelector(".settings") as HTMLElement;
  box.replaceChildren(buildHeader(), buildBody());
}
