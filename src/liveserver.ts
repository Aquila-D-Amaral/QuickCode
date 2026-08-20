import { liveStart, liveStop, openExternal, inTauri } from "./ipc";
import { iconGlobe } from "./icons";

/*
 * Live Server: publica uma pasta em http://127.0.0.1 e recarrega o navegador
 * sozinho quando um arquivo muda. O servidor em si mora no lado Rust; aqui só
 * ficam o botão e o estado exibido na barra de status.
 */

export interface LiveHandlers {
  /** Pasta a servir e arquivo a abrir, decididos por quem chama. */
  target: () => { root: string; file?: string } | null;
  onError: (message: string) => void;
}

let button: HTMLButtonElement;
let handlers: LiveHandlers;
let port: number | null = null;

export function isLive(): boolean {
  return port !== null;
}

export function initLiveServer(el: HTMLButtonElement, h: LiveHandlers): void {
  button = el;
  handlers = h;
  button.onclick = () => void toggle();
  paint();
}

function paint(): void {
  button.innerHTML = `<span class="st-live-icon">${iconGlobe()}</span>${
    port === null ? "" : `<span class="st-live-port">${port}</span>`
  }`;
  button.classList.toggle("on", port !== null);
  button.title =
    port === null
      ? "Iniciar o Live Server na pasta do arquivo"
      : `Live Server em 127.0.0.1:${port} — clique para parar`;
}

async function toggle(): Promise<void> {
  if (!inTauri) return;

  if (port !== null) {
    await liveStop().catch(() => undefined);
    port = null;
    paint();
    return;
  }

  const target = handlers.target();
  if (!target) {
    handlers.onError("Abra um arquivo ou uma pasta antes de iniciar o Live Server.");
    return;
  }

  try {
    const started = await liveStart(target.root);
    port = started.port;
    paint();
    // O arquivo em foco é aberto direto, não o índice da pasta.
    const suffix = target.file ? `/${target.file.split("\\").join("/")}` : "/";
    await openExternal(`http://127.0.0.1:${started.port}${suffix}`);
  } catch (err) {
    handlers.onError(String(err));
  }
}
