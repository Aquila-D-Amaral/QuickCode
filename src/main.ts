import "./styles.css";

import type { EditorView } from "@codemirror/view";
import type { Text } from "@codemirror/state";
import * as model from "./model";
import type { OpenFile } from "./model";
import { specForFile, loadExtension, cachedExtension } from "./languages";
import type { LangSpec } from "./languages";
import {
  createState,
  createView,
  applyLanguage,
  applyIndent,
  applyWrap,
  detectIndent,
  cursorPosition,
} from "./editor";
import type { IndentStyle } from "./editor";
import { initTabs, renderTabs, startRename, isRenaming } from "./tabs";
import { isAutoSave, onAutoSaveChange } from "./prefs";
import { initTitlebar } from "./titlebar";
import { initTheme } from "./appearance";
import { isSettingsOpen } from "./settings";
import {
  initTree,
  addRoot,
  removeRoot,
  restoreTree,
  rootPaths,
  refreshDir,
  applyPathChange,
  startTreeRename,
  isTreeRenaming,
  revealPath,
  parentDir,
  initSplitter,
  updateSidebarVisibility,
  toggleSidebar,
} from "./tree";
import type { TreeTarget } from "./tree";
import { openContextMenu, isContextMenuOpen, closeContextMenu } from "./contextmenu";
import type { MenuEntry } from "./contextmenu";
import { initQuickOpen, openQuickOpen, isQuickOpenVisible, invalidateIndex } from "./quickopen";
import { initPanel, showPanel, togglePanel } from "./panel";
import { initTerminal, writeToTerminal } from "./terminal";
import {
  initOutput,
  run as runInOutput,
  stop as stopRunning,
  clearOutput,
  appendLine,
  handleRunEvent,
} from "./output";
import {
  logoMark,
  iconFileNew,
  iconFolderAdd,
  iconDragDrop,
  iconTerminal,
  iconPencil,
  iconTrash,
  iconReveal,
  iconClose,
} from "./icons";
import { initLiveServer } from "./liveserver";
import { askUnsaved, askConfirm, isDialogOpen } from "./dialog";
import {
  inTauri,
  readFile,
  writeFile,
  loadSession,
  saveSession,
  startupArgs,
  pickFilesToOpen,
  pickPathToSave,
  pickFolder,
  renamePath,
  movePath,
  createEntry,
  deletePath,
  revealPath as revealInExplorer,
  showError,
  setWindowTitle,
} from "./ipc";

const DEFAULT_INDENT: IndentStyle = { size: 4, useSpaces: true };

let view: EditorView;

const el = {
  host: document.getElementById("editor-host") as HTMLDivElement,
  empty: document.getElementById("empty-state") as HTMLDivElement,
  emptyLogo: document.getElementById("empty-logo") as HTMLDivElement,
  emptyNew: document.getElementById("empty-new") as HTMLButtonElement,
  emptyDrop: document.getElementById("empty-drop") as HTMLDivElement,
  path: document.getElementById("st-path") as HTMLSpanElement,
  cursor: document.getElementById("st-cursor") as HTMLButtonElement,
  indent: document.getElementById("st-indent") as HTMLButtonElement,
  eol: document.getElementById("st-eol") as HTMLButtonElement,
  lang: document.getElementById("st-lang") as HTMLButtonElement,
  live: document.getElementById("st-live") as HTMLButtonElement,
  terminal: document.getElementById("st-terminal") as HTMLButtonElement,
};

/* ------------------------------------------------------------------ */
/* Utilidades de caminho                                               */
/* ------------------------------------------------------------------ */

function splitPath(path: string): { name: string; dir: string } {
  const cut = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  if (cut < 0) return { name: path, dir: "" };
  return { name: path.slice(cut + 1), dir: path.slice(0, cut) };
}

/* ------------------------------------------------------------------ */
/* Criação e troca de arquivos                                         */
/* ------------------------------------------------------------------ */

function makeFile(opts: {
  path: string | null;
  name: string;
  dir: string;
  contents: string;
  crlf: boolean;
  spec: LangSpec;
}): OpenFile {
  const indent = detectIndent(opts.contents, {
    size: opts.spec.indent ?? DEFAULT_INDENT.size,
    useSpaces: opts.spec.preferSpaces ?? DEFAULT_INDENT.useSpaces,
  });

  const file: OpenFile = {
    id: model.nextId(),
    path: opts.path,
    name: opts.name,
    dir: opts.dir,
    spec: opts.spec,
    indent,
    crlf: opts.crlf,
    savedCrlf: opts.crlf,
    state: createState(opts.contents, opts.spec, indent, onEditorUpdate),
    savedDoc: null,
    dirty: false,
    langApplied: cachedExtension(opts.spec.id) !== undefined,
    wrap: false,
  };
  file.savedDoc = opts.path ? file.state.doc : null;
  return file;
}

