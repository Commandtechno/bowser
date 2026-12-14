export type TConfirmOptions = {
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  dontAskAgainKey?: string;
};

let dialogEl: HTMLDialogElement | null = null;
let messageEl: HTMLParagraphElement;
let skipLabelEl: HTMLLabelElement;
let skipCheckbox: HTMLInputElement;
let confirmBtn: HTMLButtonElement;
let cancelBtn: HTMLButtonElement;

const skipStorageKey = (key: string): string => `confirmSkip:${key}`;

const ensureDialog = (): HTMLDialogElement => {
  if (dialogEl) return dialogEl;

  dialogEl = document.createElement("dialog");
  dialogEl.className = "confirm-dialog";
  dialogEl.innerHTML = `
    <p class="confirm-message"></p>
    <label class="confirm-skip" hidden><input type="checkbox" /> don't ask again</label>
    <div class="confirm-actions">
      <button type="button" class="confirm-cancel"></button>
      <button type="button" class="confirm-ok"></button>
    </div>
  `;
  document.body.appendChild(dialogEl);

  messageEl = dialogEl.querySelector(".confirm-message")!;
  skipLabelEl = dialogEl.querySelector(".confirm-skip")!;
  skipCheckbox = skipLabelEl.querySelector("input")!;
  cancelBtn = dialogEl.querySelector(".confirm-cancel")!;
  confirmBtn = dialogEl.querySelector(".confirm-ok")!;

  return dialogEl;
};

export const confirmAction = (opts: TConfirmOptions): Promise<boolean> => {
  if (opts.dontAskAgainKey && localStorage.getItem(skipStorageKey(opts.dontAskAgainKey)) === "1") return Promise.resolve(true);

  const dialog = ensureDialog();
  messageEl.textContent = opts.message;
  confirmBtn.textContent = opts.confirmLabel ?? "confirm";
  confirmBtn.classList.toggle("danger", !!opts.danger);
  cancelBtn.textContent = opts.cancelLabel ?? "cancel";
  skipCheckbox.checked = false;
  skipLabelEl.hidden = !opts.dontAskAgainKey;

  return new Promise<boolean>(resolve => {
    const finish = (result: boolean) => {
      if (result && opts.dontAskAgainKey && skipCheckbox.checked) localStorage.setItem(skipStorageKey(opts.dontAskAgainKey), "1");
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
