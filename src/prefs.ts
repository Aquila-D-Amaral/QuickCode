/*
 * Preferências simples, guardadas no navegador embutido.
 *
 * As cores ficam em appearance.ts, que tem regras próprias; aqui moram os
 * ajustes de comportamento, que são só ligar e desligar.
 */

const KEY_AUTOSAVE = "quickcode.autosave";

/** Ligado por padrão: é o que se espera de um editor de edições rápidas. */
let autoSave = localStorage.getItem(KEY_AUTOSAVE) !== "off";

const listeners = new Set<(on: boolean) => void>();

export function isAutoSave(): boolean {
  return autoSave;
}

export function setAutoSave(on: boolean): void {
  if (autoSave === on) return;
  autoSave = on;
  localStorage.setItem(KEY_AUTOSAVE, on ? "on" : "off");
  for (const fn of listeners) fn(on);
}

/** Avisa quem precisa reagir — ligar o auto-save grava o que estiver pendente. */
export function onAutoSaveChange(fn: (on: boolean) => void): void {
  listeners.add(fn);
}
