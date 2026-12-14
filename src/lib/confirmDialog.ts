export type TConfirmOptions = {
  message: string;
  confirmLabel?: string;
  danger?: boolean;
};

let dialogEl: HTMLDialogElement | null = null;
let messageEl: HTMLParagraphElement;
let confirmBtn: HTMLButtonElement;
let cancelBtn: HTMLButtonElement;

const ensureDialog = (): HTMLDialogElement => {
  if (dialogEl) return dialogEl;

  dialogEl = document.createElement("dialog");
  dialogEl.className = "confirm-dialog";
  dialogEl.innerHTML = `
    <p class="confirm-message"></p>
    <div class="confirm-actions">
      <button type="button" class="confirm-cancel">cancel</button>
      <button type="button" class="confirm-ok"></button>
    </div>
  `;
  document.body.appendChild(dialogEl);

  messageEl = dialogEl.querySelector(".confirm-message")!;
  cancelBtn = dialogEl.querySelector(".confirm-cancel")!;
  confirmBtn = dialogEl.querySelector(".confirm-ok")!;

  return dialogEl;
};

export const confirmAction = (opts: TConfirmOptions): Promise<boolean> => {
  const dialog = ensureDialog();
  messageEl.textContent = opts.message;
  confirmBtn.textContent = opts.confirmLabel ?? "confirm";
  confirmBtn.classList.toggle("danger", !!opts.danger);

  return new Promise<boolean>(resolve => {
    const finish = (result: boolean) => {
      confirmBtn.removeEventListener("click", onConfirm);
      cancelBtn.removeEventListener("click", onCancel);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("click", onBackdrop);
      dialog.close();
      resolve(result);
    };
    const onConfirm = () => finish(true);
    const onCancel = () => finish(false);
    const onBackdrop = (e: MouseEvent) => {
      if (e.target === dialog) finish(false);
    };

    confirmBtn.addEventListener("click", onConfirm);
    cancelBtn.addEventListener("click", onCancel);
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("click", onBackdrop);
    dialog.showModal();
  });
};
