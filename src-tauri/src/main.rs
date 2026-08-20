// Sem console atrás da janela em builds de release.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod live;

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{Emitter, Manager, State};

/// Acima disso o arquivo deixa de ser "edição rápida" e o editor engasgaria.
const MAX_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileData {
    path: String,
    name: String,
    dir: String,
    contents: String,
    /// O arquivo usava CRLF; ao salvar, devolvemos no mesmo formato.
    crlf: bool,
    /// Havia bytes inválidos em UTF-8, substituídos na leitura.
    lossy: bool,
}

/// Caminhos recebidos na linha de comando ao abrir o app.
struct StartupPaths(Mutex<Vec<String>>);

/// Remove o prefixo de caminho estendido do Windows (`\\?\`), que só polui a interface.
fn tidy(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    text.strip_prefix(r"\\?\").unwrap_or(&text).to_string()
}

/// Torna o caminho absoluto sem passar por `canonicalize`, que devolve o prefixo estendido.
fn absolutize(raw: &str, base: Option<&Path>) -> PathBuf {
    let path = Path::new(raw);
    if path.is_absolute() {
        return path.to_path_buf();
    }
    match base {
        Some(dir) => dir.join(path),
        None => std::env::current_dir()
            .map(|cwd| cwd.join(path))
            .unwrap_or_else(|_| path.to_path_buf()),
    }
}

/// Filtra os argumentos que são de fato arquivos existentes, ignorando flags.
fn collect_paths<I: IntoIterator<Item = String>>(args: I, base: Option<&Path>) -> Vec<String> {
    args.into_iter()
        .filter(|arg| !arg.starts_with('-'))
        .map(|arg| absolutize(&arg, base))
        .filter(|path| path.is_file())
        .map(|path| tidy(&path))
        .collect()
}

#[tauri::command]
fn read_text_file(path: String) -> Result<FileData, String> {
    let path = absolutize(&path, None);

    let meta = fs::metadata(&path).map_err(|e| format!("Não foi possível ler o arquivo: {e}"))?;
    if !meta.is_file() {
        return Err("O caminho não aponta para um arquivo.".into());
    }
    if meta.len() > MAX_BYTES {
        return Err(format!(
            "Arquivo grande demais ({:.1} MB). O limite é {} MB.",
            meta.len() as f64 / 1_048_576.0,
            MAX_BYTES / 1_048_576
        ));
    }

    let mut bytes = fs::read(&path).map_err(|e| format!("Não foi possível ler o arquivo: {e}"))?;

    // Descarta a marca de ordem de bytes (BOM) para não virar um caractere invisível.
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        bytes.drain(..3);
    }

    let (raw, lossy) = match String::from_utf8(bytes) {
        Ok(text) => (text, false),
        Err(err) => (String::from_utf8_lossy(err.as_bytes()).into_owned(), true),
    };

    let crlf = raw.contains("\r\n");
    // O editor trabalha só com \n; a convenção original volta na gravação.
    let contents = if raw.contains('\r') {
        raw.replace("\r\n", "\n").replace('\r', "\n")
    } else {
        raw
    };

    Ok(FileData {
        name: path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default(),
        dir: path.parent().map(tidy).unwrap_or_default(),
        path: tidy(&path),
        contents,
        crlf,
        lossy,
    })
}

#[tauri::command]
fn write_text_file(path: String, contents: String, crlf: bool) -> Result<(), String> {
    let path = absolutize(&path, None);

    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Não foi possível criar a pasta de destino: {e}"))?;
        }
    }

    let data = if crlf {
        contents.replace('\n', "\r\n")
    } else {
        contents
    };

    fs::write(&path, data).map_err(|e| format!("Não foi possível salvar: {e}"))
}

#[derive(Serialize)]
struct DirEntryInfo {
    name: String,
    path: String,
    dir: bool,
}

