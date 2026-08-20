/*
 * Tema claro/escuro.
 *
 * As cores padrão vivem no CSS. Aqui só decidimos qual paleta está ativa e
 * aplicamos as sobrescritas que o usuário tenha salvo para ela. Como o editor
 * também lê essas variáveis, trocar de tema não toca em nada do CodeMirror.
 */

export type ThemeName = "dark" | "light";

const KEY_THEME = "quickcode.theme";
const KEY_OVERRIDES = "quickcode.colors";

type Overrides = Partial<Record<ThemeName, Record<string, string>>>;

const listeners = new Set<(theme: ThemeName) => void>();

function readOverrides(): Overrides {
  try {
    return JSON.parse(localStorage.getItem(KEY_OVERRIDES) ?? "{}") as Overrides;
  } catch {
    return {};
  }
}

function writeOverrides(all: Overrides): void {
  localStorage.setItem(KEY_OVERRIDES, JSON.stringify(all));
}

export function currentTheme(): ThemeName {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

/** Cores personalizadas desta paleta, se houver. */
export function overridesFor(theme: ThemeName): Record<string, string> {
  return readOverrides()[theme] ?? {};
}

/** Valor em vigor de um token, seja o padrão do CSS ou uma personalização. */
export function tokenValue(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function setTokenOverride(theme: ThemeName, name: string, value: string | null): void {
  const all = readOverrides();
  const forTheme = { ...(all[theme] ?? {}) };

  if (value === null) delete forTheme[name];
  else forTheme[name] = value;

  all[theme] = forTheme;
  writeOverrides(all);

  if (theme === currentTheme()) applyOverrides(theme);
}

/** Descarta todas as personalizações de uma paleta, voltando ao padrão. */
export function resetTheme(theme: ThemeName): void {
  const all = readOverrides();
  delete all[theme];
  writeOverrides(all);
  if (theme === currentTheme()) applyOverrides(theme);
}

function applyOverrides(theme: ThemeName): void {
  const root = document.documentElement;
  // Limpa o que estava inline antes de aplicar o conjunto desta paleta.
  for (const name of [...root.style]) {
    if (name.startsWith("--")) root.style.removeProperty(name);
  }
  for (const [name, value] of Object.entries(overridesFor(theme))) {
    root.style.setProperty(name, value);
  }
}

export function setTheme(theme: ThemeName): void {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem(KEY_THEME, theme);
  applyOverrides(theme);
  for (const fn of listeners) fn(theme);
}

export function toggleTheme(): ThemeName {
  const next: ThemeName = currentTheme() === "dark" ? "light" : "dark";
  setTheme(next);
  return next;
}

export function onThemeChange(fn: (theme: ThemeName) => void): void {
  listeners.add(fn);
}

/** Chamado uma vez no arranque, antes de a interface ser desenhada. */
export function initTheme(): void {
  const saved = localStorage.getItem(KEY_THEME);
  setTheme(saved === "light" ? "light" : "dark");
}
