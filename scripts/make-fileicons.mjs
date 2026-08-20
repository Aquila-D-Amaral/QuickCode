/*
 * Gera os ícones que o Explorer mostra nos arquivos associados ao QuickCode:
 * uma folha clara com a ponta dobrada e, dentro dela, a mesma pastilha colorida
 * que a árvore do programa usa.
 *
 *   npm run icons:filetypes
 *
 * As cores e siglas vêm de src/fileicons.json, o mesmo arquivo que a interface
 * lê — o ícone do arquivo na área de trabalho e o da árvore não podem divergir.
 *
 * A rasterização reaproveita o `tauri icon`, que já converte a marca do
 * programa e sabe escrever .ico com todos os tamanhos. Sem dependência nova.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, readFileSync, writeFileSync, copyFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), "..");
const DESTINO = join(RAIZ, "src-tauri", "icons", "filetypes");
const TEMP = join(RAIZ, "src-tauri", "icons", ".tmp-filetypes");
const CLI_TAURI = join(RAIZ, "node_modules", "@tauri-apps", "cli", "tauri.js");

/**
 * Qual pastilha cada tipo registrado usa.
 *
 * As chaves são os `name` das associações em tauri.conf.json; os valores, as
 * chaves de fileicons.json. O script confere os dois lados e falha se aparecer
 * uma associação sem ícone — é o que impede a lista de envelhecer em silêncio.
 */
const PASTILHA = {
  "QuickCode.Python": "python",
  "QuickCode.JavaScript": "javascript",
  "QuickCode.TypeScript": "typescript",
  "QuickCode.Html": "html",
  "QuickCode.Css": "css",
  "QuickCode.Json": "json",
  "QuickCode.Markdown": "markdown",
  "QuickCode.Yaml": "yaml",
  "QuickCode.Php": "php",
  "QuickCode.CSharp": "csharp",
  "QuickCode.Shell": "shell",
  "QuickCode.Xml": "xml",
  "QuickCode.Text": "plain",
};

/* ------------------------------------------------------------------ */
/* Desenho                                                             */
/* ------------------------------------------------------------------ */

const PAPEL = "#f5f4f2";
const PAPEL_BORDA = "#c9c6c2";
const DOBRA = "#dedbd6";

// Folha de 44..212 na horizontal e 18..238 na vertical, com a ponta superior
// direita cortada em 52 — o corte é o que dá a leitura de "documento".
const FOLHA =
  "M54 18 H160 L212 70 V228 a10 10 0 0 1-10 10 H54 a10 10 0 0 1-10-10 V28 a10 10 0 0 1 10-10 Z";
const PONTA = "M160 18 L212 70 H160 Z";

