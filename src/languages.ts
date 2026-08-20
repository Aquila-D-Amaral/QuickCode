import type { Extension } from "@codemirror/state";

export interface LangSpec {
  /** Identificador interno: chave do cache e do ícone. */
  id: string;
  /** Nome exibido na barra de status. */
  label: string;
  /** Carrega a gramática. Ausente = texto puro, sem realce. */
  load?: () => Promise<Extension>;
  /** Indentação padrão quando o arquivo não revela a própria convenção. */
  indent?: number;
  /** Arquivos deste tipo quase sempre usam espaços (ex.: Python). */
  preferSpaces?: boolean;
  /** Comando que executa o arquivo, usado pela aba SAÍDA. */
  run?: { cmd: string; args: string[] };
}

const PLAIN: LangSpec = { id: "plain", label: "Texto sem formatação" };

/** Gramáticas legadas (modo por linha) precisam do adaptador StreamLanguage. */
async function stream(
  loadMode: () => Promise<{ [k: string]: unknown }>,
  name: string,
): Promise<Extension> {
  const [{ StreamLanguage }, mode] = await Promise.all([
    import("@codemirror/language"),
    loadMode(),
  ]);
  return StreamLanguage.define(mode[name] as Parameters<typeof StreamLanguage.define>[0]);
}

const SPECS: Record<string, LangSpec> = {
  plain: PLAIN,

  python: {
    id: "python",
    label: "Python",
    indent: 4,
    preferSpaces: true,
    run: { cmd: "python", args: [] },
    load: async () => (await import("@codemirror/lang-python")).python(),
  },
  javascript: {
    id: "javascript",
    label: "JavaScript",
    run: { cmd: "node", args: [] },
    load: async () => (await import("@codemirror/lang-javascript")).javascript(),
  },
  jsx: {
    id: "jsx",
    label: "JavaScript React",
    load: async () => (await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
  },
  typescript: {
    id: "typescript",
    label: "TypeScript",
    // O Node 24 executa TypeScript direto, sem transpilador à parte.
    run: { cmd: "node", args: [] },
    load: async () => (await import("@codemirror/lang-javascript")).javascript({ typescript: true }),
  },
  tsx: {
    id: "tsx",
    label: "TypeScript React",
    load: async () =>
      (await import("@codemirror/lang-javascript")).javascript({ typescript: true, jsx: true }),
  },
  html: {
    id: "html",
    label: "HTML",
    load: async () => (await import("@codemirror/lang-html")).html(),
  },
  css: {
    id: "css",
    label: "CSS",
    load: async () => (await import("@codemirror/lang-css")).css(),
  },
  json: {
    id: "json",
    label: "JSON",
    load: async () => (await import("@codemirror/lang-json")).json(),
  },
  markdown: {
    id: "markdown",
    label: "Markdown",
    load: async () => (await import("@codemirror/lang-markdown")).markdown(),
  },
  xml: {
    id: "xml",
    label: "XML",
    load: async () => (await import("@codemirror/lang-xml")).xml(),
  },
  yaml: {
    id: "yaml",
    label: "YAML",
    indent: 2,
    preferSpaces: true,
    load: async () => (await import("@codemirror/lang-yaml")).yaml(),
  },
  php: {
    id: "php",
    label: "PHP",
    run: { cmd: "php", args: [] },
    load: async () => (await import("@codemirror/lang-php")).php(),
  },
  csharp: {
    id: "csharp",
    label: "C#",
    load: () => stream(() => import("@codemirror/legacy-modes/mode/clike"), "csharp"),
  },
  shell: {
    id: "shell",
    label: "Shell",
    indent: 2,
    preferSpaces: true,
    load: () => stream(() => import("@codemirror/legacy-modes/mode/shell"), "shell"),
  },
};

/** Extensão do arquivo (minúscula, sem ponto) -> id da linguagem. */
const BY_EXT: Record<string, string> = {
  py: "python", pyw: "python", pyi: "python",
  js: "javascript", mjs: "javascript", cjs: "javascript",
  jsx: "jsx",
  ts: "typescript", mts: "typescript", cts: "typescript",
  tsx: "tsx",
  html: "html", htm: "html", xhtml: "html", vue: "html", svelte: "html",
  css: "css", scss: "css", sass: "css", less: "css",
  json: "json", jsonc: "json", json5: "json", webmanifest: "json",
  md: "markdown", markdown: "markdown", mdx: "markdown",
  xml: "xml", svg: "xml", xsl: "xml", xslt: "xml", rss: "xml", plist: "xml",
  yml: "yaml", yaml: "yaml",
  php: "php", phtml: "php", php3: "php", php4: "php", php5: "php", phps: "php",
  cs: "csharp", csx: "csharp",
  sh: "shell", bash: "shell", zsh: "shell", ksh: "shell", command: "shell",
  txt: "plain", text: "plain", log: "plain", ini: "plain",
  cfg: "plain", conf: "plain", env: "plain", csv: "plain",
};

/** Arquivos reconhecidos pelo nome completo, sem extensão útil. */
const BY_NAME: Record<string, string> = {
  ".gitignore": "plain",
  ".gitattributes": "plain",
  ".env": "plain",
  ".editorconfig": "plain",
  ".npmrc": "plain",
  ".babelrc": "json",
  ".eslintrc": "json",
  ".prettierrc": "json",
  ".bashrc": "shell",
  ".bash_profile": "shell",
  ".zshrc": "shell",
  ".profile": "shell",
  dockerfile: "plain",
  makefile: "plain",
  "requirements.txt": "plain",
};

export function specForFile(fileName: string): LangSpec {
  const lower = fileName.toLowerCase();

  const byName = BY_NAME[lower];
  if (byName) return SPECS[byName] ?? PLAIN;

  const dot = lower.lastIndexOf(".");
  if (dot <= 0) return PLAIN; // sem extensão, ou nome oculto tipo ".foo"

  const id = BY_EXT[lower.slice(dot + 1)];
  return (id && SPECS[id]) || PLAIN;
}

export function specById(id: string): LangSpec {
  return SPECS[id] ?? PLAIN;
}

export function allSpecs(): LangSpec[] {
  return Object.values(SPECS);
}

// Uma gramática carregada é reaproveitada por todos os arquivos do mesmo tipo.
const cache = new Map<string, Extension>();

export function cachedExtension(id: string): Extension | undefined {
  return cache.get(id);
}

export async function loadExtension(spec: LangSpec): Promise<Extension | undefined> {
  if (!spec.load) return undefined;
  const hit = cache.get(spec.id);
  if (hit) return hit;
  try {
    const ext = await spec.load();
    cache.set(spec.id, ext);
    return ext;
  } catch (err) {
    console.error(`Falha ao carregar a gramática de ${spec.label}:`, err);
    return undefined;
  }
}
