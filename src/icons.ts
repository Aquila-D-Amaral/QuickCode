/*
 * Ícones em SVG inline, desenhados para o QuickCode.
 * Nada de fonte de ícones nem SVGs de terceiros: são poucos kilobytes e
 * evitam qualquer questão de licença.
 *
 * Convenção: `currentColor` no traço, para o ícone herdar a cor do contexto.
 */

// A marca vem do mesmo arquivo que gera o ícone do executável, importado como
// texto: é o que garante que o logotipo da barra de título e o ícone da área de
// trabalho sejam literalmente a mesma arte.
import logoSvg from "./logo.svg?raw";

const svg = (body: string, size = 16, view = 16): string =>
  `<svg viewBox="0 0 ${view} ${view}" width="${size}" height="${size}" fill="none" ` +
  `stroke="currentColor" stroke-width="1.5" stroke-linecap="round" ` +
  `stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/* ---------------- Barra de título ---------------- */

export const iconPlus = (): string =>
  // Traço mais grosso: o "+" pedido em negrito.
  `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor"
    stroke-width="2.25" stroke-linecap="round" aria-hidden="true">
    <path d="M8 3.25v9.5M3.25 8h9.5"/></svg>`;

export const iconFolderOpen = (): string =>
  svg(
    `<path d="M1.75 12.5V3.75a1 1 0 0 1 1-1h3.1a1 1 0 0 1 .78.37l.84 1.05a1 1 0 0 0 .78.38h3.5a1 1 0 0 1 1 1v1.2"/>
     <path d="M1.75 12.5 3.6 7.4a1 1 0 0 1 .94-.65h9.4a1 1 0 0 1 .94 1.32l-1.6 4.6a1 1 0 0 1-.94.68H2.75a1 1 0 0 1-1-1.85Z"/>`,
  );

export const iconFolderAdd = (): string =>
  svg(
    `<path d="M14.25 8.5V5.75a1 1 0 0 0-1-1h-4.1a1 1 0 0 1-.78-.38l-.84-1.05a1 1 0 0 0-.78-.37h-3.1a1 1 0 0 0-1 1v8.5a1 1 0 0 0 1 1H8"/>
     <path d="M12 10.5v4M10 12.5h4"/>`,
  );

export const iconFileNew = (size = 16): string =>
  svg(
    `<path d="M9.25 1.75H4.5a1 1 0 0 0-1 1v10.5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5.25Z"/>
     <path d="M9.25 1.75v3.5h3.5"/>
     <path d="M8 7.75v4M6 9.75h4"/>`,
    size,
  );

/** Mostrado no tema escuro: clicar leva ao claro. */
export const iconSun = (): string =>
  svg(
    `<circle cx="8" cy="8" r="3.1"/>
     <path d="M8 1.4v1.6M8 13v1.6M14.6 8H13M3 8H1.4M12.66 3.34l-1.13 1.13M4.47 11.53l-1.13 1.13M12.66 12.66l-1.13-1.13M4.47 4.47 3.34 3.34"/>`,
  );

/** Mostrado no tema claro: clicar leva ao escuro. */
export const iconMoon = (): string =>
  svg(`<path d="M13.4 9.6A5.8 5.8 0 0 1 6.4 2.6a5.9 5.9 0 1 0 7 7Z"/>`);

/* ---------------- Controles da janela ---------------- */
/* Glifos de 10x10, nas proporções que o Windows usa. */

const win = (body: string): string =>
  `<svg viewBox="0 0 10 10" width="10" height="10" fill="none" stroke="currentColor"
    stroke-width="1" aria-hidden="true">${body}</svg>`;

export const iconWinMinimize = (): string => win(`<path d="M0 5.5h10"/>`);
export const iconWinMaximize = (): string => win(`<rect x="0.5" y="0.5" width="9" height="9"/>`);
export const iconWinRestore = (): string =>
  win(`<path d="M2.5 2.5V0.5h7v7h-2"/><rect x="0.5" y="2.5" width="7" height="7"/>`);
export const iconWinClose = (): string => win(`<path d="M0.5 0.5l9 9M9.5 0.5l-9 9"/>`);

export const iconSearch = (): string =>
  svg(`<circle cx="7" cy="7" r="4.6"/><path d="M10.4 10.4 14 14"/>`);

export const iconPalette = (): string =>
  svg(
    `<path d="M8 14.2A6.2 6.2 0 1 1 14.2 8c0 1.5-1.2 2.5-2.7 2.5h-1.2a1.4 1.4 0 0 0-1 2.4 1.3 1.3 0 0 1-1.3 1.3Z"/>
     <circle cx="5.4" cy="8.6" r=".9" fill="currentColor" stroke="none"/>
     <circle cx="6.8" cy="5.6" r=".9" fill="currentColor" stroke="none"/>
     <circle cx="10" cy="5.4" r=".9" fill="currentColor" stroke="none"/>`,
  );

/* ---------------- Árvore e listas ---------------- */

export const iconChevron = (): string =>
  svg(`<path d="M6 3.5 10.5 8 6 12.5"/>`, 14, 16);

export const iconClose = (): string =>
  `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor"
    stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
    <path d="M4 4l8 8M12 4l-8 8"/></svg>`;

export const iconPencil = (): string =>
  svg(
    `<path d="M11.4 2.6a1.6 1.6 0 0 1 2.3 2.3l-7.6 7.6-3 .7.7-3Z"/>
     <path d="M10.2 3.8 12.5 6.1"/>`,
  );

/** Disquete: o gesto de salvar, sem precisar de rótulo. */
export const iconSave = (): string =>
  svg(
    `<path d="M2.75 3.75a1 1 0 0 1 1-1h6.9l2.6 2.6v6.9a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1Z"/>
     <path d="M5 2.75v3.5h5v-3.5"/>
     <rect x="5" y="9" width="6" height="4.25" rx="0.6"/>`,
  );

export const iconReveal = (): string =>
  svg(
    `<path d="M13.5 8.6v3.9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4.6a1 1 0 0 1 1-1h3.9"/>
     <path d="M9.8 2.5h3.7v3.7"/><path d="M7.4 8.6 13.4 2.6"/>`,
  );

/* ---------------- Painel inferior ---------------- */

export const iconTerminal = (): string =>
  svg(`<path d="M3 4.5 6.5 8 3 11.5"/><path d="M8.5 12h4.5"/>`);

export const iconPlay = (): string =>
  `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path fill="currentColor" d="M4.5 2.9a.7.7 0 0 1 1.06-.6l7 5.1a.7.7 0 0 1 0 1.2l-7 5.1a.7.7 0 0 1-1.06-.6Z"/></svg>`;

export const iconStop = (): string =>
  `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <rect fill="currentColor" x="3.75" y="3.75" width="8.5" height="8.5" rx="1.4"/></svg>`;

export const iconTrash = (): string =>
  svg(
    `<path d="M2.75 4.25h10.5"/>
     <path d="M6.25 4.25V2.9a.9.9 0 0 1 .9-.9h1.7a.9.9 0 0 1 .9.9v1.35"/>
     <path d="M4.1 4.25l.55 8.1a1 1 0 0 0 1 .9h4.7a1 1 0 0 0 1-.9l.55-8.1"/>`,
  );

export const iconChevronDown = (): string =>
  svg(`<path d="M3.5 6 8 10.5 12.5 6"/>`);

export const iconGlobe = (): string =>
  svg(
    `<circle cx="8" cy="8" r="6.2"/>
     <path d="M1.9 8h12.2"/>
     <path d="M8 1.8c1.7 1.8 2.6 3.9 2.6 6.2S9.7 12.4 8 14.2C6.3 12.4 5.4 10.3 5.4 8S6.3 3.6 8 1.8Z"/>`,
  );

/* ---------------- Home ---------------- */

/**
 * Ilustração de arrastar-e-soltar: uma folha descendo, com a seta, para dentro
 * de uma área tracejada. Traço grosso porque é o maior elemento da tela inicial
 * e precisa ler bem de longe.
 */
export const iconDragDrop = (size = 116): string =>
  `<svg viewBox="0 0 64 64" width="${size}" height="${size}" fill="none"
    stroke="currentColor" stroke-width="2.8" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">
    <path d="M24.5 3.5h9.6L40 9.6v13.9a2.4 2.4 0 0 1-2.4 2.4H24.5a2.4 2.4 0 0 1-2.4-2.4V5.9a2.4 2.4 0 0 1 2.4-2.4Z"/>
    <path d="M34.1 3.5v6.1H40" opacity=".85"/>
    <path d="M31 31.5v8.2"/>
    <path d="M26.4 35.4 31 40l4.6-4.6"/>
    <rect x="4.5" y="43.5" width="55" height="17" rx="6" stroke-dasharray="5.5 4.5" opacity=".75"/>
  </svg>`;

/* ---------------- Marca ---------------- */

export function logoMark(size = 18, id = "qc-logo"): string {
  // O identificador do gradiente é trocado a cada uso: várias cópias do mesmo
  // SVG na página não podem disputar o mesmo id.
  return logoSvg
    .replace(/<!--[\s\S]*?-->/g, "")
    .replaceAll("qcGrad", id)
    .replace("<svg", `<svg width="${size}" height="${size}" aria-hidden="true"`)
    .trim();
}
