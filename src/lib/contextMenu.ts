// minimal right-click menu primitive - positions itself at the cursor, closes on outside
// click/scroll/Escape/blur. Styling lives in Layout.astro's global stylesheet since this
// module builds plain DOM nodes rather than going through lit-html.

export type TContextMenuItem =
  | { type: "action"; label: string; onClick: () => void; disabled?: boolean; danger?: boolean; title?: string }
  | { type: "submenu"; label: string; loadItems: () => Promise<TContextMenuItem[]> }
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
      if (item.type === "submenu") {
        parent.appendChild(renderSubmenu(item));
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

  // a row that expands on hover (or click, for touch) into a nested menu beside it - the nested
  // menu is a DOM child of the row, so moving the pointer into it still counts as hovering the row
  const renderSubmenu = (item: Extract<TContextMenuItem, { type: "submenu" }>): HTMLElement => {
    const row = document.createElement("div");
    row.className = "ctx-menu-sub";
    const btn = row.appendChild(document.createElement("button"));
    btn.className = "ctx-menu-item";
    btn.textContent = item.label;
    btn.setAttribute("aria-haspopup", "menu");
    const sub = row.appendChild(document.createElement("div"));
    sub.className = "ctx-menu";
    sub.hidden = true;

    const place = () => {
      const rowRect = row.getBoundingClientRect();
      const subRect = sub.getBoundingClientRect();
      const fitsRight = rowRect.right + subRect.width <= window.innerWidth - 8;
      sub.style.left = `${fitsRight ? rowRect.right : rowRect.left - subRect.width}px`;
      // -5 lines the first nested item up with this row (the menu's 4px padding + 1px border)
      sub.style.top = `${Math.max(8, Math.min(rowRect.top - 5, window.innerHeight - subRect.height - 8))}px`;
    };

    let loading: Promise<void> | null = null;
    const open = () => {
      sub.hidden = false;
      place();
      loading ??= (async () => {
        renderItems(sub, [{ type: "action", label: "loading…", disabled: true, onClick: () => {} }]);
        const items = await item.loadItems();
        sub.replaceChildren();
        renderItems(sub, items);
        place();
      })();
    };
    row.addEventListener("mouseenter", open);
    btn.addEventListener("click", open);
    row.addEventListener("mouseleave", () => (sub.hidden = true));
    return row;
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

  // defer binding a frame so the same mousedown/contextmenu event that opened this
  // menu doesn't immediately bubble into onDocMouseDown and close it right away
  setTimeout(() => {
    document.addEventListener("mousedown", onDocMouseDown, true);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", close);
  }, 0);
};