/** Guarda o estado do arquivo em exibição antes de trocar para outro. */
function snapshotActive(): void {
  const current = model.active();
  if (current) current.state = view.state;
}

/**
 * Devolve o foco do teclado ao editor no próximo quadro.
 *
 * Durante a montagem da janela o `focus()` não "cola" — a janela ainda está
 * sendo criada pelo sistema e o WebView ainda não tem o foco para repassar.
 * Como abrir um arquivo e já digitar é o uso central deste editor, insistimos
 * um quadro depois.
 */
function focusEditorSoon(): void {
  requestAnimationFrame(() => {
    if (model.active()) view.focus();
  });
}

/** Coloca um arquivo no editor, preservando cursor e histórico dele. */
function show(file: OpenFile): void {
  model.setActiveId(file.id);
  view.setState(file.state);
  void ensureLanguage(file);
  view.focus();
}

function activate(id: string): void {
  // Clicar na aba que já está aberta devolve o foco ao texto — é o que se
  // espera, e sem isto o cursor fica preso na aba depois do clique.
  if (model.getActiveId() === id) {
    view.focus();
    return;
  }
  const file = model.byId(id);
  if (!file) return;
  snapshotActive();
  show(file);
  refreshAll();
}

/** Carrega a gramática sob demanda e a aplica ao documento em exibição. */
async function ensureLanguage(file: OpenFile): Promise<void> {
  if (file.langApplied || !file.spec.load) return;
  const ext = await loadExtension(file.spec);
  if (!ext) return;
  // Se o usuário já trocou de arquivo, aplicamos quando este voltar a ficar ativo.
  if (model.getActiveId() !== file.id) return;
  applyLanguage(view, ext);
  file.langApplied = true;
}

/* ------------------------------------------------------------------ */
/* Comandos                                                            */
/* ------------------------------------------------------------------ */

/** Arquivo recém-criado cujo nome ainda não foi confirmado. */
let pendingNewId: string | null = null;

function newFile(): void {
  const name = model.nextUntitledName();
  const file = makeFile({
    path: null,
    name,
    dir: "",
    contents: "",
    crlf: true,
    spec: specForFile(name),
  });
  model.add(file);
  snapshotActive();
  show(file);
  refreshAll();

  // O nome e a extensão são editados na hora, direto na lista.
  pendingNewId = file.id;
  startRename(file.id, true);
}

/** Trocar a extensão troca a linguagem: .txt vira .py e o realce acompanha. */
function applySpec(file: OpenFile): void {
  const spec = specForFile(file.name);
  if (spec.id === file.spec.id) return;
  file.spec = spec;
  file.langApplied = cachedExtension(spec.id) !== undefined;
  if (model.getActiveId() === file.id) {
    applyLanguage(view, cachedExtension(spec.id));
    void ensureLanguage(file);
  }
}

/**
 * Reflete nos arquivos abertos um item que mudou de nome ou de lugar no disco.
 * Vale também para pastas: tudo que estava aberto abaixo dela segue junto.
 */
function retargetOpenFiles(oldPath: string, newPath: string): void {
  for (const file of model.filesUnder(oldPath)) {
    const resto = (file.path as string).slice(oldPath.length);
    const atualizado = newPath + resto;
    const { name, dir } = splitPath(atualizado);
    file.path = atualizado;
    file.name = name;
    file.dir = dir;
    applySpec(file);
  }
  persistSession();
}

async function renameFile(id: string, name: string): Promise<void> {
  const file = model.byId(id);
  if (!file) return;
  if (pendingNewId === id) pendingNewId = null;

  // Arquivo que já existe em disco é renomeado lá; o que nunca foi salvo só
  // muda de nome na lista, e esse nome vira a sugestão do "salvar como".
  if (file.path && inTauri) {
    await renameOnDisk(file.path, name);
  } else {
    file.name = name;
    applySpec(file);
  }

  refreshAll();
  view.focus();
}

/* ------------------------------------------------------------------ */
/* Operações sobre arquivos e pastas                                   */
/* ------------------------------------------------------------------ */

