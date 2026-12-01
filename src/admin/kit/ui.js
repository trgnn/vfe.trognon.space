// trgnn-ds — le JavaScript commun : theme, popover, menu, scrollbars, fade, tabs, toast, dialog, icons (module ESM).
// Assemblé par sync.mjs depuis ~/Projects/trgnn-ds/trgnn-ds/js/ : ne pas
// modifier ici.

// trgnn-ds — le thème. Les trois choix, leur nom et leur icône (Lucide). Le
// réglage est partagé (`layout-theme`, même origine) : le site et le
// back-office le suivent. Ce module ne touche pas au DOM à son chargement :
// le rendu (Node) peut lire `THEMES`.
export const THEMES = [
  { value: "system", label: "System", icon: "sun-moon" },
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
];
const root = () => document.documentElement;
export const currentTheme = () => (THEMES.some((t) => t.value === root().dataset.theme) ? root().dataset.theme : "system");
// Applique un choix : `data-theme` (le choix) et `theme-dark` / `theme-light`
// (ce qui en résulte, « System » compris).
export function applyTheme(mode) {
  if (!THEMES.some((t) => t.value === mode)) mode = "system";
  const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  root().classList.toggle("theme-dark", dark);
  root().classList.toggle("theme-light", !dark);
  root().dataset.theme = mode;
  return mode;
}
export function setTheme(mode) {
  try {
    localStorage.setItem("layout-theme", mode);
  } catch {}
  return applyTheme(mode);
}

// trgnn-ds — un panneau sous un bouton. Un seul ouvert à la fois. Il se
// place sous son bouton (au-dessus s'il n'y a pas la place), aligné à gauche
// ou à droite ; dans une boîte modale ouverte, il y est monté (ailleurs, il
// serait inerte derrière elle). Un clic hors de lui ou de son bouton, Échap,
// ou la fenêtre qui change de taille le ferment ; le bouton porte
// `aria-expanded` tant qu'il est ouvert.
let open = null;
export const openPopover = () => open;
export function closePopover({ focus = false } = {}) {
  if (!open) return;
  const { el, anchor, off, refocus } = open;
  open = null;
  off();
  el.remove();
  anchor.setAttribute("aria-expanded", "false");
  if (focus) (anchor.isConnected ? anchor : refocus?.())?.focus();
}
// `data` : ce que l'appelant veut retrouver (`openPopover()`), plus `keep(cible)`
// (un clic sur cette cible ne ferme pas) et `refocus()` (le bouton, s'il a
// été redessiné entre-temps).
export function popover(anchor, el, { align = "start", data = {} } = {}) {
  closePopover();
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    closePopover({ focus: true });
  });
  (anchor.closest("dialog") ?? document.body).append(el);
  // Placed again when its content changes size (a menu that filters): it stays against its button
  let below = null;
  const place = () => {
    const r = anchor.getBoundingClientRect();
    below ??= innerHeight - r.bottom - 8 >= el.offsetHeight;
    el.style.top = `${below ? r.bottom + 4 : Math.max(8, r.top - el.offsetHeight - 4)}px`;
    const left = align === "end" ? r.right - el.offsetWidth : r.left;
    el.style.left = `${Math.max(8, Math.min(left, innerWidth - el.offsetWidth - 8))}px`;
  };
  place();
  const outside = (e) => !el.contains(e.target) && !anchor.contains(e.target) && !data.keep?.(e.target) && closePopover();
  document.addEventListener("mousedown", outside, true);
  open = { ...data, el, anchor, place, off: () => document.removeEventListener("mousedown", outside, true) };
  anchor.setAttribute("aria-expanded", "true");
  return open;
}
if (typeof addEventListener === "function") addEventListener("resize", () => closePopover());

// trgnn-ds — le menu, à la place d'un <select> natif (style :
// css/components/menu.css). ↑ ↓ pour se déplacer, Entrée pour choisir,
// Échap ou un clic ailleurs pour fermer ; un second clic sur le bouton le
// referme.
//
// `items` : { value, label, icon?, content?, sub?, href?, actions? } ou
// { heading } :
//   icon     un nœud (chaque côté dessine ses icônes Lucide à sa façon) ;
//   sub      ce qui suit le nom, atténué (le site d'un lien, un type) ;
//   href     un lien, ouvert dans un nouvel onglet, à la place d'un choix ;
//   actions  [{ value, label, icon }] : les actions de la ligne, au survol ou
//            au focus, à son extrémité droite (→ depuis la ligne, ← pour y
//            revenir) ; `onAction(action, item)` les reçoit ;
//   heading  le nom d'un groupe, qui ne se choisit pas.
// `current` : la valeur choisie, cochée ; sans elle (undefined), un menu
// d'actions ou de liens, sans coche. `search` : le texte d'un champ en tête,
// qui filtre les choix sur leur nom à la frappe ; Entrée prend le premier.

