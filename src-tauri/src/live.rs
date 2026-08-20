/*!
Servidor de desenvolvimento com recarregamento automático ("Live Server").

Escrito sobre `std::net`, sem dependências novas — o projeto inteiro existe para
ser leve, e um servidor de arquivos estáticos não justifica arrastar uma pilha
HTTP completa.

O aviso de recarregar vai por *server-sent events* em vez de WebSocket: é o
mesmo efeito para o navegador, mas dispensa o handshake com SHA-1 e o
enquadramento de mensagens, o que reduz isto a algumas dezenas de linhas.

Só escuta em 127.0.0.1, e todo caminho pedido é resolvido e conferido contra a
pasta servida antes de qualquer leitura.
*/

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Porta preferida, a mesma que a extensão homônima do VS Code usa.
const PREFERRED_PORT: u16 = 5500;
/// Intervalo entre as verificações de alteração em disco.
const POLL: Duration = Duration::from_millis(400);
/// Teto de arquivos vigiados: acima disso a varredura deixaria de ser barata.
const MAX_WATCHED: usize = 5_000;

const IGNORED_DIRS: &[&str] = &[
    ".git", "node_modules", "target", "dist", "__pycache__", ".venv", "venv", ".cache", ".idea",
];

/// Injetado antes de `</body>` em toda página servida.
const RELOAD_SNIPPET: &str = concat!(
    "\n<script>(function(){",
    "var s=new EventSource(\"/__quickcode/reload\");",
    "s.onmessage=function(e){if(e.data===\"reload\")location.reload();};",
    "})();</script>\n"
);

pub struct LiveServer {
    pub port: u16,
    pub root: PathBuf,
    stop: Arc<AtomicBool>,
    clients: Arc<Mutex<Vec<TcpStream>>>,
}

impl LiveServer {
    pub fn stop(&self) {
        self.stop.store(true, Ordering::SeqCst);
        // Uma conexão de cortesia destrava o `accept` que está bloqueado.
        let _ = TcpStream::connect((Ipv4Addr::LOCALHOST, self.port));
        if let Ok(mut clients) = self.clients.lock() {
            clients.clear();
        }
    }
}

/// Sobe o servidor na primeira porta livre a partir da preferida.
pub fn start(root: PathBuf) -> Result<LiveServer, String> {
    let (listener, port) = bind()?;
    listener
        .set_nonblocking(false)
        .map_err(|e| format!("Falha ao configurar o servidor: {e}"))?;

    let stop = Arc::new(AtomicBool::new(false));
    let clients: Arc<Mutex<Vec<TcpStream>>> = Arc::new(Mutex::new(Vec::new()));

    // Thread que atende as conexões.
    {
        let root = root.clone();
        let stop = stop.clone();
        let clients = clients.clone();
        std::thread::spawn(move || {
            for incoming in listener.incoming() {
                if stop.load(Ordering::SeqCst) {
                    break;
                }
                let Ok(stream) = incoming else { continue };
                let root = root.clone();
                let clients = clients.clone();
                std::thread::spawn(move || {
                    let _ = handle(stream, &root, &clients);
                });
            }
        });
    }

    // Thread que observa o disco e avisa os navegadores conectados.
    {
        let root = root.clone();
        let stop = stop.clone();
        let clients = clients.clone();
        std::thread::spawn(move || {
            let mut previous = fingerprint(&root);
            while !stop.load(Ordering::SeqCst) {
                std::thread::sleep(POLL);
                let current = fingerprint(&root);
                if current != previous {
                    previous = current;
                    notify(&clients);
                }
            }
        });
    }

    Ok(LiveServer {
        port,
        root,
        stop,
        clients,
    })
}

fn bind() -> Result<(TcpListener, u16), String> {
    for port in PREFERRED_PORT..PREFERRED_PORT + 40 {
        if let Ok(listener) = TcpListener::bind((Ipv4Addr::LOCALHOST, port)) {
            return Ok((listener, port));
        }
    }
    Err("Nenhuma porta livre entre 5500 e 5540.".into())
}

/* ------------------------------------------------------------------ */
/* Observação de alterações                                            */
/* ------------------------------------------------------------------ */