async function renameOnDisk(path: string, name: string): Promise<void> {
  try {
    const novo = await renamePath(path, name);
    applyPathChange(path, novo);
    retargetOpenFiles(path, novo);
    await refreshDir(parentDir(novo));
    invalidateIndex();
  } catch (err) {
    await showError(String(err));
  }
  refreshAll();
}

async function moveEntry(from: string, destDir: string): Promise<void> {
  try {
    const novo = await movePath(from, destDir);
    applyPathChange(from, novo);
    retargetOpenFiles(from, novo);
    // A pasta de origem e a de destino mudaram; ambas são relidas.
    await refreshDir(parentDir(from));
    await refreshDir(destDir);
    invalidateIndex();
  } catch (err) {
    await showError(String(err));
  }
  refreshAll();
}

async function deleteEntry(target: { path: string; name: string; dir: boolean }): Promise<void> {
  const confirmado = await askConfirm(
    `Excluir "${target.name}"?`,
    target.dir
      ? "A pasta e tudo que há dentro dela vão para a Lixeira do Windows."
      : "O arquivo vai para a Lixeira do Windows.",
    "Excluir",
    true,
  );
  if (!confirmado) return;

  try {
    await deletePath(target.path);
  } catch (err) {
    await showError(String(err));
    return;
  }

  // O que estava aberto e deixou de existir é fechado sem perguntar: não há
  // mais onde salvar.
  for (const file of model.filesUnder(target.path)) await closeFile(file.id, true);
  if (rootPaths().some((r) => r.toLowerCase() === target.path.toLowerCase())) {
    removeRoot(target.path);
  }

  await refreshDir(parentDir(target.path));
  invalidateIndex();
  refreshAll();
}

/**
 * Cria o item com um nome provisório e já abre o campo de edição na árvore —
 * mais direto que pedir o nome antes, num diálogo à parte.
 */