const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const node = (tag, cls, ...children) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  for (const c of children) if (c != null) n.append(c);
  return n;
};
// Après un choix, le focus revient au bouton du menu. Si le choix a redessiné
// la zone (le bouton remplacé par un neuf), il va au bouton qui a pris sa
// place, au même endroit ; sauf si le choix l'a lui-même porté ailleurs (une
// boîte qui s'ouvre).
function keepFocus(anchor) {
  // Nothing to measure without a real page (a test double)
  if (typeof requestAnimationFrame !== "function" || typeof document.elementFromPoint !== "function") return () => {};
  const r = anchor.getBoundingClientRect();
  return () => requestAnimationFrame(() => {
    if (anchor.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
    document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest("button, a[href], [tabindex]")?.focus();
  });
}
export function toggleMenu(anchor, items, current, onPick, { align = "start", search = "", onAction } = {}) {
  if (openPopover()?.anchor === anchor) return closePopover();
  const choice = current !== undefined;
  // The icon column only when one choice has an icon: a list of names starts at the edge
  const icons = items.some((it) => it.icon);
  const lines = [];
  const rows = items.map((it) => {
    if (it.heading) {
      const h = node("div", "tui-menu-head", it.heading);
      h.setAttribute("role", "presentation");
      return h;
    }
    const b = node(it.href ? "a" : "button", "tui-menu-item");
    if (it.href) Object.assign(b, { href: it.href, target: "_blank", rel: "noopener" });
    else b.type = "button";
    b.setAttribute("role", choice ? "option" : "menuitem");
    if (choice) b.setAttribute("aria-selected", String(it.value === current));
    if (it.content) b.append(it.content);
    else {
      if (icons) b.append(node("span", "tui-menu-ico", it.icon ?? null));
      b.append(node("span", "tui-menu-label", it.label));
      if (it.sub) b.append(node("span", "tui-menu-sub", it.sub));
    }
    if (choice) {
      const end = node("span", "tui-menu-check");
      if (it.value === current) end.innerHTML = CHECK;
      b.append(end);
    }
    b.addEventListener("click", () => {
      const back = keepFocus(anchor);
      closePopover({ focus: true });
      if (!it.href) onPick?.(it.value, it);
      back();
    });
    const line = { item: it, el: b, actions: [] };
    lines.push(line);
    if (!it.actions?.length) return b;
    line.actions = it.actions.map((a) => {
      const x = node("button", "tui-menu-action", a.icon ?? null);
      x.type = "button";
      x.setAttribute("aria-label", a.label);
      x.addEventListener("click", (e) => {
        e.stopPropagation();
        const back = keepFocus(anchor);
        closePopover({ focus: true });
        onAction?.(a.value, it);
        back();
      });
      return x;
    });
    return node("div", "tui-menu-line", b, node("span", "tui-menu-actions", ...line.actions));
  });
  const field = search ? node("input", "tui-menu-search") : null;
  const el = node("div", "tui-menu", field, ...rows);
  el.setAttribute("role", choice ? "listbox" : "menu");
  const shown = () => lines.filter((l) => !l.el.closest("[hidden]"));
  if (field) {
    Object.assign(field, { type: "text", placeholder: search, autocomplete: "off" });
    field.setAttribute("aria-label", search);
    field.addEventListener("input", () => {
      const q = field.value.trim().toLowerCase();
      for (const l of lines) (l.el.parentElement === el ? l.el : l.el.parentElement).hidden = !!q && !String(l.item.label).toLowerCase().includes(q);
      // A group's name goes with its last visible choice
      let head = null, any = false;
      for (const r of rows) {
        if (r.classList.contains("tui-menu-head")) {
          if (head) head.hidden = !any;
          head = r;
          any = false;
        } else if (!r.hidden) any = true;
      }
      if (head) head.hidden = !any;
      openPopover()?.place();
    });
    field.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        shown()[0]?.el.click();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        shown()[0]?.el.focus();
      }
    });
  }
  el.addEventListener("keydown", (e) => {
    if (e.target === field) return;
    const list = shown();
    const i = list.findIndex((l) => l.el === document.activeElement || l.actions.includes(document.activeElement));
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const down = e.key === "ArrowDown";
      if (!down && i === 0 && field) return field.focus();
      list[(i + (down ? 1 : -1) + list.length) % list.length]?.el.focus();
    } else if (e.key === "ArrowRight" && i >= 0) {
      const a = list[i].actions, j = a.indexOf(document.activeElement);
      if (a[j + 1]) (e.preventDefault(), a[j + 1].focus());
    } else if (e.key === "ArrowLeft" && i >= 0) {
      const a = list[i].actions, j = a.indexOf(document.activeElement);
      if (j >= 0) (e.preventDefault(), (a[j - 1] ?? list[i].el).focus());
    } else if (e.key === "Tab") closePopover();
  });
  popover(anchor, el, { align });
  (field ?? lines.find((l) => l.item.value === current && choice)?.el ?? lines[0]?.el)?.focus();
}