/// Resumo do estado da pasta: muda quando algum arquivo é criado, alterado,
/// renomeado ou removido.
fn fingerprint(root: &Path) -> u64 {
    let mut entries: Vec<(String, u64, u64)> = Vec::new();
    let mut stack = vec![root.to_path_buf()];

    while let Some(dir) = stack.pop() {
        if entries.len() >= MAX_WATCHED {
            break;
        }
        let Ok(read) = std::fs::read_dir(&dir) else { continue };

        for entry in read.flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_symlink() {
                continue;
            }
            if kind.is_dir() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if !IGNORED_DIRS.contains(&name.as_str()) {
                    stack.push(entry.path());
                }
            } else if entries.len() < MAX_WATCHED {
                let Ok(meta) = entry.metadata() else { continue };
                let modified = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                entries.push((entry.path().to_string_lossy().into_owned(), modified, meta.len()));
            }
        }
    }

    entries.sort();
    let mut hasher = DefaultHasher::new();
    entries.hash(&mut hasher);
    hasher.finish()
}

fn notify(clients: &Arc<Mutex<Vec<TcpStream>>>) {
    let Ok(mut list) = clients.lock() else { return };
    // Quem já fechou o navegador some da lista na primeira escrita que falhar.
    list.retain_mut(|stream| {
        stream.write_all(b"data: reload\n\n").is_ok() && stream.flush().is_ok()
    });
}

/* ------------------------------------------------------------------ */
/* Atendimento das requisições                                         */
/* ------------------------------------------------------------------ */

fn handle(
    mut stream: TcpStream,
    root: &Path,
    clients: &Arc<Mutex<Vec<TcpStream>>>,
) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;

    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request = String::new();
    if reader.read_line(&mut request)? == 0 {
        return Ok(());
    }

    // Consome os cabeçalhos até a linha em branco.
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
    }

    let mut parts = request.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("/");
    if method != "GET" && method != "HEAD" {
        return respond(&mut stream, 405, "text/plain; charset=utf-8", b"Metodo nao suportado");
    }

    let path = target.split(['?', '#']).next().unwrap_or("/");

    if path == "/__quickcode/reload" {
        stream.write_all(
            b"HTTP/1.1 200 OK\r\n\
              Content-Type: text/event-stream\r\n\
              Cache-Control: no-cache\r\n\
              Connection: keep-alive\r\n\r\n\
              retry: 800\n\n",
        )?;
        stream.flush()?;
        // A conexão fica aberta; quem escreve nela é a thread de observação.
        if let Ok(mut list) = clients.lock() {
            list.push(stream);
        }
        return Ok(());
    }

    let Some(file) = resolve(root, path) else {
        return respond(&mut stream, 404, "text/plain; charset=utf-8", b"Nao encontrado");
    };

    let mime = mime_for(&file);
    let mut body = std::fs::read(&file)?;

    // Só as páginas recebem o script de recarregamento.
    if mime.starts_with("text/html") {
        let text = String::from_utf8_lossy(&body).into_owned();
        let injected = match text.rfind("</body>") {
            Some(at) => format!("{}{}{}", &text[..at], RELOAD_SNIPPET, &text[at..]),
            None => format!("{text}{RELOAD_SNIPPET}"),
        };
        body = injected.into_bytes();
    }

    respond(&mut stream, 200, mime, &body)
}

fn respond(stream: &mut TcpStream, status: u16, mime: &str, body: &[u8]) -> std::io::Result<()> {
    let reason = match status {
        200 => "OK",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "Error",
    };
    write!(
        stream,
        "HTTP/1.1 {status} {reason}\r\n\
         Content-Type: {mime}\r\n\
         Content-Length: {}\r\n\
         Cache-Control: no-store\r\n\
         Connection: close\r\n\r\n",
        body.len()
    )?;
    stream.write_all(body)?;
    stream.flush()
}