/// Conteúdo de uma pasta, com as subpastas antes dos arquivos.
/// A árvore só chama isto quando o usuário expande a pasta — abrir a raiz de um
/// projeto grande não custa nada.
#[tauri::command]
fn read_dir(path: String) -> Result<Vec<DirEntryInfo>, String> {
    let dir = absolutize(&path, None);
    let entries =
        fs::read_dir(&dir).map_err(|e| format!("Não foi possível ler a pasta: {e}"))?;

    let mut out: Vec<DirEntryInfo> = entries
        .flatten()
        .filter_map(|entry| {
            let kind = entry.file_type().ok()?;
            Some(DirEntryInfo {
                name: entry.file_name().to_string_lossy().into_owned(),
                path: tidy(&entry.path()),
                dir: kind.is_dir(),
            })
        })
        .collect();

    out.sort_by(|a, b| {
        b.dir
            .cmp(&a.dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

/// Pastas que nunca interessam à busca e que sozinhas dominariam o índice.
const IGNORED_DIRS: &[&str] = &[
    ".git", ".svn", ".hg", "node_modules", "bower_components", "vendor", "target", "dist",
    "build", "out", ".next", ".nuxt", ".svelte-kit", "__pycache__", ".pytest_cache", ".mypy_cache",
    ".venv", "venv", "env", ".tox", ".gradle", ".idea", "bin", "obj", ".cache", "coverage",
    ".parcel-cache", ".turbo",
];

/// Teto do índice: acima disso a busca deixa de ser instantânea, e um projeto
/// tão grande não é o caso de uso deste editor.
const MAX_INDEXED: usize = 20_000;

/// Lista os arquivos de uma pasta, recursivamente, em caminhos relativos a ela.
#[tauri::command]
fn index_files(root: String) -> Result<Vec<String>, String> {
    let base = absolutize(&root, None);
    let mut out = Vec::new();
    let mut stack = vec![base.clone()];

    while let Some(dir) = stack.pop() {
        if out.len() >= MAX_INDEXED {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue; // pasta sem permissão: segue o resto da varredura
        };

        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            // Não seguimos atalhos: eles podem apontar para dentro da própria
            // árvore e fazer a varredura girar em círculo.
            if kind.is_symlink() {
                continue;
            }

            if kind.is_dir() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if !IGNORED_DIRS.contains(&name.as_str()) {
                    stack.push(entry.path());
                }
            } else if out.len() < MAX_INDEXED {
                if let Ok(rel) = entry.path().strip_prefix(&base) {
                    out.push(rel.to_string_lossy().into_owned());
                }
            }
        }
    }
    Ok(out)
}

/* ------------------------------------------------------------------ */
/* Criar, renomear, mover e excluir                                    */
/* ------------------------------------------------------------------ */

/// Caracteres que o Windows recusa em nome de arquivo, mais os separadores:
/// o nome digitado na árvore nunca pode virar um caminho.
fn validar_nome(nome: &str) -> Result<(), String> {
    let limpo = nome.trim();
    if limpo.is_empty() {
        return Err("O nome não pode ficar vazio.".into());
    }
    if limpo.contains(['\\', '/', ':', '*', '?', '"', '<', '>', '|']) {
        return Err("O nome contém caracteres que o Windows não aceita.".into());
    }
    if limpo == "." || limpo == ".." {
        return Err("Nome reservado.".into());
    }
    Ok(())
}

/// `destino` está dentro de `origem`? Impede mover uma pasta para dentro de si.
fn dentro_de(origem: &Path, destino: &Path) -> bool {
    let a = origem.to_string_lossy().to_lowercase().replace('/', "\\");
    let b = destino.to_string_lossy().to_lowercase().replace('/', "\\");
    b == a || b.starts_with(&format!("{a}\\"))
}

#[tauri::command]
fn rename_path(path: String, name: String) -> Result<String, String> {
    validar_nome(&name)?;
    let origem = absolutize(&path, None);
    if !origem.exists() {
        return Err("O item não existe mais.".into());
    }
    let pai = origem
        .parent()
        .ok_or_else(|| "Não é possível renomear a raiz de um disco.".to_string())?;
    let destino = pai.join(name.trim());

    // Trocar só a caixa do nome (a.txt -> A.txt) aponta para o mesmo arquivo no
    // Windows, e aí "já existe" seria uma recusa errada.
    let mesma_entrada = origem
        .to_string_lossy()
        .eq_ignore_ascii_case(&destino.to_string_lossy());
    if destino.exists() && !mesma_entrada {
        return Err("Já existe um item com esse nome nesta pasta.".into());
    }

    fs::rename(&origem, &destino).map_err(|e| format!("Não foi possível renomear: {e}"))?;
    Ok(tidy(&destino))
}

#[tauri::command]
fn move_path(path: String, dest_dir: String) -> Result<String, String> {
    let origem = absolutize(&path, None);
    let pasta = absolutize(&dest_dir, None);

    if !origem.exists() {
        return Err("O item não existe mais.".into());
    }
    if !pasta.is_dir() {
        return Err("O destino não é uma pasta.".into());
    }
    if dentro_de(&origem, &pasta) {
        return Err("Uma pasta não pode ser movida para dentro dela mesma.".into());
    }

    let nome = origem
        .file_name()
        .ok_or_else(|| "Caminho inválido.".to_string())?;
    let destino = pasta.join(nome);

    if destino == origem {
        return Ok(tidy(&origem)); // soltou na pasta onde já estava
    }
    if destino.exists() {
        return Err("Já existe um item com esse nome na pasta de destino.".into());
    }

    match fs::rename(&origem, &destino) {
        Ok(()) => Ok(tidy(&destino)),
        Err(err) => {
            // Entre discos diferentes o sistema não renomeia; aí é copiar e apagar.
            if err.raw_os_error() == Some(17) || err.kind() == std::io::ErrorKind::CrossesDevices {
                copiar_recursivo(&origem, &destino)
                    .map_err(|e| format!("Não foi possível mover entre discos: {e}"))?;
                remover_recursivo(&origem)
                    .map_err(|e| format!("Copiado, mas o original não pôde ser removido: {e}"))?;
                Ok(tidy(&destino))
            } else {
                Err(format!("Não foi possível mover: {err}"))
            }
        }
    }
}

fn copiar_recursivo(origem: &Path, destino: &Path) -> std::io::Result<()> {
    if origem.is_dir() {
        fs::create_dir_all(destino)?;
        for entrada in fs::read_dir(origem)? {
            let entrada = entrada?;
            copiar_recursivo(&entrada.path(), &destino.join(entrada.file_name()))?;
        }
        Ok(())
    } else {
        fs::copy(origem, destino).map(|_| ())
    }
}

fn remover_recursivo(alvo: &Path) -> std::io::Result<()> {
    if alvo.is_dir() {
        fs::remove_dir_all(alvo)
    } else {
        fs::remove_file(alvo)
    }
}

#[tauri::command]
fn create_entry(dir: String, name: String, directory: bool) -> Result<String, String> {
    validar_nome(&name)?;
    let pasta = absolutize(&dir, None);
    if !pasta.is_dir() {
        return Err("A pasta de destino não existe.".into());
    }
    let alvo = pasta.join(name.trim());
    if alvo.exists() {
        return Err("Já existe um item com esse nome nesta pasta.".into());
    }

    if directory {
        fs::create_dir(&alvo).map_err(|e| format!("Não foi possível criar a pasta: {e}"))?;
    } else {
        fs::write(&alvo, b"").map_err(|e| format!("Não foi possível criar o arquivo: {e}"))?;
    }
    Ok(tidy(&alvo))
}

/// Manda o item para a Lixeira. Excluir de vez, sem volta, é agressivo demais
/// para um clique numa árvore de arquivos.
#[cfg(windows)]
fn para_a_lixeira(alvo: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT, FO_DELETE,
        SHFILEOPSTRUCTW,
    };

    // A API espera uma lista de caminhos terminada por dois zeros.
    let mut caminho: Vec<u16> = alvo.as_os_str().encode_wide().collect();
    caminho.push(0);
    caminho.push(0);

    let mut operacao: SHFILEOPSTRUCTW = unsafe { std::mem::zeroed() };
    operacao.wFunc = FO_DELETE as u32;
    operacao.pFrom = caminho.as_ptr();
    operacao.fFlags = (FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT) as u16;

    let codigo = unsafe { SHFileOperationW(&mut operacao) };
    if codigo != 0 {
        return Err(format!("O sistema recusou a exclusão (código {codigo})."));
    }
    if operacao.fAnyOperationsAborted != 0 {
        return Err("Exclusão cancelada.".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn para_a_lixeira(alvo: &Path) -> Result<(), String> {
    remover_recursivo(alvo).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_path(path: String) -> Result<(), String> {
    let alvo = absolutize(&path, None);
    if !alvo.exists() {
        return Ok(()); // já não está lá; nada a fazer
    }
    para_a_lixeira(&alvo)
}

/// Abre o Explorer com o item selecionado.
#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    let alvo = absolutize(&path, None);
    if !alvo.exists() {
        return Err("O item não existe mais.".into());
    }
    std::process::Command::new("explorer.exe")
        .arg(format!("/select,{}", tidy(&alvo)))
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Não foi possível abrir o Explorer: {e}"))
}

/* ------------------------------------------------------------------ */
/* Localizar executáveis                                               */
/* ------------------------------------------------------------------ */

/// Procura um programa no PATH, testando as extensões executáveis do Windows.
/// `Command::new("npx")` sozinho não encontra `npx.cmd`, que é como o Node
/// instala seus utilitários.
fn resolve_program(name: &str) -> Option<PathBuf> {
    let direct = Path::new(name);
    if direct.is_absolute() && direct.is_file() {
        return Some(direct.to_path_buf());
    }

    let path = std::env::var_os("PATH")?;
    let exts = std::env::var("PATHEXT").unwrap_or_else(|_| ".EXE;.CMD;.BAT;.COM".into());

    for dir in std::env::split_paths(&path) {
        let base = dir.join(name);
        if base.is_file() {
            return Some(base);
        }
        for ext in exts.split(';').filter(|e| !e.is_empty()) {
            let candidate = dir.join(format!("{name}{}", ext.to_lowercase()));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

/* ------------------------------------------------------------------ */
/* Terminal (ConPTY)                                                   */
/* ------------------------------------------------------------------ */

struct TerminalSession {
    master: Box<dyn portable_pty::MasterPty + Send>,
    writer: Box<dyn std::io::Write + Send>,
    child: Box<dyn portable_pty::Child + Send + Sync>,
}

#[derive(Default)]
struct TerminalState(Mutex<Option<TerminalSession>>);

/// PowerShell 7 se existir, depois o Windows PowerShell, e por último o cmd.
fn default_shell() -> String {
    for candidate in ["pwsh", "powershell"] {
        if let Some(path) = resolve_program(candidate) {
            return path.to_string_lossy().into_owned();
        }
    }
    std::env::var("ComSpec").unwrap_or_else(|_| "cmd.exe".into())
}

#[tauri::command]
fn terminal_start(
    app: tauri::AppHandle,
    state: State<'_, TerminalState>,
    cols: u16,
    rows: u16,
    cwd: Option<String>,
) -> Result<(), String> {
    let mut slot = state.0.lock().map_err(|_| "Terminal indisponível.")?;
    if slot.is_some() {
        return Ok(()); // já há um shell rodando
    }

    let pair = portable_pty::native_pty_system()
        .openpty(portable_pty::PtySize {
            rows: rows.max(1),
            cols: cols.max(1),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("Não foi possível criar o terminal: {e}"))?;

    let mut command = portable_pty::CommandBuilder::new(default_shell());
    let start_dir = cwd
        .filter(|d| Path::new(d).is_dir())
        .or_else(|| std::env::var("USERPROFILE").ok());
    if let Some(dir) = start_dir {
        command.cwd(dir);
    }

    let child = pair
        .slave
        .spawn_command(command)
        .map_err(|e| format!("Não foi possível iniciar o shell: {e}"))?;
    // O lado escravo precisa ser fechado aqui, senão a leitura nunca vê o fim.
    drop(pair.slave);

    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|e| format!("Não foi possível ler do terminal: {e}"))?;
    let writer = pair
        .master
        .take_writer()
        .map_err(|e| format!("Não foi possível escrever no terminal: {e}"))?;

    std::thread::spawn(move || {
        let mut buf = [0u8; 8192];
        // Uma leitura pode cortar um caractere multibyte ao meio; o resto fica
        // aqui esperando o próximo pedaço, senão acentos viram "�".
        let mut pending: Vec<u8> = Vec::new();

        loop {
            let read = match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => n,
            };
            pending.extend_from_slice(&buf[..read]);

            let valid = match std::str::from_utf8(&pending) {
                Ok(_) => pending.len(),
                Err(err) => err.valid_up_to(),
            };
            // Saída binária nunca ficará válida: não vale segurar para sempre.
            let cut = if valid == 0 && pending.len() > 64 {
                pending.len()
            } else {
                valid
            };
            if cut == 0 {
                continue;
            }

            let text = String::from_utf8_lossy(&pending[..cut]).into_owned();
            pending.drain(..cut);
            if app.emit("term:data", text).is_err() {
                break;
            }
        }
        let _ = app.emit("term:exit", ());
    });

    *slot = Some(TerminalSession {
        master: pair.master,
        writer,
        child,
    });
    Ok(())
}

#[tauri::command]
fn terminal_write(state: State<'_, TerminalState>, data: String) -> Result<(), String> {
    let mut slot = state.0.lock().map_err(|_| "Terminal indisponível.")?;
    let Some(session) = slot.as_mut() else {
        return Ok(());
    };
    session
        .writer
        .write_all(data.as_bytes())
        .and_then(|()| session.writer.flush())
        .map_err(|e| format!("Falha ao escrever no terminal: {e}"))
}

#[tauri::command]
fn terminal_resize(state: State<'_, TerminalState>, cols: u16, rows: u16) -> Result<(), String> {
    let slot = state.0.lock().map_err(|_| "Terminal indisponível.")?;
    let Some(session) = slot.as_ref() else {
        return Ok(());
    };
    session
        .master
        .resize(portable_pty::PtySize {
            rows: rows.max(1),
            cols: cols.max(1),
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| format!("Falha ao redimensionar o terminal: {e}"))
}

#[tauri::command]
fn terminal_stop(state: State<'_, TerminalState>) -> Result<(), String> {
    let mut slot = state.0.lock().map_err(|_| "Terminal indisponível.")?;
    if let Some(mut session) = slot.take() {
        let _ = session.child.kill();
        let _ = session.child.wait();
    }
    Ok(())
}

/* ------------------------------------------------------------------ */
/* Execução do arquivo em foco                                         */
/* ------------------------------------------------------------------ */

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RunEvent {
    id: u32,
    /// "out", "err" ou "exit".
    kind: String,
    line: Option<String>,
    code: Option<i32>,
}

/// O processo em execução fica atrás de um `Arc` para que a thread que espera
/// o término e o comando de interromper possam alcançá-lo alternadamente.
#[derive(Default)]
struct RunState(std::sync::Arc<Mutex<Option<std::process::Child>>>);

/// Encaminha uma saída do processo linha a linha para a aba SAÍDA.
fn pump<R: std::io::Read + Send + 'static>(
    app: tauri::AppHandle,
    id: u32,
    kind: &'static str,
    source: R,
) {
    std::thread::spawn(move || {
        let reader = std::io::BufReader::new(source);
        for line in std::io::BufRead::split(reader, b'\n') {
            let Ok(bytes) = line else { break };
            let text = String::from_utf8_lossy(&bytes).trim_end_matches('\r').to_string();
            let event = RunEvent {
                id,
                kind: kind.to_string(),
                line: Some(text),
                code: None,
            };
            if app.emit("run:event", event).is_err() {
                break;
            }
        }
    });
}

#[tauri::command]
fn run_file(
    app: tauri::AppHandle,
    state: State<'_, RunState>,
    id: u32,
    cmd: String,
    args: Vec<String>,
    cwd: String,
) -> Result<(), String> {
    let program = resolve_program(&cmd)
        .ok_or_else(|| format!("\"{cmd}\" não foi encontrado no PATH."))?;

    let mut command = std::process::Command::new(program);
    command
        .args(&args)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    if Path::new(&cwd).is_dir() {
        command.current_dir(&cwd);
    }

    #[cfg(windows)]
    {
        // Sem esta flag, um interpretador de console abriria uma janela preta.
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }

    let mut child = command
        .spawn()
        .map_err(|e| format!("Não foi possível executar \"{cmd}\": {e}"))?;

    if let Some(out) = child.stdout.take() {
        pump(app.clone(), id, "out", out);
    }
    if let Some(err) = child.stderr.take() {
        pump(app.clone(), id, "err", err);
    }

    {
        let mut slot = state.0.lock().map_err(|_| "Execução indisponível.")?;
        // Uma execução anterior que tenha escapado não fica órfã.
        if let Some(previous) = slot.as_mut() {
            let _ = previous.kill();
        }
        *slot = Some(child);
    }

    // A espera pelo término é feita em pulsos curtos, soltando o cadeado entre
    // eles: assim "interromper" consegue alcançar o processo enquanto ele roda.
    let handle = state.0.clone();
    let waiter = app.clone();
    std::thread::spawn(move || {
        let code = loop {
            std::thread::sleep(std::time::Duration::from_millis(60));

            let Ok(mut slot) = handle.lock() else { break None };
            let Some(child) = slot.as_mut() else { break None };

            match child.try_wait() {
                Ok(Some(status)) => {
                    *slot = None;
                    break status.code();
                }
                Ok(None) => continue, // ainda rodando; o cadeado sai de escopo aqui
                Err(_) => {
                    *slot = None;
                    break None;
                }
            }
        };

        let _ = waiter.emit(
            "run:event",
            RunEvent {
                id,
                kind: "exit".into(),
                line: None,
                code,
            },
        );
    });

    Ok(())
}

#[tauri::command]
fn stop_run(state: State<'_, RunState>) -> Result<(), String> {
    let mut slot = state.0.lock().map_err(|_| "Execução indisponível.")?;
    if let Some(child) = slot.as_mut() {
        let _ = child.kill();
    }
    Ok(())
}

/* ------------------------------------------------------------------ */
/* Live Server                                                         */
/* ------------------------------------------------------------------ */

#[derive(Default)]
struct LiveState(Mutex<Option<live::LiveServer>>);

#[derive(Serialize)]
struct LiveInfo {
    port: u16,
    root: String,
}

#[tauri::command]
fn live_start(state: State<'_, LiveState>, root: String) -> Result<LiveInfo, String> {
    let dir = absolutize(&root, None);
    if !dir.is_dir() {
        return Err("A pasta a servir não existe.".into());
    }

    let mut slot = state.0.lock().map_err(|_| "Live Server indisponível.")?;
    // Trocar de pasta encerra o servidor anterior: só um por vez.
    if let Some(previous) = slot.take() {
        previous.stop();
    }

    let server = live::start(dir)?;
    let info = LiveInfo {
        port: server.port,
        root: tidy(&server.root),
    };
    *slot = Some(server);
    Ok(info)
}

#[tauri::command]
fn live_stop(state: State<'_, LiveState>) -> Result<(), String> {
    let mut slot = state.0.lock().map_err(|_| "Live Server indisponível.")?;
    if let Some(server) = slot.take() {
        server.stop();
    }
    Ok(())
}

/// Abre uma URL no navegador padrão. Só http(s), para que a interface não vire
/// um caminho de execução de programas arbitrários.
#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    if !url.starts_with("http://127.0.0.1:") && !url.starts_with("http://localhost:") {
        return Err("Endereço não permitido.".into());
    }
    std::process::Command::new("rundll32.exe")
        .args(["url.dll,FileProtocolHandler", &url])
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Não foi possível abrir o navegador: {e}"))
}

fn session_file(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Pasta de configuração indisponível: {e}"))?;
    Ok(dir.join("session.json"))
}

#[tauri::command]
fn load_session(app: tauri::AppHandle) -> Vec<String> {
    let Ok(file) = session_file(&app) else {
        return Vec::new();
    };
    let Ok(text) = fs::read_to_string(file) else {
        return Vec::new();
    };
    let saved: Vec<String> = serde_json::from_str(&text).unwrap_or_default();
    // Arquivos apagados ou movidos desde a última sessão são descartados.
    saved
        .into_iter()
        .filter(|path| Path::new(path).is_file())
        .collect()
}

#[tauri::command]
fn save_session(app: tauri::AppHandle, paths: Vec<String>) -> Result<(), String> {
    let file = session_file(&app)?;
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string(&paths).map_err(|e| e.to_string())?;
    fs::write(file, json).map_err(|e| e.to_string())
}

#[tauri::command]
fn startup_args(state: State<'_, StartupPaths>) -> Vec<String> {
    // Só valem na primeira leitura: uma recarga da janela não deve reabrir tudo.
    state
        .0
        .lock()
        .map(|mut paths| std::mem::take(&mut *paths))
        .unwrap_or_default()
}

fn main() {
    let initial = collect_paths(std::env::args().skip(1), None);

    tauri::Builder::default()
        // Precisa vir antes dos demais: decide se este processo continua vivo.
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let base = PathBuf::from(&cwd);
            let paths = collect_paths(argv.into_iter().skip(1), Some(&base));

            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            if !paths.is_empty() {
                let _ = app.emit("open-files", paths);
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .manage(StartupPaths(Mutex::new(initial)))
        .manage(TerminalState::default())
        .manage(RunState::default())
        .manage(LiveState::default())
        .invoke_handler(tauri::generate_handler![
            read_text_file,
            write_text_file,
            read_dir,
            index_files,
            rename_path,
            move_path,
            create_entry,
            delete_path,
            reveal_path,
            terminal_start,
            terminal_write,
            terminal_resize,
            terminal_stop,
            run_file,
            stop_run,
            live_start,
            live_stop,
            open_external,
            load_session,
            save_session,
            startup_args
        ])
        .run(tauri::generate_context!())
        .expect("falha ao iniciar o QuickCode");
}

/* ------------------------------------------------------------------ */
/* Testes                                                              */
/* ------------------------------------------------------------------ */

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    /// O terminal é a peça mais difícil de verificar pela interface, então o
    /// caminho todo — abrir o pseudo-console, escrever um comando e ler o que
    /// o shell devolve — é exercitado aqui, sem depender da janela.
    #[test]
    fn pty_executa_comando_e_devolve_saida() {
        let pair = portable_pty::native_pty_system()
            .openpty(portable_pty::PtySize {
                rows: 24,
                cols: 80,
                pixel_width: 0,
                pixel_height: 0,
            })
            .expect("abrir o pseudo-console");

        let command = portable_pty::CommandBuilder::new(default_shell());
        let mut child = pair.slave.spawn_command(command).expect("iniciar o shell");
        drop(pair.slave);

        let mut reader = pair.master.try_clone_reader().expect("leitor");
        let writer = std::sync::Arc::new(Mutex::new(
            pair.master.take_writer().expect("escritor"),
        ));

        // Marcador improvável de aparecer por acaso no banner do shell.
        writer
            .lock()
            .unwrap()
            .write_all(b"echo QC-MARCA-8813\r\n")
            .expect("escrever no terminal");
        writer.lock().unwrap().flush().expect("esvaziar");

        let (tx, rx) = std::sync::mpsc::channel();
        let visto = std::sync::Arc::new(Mutex::new(String::new()));
        let espelho = visto.clone();
        let responder = writer.clone();

        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            while let Ok(n) = reader.read(&mut buf) {
                if n == 0 {
                    break;
                }
                let pedaco = String::from_utf8_lossy(&buf[..n]).into_owned();

                // O PowerShell pergunta a posição do cursor (ESC[6n) e fica
                // parado até ser respondido. Num terminal de verdade quem
                // responde é o emulador — aqui, este teste faz o papel dele.
                if pedaco.contains("\x1b[6n") {
                    if let Ok(mut w) = responder.lock() {
                        let _ = w.write_all(b"\x1b[1;1R");
                        let _ = w.flush();
                    }
                }

                let mut acumulado = espelho.lock().unwrap();
                acumulado.push_str(&pedaco);
                // O eco do que foi digitado também contém o marcador, então
                // esperamos a segunda ocorrência: essa é a saída do comando.
                if acumulado.matches("QC-MARCA-8813").count() >= 2 {
                    let _ = tx.send(true);
                    return;
                }
            }
            let _ = tx.send(false);
        });

        let ok = rx
            .recv_timeout(std::time::Duration::from_secs(30))
            .unwrap_or(false);

        let _ = child.kill();
        let _ = child.wait();

        let recebido = visto.lock().unwrap().clone();
        assert!(
            ok,
            "o shell não devolveu a saída do comando.
shell: {}
bytes: {}
conteudo:
{}",
            default_shell(),
            recebido.len(),
            recebido.chars().take(1200).collect::<String>()
        );
    }

    #[test]
    fn o_indice_da_busca_ignora_as_pastas_de_dependencia() {
        let base = std::env::temp_dir().join("quickcode-teste-indice");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("src")).unwrap();
        fs::create_dir_all(base.join("node_modules").join("pacote")).unwrap();
        fs::create_dir_all(base.join(".git")).unwrap();

        fs::write(base.join("index.html"), "").unwrap();
        fs::write(base.join("src").join("app.ts"), "").unwrap();
        fs::write(base.join("node_modules").join("pacote").join("lixo.js"), "").unwrap();
        fs::write(base.join(".git").join("HEAD"), "").unwrap();

        let encontrados = index_files(base.to_string_lossy().into_owned()).expect("indexar");
        let _ = fs::remove_dir_all(&base);

        assert!(encontrados.iter().any(|f| f.ends_with("index.html")));
        assert!(encontrados.iter().any(|f| f.ends_with("app.ts")));
        assert!(
            !encontrados.iter().any(|f| f.contains("node_modules")),
            "node_modules entrou no índice: {encontrados:?}"
        );
        assert!(
            !encontrados.iter().any(|f| f.contains(".git")),
            ".git entrou no índice: {encontrados:?}"
        );
        assert_eq!(encontrados.len(), 2, "índice inesperado: {encontrados:?}");
    }

    #[test]
    fn read_dir_poe_as_pastas_antes_dos_arquivos() {
        let base = std::env::temp_dir().join("quickcode-teste-listagem");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(base.join("zeta")).unwrap();
        fs::create_dir_all(base.join("alfa")).unwrap();
        fs::write(base.join("beta.txt"), "").unwrap();
        fs::write(base.join("Aaa.txt"), "").unwrap();

        let itens = read_dir(base.to_string_lossy().into_owned()).expect("listar");
        let _ = fs::remove_dir_all(&base);

        let nomes: Vec<&str> = itens.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(nomes, vec!["alfa", "zeta", "Aaa.txt", "beta.txt"]);
    }

    fn pasta_de_teste(nome: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("quickcode-teste-{nome}"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn renomear_troca_o_nome_e_recusa_conflito() {
        let base = pasta_de_teste("renomear");
        let antigo = base.join("antigo.txt");
        fs::write(&antigo, "conteudo").unwrap();
        fs::write(base.join("ocupado.txt"), "").unwrap();

        let novo = rename_path(antigo.to_string_lossy().into_owned(), "novo.py".into())
            .expect("renomear");
        assert!(novo.ends_with("novo.py"));
        assert!(base.join("novo.py").is_file());
        assert!(!antigo.exists());
        // O conteúdo tem de ser o mesmo arquivo, não um novo vazio.
        assert_eq!(fs::read_to_string(base.join("novo.py")).unwrap(), "conteudo");

        let conflito = rename_path(
            base.join("novo.py").to_string_lossy().into_owned(),
            "ocupado.txt".into(),
        );
        assert!(conflito.is_err(), "renomear por cima de outro arquivo passou");

        for invalido in ["", "  ", "sub/arquivo.txt", "c:.txt", ".."] {
            assert!(
                rename_path(
                    base.join("novo.py").to_string_lossy().into_owned(),
                    invalido.into()
                )
                .is_err(),
                "nome invalido aceito: {invalido:?}"
            );
        }
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn mover_leva_para_a_pasta_e_protege_contra_si_mesma() {
        let base = pasta_de_teste("mover");
        let origem = base.join("origem");
        let destino = base.join("destino");
        fs::create_dir_all(origem.join("interna")).unwrap();
        fs::create_dir_all(&destino).unwrap();
        fs::write(origem.join("a.txt"), "oi").unwrap();

        // Arquivo para outra pasta.
        let novo = move_path(
            origem.join("a.txt").to_string_lossy().into_owned(),
            destino.to_string_lossy().into_owned(),
        )
        .expect("mover arquivo");
        assert!(destino.join("a.txt").is_file(), "chegou em {novo}");
        assert!(!origem.join("a.txt").exists());

        // Pasta para dentro de si mesma, ou de uma filha, tem de ser recusado.
        assert!(move_path(
            origem.to_string_lossy().into_owned(),
            origem.to_string_lossy().into_owned()
        )
        .is_err());
        assert!(move_path(
            origem.to_string_lossy().into_owned(),
            origem.join("interna").to_string_lossy().into_owned()
        )
        .is_err());
        assert!(origem.is_dir(), "a pasta sumiu numa operação que devia falhar");

        // Conflito de nome no destino.
        fs::write(origem.join("a.txt"), "outro").unwrap();
        assert!(move_path(
            origem.join("a.txt").to_string_lossy().into_owned(),
            destino.to_string_lossy().into_owned()
        )
        .is_err());

        // Pasta inteira, com o conteúdo junto.
        move_path(
            origem.to_string_lossy().into_owned(),
            destino.to_string_lossy().into_owned(),
        )
        .expect("mover pasta");
        assert!(destino.join("origem").join("interna").is_dir());
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn criar_recusa_nome_repetido() {
        let base = pasta_de_teste("criar");
        let dir = base.to_string_lossy().into_owned();

        create_entry(dir.clone(), "novo.ts".into(), false).expect("criar arquivo");
        assert!(base.join("novo.ts").is_file());

        create_entry(dir.clone(), "sub".into(), true).expect("criar pasta");
        assert!(base.join("sub").is_dir());

        assert!(create_entry(dir.clone(), "novo.ts".into(), false).is_err());
        assert!(create_entry(dir, "a/b".into(), false).is_err());
        let _ = fs::remove_dir_all(&base);
    }

    /// A exclusão passa por uma chamada `unsafe` ao shell do Windows, que é o
    /// trecho mais arriscado desta parte — vale conferir de verdade.
    ///
    /// O arquivo de teste fica na Lixeira, com nome reconhecível, em vez de
    /// sumir: é justamente esse o comportamento que se quer garantir.
    #[test]
    fn excluir_manda_para_a_lixeira_em_vez_de_apagar() {
        let base = pasta_de_teste("lixeira");
        let alvo = base.join("quickcode-teste-lixeira.txt");
        fs::write(&alvo, "pode apagar").unwrap();
        assert!(alvo.is_file());

        delete_path(alvo.to_string_lossy().into_owned()).expect("excluir");
        assert!(!alvo.exists(), "o arquivo continua no lugar");

        // Excluir algo que já não existe não pode virar erro: a árvore pode
        // estar mostrando um item removido por fora.
        delete_path(alvo.to_string_lossy().into_owned()).expect("excluir de novo");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn resolve_program_encontra_executaveis_do_sistema() {
        assert!(resolve_program("cmd").is_some(), "cmd.exe deveria estar no PATH");
        assert!(resolve_program("nao-existe-mesmo-9931").is_none());
    }
}