// trgnn-ds — les barres de défilement (web seulement, avec css/web.css).
// Posées sur le contenu, sans prendre de place (web.css masque la barre du
// navigateur) : une pastille par zone qui défile, montrée pendant un
// défilement et au survol de la zone, cachée un instant après ; on peut la
// saisir pour faire défiler. Sa course évite le haut et le bas de la zone
// (`--tui-scroll-inset`, ou `--tui-scroll-inset-start` / `-end` sur la zone).
export function overlayScrollbars() {
  const thumbs = new Map();
  const doc = document.documentElement;
  const px = (el, name, fallback) => parseFloat(getComputedStyle(el).getPropertyValue(name)) || fallback;
  const canScroll = (el) => {
    if (el === doc) return doc.scrollHeight > innerHeight + 1;
    const o = getComputedStyle(el).overflowY;
    return (o === "auto" || o === "scroll") && el.scrollHeight > el.clientHeight + 1;
  };
  function geometry(el) {
    const box = el === doc ? { top: 0, bottom: innerHeight, right: innerWidth } : el.getBoundingClientRect();
    const inset = px(el, "--tui-scroll-inset", 8);
    const start = px(el, "--tui-scroll-inset-start", inset), end = px(el, "--tui-scroll-inset-end", inset);
    const view = el === doc ? innerHeight : el.clientHeight;
    const track = Math.max(0, box.bottom - box.top - start - end);
    const size = Math.max(24, (track * view) / el.scrollHeight);
    const max = el.scrollHeight - view;
    return { box, start, track, size, max, top: box.top + start + (max > 0 ? ((track - size) * el.scrollTop) / max : 0) };
  }
  function place(el, t) {
    const g = geometry(el);
    Object.assign(t.node.style, { top: `${g.top}px`, left: `${g.box.right - 14}px`, height: `${g.size}px` });
    return g;
  }
  function thumbOf(el) {
    let t = thumbs.get(el);
    if (t) return t;
    const node = document.createElement("div");
    node.className = "tui-scroll-thumb";
    node.setAttribute("aria-hidden", "true");
    t = { node, timer: 0, hover: false };
    // Saisir la pastille fait défiler la zone.
    node.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      try {
        node.setPointerCapture(e.pointerId);
      } catch {}
      node.classList.add("is-dragging");
      const g = geometry(el);
      const from = e.clientY, origin = el.scrollTop;
      const ratio = g.max / Math.max(1, g.track - g.size);
      const move = (ev) => (el.scrollTop = origin + (ev.clientY - from) * ratio);
      const up = () => {
        node.classList.remove("is-dragging");
        node.removeEventListener("pointermove", move);
        node.removeEventListener("pointerup", up);
        hideLater(el);
      };
      node.addEventListener("pointermove", move);
      node.addEventListener("pointerup", up);
    });
    node.addEventListener("pointerenter", () => show(el));
    thumbs.set(el, t);
    return t;
  }
  function show(el) {
    if (!el.isConnected || !canScroll(el)) return hide(el);
    const t = thumbOf(el);
    const host = (el === doc ? null : el.closest("dialog[open]")) ?? document.body;
    if (t.node.parentNode !== host) host.append(t.node);
    place(el, t);
    t.node.classList.add("is-on");
    hideLater(el);
  }
  function hideLater(el) {
    const t = thumbs.get(el);
    if (!t) return;
    clearTimeout(t.timer);
    t.timer = setTimeout(() => {
      if (t.hover || t.node.matches(":hover, .is-dragging")) return hideLater(el);
      t.node.classList.remove("is-on");
    }, 900);
  }
  function hide(el) {
    const t = thumbs.get(el);
    if (!t) return;
    t.node.remove();
    thumbs.delete(el);
  }
  // La zone qui défile sous le pointeur : la plus proche qui défile vraiment.
  const scrollerOf = (node) => {
    for (let el = node; el && el !== doc; el = el.parentElement) if (el.nodeType === 1 && canScroll(el)) return el;
    return canScroll(doc) ? doc : null;
  };
  document.addEventListener("scroll", (e) => show(e.target === document ? doc : e.target), { capture: true, passive: true });
  let hovered = null;
  document.addEventListener("pointermove", (e) => {
    if (e.target.classList?.contains("tui-scroll-thumb")) return;
    const el = scrollerOf(e.target);
    if (el === hovered) return;
    if (hovered && thumbs.get(hovered)) thumbs.get(hovered).hover = false;
    hovered = el;
    if (el) {
      show(el);
      thumbOf(el).hover = true;
    }
  }, { passive: true });
  document.addEventListener("pointerleave", () => {
    if (hovered && thumbs.get(hovered)) thumbs.get(hovered).hover = false;
    hovered = null;
  });
  addEventListener("resize", () => {
    for (const el of [...thumbs.keys()]) if (!el.isConnected || !canScroll(el)) hide(el);
  });
}

