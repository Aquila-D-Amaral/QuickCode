# QuickCode

Editor de texto leve para edições rápidas: abre como o Bloco de Notas, mas mostra
o código com realce de sintaxe. Os arquivos abertos ficam em **abas** sobre o
editor — arrastáveis para reordenar — e a lateral fica só para a árvore de
pastas.

![QuickCode](docs/quickcode.png)

## Baixar

**[⬇ Instalador para Windows](../../releases/latest)** — 1,5 MB, não precisa de
administrador.

Só Windows 10/11 de 64 bits. Não há nada a instalar além dele: o QuickCode usa
o WebView2 que já vem no sistema.

## Por quê

A interface é quase toda em ícones, de propósito: sem texto para traduzir, o
programa funciona igual em qualquer idioma. Tudo que não é óbvio tem dica de
ferramenta ao passar o mouse.

- **Executável pequeno** — Tauri usa o WebView2 que já vem no Windows 11, então
  não há Chromium embutido.
- **Abre rápido** — o terminal, as gramáticas e cada painel só são carregados
  quando usados pela primeira vez. Abrir um arquivo para uma correção de uma
  linha não paga o custo do que você não abriu.
- **Uma janela só** — abrir outro arquivo com o app já aberto reaproveita a
  janela existente em vez de subir um segundo processo.

## Recursos

| | |
| --- | --- |
| **Realce** | Python, JavaScript, TypeScript, JSX/TSX, HTML, CSS/SCSS/LESS, JSON, Markdown, XML, YAML, PHP, C#, Shell/Bash. Outras extensões abrem como texto puro. |
| **Árvore de pastas** | Várias pastas abertas ao mesmo tempo, de projetos diferentes, sem abrir outra janela. Criar, renomear, excluir e mover arrastando. |
| **Busca de arquivos** | `Ctrl+P`, com casamento difuso sobre todas as pastas abertas. |
| **Terminal** | Shell real (PowerShell) num pseudo-console do Windows. |
| **Saída** | Executa o arquivo em foco e mostra o resultado, com as referências a arquivo e linha viradas em links. |
| **Live Server** | Publica a pasta em `127.0.0.1` e recarrega o navegador quando um arquivo muda. |
| **Auto-save** | Grava sozinho pouco depois de cada edição. Pode ser desligado nas configurações. |
| **Temas** | Claro e escuro no estilo Monokai Pro, com todas as cores editáveis separadamente. |

## Desenvolvimento

