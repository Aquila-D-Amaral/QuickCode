import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import type { Extension } from "@codemirror/state";

/*
 * Tema do editor no estilo Monokai Pro.
 *
 * Todas as cores saem de variáveis CSS (definidas em styles.css e possivelmente
 * sobrescritas pelo menu de configurações). Isso é o que permite alternar entre
 * claro e escuro instantaneamente: o CodeMirror não precisa ser reconfigurado,
 * nem os documentos abertos recriados — o navegador recalcula as cores sozinho.
 */

export const editorTheme = EditorView.theme({
  "&": { color: "var(--fg)", backgroundColor: "var(--bg)", height: "100%" },
  ".cm-content": {
    caretColor: "var(--fg)",
    padding: "4px 0",
    fontFamily: "var(--font-code)",
  },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--fg)", borderLeftWidth: "2px" },

  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
    { backgroundColor: "var(--selection)" },
  "&:not(.cm-focused) .cm-selectionBackground": { backgroundColor: "var(--selection-blur)" },

  ".cm-activeLine": { backgroundColor: "var(--line-hl)" },
  ".cm-selectionMatch": { backgroundColor: "var(--selection-blur)" },
  "&.cm-focused .cm-matchingBracket": {
    backgroundColor: "transparent",
    outline: "1px solid var(--fg-mute)",
  },
  "&.cm-focused .cm-nonmatchingBracket": { outline: "1px solid var(--syn-invalid)" },

  ".cm-gutters": {
    backgroundColor: "var(--bg)",
    color: "var(--fg-mute)",
    border: "none",
    minWidth: "42px",
  },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 16px" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--fg-dim)" },
  ".cm-foldGutter .cm-gutterElement": { color: "var(--fg-dim)", padding: "0 2px" },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--active)",
    border: "1px solid var(--border)",
    color: "var(--fg-dim)",
    borderRadius: "3px",
    padding: "0 4px",
  },

  ".cm-searchMatch": {
    backgroundColor: "color-mix(in srgb, var(--accent) 28%, transparent)",
    outline: "1px solid color-mix(in srgb, var(--accent) 55%, transparent)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in srgb, var(--accent) 55%, transparent)",
  },

  ".cm-panels": {
    backgroundColor: "var(--bg-side)",
    color: "var(--fg)",
    fontFamily: "var(--font-ui)",
  },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--border)" },
  ".cm-panels.cm-panels-bottom": { borderTop: "1px solid var(--border)" },
  ".cm-panel input, .cm-panel button, .cm-panel select": {
    backgroundColor: "var(--bg)",
    color: "var(--fg)",
    border: "1px solid var(--border)",
    borderRadius: "3px",
    padding: "2px 6px",
    fontFamily: "var(--font-ui)",
    fontSize: "12px",
  },
  ".cm-panel input:focus": { borderColor: "var(--accent)", outline: "none" },
  ".cm-panel button:hover": { backgroundColor: "var(--hover)" },
  ".cm-panel.cm-search label": { fontSize: "12px", color: "var(--fg-dim)" },

  ".cm-tooltip": {
    backgroundColor: "var(--bg-float)",
    border: "1px solid var(--border)",
    color: "var(--fg)",
  },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-code)", fontSize: "12px" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--active)",
    color: "var(--fg)",
  },

  ".cm-scroller::-webkit-scrollbar": { width: "14px", height: "14px" },
  ".cm-scroller::-webkit-scrollbar-track": { backgroundColor: "transparent" },
  ".cm-scroller::-webkit-scrollbar-thumb": {
    backgroundColor: "var(--scroll-thumb)",
    border: "3px solid transparent",
    backgroundClip: "content-box",
    borderRadius: "8px",
  },
  ".cm-scroller::-webkit-scrollbar-thumb:hover": { backgroundColor: "var(--scroll-thumb-hover)" },
  ".cm-scroller::-webkit-scrollbar-corner": { backgroundColor: "transparent" },
});

export const editorHighlight = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment, t.quote], color: "var(--syn-comment)" },
  { tag: t.docComment, color: "var(--syn-comment)", fontStyle: "italic" },

  { tag: [t.string, t.special(t.string), t.docString, t.character], color: "var(--syn-string)" },
  { tag: t.escape, color: "var(--syn-escape)" },
  { tag: t.regexp, color: "var(--syn-string)" },

  { tag: [t.number, t.integer, t.float], color: "var(--syn-number)" },
  { tag: [t.bool, t.null, t.atom, t.constant(t.variableName)], color: "var(--syn-constant)" },

  {
    tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.definitionKeyword, t.operatorKeyword],
    color: "var(--syn-keyword)",
  },
  { tag: [t.operator, t.derefOperator, t.compareOperator, t.logicOperator, t.arithmeticOperator],
    color: "var(--syn-operator)" },
  { tag: [t.meta, t.macroName, t.annotation], color: "var(--syn-keyword)" },

  // Em Monokai, tipos e "self" são itálicos — é a assinatura visual do tema.
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName)],
    color: "var(--syn-type)", fontStyle: "italic" },
  { tag: [t.self, t.special(t.variableName)], color: "var(--syn-param)", fontStyle: "italic" },

  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))],
    color: "var(--syn-function)",
  },
  { tag: [t.variableName, t.definition(t.variableName), t.local(t.variableName), t.propertyName],
    color: "var(--syn-variable)" },
  { tag: t.labelName, color: "var(--syn-param)" },

  { tag: [t.punctuation, t.separator, t.bracket, t.paren, t.squareBracket, t.brace, t.angleBracket],
    color: "var(--syn-punct)" },

  { tag: t.tagName, color: "var(--syn-tag)" },
  { tag: t.attributeName, color: "var(--syn-attr)" },
  { tag: t.attributeValue, color: "var(--syn-string)" },

  { tag: [t.heading, t.heading1, t.heading2, t.heading3], color: "var(--syn-heading)", fontWeight: "bold" },
  { tag: [t.link, t.url], color: "var(--syn-type)", textDecoration: "underline" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strong, fontWeight: "bold" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: t.processingInstruction, color: "var(--syn-keyword)" },
  { tag: t.contentSeparator, color: "var(--syn-comment)" },

  { tag: t.invalid, color: "var(--syn-invalid)" },
]);

export const quickcodeTheme: Extension = [editorTheme, syntaxHighlighting(editorHighlight)];