// trgnn-ds — ce qui continue au-delà du bord d'une zone qui défile se fond
// (style : css/components/fade.css), du côté où il reste du contenu et
// seulement tant qu'il en reste. Vertical par défaut (une liste sous sa barre,
// le bas d'une page) ; `axis: "x"` pour une rangée (les onglets). Rend la
// fonction qui le remet à jour, à rappeler quand le contenu change.
const fades = new WeakMap();
export function edgeFade(el, { axis = "y" } = {}) {
  // No scroll to follow without a real DOM (a test double)
  if (typeof el.classList?.toggle !== "function" || typeof el.addEventListener !== "function") return () => {};
  if (fades.has(el)) return fades.get(el);
  el.classList.add("tui-fade");
  el.classList.toggle("is-x", axis === "x");
  const sync = () => {
    const [pos, max] = axis === "x" ? [el.scrollLeft, el.scrollWidth - el.clientWidth] : [el.scrollTop, el.scrollHeight - el.clientHeight];
    el.classList.toggle("has-more-start", pos > 1);
    el.classList.toggle("has-more-end", pos < max - 1);
  };
  el.addEventListener("scroll", sync, { passive: true });
  if (typeof ResizeObserver === "function") new ResizeObserver(sync).observe(el);
  fades.set(el, sync);
  sync();
  return sync;
}

// trgnn-ds — une rangée d'onglets (style : css/components/tabs.css). Elle
// tient sur une ligne : trop étroite pour ses libellés, elle passe aux icônes
// seules (`is-compact`, le nom de chaque onglet dans son nom accessible) ; toujours trop
// étroite, elle défile, la molette aussi, un fondu marquant chaque côté où il
// reste des onglets. ← / → (↑ / ↓ dans une rangée verticale, `is-vertical` :
// la barre latérale d'une app) passent d'un onglet à l'autre et le
// choisissent (un clic), qui vient se montrer. Le choix lui-même
// (aria-selected) reste à l'appelant.
//
// `shortcuts: true` : la navigation principale de l'app (sa barre du haut, ou
// sa barre latérale) ; ⌘⇧1 à ⌘⇧9 (Ctrl+Maj ailleurs que sur Mac) ouvrent ses
// onglets, ⌘1–9 restant au navigateur et à Obsidian. Une seule rangée répond : celle d'une boîte
// ouverte s'il y en a une, sinon, dans Obsidian, celle de l'onglet actif.