Pré-requisitos: [Node](https://nodejs.org) 20+, [Rust](https://rustup.rs) com a
toolchain `stable-x86_64-pc-windows-msvc` e o Visual Studio Build Tools com
"Desenvolvimento para desktop com C++" (é o linker que o Rust usa no Windows).

```bash
npm start
```

Gerar o executável e o instalador:

```bash
npm run release
```

O resultado sai em `src-tauri/target/release/`: `quickcode.exe` e o instalador
em `bundle/nsis/`.

Para conferir só a interface, sem compilar o Rust, `npm run dev` abre em
`http://localhost:1420` com arquivos de amostra.

## Atalhos

| Atalho | Ação |
| --- | --- |
| `Ctrl` + `O` | Abrir arquivo |
| `Ctrl` + `K` | Abrir pasta |
| `Ctrl` + `P` | Buscar arquivo nas pastas abertas |
| `Ctrl` + `N` | Novo arquivo (o nome já entra em edição) |
| `Ctrl` + `S` | Salvar |
| `Ctrl` + `Shift` + `S` | Salvar como |
| `Ctrl` + `W` | Fechar o arquivo atual |
| `Ctrl` + `Tab` | Próxima aba (`Shift` volta) |
| `Alt` + `1`…`9` | Ir direto para a aba nessa posição |
| `Ctrl` + `B` | Mostrar/ocultar a árvore de pastas |
| `Ctrl` + `J` | Mostrar/ocultar o painel inferior |
| `F2` | Renomear o arquivo em foco |
| `F5` | Executar o arquivo em foco |
| `Ctrl` + `F` | Localizar |
| `Ctrl` + `H` | Substituir |
| `Ctrl` + `G` | Ir para a linha |
| `F3` | Próxima ocorrência (`Shift` volta) |
| `Ctrl` + `D` | Selecionar próxima ocorrência |
| `Alt` + `Z` | Quebra de linha automática |
| `Ctrl` + `Espaço` | Sugestões |
| `Ctrl` + `Z` / `Ctrl` + `Y` | Desfazer / refazer |

`Ctrl+J` foi escolhido no lugar do `Ctrl+` + crase do VS Code porque a crase é
tecla morta em teclados ABNT2 e nem sempre chega ao aplicativo. O botão de
terminal na barra de status faz a mesma coisa, sem depender de teclado.

Também dá para arrastar arquivos para dentro da janela, fechar um item com o
**botão do meio** do mouse e arrastar as divisórias para redimensionar.

## Detalhes de comportamento

- **Árvore de pastas** — ao abrir uma pasta que contém outra já aberta, as duas
  são unificadas: a de cima passa a mostrar a de baixo dentro dela, em vez de
  aparecer duas vezes. O conteúdo de cada pasta só é lido do disco quando ela é
  expandida.
- **Novo arquivo** — o nome inteiro, com extensão, já vem selecionado para ser
  digitado por cima; trocar a extensão troca o realce na hora. `Esc` descarta.
- **Indentação** é detectada a partir do próprio arquivo, para que uma edição
  não misture tabs com espaços.
- **Quebras de linha** são preservadas: um arquivo CRLF é salvo em CRLF. Trocar
  LF/CRLF conta como alteração pendente, mesmo que o texto não mude.
- **BOM** é descartado na leitura, para não virar um caractere invisível.
- **Abas** — arraste para reordenar; uma barra vertical mostra onde a aba vai
  cair, e `Esc` cancela no meio do caminho. A ordem entra na sessão, junto com
  os arquivos. A roda do mouse rola a barra quando as abas não cabem.
- **Auto-save** — o arquivo é gravado 0,7 s depois que você para de digitar, e
  também ao sair da janela ou fechá-la. Arquivos que nunca foram salvos ficam de
  fora: gravar exigiria abrir o diálogo de "salvar como", e isso a cada tecla
  seria intolerável — use `Ctrl+S` uma vez e o auto-save assume daí em diante.
- **Sessão** — as abas abertas e as pastas da árvore voltam ao reabrir o app.
- Cada arquivo guarda o próprio cursor e histórico de desfazer.
- Ao fechar algo com alterações pendentes, o aviso oferece **Salvar**,
  **Não salvar** e **Cancelar** (`Enter` salva, `Esc` cancela).
- Arquivos acima de **32 MB** são recusados: acima disso não é mais "edição
  rápida", e o limite existe para o app não travar.
- A busca ignora `node_modules`, `.git`, `target`, `dist` e semelhantes, e para
  em 20 mil arquivos.

## Mexer nos arquivos

O botão direito abre um menu com o que dá para fazer ali — tanto na árvore
quanto na barra de abas:

| Ação | Onde | Observação |
| --- | --- | --- |
| Novo arquivo / Nova pasta | pastas | Já entra com o nome em edição |
| Renomear | tudo (`F2`) | A extensão fica de fora da seleção; trocá-la troca o realce |
| Excluir | arquivos e subpastas | Vai para a **Lixeira do Windows**, não some de vez |
| Mostrar na pasta | tudo | Abre o Explorer com o item selecionado |
| Remover da árvore | raízes | Tira a pasta da lista sem tocar no disco |

**Mover é arrastar.** Pegue um arquivo ou pasta na árvore e solte sobre a pasta
de destino; soltar sobre um arquivo equivale a soltar na pasta dele. A pasta que
receberia o item fica destacada enquanto você arrasta, e `Esc` cancela.

O arraste usa eventos de ponteiro, não o drag-and-drop do HTML: o Tauri
intercepta o arraste nativo da janela para receber arquivos vindos do Explorer,
e isso desliga o HTML5 dentro da página. Com ponteiro, as duas coisas convivem.

O que estiver aberto acompanha a mudança: renomear ou mover um arquivo atualiza
a aba e o caminho na barra de status, inclusive para tudo que estava aberto
dentro de uma pasta movida. Excluir fecha o que sumiu, sem perguntar onde
salvar — não há mais onde.

**A raiz de um projeto não oferece "Excluir".** Um clique errado ali apagaria a
pasta inteira; para tirá-la da tela existe "Remover da árvore".

## Executar o arquivo em foco

`F5` salva o arquivo e o executa na aba **SAÍDA**:

| Linguagem | Comando |
| --- | --- |
| Python | `python arquivo.py` |
| JavaScript | `node arquivo.js` |
| TypeScript | `node arquivo.ts` (o Node 24 executa `.ts` direto) |
| PHP | `php arquivo.php` |

Mensagens de erro no formato `File "x.py", line 12`, `x.js:12:5` ou
`in x.php on line 12` viram links que levam o cursor à linha.

## Temas

O botão de sol/lua na barra de título alterna claro e escuro. O logotipo, à
esquerda da barra, abre direto a janela de configurações. Ali cada cor pode ser
ajustada: o quadrado fica ao lado de uma amostra pintada com ela, e a mudança
aparece no editor enquanto o seletor ainda está aberto. As duas paletas são editadas separadamente, e o
botão de lixeira restaura os padrões da que estiver ativa.

As paletas foram escritas do zero no estilo do Monokai Pro. Nenhum arquivo do
tema comercial é usado ou redistribuído.

## Ícones

Todos os ícones — do programa, da interface e dos tipos de arquivo — foram
desenhados para este projeto em SVG inline. Os do *Vira Theme* não são usados
por serem arte com licença própria.

A marca (`src/logo.svg`) tem uma origem só: a interface a importa como texto
(`logo.svg?raw`) e o instalador a usa para gerar o ícone do executável, então o
logotipo da barra de título e o ícone da área de trabalho não podem divergir.
Depois de editar o desenho:

```bash
npx tauri icon src/logo.svg -o src-tauri/icons
```

### O Windows continua mostrando o ícone antigo

O Windows guarda ícones em cache por tamanho, e trocar o executável nem sempre
invalida esse cache — é comum o ícone novo aparecer grande e o antigo continuar
nos tamanhos pequenos. O arquivo `.ico` em si está correto. Para forçar:

```bash
ie4uinit.exe -show
```

Se persistir, encerre o Explorer, apague `%LOCALAPPDATA%\Microsoft\Windows\Explorer\iconcache*.db`
e entre novamente.

## Estrutura

```
src/                interface (TypeScript, sem framework)
  main.ts           comandos, atalhos, arrastar-soltar, sessão
  model.ts          lista de arquivos abertos
  editor.ts         configuração do CodeMirror e detecção de indentação
  theme.ts          tema do editor, todo em variáveis CSS
  appearance.ts     tema ativo e cores personalizadas
  settings.ts       editor de cores
  languages.ts      extensão -> gramática, com carga sob demanda
  tabs.ts           barra de abas dos arquivos abertos
  tree.ts           árvore de pastas com várias raízes e largura da lateral
  prefs.ts          preferências de comportamento (auto-save)
  quickopen.ts      busca de arquivos
  panel.ts          painel inferior
  terminal.ts       xterm.js, carregado sob demanda
  output.ts         execução do arquivo e links de erro
  liveserver.ts     botão e estado do Live Server
  titlebar.ts       barra de título própria e controles da janela
  icons.ts          ícones da interface
  fileicons.ts      ícones por tipo de arquivo
  dialog.ts         avisos de alterações pendentes e de exclusão
  contextmenu.ts    menu do botão direito
  logo.svg          a marca, origem única do ícone do programa
src-tauri/src/
  main.rs           arquivos, pastas, índice, terminal, execução, sessão
                    (renomear, mover, criar e excluir para a Lixeira)
  live.rs           servidor HTTP com recarregamento automático
```

### Adicionar uma linguagem

1. `npm install @codemirror/lang-<nome>`
2. Em `src/languages.ts`, acrescente a entrada em `SPECS` (com `load` fazendo o
   `import()` dinâmico) e mapeie as extensões em `BY_EXT`.
3. Em `src/fileicons.ts`, escolha a cor e o glifo da pastilha.

O carregamento sob demanda, a barra de status e o ícone leem dessas tabelas.

## Associações de arquivo

O instalador registra o QuickCode como aplicativo das extensões de código
(`.py`, `.js`, `.ts`, `.html`, `.css`, `.json`, `.md`, `.php`, `.cs`, `.sh`,
`.yml`, `.xml`, `.txt` e afins). O `.svg` fica de fora de propósito: quem clica
num SVG quase sempre quer vê-lo, não editá-lo.

Para desfazer, use *Configurações do Windows → Aplicativos → Aplicativos padrão*.

### Quando o Windows ignora o ícone do tipo

O ícone de documento só aparece onde o QuickCode é de fato o dono da extensão.
Se outro programa já era o padrão, o Windows guarda essa escolha em `UserChoice`,
que tem prioridade sobre qualquer coisa escrita por um instalador — de propósito,
para que aplicativos não sequestrem associações. Nesta máquina isso vale para:

| Extensão | Dono atual |
| --- | --- |
| `.html` | Chrome |
| `.txt` | Bloco de Notas |
| `.ts` | Media Player — o Windows lê `.ts` como vídeo (MPEG-2 Transport Stream) |

Para passá-las ao QuickCode: *botão direito → Abrir com → Escolher outro
aplicativo → QuickCode → Sempre usar este aplicativo*.

`.js` é um caso à parte: o Windows mantém o handler legado `JSFile`, do Windows
Script Host, em `OpenWithProgids`, e não aplica o ícone mesmo sem `UserChoice`.
As extensões irmãs (`.mjs`, `.cjs`, `.jsx`) usam a mesma ProgID e funcionam.

## Limitações conhecidas

- A janela usa barra de título própria, então o **Snap Layouts** do Windows 11
  (o menu que aparece ao pousar o mouse sobre o botão de maximizar) não fica
  disponível. Arrastar a janela para as bordas continua funcionando.
- O Live Server observa a pasta relendo as datas de modificação a cada 400 ms,
  com teto de 5 mil arquivos — suficiente para projetos web, não para
  monorepositórios.

## Licença

[MIT](LICENSE) — © 2026 Áquila D. Amaral.

As paletas de cores foram escritas do zero no estilo do Monokai Pro e os ícones
desenhados para este projeto; nenhum arquivo de tema ou pacote de ícones
comercial é usado ou redistribuído.
