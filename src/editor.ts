import { EditorState, Compartment } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
} from "@codemirror/view";
import { indentUnit, indentOnInput, bracketMatching, foldGutter, foldKeymap } from "@codemirror/language";
import { history, historyKeymap, defaultKeymap, indentWithTab } from "@codemirror/commands";
import {
  search,
  searchKeymap,
  highlightSelectionMatches,
  openSearchPanel,
  gotoLine,
} from "@codemirror/search";
import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { quickcodeTheme } from "./theme";
import type { LangSpec } from "./languages";
import { cachedExtension } from "./languages";

/** Permite trocar a gramática de um documento já aberto, sem recriá-lo. */
export const languageConf = new Compartment();
/** Permite ajustar a indentação por arquivo. */
export const indentConf = new Compartment();
/** Quebra de linha automática, alternada por Alt+Z. */
export const wrapConf = new Compartment();

export interface IndentStyle {
  size: number;
  useSpaces: boolean;
}

function indentExtension(style: IndentStyle): Extension {
  return [
    indentUnit.of(style.useSpaces ? " ".repeat(style.size) : "\t"),
    EditorState.tabSize.of(style.size),
  ];
}

/*
 * Conjunto equivalente ao `basicSetup` do CodeMirror, porém sem o módulo de
 * diagnóstico (não há linter aqui) e com o autocomplete só sob Ctrl+Espaço —
 * num editor de edições rápidas, um popup a cada tecla atrapalha.
 */
const CORE: Extension = [
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightSpecialChars(),
  history(),
  foldGutter(),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  indentOnInput(),
  bracketMatching(),
  closeBrackets(),
  autocompletion({ activateOnTyping: false }),
  rectangularSelection(),
  crosshairCursor(),
  highlightActiveLine(),
  highlightSelectionMatches(),
  // Painel de busca no topo, como o widget de localizar do VS Code.
  search({ top: true }),
  keymap.of([
    // Vêm antes dos conjuntos padrão para vencer os atalhos concorrentes:
    // sem isso, Ctrl+G continuaria sendo "próxima ocorrência" (F3 ainda faz isso).
    { key: "Mod-h", run: openSearchPanel, preventDefault: true },
    { key: "Mod-g", run: gotoLine, preventDefault: true },
    ...closeBracketsKeymap,
    ...defaultKeymap,
    ...searchKeymap,
    ...historyKeymap,
    ...foldKeymap,
    ...completionKeymap,
    indentWithTab,
  ]),
];

export function createState(
  doc: string,
  spec: LangSpec,
  indent: IndentStyle,
  onUpdate: (view: EditorView, docChanged: boolean) => void,
): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      CORE,
      quickcodeTheme,
      // A gramática entra vazia e é preenchida assim que o chunk carregar.
      languageConf.of(cachedExtension(spec.id) ?? []),
      indentConf.of(indentExtension(indent)),
      wrapConf.of([]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged || update.selectionSet) {
          onUpdate(update.view, update.docChanged);
        }
      }),
    ],
  });
}

export function createView(parent: HTMLElement): EditorView {
  return new EditorView({ parent });
}

/** Aplica uma gramática recém-carregada ao documento em exibição. */
export function applyLanguage(view: EditorView, ext: Extension | undefined): void {
  view.dispatch({ effects: languageConf.reconfigure(ext ?? []) });
}

export function applyIndent(view: EditorView, style: IndentStyle): void {
  view.dispatch({ effects: indentConf.reconfigure(indentExtension(style)) });
}

export function applyWrap(view: EditorView, wrap: boolean): void {
  view.dispatch({ effects: wrapConf.reconfigure(wrap ? EditorView.lineWrapping : []) });
}

/**
 * Descobre a indentação do próprio arquivo, como o VS Code faz, para que
 * editar um trecho não misture tabs e espaços.
 */
export function detectIndent(text: string, fallback: IndentStyle): IndentStyle {
  let tabs = 0;
  const spaceWidths = new Map<number, number>();
  let scanned = 0;

  for (const line of text.split("\n")) {
    if (scanned >= 5000) break;
    if (!line.trim()) continue;
    scanned++;

    if (line[0] === "\t") {
      tabs++;
    } else if (line[0] === " ") {
      let n = 0;
      while (n < line.length && line[n] === " ") n++;
      // Recuos de 1 espaço quase sempre são alinhamento, não indentação.
      if (n >= 2 && n <= 16) spaceWidths.set(n, (spaceWidths.get(n) ?? 0) + 1);
    }
  }

  let spaceLines = 0;
  for (const count of spaceWidths.values()) spaceLines += count;
  if (tabs === 0 && spaceLines === 0) return fallback;
  if (tabs > spaceLines) return { size: fallback.size, useSpaces: false };

  // O tamanho provável é o que divide o maior número de recuos observados.
  // Testamos do maior para o menor porque, em caso de empate, o maior é o certo:
  // recuos de 4 e 8 também são divisíveis por 2, mas a unidade real é 4.
  let best = 0;
  let bestScore = 0;
  for (const size of [8, 6, 4, 3, 2]) {
    let score = 0;
    for (const [width, count] of spaceWidths) if (width % size === 0) score += count;
    if (score > bestScore) {
      bestScore = score;
      best = size;
    }
  }
  return { size: best || fallback.size, useSpaces: true };
}

/** Posição do cursor em linha/coluna, para a barra de status. */
export function cursorPosition(state: EditorState): { line: number; col: number; selected: number } {
  const range = state.selection.main;
  const line = state.doc.lineAt(range.head);
  let selected = 0;
  for (const r of state.selection.ranges) selected += r.to - r.from;
  return { line: line.number, col: range.head - line.from + 1, selected };
}