function escaparXml(texto) {
  return texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function montarSvg(spec, tintaPadrao) {
  const tinta = spec.ink ?? tintaPadrao;
  // Duas letras precisam de corpo menor para não encostar nas bordas da pastilha.
  const corpo = spec.glyph.length > 1 ? 50 : 60;

  return `<svg viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg">
  <path d="${FOLHA}" fill="${PAPEL}" stroke="${PAPEL_BORDA}" stroke-width="3"/>
  <path d="${PONTA}" fill="${DOBRA}" stroke="${PAPEL_BORDA}" stroke-width="3"
    stroke-linejoin="round"/>
  <rect x="74" y="112" width="108" height="108" rx="26" fill="${spec.color}"/>
  <text x="128" y="166" fill="${tinta}" font-family="Consolas, monospace"
    font-size="${corpo}" font-weight="700" text-anchor="middle"
    dominant-baseline="central" letter-spacing="-2">${escaparXml(spec.glyph)}</text>
</svg>
`;
}

/* ------------------------------------------------------------------ */
/* Geração                                                             */
/* ------------------------------------------------------------------ */

const config = JSON.parse(readFileSync(join(RAIZ, "src-tauri", "tauri.conf.json"), "utf-8"));
const icones = JSON.parse(readFileSync(join(RAIZ, "src", "fileicons.json"), "utf-8"));
const associacoes = config.bundle.fileAssociations ?? [];

// Confere os dois lados antes de gerar qualquer coisa.
const semPastilha = associacoes.map((a) => a.name).filter((n) => !PASTILHA[n]);
if (semPastilha.length > 0) {
  console.error(
    `Associações sem pastilha definida em PASTILHA: ${semPastilha.join(", ")}.\n` +
      `Acrescente-as em scripts/make-fileicons.mjs.`,
  );
  process.exit(1);
}
const semTipo = Object.entries(PASTILHA).filter(([, tipo]) => !icones.types[tipo]);
if (semTipo.length > 0) {
  console.error(`Tipos ausentes em src/fileicons.json: ${semTipo.map(([, t]) => t).join(", ")}.`);
  process.exit(1);
}

rmSync(TEMP, { recursive: true, force: true });
mkdirSync(DESTINO, { recursive: true });
mkdirSync(TEMP, { recursive: true });

for (const associacao of associacoes) {
  const tipo = PASTILHA[associacao.name];
  const svg = montarSvg(icones.types[tipo], icones.inkDark);

  const arquivoSvg = join(TEMP, `${associacao.name}.svg`);
  const saida = join(TEMP, associacao.name);
  writeFileSync(arquivoSvg, svg, "utf-8");
  mkdirSync(saida, { recursive: true });

  // O `tauri icon` escreve um conjunto inteiro; aproveitamos só o .ico.
  // Chamamos o ponto de entrada do CLI com o próprio Node: o `npx` do Windows é
  // um .cmd, que o Node 24 recusa executar sem shell — e com shell os
  // argumentos seriam concatenados numa linha de comando.
  execFileSync(process.execPath, [CLI_TAURI, "icon", arquivoSvg, "-o", saida], {
    cwd: RAIZ,
    stdio: "pipe",
  });

  copyFileSync(join(saida, "icon.ico"), join(DESTINO, `${associacao.name}.ico`));
  console.log(`${associacao.name.padEnd(22)} ${tipo.padEnd(11)} ${associacao.ext.join(" ")}`);
}

rmSync(TEMP, { recursive: true, force: true });
escreverGancho(associacoes);
console.log(`\n${readdirSync(DESTINO).length} ícones em src-tauri/icons/filetypes/`);

/* ------------------------------------------------------------------ */
/* Gancho do instalador                                                */
/* ------------------------------------------------------------------ */

/**
 * Escreve o .nsh que aponta cada tipo para o seu ícone.
 *
 * Sai daqui, e não à mão, porque a lista tem de acompanhar as associações:
 * acrescentar um tipo em tauri.conf.json e esquecer a linha do gancho deixaria
 * aquele tipo com o ícone do programa, sem erro nenhum para avisar.
 */
function escreverGancho(lista) {
  const linhas = lista.map(
    (a) =>
      `  WriteRegStr SHELL_CONTEXT "Software\\Classes\\${a.name}\\DefaultIcon" "" \\\n` +
      `    "$INSTDIR\\filetypes\\${a.name}.ico"`,
  );

  const conteudo = `; Gerado por scripts/make-fileicons.mjs — não edite à mão.
;
; O template NSIS do Tauri escreve o ícone do programa em toda associação
; (DefaultIcon = quickcode.exe,0), e não oferece um campo de ícone por tipo.
; Este gancho roda logo depois das associações, ainda dentro da seção de
; instalação, e troca cada uma pelo ícone do seu tipo.

!macro NSIS_HOOK_POSTINSTALL
${linhas.join("\n")}

  ; O template não avisa o Explorer que as associações mudaram; sem isto os
  ; ícones novos só apareceriam quando o processo fosse reiniciado.
  System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

; A desinstalação não precisa mexer no registro: o APP_UNASSOCIATE do Tauri faz
; DeleteRegKey na classe inteira, e o DefaultIcon vai junto. Só avisamos o
; Explorer para que os ícones antigos voltem na hora.
!macro NSIS_HOOK_POSTUNINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend
`;

  const destino = join(RAIZ, "src-tauri", "nsis");
  mkdirSync(destino, { recursive: true });
  writeFileSync(join(destino, "hooks.nsh"), conteudo, "utf-8");
  console.log(`\ngancho do instalador: src-tauri/nsis/hooks.nsh (${lista.length} tipos)`);
}
