export type TContextMenuItem =
  | { type: "action"; label: string; onClick: () => void; disabled?: boolean; danger?: boolean; title?: string }
  | { type: "separator" };

let closeCurrent: (() => void) | null = null;

export const openContextMenu = (x: number, y: number, items: TContextMenuItem[]): void => {
  closeCurrent?.();

  const menu = document.createElement("div");
  menu.className = "ctx-menu";

  const renderItems = (parent: HTMLElement, items: TContextMenuItem[]): void => {
    for (const item of items) {
      if (item.type === "separator") {
        parent.appendChild(document.createElement("div")).className = "ctx-menu-sep";
        continue;
      }
      const btn = document.createElement("button");
      btn.className = "ctx-menu-item" + (item.danger ? " danger" : "");
      btn.textContent = item.label;
      btn.disabled = !!item.disabled;
      if (item.title) btn.title = item.title;
      btn.addEventListener("click", () => {
        close();
        item.onClick();
      });
      parent.appendChild(btn);
    }
  };

  renderItems(menu, items);
  document.body.appendChild(menu);

  const rect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  const onDocMouseDown = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) close();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Escape") close();
  };
  const onScroll = () => close();

  function close() {
    menu.remove();
    document.removeEventListener("mousedown", onDocMouseDown, true);
    document.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("blur", close);
    if (closeCurrent === close) closeCurrent = null;
  }

  closeCurrent = close;

  setTimeout(() => {
    document.addEventListener("mousedown", onDocMouseDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", close);
  }, 0);
};