/// Converte o caminho da URL em arquivo dentro da pasta servida.
/// Devolve `None` para qualquer coisa que tente sair dela.
fn resolve(root: &Path, url_path: &str) -> Option<PathBuf> {
    let decoded = percent_decode(url_path);
    let mut file = root.to_path_buf();

    for segment in decoded.split('/') {
        if segment.is_empty() || segment == "." {
            continue;
        }
        // ".." e caminhos absolutos ficam de fora: nada acima da raiz é servido.
        if segment == ".." || Path::new(segment).components().count() != 1 {
            return None;
        }
        if !matches!(Path::new(segment).components().next(), Some(Component::Normal(_))) {
            return None;
        }
        file.push(segment);
    }

    if file.is_dir() {
        let index = file.join("index.html");
        if index.is_file() {
            return Some(index);
        }
        return None;
    }
    file.is_file().then_some(file)
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[i + 1..i + 3]).ok();
            if let Some(byte) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(byte);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn mime_for(path: &Path) -> &'static str {
    match path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .as_deref()
    {
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js" | "mjs") => "text/javascript; charset=utf-8",
        Some("json" | "map") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("avif") => "image/avif",
        Some("ico") => "image/x-icon",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("wasm") => "application/wasm",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mp3") => "audio/mpeg",
        Some("pdf") => "application/pdf",
        Some("xml") => "application/xml; charset=utf-8",
        Some("txt" | "md") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    /// Pasta temporária própria de cada teste, para não haver interferência.
    fn pasta_temporaria(nome: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("quickcode-teste-{nome}"));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("criar pasta temporária");
        dir
    }

    /// Requisição HTTP mínima, só o suficiente para conferir a resposta.
    fn pedir(port: u16, caminho: &str) -> String {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).expect("conectar");
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .expect("tempo limite");
        write!(stream, "GET {caminho} HTTP/1.1\r\nHost: localhost\r\n\r\n").expect("enviar");

        let mut resposta = Vec::new();
        let _ = stream.read_to_end(&mut resposta);
        String::from_utf8_lossy(&resposta).into_owned()
    }

    #[test]
    fn serve_a_pagina_e_injeta_o_script_de_recarregar() {
        let dir = pasta_temporaria("serve");
        std::fs::write(
            dir.join("index.html"),
            "<html><body><h1>Ola</h1></body></html>",
        )
        .unwrap();

        let servidor = start(dir).expect("subir o servidor");
        let resposta = pedir(servidor.port, "/");
        servidor.stop();

        assert!(resposta.starts_with("HTTP/1.1 200 OK"), "resposta: {resposta}");
        assert!(resposta.contains("<h1>Ola</h1>"), "o conteúdo original sumiu");
        assert!(
            resposta.contains("EventSource"),
            "o script de recarregar não foi injetado"
        );
        // O script tem de entrar antes do fechamento do corpo da página.
        let script = resposta.find("EventSource").unwrap();
        let fim = resposta.find("</body>").unwrap();
        assert!(script < fim, "o script ficou fora do corpo da página");
    }

    #[test]
    fn nao_serve_nada_acima_da_pasta() {
        let dir = pasta_temporaria("traversal");
        std::fs::write(dir.join("index.html"), "<html><body>ok</body></html>").unwrap();
        // Arquivo fora da pasta servida, que não deve ser alcançável.
        let segredo = dir.parent().unwrap().join("quickcode-segredo.txt");
        std::fs::write(&segredo, "conteudo secreto").unwrap();

        let servidor = start(dir).expect("subir o servidor");
        let tentativas = [
            "/../quickcode-segredo.txt",
            "/..%2Fquickcode-segredo.txt",
            "/subpasta/../../quickcode-segredo.txt",
        ];
        let respostas: Vec<String> = tentativas
            .iter()
            .map(|alvo| pedir(servidor.port, alvo))
            .collect();
        servidor.stop();
        let _ = std::fs::remove_file(&segredo);

        for (alvo, resposta) in tentativas.iter().zip(&respostas) {
            assert!(
                !resposta.contains("conteudo secreto"),
                "{alvo} escapou da pasta servida"
            );
        }
    }

    #[test]
    fn avisa_o_navegador_quando_um_arquivo_muda() {
        let dir = pasta_temporaria("reload");
        std::fs::write(dir.join("index.html"), "<html><body>v1</body></html>").unwrap();

        let servidor = start(dir.clone()).expect("subir o servidor");

        let mut fluxo =
            TcpStream::connect((Ipv4Addr::LOCALHOST, servidor.port)).expect("conectar ao fluxo");
        fluxo
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        write!(
            fluxo,
            "GET /__quickcode/reload HTTP/1.1\r\nHost: localhost\r\n\r\n"
        )
        .unwrap();

        // Lê o cabeçalho do fluxo antes de mexer no arquivo.
        let mut buf = [0u8; 256];
        let lidos = fluxo.read(&mut buf).expect("cabeçalho do fluxo");
        let cabecalho = String::from_utf8_lossy(&buf[..lidos]).into_owned();
        assert!(
            cabecalho.contains("text/event-stream"),
            "cabeçalho inesperado: {cabecalho}"
        );

        // A observação compara datas de modificação; uma pausa garante que a
        // gravação caia num instante diferente do estado inicial.
        std::thread::sleep(Duration::from_millis(900));
        std::fs::write(dir.join("index.html"), "<html><body>v2</body></html>").unwrap();

        let mut aviso = String::new();
        let limite = std::time::Instant::now() + Duration::from_secs(8);
        while std::time::Instant::now() < limite && !aviso.contains("reload") {
            match fluxo.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => aviso.push_str(&String::from_utf8_lossy(&buf[..n])),
            }
        }
        servidor.stop();

        assert!(
            aviso.contains("data: reload"),
            "o navegador não foi avisado da alteração; recebido: {aviso:?}"
        );
    }
}