async function createInFolder(dir: string, directory: boolean): Promise<void> {
  const base = directory ? "nova-pasta" : "novo.txt";
  const ponto = base.lastIndexOf(".");
  const raiz = ponto > 0 ? base.slice(0, ponto) : base;
  const extensao = ponto > 0 ? base.slice(ponto) : "";

  for (let n = 1; n <= 50; n++) {
    const nome = n === 1 ? base : `${raiz}-${n}${extensao}`;
    try {
      const criado = await createEntry(dir, nome, directory);
      await refreshDir(dir);
      await revealPath(criado);
      startTreeRename(criado);
      invalidateIndex();
      return;
    } catch (err) {
      // Nome ocupado: tenta o próximo. Outro erro qualquer o usuário precisa ver.
      if (!String(err).includes("Já existe")) {
        await showError(String(err));
        return;
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* Menus de contexto                                                   */
/* ------------------------------------------------------------------ */

function treeContextMenu(target: TreeTarget, x: number, y: number): void {
  const entries: MenuEntry[] = [];

  if (target.dir) {
    entries.push(
      {
        label: "Novo arquivo",
        icon: iconFileNew(),
        run: () => void createInFolder(target.path, false),
      },
      {
        label: "Nova pasta",
        icon: iconFolderAdd(),
        run: () => void createInFolder(target.path, true),
      },
      null,
    );
  }

  entries.push({
    label: "Renomear",
    icon: iconPencil(),
    hint: "F2",
    run: () => startTreeRename(target.path),
  });

  // A raiz não oferece excluir: um clique errado apagaria o projeto inteiro.
  // Para tirá-la da tela existe "Remover da árvore", mais abaixo.
  if (!target.root) {
    entries.push({
      label: "Excluir",
      icon: iconTrash(),
      danger: true,
      run: () => void deleteEntry(target),
    });
  }

  entries.push(null, {
    label: "Mostrar na pasta",
    icon: iconReveal(),
    run: () => void revealInExplorer(target.path).catch((err) => void showError(String(err))),
  });

  if (target.root) {
    entries.push({
      label: "Remover da árvore",
      icon: iconClose(),
      run: () => {
        removeRoot(target.path);
        invalidateIndex();
      },
    });
  }

  openContextMenu(x, y, entries);
}

function openFileContextMenu(id: string, x: number, y: number): void {
  const file = model.byId(id);
  if (!file) return;

  const entries: MenuEntry[] = [
    {
      label: "Renomear",
      icon: iconPencil(),
      hint: "F2",
      run: () => {
        activate(id);
        startRename(id);
      },
    },
  ];

  if (file.path) {
    entries.push(
      {
        label: "Excluir",
        icon: iconTrash(),
        danger: true,
        run: () => void deleteEntry({ path: file.path as string, name: file.name, dir: false }),
      },
      null,
      {
        label: "Mostrar na pasta",
        icon: iconReveal(),
        run: () =>
          void revealInExplorer(file.path as string).catch((err) => void showError(String(err))),
      },
    );
  }

  entries.push(null, {
    label: "Fechar",
    icon: iconClose(),
    hint: "Ctrl+W",
    run: () => void closeFile(id),
  });

  if (model.count() > 1) {
    entries.push(
      { label: "Fechar os outros", icon: iconClose(), run: () => void closeOthers(id) },
      { label: "Fechar todos", icon: iconClose(), run: () => void closeOthers(null) },
    );
  }

  openContextMenu(x, y, entries);
}

/** Fecha tudo, menos o que for indicado. Cada arquivo ainda pode perguntar
 *  sobre alterações pendentes, e cancelar interrompe só aquele. */
async function closeOthers(keepId: string | null): Promise<void> {
  for (const file of [...model.list()]) {
    if (file.id !== keepId) await closeFile(file.id);
  }
}

/** Escapar da edição descarta o arquivo se ele acabou de ser criado. */
function cancelRename(id: string): void {
  if (pendingNewId !== id) {
    refreshAll();
    view.focus();
    return;
  }
  pendingNewId = null;
  const wasActive = model.getActiveId() === id;
  const index = model.remove(id);
  if (wasActive) {
    const next = model.at(index) ?? model.at(index - 1);
    if (next) show(next);
    else {
      model.setActiveId(null);
      view.setState(createState("", specForFile("x.txt"), DEFAULT_INDENT, onEditorUpdate));
    }
  }
  refreshAll();
}

async function openPaths(paths: string[]): Promise<void> {
  let last: OpenFile | null = null;

  for (const path of paths) {
    const already = model.byPath(path);
    if (already) {
      last = already;
      continue;
    }
    try {
      const data = await readFile(path);
      const file = makeFile({
        path: data.path,
        name: data.name,
        dir: data.dir,
        contents: data.contents,
        crlf: data.crlf,
        spec: specForFile(data.name),
      });
      model.add(file);
      last = file;
      if (data.lossy) {
        console.warn(`${data.name}: bytes inválidos em UTF-8 foram substituídos.`);
      }
    } catch (err) {
      await showError(`Não foi possível abrir "${path}".\n\n${String(err)}`);
    }
  }

  if (last) {
    snapshotActive();
    show(last);
  }
  refreshAll();
  persistSession();
}

async function openDialogCommand(): Promise<void> {
  if (!inTauri) return;
  const paths = await pickFilesToOpen();
  if (paths.length) await openPaths(paths);
}

/**
 * Executa o arquivo em foco na aba SAÍDA. Salva antes: rodar uma versão
 * desatualizada do que está na tela é a pior forma de perder tempo depurando.
 */
async function runActiveFile(): Promise<void> {
  const file = model.active();
  if (!file) return;

  showPanel("output");

  const runner = file.spec.run;
  if (!runner) {
    clearOutput();
    appendLine(`${file.spec.label}: sem comando de execução`, "err");
    return;
  }
  if ((file.dirty || !file.path) && !(await saveFile(file, false))) return;
  if (!file.path) return;

  await runInOutput(runner.cmd, runner.args, file.path, file.dir);
}

/** Leva o cursor até a linha apontada por um erro da saída. */
async function jumpTo(path: string, line: number): Promise<void> {
  await openPaths([path]);
  const doc = view.state.doc;
  const target = doc.line(Math.min(Math.max(line, 1), doc.lines));
  view.dispatch({ selection: { anchor: target.from }, scrollIntoView: true });
  view.focus();
}

async function openFolderCommand(): Promise<void> {
  if (!inTauri) return;
  const folder = await pickFolder();
  if (!folder) return;
  // Uma pasta nova pode absorver raízes existentes, então o índice inteiro
  // da busca é refeito na próxima consulta.
  if (await addRoot(folder)) invalidateIndex();
}

async function saveFile(file: OpenFile, saveAs: boolean): Promise<boolean> {
  if (!inTauri) return false;
  if (model.getActiveId() === file.id) file.state = view.state;

  let path = file.path;
  if (!path || saveAs) {
    const picked = await pickPathToSave(file.name);
    if (!picked) return false;
    path = picked;
  }

  const doc = file.state.doc;
  try {
    await writeFile(path, doc.toString(), file.crlf);
  } catch (err) {
    await showError(`Não foi possível salvar "${path}".\n\n${String(err)}`);
    return false;
  }

  // "Salvar como" pode mudar nome, pasta e até a linguagem do arquivo.
  if (path !== file.path) {
    const { name, dir } = splitPath(path);
    file.path = path;
    file.name = name;
    file.dir = dir;
    const spec = specForFile(name);
    if (spec.id !== file.spec.id) {
      file.spec = spec;
      file.langApplied = false;
      void ensureLanguage(file);
    }
  }

  file.savedDoc = doc;
  file.savedCrlf = file.crlf;
  file.dirty = false;
  refreshAll();
  persistSession();
  return true;
}

/** `force` pula o aviso de alterações pendentes: usado quando o arquivo já
 *  foi excluído do disco e não há mais onde salvar. */
async function closeFile(id: string, force = false): Promise<void> {
  const file = model.byId(id);
  if (!file) return;

  if (file.dirty && !force) {
    // Com auto-save ligado, fechar não é hora de perguntar: é hora de gravar.
    // Sem isso, fechar antes da pausa de 0,7 s abriria um aviso desnecessário.
    if (isAutoSave() && inTauri && file.path) {
      if (!(await saveFile(file, false))) return;
    } else {
      // Mostra o arquivo em questão antes de perguntar sobre ele.
      if (model.getActiveId() !== id) activate(id);
      const choice = await askUnsaved(`Salvar as alterações em "${file.name}"?`);
      if (choice === "cancel") return;
      if (choice === "save" && !(await saveFile(file, false))) return;
    }
  }

  const wasActive = model.getActiveId() === id;
  const index = model.remove(id);

  if (wasActive) {
    // Ao fechar, o foco vai para o vizinho de baixo — ou o de cima, se era o último.
    const next = model.at(index) ?? model.at(index - 1);
    if (next) {
      show(next);
    } else {
      model.setActiveId(null);
      view.setState(createState("", specForFile("x.txt"), DEFAULT_INDENT, onEditorUpdate));
    }
  }

  refreshAll();
  persistSession();
}

function cycleFile(step: number): void {
  const total = model.count();
  if (total < 2) return;
  const next = model.at((model.activeIndex() + step + total) % total);
  if (next) activate(next.id);
}

function selectByNumber(n: number): void {
  const file = model.at(n - 1);
  if (file) activate(file.id);
}

function toggleIndentStyle(): void {
  const file = model.active();
  if (!file) return;
  file.indent = { ...file.indent, useSpaces: !file.indent.useSpaces };
  applyIndent(view, file.indent);
  refreshStatus();
}

function toggleWrap(): void {
  const file = model.active();
  if (!file) return;
  file.wrap = !file.wrap;
  applyWrap(view, file.wrap);
}

function toggleEol(): void {
  const file = model.active();
  if (!file) return;
  file.crlf = !file.crlf;
  file.dirty = isDirty(file, view.state.doc);
  refreshAll();
}

/* ------------------------------------------------------------------ */
/* Atualização da interface                                            */
/* ------------------------------------------------------------------ */

/**
 * Um arquivo está alterado se o texto difere do gravado ou se a quebra de linha
 * foi trocada — sem o segundo teste, editar e desfazer apagaria o aviso de uma
 * troca de LF/CRLF ainda não salva.
 */
function isDirty(file: OpenFile, doc: Text): boolean {
  if (file.crlf !== file.savedCrlf) return true;
  if (!file.savedDoc) return doc.length > 0;
  return doc.length !== file.savedDoc.length || !doc.eq(file.savedDoc);
}

function onEditorUpdate(v: EditorView, docChanged: boolean): void {
  const file = model.active();
  if (!file) return;

  if (docChanged) {
    const wasDirty = file.dirty;
    file.dirty = isDirty(file, v.state.doc);
    if (file.dirty) scheduleAutoSave(file);
    // Só redesenha as abas quando o indicador de "não salvo" realmente muda.
    if (file.dirty !== wasDirty) {
      renderTabs();
      refreshTitle();
    }
  }
  refreshStatus();
}

function refreshAll(): void {
  const file = model.active();
  el.host.classList.toggle("hidden", !file);
  el.empty.classList.toggle("hidden", !!file);
  renderTabs();
  refreshStatus();
  refreshTitle();
}

function refreshStatus(): void {
  const file = model.active();
  if (!file) {
    el.path.textContent = "";
    el.cursor.textContent = "";
    el.indent.textContent = "";
    el.eol.textContent = "";
    el.lang.textContent = "";
    return;
  }

  el.path.textContent = file.path ?? `${file.name} — não salvo`;

  const { line, col, selected } = cursorPosition(view.state);
  el.cursor.textContent =
    selected > 0 ? `Ln ${line}, Col ${col} (${selected} sel.)` : `Ln ${line}, Col ${col}`;

  el.indent.textContent = file.indent.useSpaces
    ? `Espaços: ${file.indent.size}`
    : `Tabulação: ${file.indent.size}`;
  el.eol.textContent = file.crlf ? "CRLF" : "LF";
  el.lang.textContent = file.spec.label;
}

function refreshTitle(): void {
  const file = model.active();
  void setWindowTitle(file ? `${file.dirty ? "● " : ""}${file.name} — QuickCode` : "QuickCode");
}

/* ------------------------------------------------------------------ */
/* Auto-save                                                           */
/* ------------------------------------------------------------------ */

/** Espera curta o bastante para não perder trabalho, longa o bastante para
 *  não gravar a cada tecla enquanto se digita. */
const AUTOSAVE_DELAY = 700;

let autoSaveTimer: number | undefined;
/** Arquivos com gravação pendente — pode ser mais de um, se o foco mudou. */
const pendingSave = new Set<string>();

function scheduleAutoSave(file: OpenFile): void {
  // Um arquivo que nunca foi salvo não tem para onde ir: gravar exigiria abrir
  // o diálogo de "salvar como", e isso a cada tecla seria intolerável.
  if (!isAutoSave() || !inTauri || !file.path) return;
  pendingSave.add(file.id);
  window.clearTimeout(autoSaveTimer);
  autoSaveTimer = window.setTimeout(() => void flushAutoSave(), AUTOSAVE_DELAY);
}

/**
 * Grava agora o que estiver pendente, sem esperar a pausa da digitação.
 *
 * Com `all`, varre todos os arquivos alterados em vez de só os agendados —
 * usado ao fechar a janela, onde não pode sobrar nada por gravar.
 */
async function flushAutoSave(all = false): Promise<void> {
  window.clearTimeout(autoSaveTimer);
  if (!isAutoSave() || !inTauri) {
    pendingSave.clear();
    return;
  }

  // O arquivo em edição só existe no editor até aqui.
  snapshotActive();
  if (all) {
    for (const file of model.dirtyFiles()) if (file.path) pendingSave.add(file.id);
  }
  if (pendingSave.size === 0) return;

  const ids = [...pendingSave];
  pendingSave.clear();

  for (const id of ids) {
    const file = model.byId(id);
    if (file?.path && file.dirty) await saveFile(file, false);
  }
}

/* ------------------------------------------------------------------ */
/* Sessão                                                              */
/* ------------------------------------------------------------------ */

let sessionTimer: number | undefined;

function persistSession(): void {
  if (!inTauri) return;
  window.clearTimeout(sessionTimer);
  sessionTimer = window.setTimeout(() => {
    void saveSession(model.savedPaths()).catch(() => undefined);
  }, 400);
}

/* ------------------------------------------------------------------ */
/* Atalhos de teclado                                                  */
/* ------------------------------------------------------------------ */

/**
 * O menu do botão direito do WebView oferece ações de navegador — recarregar,
 * imprimir, ver código-fonte — que não significam nada num editor de texto.
 */
function disableContextMenu(): void {
  window.addEventListener("contextmenu", (ev) => ev.preventDefault());
}

function initShortcuts(): void {
  window.addEventListener(
    "keydown",
    (ev) => {
      // Modal, campo de nome ou busca abertos respondem ao teclado sozinhos.
      if (
        isDialogOpen() ||
        isRenaming() ||
        isTreeRenaming() ||
        isQuickOpenVisible() ||
        isSettingsOpen()
      ) {
        return;
      }
      // Qualquer atalho fecha o menu de contexto antes de agir.
      if (isContextMenuOpen()) closeContextMenu();
      const ctrl = ev.ctrlKey || ev.metaKey;

      if (ctrl && !ev.altKey) {
        switch (ev.key.toLowerCase()) {
          case "s": {
            ev.preventDefault();
            const file = model.active();
            if (file) void saveFile(file, ev.shiftKey);
            return;
          }
          case "o":
            ev.preventDefault();
            void openDialogCommand();
            return;
          case "b":
            ev.preventDefault();
            toggleSidebar();
            return;
          case "k":
            ev.preventDefault();
            void openFolderCommand();
            return;
          case "p":
            ev.preventDefault();
            void openQuickOpen();
            return;
          // Ctrl+J é o atalho principal: a crase do Ctrl+` é tecla morta em
          // teclados ABNT2 e nem sempre chega como tecla ao aplicativo.
          case "j":
          case "`":
            ev.preventDefault();
            togglePanel("terminal");
            return;
          case "n":
            ev.preventDefault();
            newFile();
            return;
          case "w": {
            ev.preventDefault();
            const id = model.getActiveId();
            if (id) void closeFile(id);
            return;
          }
          case "tab":
            ev.preventDefault();
            cycleFile(ev.shiftKey ? -1 : 1);
            return;
          case "pagedown":
            ev.preventDefault();
            cycleFile(1);
            return;
          case "pageup":
            ev.preventDefault();
            cycleFile(-1);
            return;
        }
      }

      if (ev.key === "F2") {
        ev.preventDefault();
        const id = model.getActiveId();
        if (id) startRename(id);
        return;
      }

      if (ev.key === "F5") {
        ev.preventDefault();
        void runActiveFile();
        return;
      }

      if (ev.altKey && !ctrl) {
        // Alt+1..9 salta direto para a posição na lista.
        if (/^[1-9]$/.test(ev.key)) {
          ev.preventDefault();
          selectByNumber(Number(ev.key));
          return;
        }
        if (ev.key.toLowerCase() === "z") {
          ev.preventDefault();
          toggleWrap();
        }
      }
    },
    { capture: true },
  );
}

/* ------------------------------------------------------------------ */
/* Arrastar e soltar arquivos                                          */
/* ------------------------------------------------------------------ */

async function initDragDrop(): Promise<void> {
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");

  await getCurrentWebview().onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === "enter" || payload.type === "over") {
      document.body.classList.add("drag-over");
    } else if (payload.type === "drop") {
      document.body.classList.remove("drag-over");
      void openPaths(payload.paths);
    } else {
      document.body.classList.remove("drag-over");
    }
  });
}

/* ------------------------------------------------------------------ */
/* Fechamento da janela e segunda instância                            */
/* ------------------------------------------------------------------ */

async function initWindowGuards(): Promise<void> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const { listen } = await import("@tauri-apps/api/event");
  const win = getCurrentWindow();

  await win.onCloseRequested(async (event) => {
    snapshotActive();
    // Com auto-save ligado, isto zera a lista e a janela fecha direto.
    await flushAutoSave(true);
    const pending = model.dirtyFiles();
    if (pending.length === 0) return;

    event.preventDefault();
    const label =
      pending.length === 1
        ? `Salvar as alterações em "${pending[0].name}"?`
        : `Salvar as alterações em ${pending.length} arquivos?\n${pending
            .map((f) => `• ${f.name}`)
            .join("\n")}`;

    const choice = await askUnsaved(label, pending.length === 1 ? "Salvar" : "Salvar todos");
    if (choice === "cancel") return;
    if (choice === "save") {
      // Um "Salvar como" cancelado interrompe o fechamento.
      for (const file of pending) {
        if (!(await saveFile(file, false))) return;
      }
    }

    for (const file of model.dirtyFiles()) file.dirty = false;
    await win.destroy();
  });

  await listen<string>("term:data", (event) => writeToTerminal(event.payload));
  await listen<Parameters<typeof handleRunEvent>[0]>("run:event", (event) =>
    handleRunEvent(event.payload),
  );

  // Abrir um arquivo com o app já rodando reaproveita esta janela.
  await listen<string[]>("open-files", async (event) => {
    await win.setFocus();
    await openPaths(event.payload);
  });
}

