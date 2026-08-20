/*
 * Modal de três opções para alterações não salvas.
 * O diálogo nativo do sistema só oferece dois botões, e aqui o caminho mais
 * provável — salvar e fechar — precisa estar a um clique de distância.
 */

export type UnsavedChoice = "save" | "discard" | "cancel";

let open = false;

/** Enquanto um modal está aberto, os atalhos globais ficam suspensos. */
export function isDialogOpen(): boolean {
  return open;
}

/** Confirmação de duas opções, para ações destrutivas como excluir. */
export function askConfirm(
  message: string,
  hint: string,
  okLabel: string,
  danger = false,
): Promise<boolean> {
  if (open) return Promise.resolve(false);
  open = true;

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  const box = document.createElement("div");
  box.className = "modal";
  box.setAttribute("role", "alertdialog");
  box.setAttribute("aria-modal", "true");

  const text = document.createElement("p");
  text.className = "modal-text";
  text.textContent = message;

  const note = document.createElement("p");
  note.className = "modal-hint";
  note.textContent = hint;

  const actions = document.createElement("div");
  actions.className = "modal-actions";

  return new Promise<boolean>((resolve) => {
    const finish = (value: boolean) => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      open = false;
      resolve(value);
    };

    const onKey = (ev: KeyboardEvent) => {
      ev.stopPropagation();
      if (ev.key === "Escape") {
        ev.preventDefault();
        finish(false);
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        finish(true);
      }
    };

    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.className = danger ? "modal-btn primary danger" : "modal-btn primary";
    confirm.textContent = okLabel;
    confirm.onclick = () => finish(true);

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "modal-btn";
    cancel.textContent = "Cancelar";
    cancel.onclick = () => finish(false);

    actions.append(confirm, cancel);
    overlay.addEventListener("pointerdown", (ev) => {
      if (ev.target === overlay) finish(false);
    });
    document.addEventListener("keydown", onKey, true);

    box.append(text, note, actions);
    overlay.append(box);
    document.body.append(overlay);
    confirm.focus();
  });
}

export function askUnsaved(message: string, saveLabel = "Salvar"): Promise<UnsavedChoice> {
  if (open) return Promise.resolve("cancel");
  open = true;

  const overlay = document.createElement("div");
  overlay.className = "modal-overlay";

  const box = document.createElement("div");
  box.className = "modal";
  box.setAttribute("role", "alertdialog");
  box.setAttribute("aria-modal", "true");

  const text = document.createElement("p");
  text.className = "modal-text";
  text.textContent = message;

  const hint = document.createElement("p");
  hint.className = "modal-hint";
  hint.textContent = "Se não salvar, as alterações serão perdidas.";

  const actions = document.createElement("div");
  actions.className = "modal-actions";

  const buttons: Array<[string, UnsavedChoice, boolean]> = [
    [saveLabel, "save", true],
    ["Não salvar", "discard", false],
    ["Cancelar", "cancel", false],
  ];

  return new Promise<UnsavedChoice>((resolve) => {
    const finish = (choice: UnsavedChoice) => {
      document.removeEventListener("keydown", onKey, true);
      overlay.remove();
      open = false;
      resolve(choice);
    };

    const onKey = (ev: KeyboardEvent) => {
      // Captura antes dos atalhos do editor: com o modal aberto, só ele responde.
      ev.stopPropagation();
      if (ev.key === "Escape") {
        ev.preventDefault();
        finish("cancel");
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        finish("save");
      }
    };

    for (const [label, choice, primary] of buttons) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = primary ? "modal-btn primary" : "modal-btn";
      btn.textContent = label;
      btn.onclick = () => finish(choice);
      actions.append(btn);
    }

    // Clicar fora equivale a cancelar.
    overlay.addEventListener("pointerdown", (ev) => {
      if (ev.target === overlay) finish("cancel");
    });

    document.addEventListener("keydown", onKey, true);

    box.append(text, hint, actions);
    overlay.append(box);
    document.body.append(overlay);
    (actions.firstElementChild as HTMLButtonElement).focus();
  });
}