const TAB_MAC = typeof navigator === "object" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "");
const mainRows = new Set();
let listening = false;
function onShortcut(e) {
  if (e.defaultPrevented || !e.shiftKey || e.altKey || !(TAB_MAC ? e.metaKey : e.ctrlKey) || !/^Digit[1-9]$/.test(e.code)) return;
  const overlay = document.querySelector(".modal-container, dialog[open]");
  for (const row of [...mainRows]) {
    if (!row.isConnected) {
      mainRows.delete(row);
      continue;
    }
    if (!row.getClientRects().length || (overlay && !overlay.contains(row))) continue;
    const leaf = row.closest(".workspace-leaf");
    if (leaf && !leaf.classList.contains("mod-active")) continue;
    const tab = row.querySelectorAll(".tui-tab")[Number(e.code.slice(5)) - 1];
    if (!tab) return;
    e.preventDefault();
    tab.click();
    tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    return;
  }
}

export function tabRow(row, { shortcuts = false } = {}) {
  // No layout to fit without a real DOM (a test double): nothing to do
  if (typeof row.classList?.toggle !== "function" || typeof row.querySelectorAll !== "function") return;
  const vertical = row.classList.contains("is-vertical");
  const tabs = () => [...row.querySelectorAll(".tui-tab")];
  // Accessible names only (no tooltip, unless one is asked for): the name when only the icon shows, the shortcut of a
  // main row
  const tips = (compact) => tabs().forEach((t, i) => {
    const name = t.textContent.trim();
    if (shortcuts && i < 9) t.setAttribute("aria-keyshortcuts", `${TAB_MAC ? "Meta" : "Control"}+Shift+${i + 1}`);
    if (compact) t.setAttribute("aria-label", name);
    else if (t.getAttribute("aria-label") === name) t.removeAttribute("aria-label");
  });
  const fit = () => {
    if (vertical) return tips(false);
    // Labels first; icons only if they don't fit and every tab has an icon
    row.classList.remove("is-compact");
    // A menu tab's chevron (its last svg) is not its icon
    const iconic = tabs().every((t) => [...t.querySelectorAll("svg, img, .lu")].some((i) => !(t.getAttribute("aria-haspopup") != null && i === t.lastElementChild)));
    const compact = iconic && row.scrollWidth > row.clientWidth + 1;
    row.classList.toggle("is-compact", compact);
    tips(compact);
    fade();
  };
  const fade = vertical ? () => {} : edgeFade(row, { axis: "x" });
  if (!vertical) {
    row.addEventListener("wheel", (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || row.scrollWidth <= row.clientWidth) return;
      e.preventDefault();
      row.scrollLeft += e.deltaY;
    }, { passive: false });
  }
  const [back, forward] = vertical ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
  row.addEventListener("keydown", (e) => {
    if (e.key !== back && e.key !== forward) return;
    const all = tabs();
    const i = all.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = all[(i + (e.key === forward ? 1 : -1) + all.length) % all.length];
    next.focus();
    next.click();
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  if (shortcuts && typeof document.addEventListener === "function") {
    mainRows.add(row);
    if (!listening) {
      listening = true;
      document.addEventListener("keydown", onShortcut);
    }
  }
  // Observers where the page has them (a test DOM may not)
  if (typeof ResizeObserver === "function") new ResizeObserver(fit).observe(row);
  if (typeof MutationObserver === "function") new MutationObserver(fit).observe(row, { childList: true });
  fit();
}

// trgnn-ds — le toast : un court message qui confirme une action sans
// réponse visible (une copie). Un seul à la fois, au-dessus de tout (popover,
// donc aussi d'une boîte modale), un nouveau message remplace le précédent.
// Il entre et sort en fondu ; sa place : css/components/toast.css.
let toastEl = null, toastTimer = 0;
export function toast(message, { duration = 4000 } = {}) {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.className = "tui-toast";
    toastEl.setAttribute("role", "status");
    toastEl.popover = "manual";
    document.body.append(toastEl);
  }
  toastEl.textContent = message;
  toastEl.classList.remove("is-on");
  // Shown again, so it lands on top of a dialog opened since
  toastEl.hidePopover?.();
  toastEl.showPopover?.();
  requestAnimationFrame(() => requestAnimationFrame(() => toastEl.classList.add("is-on")));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove("is-on");
    setTimeout(() => toastEl.classList.contains("is-on") || toastEl.hidePopover?.(), 250);
  }, duration);
}

