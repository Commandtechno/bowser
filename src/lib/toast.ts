// ephemeral bottom-corner notifications - styling lives in Layout.astro's global stylesheet

let container: HTMLDivElement | null = null;

const ensureContainer = (): HTMLDivElement => {
  if (container && document.body.contains(container)) return container;
  container = document.createElement("div");
  container.className = "toast-container";
  document.body.appendChild(container);
  return container;
};

const addToast = (message: string, kind: "info" | "success" | "error") => {
  const root = ensureContainer();
  const el = document.createElement("div");
  el.className = `toast toast-${kind}`;
  el.textContent = message;
  root.appendChild(el);

  requestAnimationFrame(() => el.classList.add("show"));
  const dismiss = () => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 200);
  };
  return { el, dismiss };
};

export const showToast = (message: string, kind: "info" | "success" | "error" = "info"): void => {
  setTimeout(addToast(message, kind).dismiss, 3500);
};

// stays up until dismissed, with the same progress bar UploadPanel.astro draws (and styles globally)
export const showProgressToast = (message: string) => {
  const { el, dismiss } = addToast(message, "info");
  const bar = el.appendChild(document.createElement("div"));
  bar.className = "upload-bar small";
  const fill = bar.appendChild(document.createElement("div"));
  fill.className = "upload-bar-fill";
  fill.style.width = "0%";
  return { update: (fraction: number) => (fill.style.width = `${Math.round(fraction * 100)}%`), dismiss };
};