/* ------------------------------------------------------------------ */
/* Inicialização                                                       */
/* ------------------------------------------------------------------ */

async function boot(): Promise<void> {
  initTheme();
  view = createView(el.host);
  view.setState(createState("", specForFile("x.txt"), DEFAULT_INDENT, onEditorUpdate));

  initTabs({
    onSelect: activate,
    onClose: (id) => void closeFile(id),
    onRename: (id, name) => void renameFile(id, name),
    onRenameCancel: cancelRename,
    onContext: openFileContextMenu,
    onReorder: (id, insertAt) => {
      if (!model.move(id, insertAt)) return;
      renderTabs();
      persistSession(); // a sessão guarda a ordem das abas
    },
  });
  initSplitter();
  initShortcuts();
  disableContextMenu();
  updateSidebarVisibility();

  // Sair da janela grava o que estiver pendente: é o momento em que o usuário
  // costuma ir conferir o resultado em outro programa.
  window.addEventListener("blur", () => void flushAutoSave());

  // Voltar para a janela devolve o cursor ao texto, desde que nada mais o
  // tenha tomado (terminal, campo de busca, caixa de configurações).
  window.addEventListener("focus", () => {
    const foco = document.activeElement;
    if (!foco || foco === document.body) focusEditorSoon();
  });
  // Ligar o auto-save nas configurações grava o que já estava alterado.
  onAutoSaveChange((on) => {
    if (on) void flushAutoSave(true);
  });
  initTitlebar({
    onNewFile: newFile,
    onOpenFile: () => void openDialogCommand(),
    onOpenFolder: () => void openFolderCommand(),
    onFind: () => void openQuickOpen(),
  });
  initTree(document.getElementById("tree") as HTMLDivElement, {
    onOpenFile: (path) => void openPaths([path]),
    onRename: (path, name) => void renameOnDisk(path, name),
    onRenameCancel: () => view.focus(),
    onContext: treeContextMenu,
    onMove: (from, destDir) => void moveEntry(from, destDir),
  });
  initQuickOpen({ onOpen: (path) => void openPaths([path]) });
  initTerminal(document.getElementById("terminal-host") as HTMLDivElement);
  initOutput(document.getElementById("output-host") as HTMLDivElement, {
    onJump: (path, line) => void jumpTo(path, line),
  });
  initPanel({
    onRun: () => void runActiveFile(),
    onStop: () => void stopRunning(),
  });

  // A home é toda em ícones, sem texto para traduzir.
  el.emptyLogo.innerHTML = logoMark(76, "qc-home");
  el.emptyNew.innerHTML = iconFileNew(18);
  el.emptyNew.title = "Novo arquivo (Ctrl+N)";
  el.emptyNew.onclick = newFile;
  el.emptyDrop.innerHTML = iconDragDrop();

  el.eol.addEventListener("click", toggleEol);
  el.indent.addEventListener("click", toggleIndentStyle);

  el.terminal.innerHTML = iconTerminal();
  el.terminal.title = "Terminal (Ctrl+J)";
  el.terminal.onclick = () => togglePanel("terminal");

  initLiveServer(el.live, {
    // Serve a pasta do projeto se houver uma; senão, a pasta do arquivo aberto.
    target: () => {
      const file = model.active();
      const root = rootPaths()[0];
      if (root && file?.path?.toLowerCase().startsWith(root.toLowerCase())) {
        return { root, file: file.path.slice(root.length + 1) };
      }
      if (root) return { root };
      if (file?.dir) return { root: file.dir, file: file.name };
      return null;
    },
    onError: (message) => void showError(message),
  });

  refreshAll();

  if (!inTauri) {
    // Fora do app, só num navegador: mostra amostras para conferir o visual.
    if (import.meta.env.DEV) {
      const { SAMPLES } = await import("./demo");
      seedDemo(SAMPLES);
    }
    return;
  }

  await Promise.all([initDragDrop(), initWindowGuards(), restoreTree()]);

  // A sessão anterior volta primeiro; o arquivo pedido na linha de comando entra
  // por cima e fica ativo — o mesmo que acontece ao abrir um arquivo com o app
  // já rodando. Caminhos repetidos são descartados por `openPaths`.
  const [args, previous] = await Promise.all([
    startupArgs().catch(() => [] as string[]),
    loadSession().catch(() => [] as string[]),
  ]);
  const paths = [...previous, ...args];
  if (paths.length > 0) await openPaths(paths);

  focusEditorSoon();
}

function seedDemo(samples: Array<[string, string]>): void {
  for (const [name, contents] of samples) {
    model.add(
      makeFile({
        path: `C:\\exemplo\\${name}`,
        name,
        dir: "C:\\exemplo",
        contents,
        crlf: false,
        spec: specForFile(name),
      }),
    );
  }
  const first = model.at(0);
  if (first) show(first);
  refreshAll();
}

void boot();