// trgnn-ds — la boîte modale, un <dialog class="tui-dialog"> natif (style :
// css/components/dialog.css) : le navigateur garde le focus dedans, Échap
// la ferme et rend le focus au bouton qui l'a ouverte. `openDialog` y ajoute
// la fermeture par un clic hors d'elle.
export function openDialog(dialog) {
  if (!dialog.dataset.tuiDialog) {
    dialog.dataset.tuiDialog = "";
    dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  }
  if (!dialog.open) dialog.showModal();
}

// trgnn-ds — les icônes de l'interface : les dessins de Lucide, sous leur nom
// Lucide, un seul trait (2). Une icône par notion, la même partout. Ce module
// ne dessine que celles de l'interface (actions, sections, états) ; une icône
// qui est une donnée (l'icône choisie pour un type, un ticket) vient de Lucide
// en entier, chez l'outil. Dans Obsidian, setIcon d'Obsidian.
//   icon(name, size = 16, stroke = 2)  le SVG, en texte
//   iconNode(name, size, stroke)       le même, en nœud
//   ICON_NAMES                         les noms disponibles
const LUCIDE = {
  archive: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  bell: '<path d="M10.268 21a2 2 0 0 0 3.464 0"/><path d="M3.262 15.326A1 1 0 0 0 4 17h16a1 1 0 0 0 .74-1.673C19.41 13.956 18 12.499 18 8A6 6 0 0 0 6 8c0 4.499-1.411 5.956-2.738 7.326"/>',
  "book-open": '<path d="M12 7v14"/><path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "chevron-left": '<path d="m15 18-6-6 6-6"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  "chevrons-right-left": '<path d="m20 17-5-5 5-5"/><path d="m4 17 5-5-5-5"/>',
  circle: '<circle cx="12" cy="12" r="10"/>',
  "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  "circle-dashed": '<path d="M10.1 2.182a10 10 0 0 1 3.8 0"/><path d="M13.9 21.818a10 10 0 0 1-3.8 0"/><path d="M17.609 3.721a10 10 0 0 1 2.69 2.7"/><path d="M2.182 13.9a10 10 0 0 1 0-3.8"/><path d="M20.279 17.609a10 10 0 0 1-2.7 2.69"/><path d="M21.818 10.1a10 10 0 0 1 0 3.8"/><path d="M3.721 6.391a10 10 0 0 1 2.7-2.69"/><path d="M6.391 20.279a10 10 0 0 1-2.69-2.7"/>',
  "columns-3": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/>',
  contrast: '<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  ellipsis: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
  "external-link": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  eye: '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
  "eye-off": '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
  "file-pen": '<path d="M12.5 22H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v9.5"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M13.378 15.626a1 1 0 1 0-3.004-3.004l-5.01 5.012a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506z"/>',
  "file-text": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  folder: '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  globe: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
  "grip-vertical": '<circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  images: '<path d="M18 22H4a2 2 0 0 1-2-2V6"/><path d="m22 13-1.296-1.296a2.41 2.41 0 0 0-3.408 0L11 18"/><circle cx="12" cy="8" r="2"/><rect width="16" height="16" x="6" y="2" rx="2"/>',
  keyboard: '<path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>',
  layers: '<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/>',
  "layout-grid": '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  list: '<path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M3 6h.01"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M8 6h13"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  "panel-right": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
  paperclip: '<path d="m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551"/>',
  pencil: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
  pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  "refresh-cw": '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  ruler: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/>',
  scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  star: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  "sun-moon": '<path d="M12 8a2.83 2.83 0 0 0 4 4 4 4 0 1 1-4-4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.9 4.9 1.4 1.4"/><path d="m17.7 17.7 1.4 1.4"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.3 17.7-1.4 1.4"/><path d="m19.1 4.9-1.4 1.4"/>',
  ticket: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/>',
  "trash-2": '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  "triangle-alert": '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  video: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};
export const ICON_NAMES = Object.keys(LUCIDE);
export const icon = (name, size = 16, stroke = 2) =>
  `<svg class="lucide lucide-${name}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LUCIDE[name] ?? LUCIDE.circle}</svg>`;
export function iconNode(name, size, stroke) {
  const t = document.createElement("template");
  t.innerHTML = icon(name, size, stroke);
  return t.content.firstChild;
}
