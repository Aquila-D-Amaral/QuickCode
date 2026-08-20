/*
 * Ícones de tipo de arquivo, desenhados aqui.
 *
 * As cores e siglas vêm de `fileicons.json`, que o gerador dos ícones do
 * Explorer (scripts/make-fileicons.mjs) também lê — assim o ícone da árvore e o
 * ícone do arquivo na área de trabalho não podem divergir.
 *
 * Os ícones do Vira Theme são arte original com licença própria, então não são
 * usados. O formato adotado é uma "pastilha" colorida com um glifo curto: no
 * tamanho de 16px é o que continua legível, e a cor faz o reconhecimento antes
 * mesmo da leitura.
 */

import spec from "./fileicons.json";

export interface IconSpec {
  /** Cor de fundo da pastilha. */
  color: string;
  /** No máximo dois caracteres. */
  glyph: string;
  /** Tinta escura ou clara, conforme o contraste com a cor de fundo. */
  ink?: string;
}

const INK_DARK = spec.inkDark;
const ICONS = spec.types as Record<string, IconSpec>;

const FALLBACK = ICONS.plain;

/**
 * Pastilha do tipo de arquivo. O glifo é desenhado como texto monoespaçado
 * para caber sempre no mesmo espaço, independentemente de ter uma ou duas letras.
 */
export function fileIcon(langId: string, size = 16): string {
  const spec = ICONS[langId] ?? FALLBACK;
  const ink = spec.ink ?? INK_DARK;
  // Duas letras precisam de um corpo menor para não encostar nas bordas.
  const fontSize = spec.glyph.length > 1 ? 7.6 : 9.2;

  return `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true">
    <rect x="0.5" y="0.5" width="15" height="15" rx="4" fill="${spec.color}"/>
    <text x="8" y="8" fill="${ink}" font-family="var(--font-code)" font-size="${fontSize}"
      font-weight="700" text-anchor="middle" dominant-baseline="central"
      letter-spacing="-0.3">${escapeXml(spec.glyph)}</text>
  </svg>`;
}

/** Pasta fechada e aberta, para a árvore de diretórios. */
export function folderIcon(open: boolean, size = 16): string {
  const body = open
    ? `<path d="M1.9 13 3.6 8.3a1 1 0 0 1 .94-.66h9.2a.8.8 0 0 1 .75 1.07l-1.45 4.02a1 1 0 0 1-.94.66H2.65A.8.8 0 0 1 1.9 13Z"/>
       <path d="M2 12.2V3.6a.9.9 0 0 1 .9-.9h2.8a.9.9 0 0 1 .7.34l.72.9a.9.9 0 0 0 .7.34h3.4a.9.9 0 0 1 .9.9v1.7"/>`
    : `<path d="M2 12.7V3.6a.9.9 0 0 1 .9-.9h2.8a.9.9 0 0 1 .7.34l.72.9a.9.9 0 0 0 .7.34h4.28a.9.9 0 0 1 .9.9v7.52a.9.9 0 0 1-.9.9H2.9a.9.9 0 0 1-.9-.9Z"/>`;

  return `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none"
    stroke="currentColor" stroke-width="1.4" stroke-linecap="round"
    stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

function escapeXml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
