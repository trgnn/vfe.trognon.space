// VFE back-office: albums, series, collections, Starred, publishing.
// Reads and writes through the local API (src/backoffice/server.js). Its controls are the trgnn-ds kit's (kit/,
// copied by the kit's sync.mjs): tabs, buttons, rows, menus instead of native selects, dialogs, toast.
import { THEMES, applyTheme, currentTheme, setTheme, toggleMenu, overlayScrollbars, tabRow, toast, openDialog, icon, iconNode } from "./kit/ui.js";

const $ = (s, el = document) => el.querySelector(s);
const main = $("#main");
// Icons: the kit's (Lucide, one stroke), from kit/ui.js

const LABEL = { album: "Albums", series: "Series", collection: "Collections", starred: "Starred" };
const ONE = { album: "album", series: "series", collection: "collection" };
const KEY = { album: "albums", series: "series", collection: "collections" };
const ERAS = [["current", "Current"], ["archive", "Archive"]];
const MASTER = /\.(png|tiff?|jpe?g)$/i;

let state = null;
let tab = "album";
let open = null; // slug of the item shown, in the current tab

// --- Tools -------------------------------------------------------------------
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "value") el.value = v;
    else if (k === "checked") el.checked = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const iconBtn = (name, label, onclick, cls = "") => h("button", { class: `tui-icon-btn${cls ? ` ${cls}` : ""}`, type: "button", "aria-label": label, onclick, html: icon(name) });
// A kit button: its icon, then its label
const btn = (label, onclick, { ico, primary } = {}) => h("button", { class: `tui-btn${primary ? " is-primary" : ""}`, type: "button", onclick, html: ico ? icon(ico) : null }, h("span", {}, label));
const list = (kind) => state.data[KEY[kind]];
const item = (kind, slug) => list(kind).find((x) => x.slug === slug);
const title = (x) => (x.subtitle ? `${x.name} · ${x.subtitle}` : x.name);
const thumbUrl = (kind, slug, file) => `/assets/${kind === "album" ? "album" : "series"}/${slug}/thumbs/${file}.avif`;
const moved = (arr, from, to) => {
  const next = [...arr];
  next.splice(to, 0, next.splice(from, 1)[0]);
  return next;
};
const setLabel = (b, label) => (b.querySelector("span").textContent = label);

let statusTimer;
function setStatus(text) {
  $("#status").textContent = text;
  clearTimeout(statusTimer);
  if (text && !text.endsWith("…")) statusTimer = setTimeout(() => ($("#status").textContent = ""), 2500);
}
async function load() {
  const r = await fetch("/admin/api/state");
  state = await r.json();
  if (state.error) throw new Error(state.error);
}
async function request(url, init) {
  const r = await fetch(url, init);
  const data = await r.json();
  if (!r.ok || data.error) {
    setStatus("");
    toast(data.error ?? "Could not save.");
    throw new Error(data.error);
  }
  return data.result;
}
async function post(route, body, saving = "Saving…") {
  setStatus(saving);
  const result = await request(`/admin/api/${route}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  setStatus("Saved");
  return result;
}
// Redraw from the server's state, keeping the scroll position.
async function refresh() {
  const top = document.scrollingElement.scrollTop;
  await load();
  render();
  document.scrollingElement.scrollTop = top;
}
const save = (route, body) => post(route, body).then(refresh, refresh);

// A dialog of the kit: its name and a close button in its bar, then its content
function dialog(name, body, { wide = false } = {}) {
  const d = h("dialog", { class: `tui-dialog${wide ? " is-wide" : ""}`, "aria-label": name },
    h("div", { class: "tui-bar" }, h("div", { class: "tui-bar-title" }, h("span", {}, name)), iconBtn("x", "Close", () => d.close())),
    h("div", { class: "dialog-body" }, body));
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  openDialog(d);
  return d;
}

function confirmDialog(text, action, destructive = true) {
  return new Promise((ok) => {
    let answer = false;
    const cancel = btn("Cancel", () => d.close());
    const go = btn(action, () => ((answer = true), d.close()), { primary: true });
    const d = dialog(text, [h("div", { class: "actions" }, cancel, go)]);
    d.addEventListener("close", () => ok(answer));
    // A destructive action keeps the focus on Cancel; otherwise Enter confirms.
    (destructive ? cancel : go).focus();
  });
}

// A choice among a few named values: the kit's segmented control
function segmented(options, value, onchange, label) {
  const g = h("div", { class: "tui-segmented", role: "radiogroup", "aria-label": label });
  for (const [v, l] of options) {
    g.append(h("button", { type: "button", role: "radio", "aria-checked": String(v === value), class: v === value ? "is-active" : null, onclick: () => v !== value && onchange(v) }, l));
  }
  return g;
}
// Picking one thing among many: a button that opens the kit's menu, with search
function pickButton(label, items, onPick, placeholder) {
  const b = btn(label, () => toggleMenu(b, items, undefined, onPick, { search: items.length > 6 ? placeholder : "" }), { ico: "plus" });
  return b;
}

// A reorderable list of kit rows: the handle on the left, drag and drop, Alt + ↑ / ↓.
function sortable(items, row, onMove, rowAttrs = () => ({})) {
  const ul = h("ul", { class: "list" });
  let from = null;
  items.forEach((it, i) => {
    const li = h("li", { class: "tui-row", tabindex: "0", ...rowAttrs(it, i) },
      h("div", { class: "tui-row-line" },
        h("span", { class: "grip", title: "Drag to rearrange", html: icon("grip-vertical"), onmousedown: () => (li.draggable = true), onclick: (e) => e.stopPropagation() }),
        row(it, i)));
    li.addEventListener("dragstart", () => ((from = i), li.classList.add("is-dragging")));
    li.addEventListener("dragend", () => ((li.draggable = false), li.classList.remove("is-dragging")));
    li.addEventListener("dragover", (e) => (e.preventDefault(), li.classList.add("is-target")));
    li.addEventListener("dragleave", () => li.classList.remove("is-target"));
    li.addEventListener("drop", (e) => {
      e.preventDefault();
      li.classList.remove("is-target");
      if (from != null && from !== i) onMove(from, i);
      from = null;
    });
    li.addEventListener("keydown", (e) => {
      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      e.preventDefault();
      const to = e.key === "ArrowUp" ? i - 1 : i + 1;
      if (to >= 0 && to < items.length) onMove(i, to);
    });
    ul.append(li);
  });
  return ul;
}
const actionsOf = (...buttons) => h("span", { class: "tui-row-actions" }, buttons);

// The era: a kit tag, its colour a datum
const eraLabel = (era) => h("span", { class: "tui-tag", "data-color": era === "archive" ? "yellow" : "green" }, h("span", {}, era === "archive" ? "Archive" : "Current"));
const eraControl = (value, onchange) => segmented(ERAS, value, onchange, "Era");
// A text field saved when it loses focus or on Enter, if it changed.
const field = (value, onsave, attrs = {}) =>
  h("input", { class: "field", value: value ?? "", ...attrs, onchange: (e) => onsave(e.target.value), onkeydown: (e) => e.key === "Enter" && e.target.blur() });

// --- Lists -------------------------------------------------------------------
function renderList(kind) {
  const items = list(kind);
  const create = async () => {
    const slug = await askSlug(kind);
    if (!slug) return;
    await post("item", { kind, slug, create: true });
    open = slug;
    await refresh();
  };
  const row = (x) => {
    const n = kind === "collection" ? x.albums.length : x.images.length;
    const first = kind !== "collection" && x.images[0];
    return [
      kind === "collection" ? null : first ? h("img", { class: "thumb", src: thumbUrl(kind, x.slug, first.file), alt: "", loading: "lazy" }) : h("span", { class: "thumb" }),
      h("span", { class: "tui-row-label" }, x.name, x.subtitle ? h("span", { class: "subtitle-inline" }, ` · ${x.subtitle}`) : null),
      eraLabel(x.era),
      h("span", { class: "meta" }, kind === "collection" ? `${n} album${n === 1 ? "" : "s"}` : `${n} image${n === 1 ? "" : "s"}`),
    ];
  };
  return h("div", { class: "page" },
    h("section", {},
      h("div", { class: "tui-section-head" },
        h("p", { class: "note" }, kind === "album" ? "The first ten are the site's Latest albums." : `${items.length} ${kind === "collection" ? "collection" : "series"}${items.length === 1 || kind === "series" ? "" : "s"}`),
        btn(`New ${ONE[kind]}`, create, { ico: "plus" })),
      items.length
        ? sortable(items, row, (from, to) => save("items/order", { kind, slugs: moved(items, from, to).map((x) => x.slug) }), (x) => ({
            onclick: () => ((open = x.slug), render(), window.scrollTo(0, 0)),
            onkeydown: (e) => e.key === "Enter" && !e.altKey && ((open = x.slug), render()),
          }))
        : h("div", { class: "tui-empty" }, `No ${ONE[kind]} yet.`)));
}

function askSlug(kind) {
  return new Promise((ok) => {
    let answer = null;
    const input = h("input", { class: "field is-boxed", placeholder: kind === "collection" ? "openWorlds" : "metroExodus", "aria-label": "Slug" });
    const done = () => ((answer = input.value.trim() || null), d.close());
    const d = dialog(`New ${ONE[kind]}`, [
      h("p", { class: "note" }, "Its slug names the address and the media folder; it can't change afterwards."),
      input,
      h("div", { class: "actions" }, btn("Cancel", () => d.close()), btn("Create", done, { primary: true })),
    ]);
    input.addEventListener("keydown", (e) => e.key === "Enter" && done());
    d.addEventListener("close", () => ok(answer));
    input.focus();
  });
}

// The way back to the list, then the name and subtitle on one line
const back = (kind) => h("button", { class: "tui-icon-btn", type: "button", "aria-label": LABEL[kind], onclick: () => ((open = null), render()), html: icon("chevron-left") });

// --- One album or series -------------------------------------------------------
function renderItem(kind, x) {
  const set = (patch) => save("item", { kind, slug: x.slug, patch });
  const props = h("div", { class: "props" },
    h("span", { class: "k" }, "Era"), h("div", { class: "v" }, eraControl(x.era, (era) => set({ era }))),
    ...(kind === "album"
      ? [h("span", { class: "k" }, "Developer"), h("div", { class: "v" }, field(x.developer, (developer) => set({ developer }), { placeholder: "Empty" })),
         h("span", { class: "k" }, "Publisher"), h("div", { class: "v" }, field(x.publisher, (publisher) => set({ publisher }), { placeholder: "Same as developer" }))]
      : [h("span", { class: "k" }, "Description"), h("div", { class: "v" }, field(x.description, (description) => set({ description }), { placeholder: "Empty" }))]),
    h("span", { class: "k" }, "Address"),
    h("div", { class: "v" }, h("a", { class: "tui-link", href: `/index.html?${kind}=${x.slug}`, target: "_blank" }, `?${kind}=${x.slug}`)));

  const remove = async () => {
    if (!(await confirmDialog(`Delete “${title(x)}” and its ${x.images.length} images?`, "Delete"))) return;
    await post("item/delete", { kind, slug: x.slug });
    open = null;
    await refresh();
  };
  const reencode = async () => {
    if (!(await confirmDialog(`Re-encode the ${x.images.length} images of “${title(x)}” from their downloads?`, "Re-encode", false))) return;
    await post("images/reencode", { kind, slug: x.slug }, "Re-encoding…");
    await refresh();
  };

  return h("div", { class: "page wide" },
    h("div", { class: "titles" },
      back(kind),
      field(x.name, (name) => set({ name }), { "aria-label": "Name" }),
      kind === "album" ? field(x.subtitle, (subtitle) => set({ subtitle }), { class: "field subtitle", placeholder: "Subtitle", "aria-label": "Subtitle" }) : null),
    props,
    h("div", { class: "actions" },
      x.images.length ? btn("Re-encode images", reencode, { ico: "refresh-cw" }) : null,
      btn(`Delete ${ONE[kind]}`, remove, { ico: "trash-2" })),
    h("section", {},
      h("div", { class: "tui-section-head" }, h("h2", {}, `${x.images.length} image${x.images.length === 1 ? "" : "s"}`)),
      dropZone(kind, x),
      imageGrid(kind, x)));
}

// Drop masters (PNG, TIFF, JPEG) to add them, in the natural order of their names.
function dropZone(kind, x) {
  const progress = h("p", { class: "progress", hidden: true });
  const input = h("input", { type: "file", multiple: true, accept: ".png,.tif,.tiff,.jpg,.jpeg", hidden: true, id: "pick", onchange: (e) => upload([...e.target.files]) });
  const zone = h("div", { class: "drop" }, "Drop PNG, TIFF or JPEG masters here, or ", h("label", { for: "pick" }, "choose files"), ".", input, progress);
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes("Files");
  zone.addEventListener("dragover", (e) => hasFiles(e) && (e.preventDefault(), zone.classList.add("over")));
  zone.addEventListener("dragleave", () => zone.classList.remove("over"));
  zone.addEventListener("drop", (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    zone.classList.remove("over");
    upload([...e.dataTransfer.files]);
  });
  async function upload(files) {
    const masters = files.filter((f) => MASTER.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }));
    if (!masters.length) return toast("Only PNG, TIFF or JPEG files.");
    progress.hidden = false;
    for (const [k, f] of masters.entries()) {
      progress.textContent = `Adding ${k + 1} of ${masters.length}: ${f.name}…`;
      setStatus("Encoding…");
      try {
        await request(`/admin/api/images/add?kind=${kind}&slug=${encodeURIComponent(x.slug)}&name=${encodeURIComponent(f.name)}`, { method: "POST", body: f });
      } catch {
        break;
      }
    }
    setStatus("Saved");
    await refresh();
  }
  return zone;
}

// The images: drag to reorder, star to feature, trash to remove.
function imageGrid(kind, x) {
  const grid = h("div", { class: "images" });
  let from = null;
  const files = x.images.map((i) => i.file);
  const reorder = (a, b) => save("images/order", { kind, slug: x.slug, files: moved(files, a, b) });
  x.images.forEach((img, i) => {
    const star = iconBtn("star", img.featured ? "Unfeature" : "Feature", (e) => {
      e.stopPropagation();
      save("images/feature", { kind, slug: x.slug, file: img.file, featured: !img.featured });
    }, `is-small${img.featured ? " is-on" : ""}`);
    star.setAttribute("aria-pressed", String(!!img.featured));
    const del = iconBtn("trash-2", "Delete", async (e) => {
      e.stopPropagation();
      if (await confirmDialog(`Delete image ${i + 1}?`, "Delete")) save("images/delete", { kind, slug: x.slug, file: img.file });
    }, "is-small");
    const tile = h("div", { class: "tile", draggable: "true", tabindex: "0", style: `width:${Math.round(120 * img.ratio)}px`, title: img.file },
      h("img", { src: thumbUrl(kind, x.slug, img.file), alt: "", loading: "lazy" }),
      h("span", { class: "n" }, i + 1),
      h("span", { class: "tools" }, star, del));
    tile.addEventListener("dragstart", (e) => {
      from = i;
      tile.classList.add("is-dragging");
      e.dataTransfer.effectAllowed = "move";
    });
    tile.addEventListener("dragend", () => tile.classList.remove("is-dragging"));
    tile.addEventListener("dragover", (e) => {
      if (from == null) return;
      e.preventDefault();
      tile.classList.add("is-target");
    });
    tile.addEventListener("dragleave", () => tile.classList.remove("is-target"));
    tile.addEventListener("drop", (e) => {
      if (from == null) return;
      e.preventDefault();
      tile.classList.remove("is-target");
      // Dropped on the right half: after this image; on the left half: before it.
      const rect = tile.getBoundingClientRect();
      let to = e.clientX - rect.left > rect.width / 2 ? i + 1 : i;
      if (from < to) to--;
      if (to !== from) reorder(from, to);
      from = null;
    });
    tile.addEventListener("keydown", (e) => {
      if (!e.altKey || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      e.preventDefault();
      const to = e.key === "ArrowLeft" ? i - 1 : i + 1;
      if (to >= 0 && to < files.length) reorder(i, to);
    });
    grid.append(tile);
  });
  return grid;
}

// --- One collection -------------------------------------------------------------
function renderCollection(c) {
  const set = (patch) => save("item", { kind: "collection", slug: c.slug, patch });
  const albums = c.albums.map((s) => item("album", s)).filter(Boolean);
  const others = state.data.albums.filter((a) => !c.albums.includes(a.slug));
  const remove = async () => {
    if (!(await confirmDialog(`Delete the collection “${c.name}”? Its albums stay.`, "Delete"))) return;
    await post("item/delete", { kind: "collection", slug: c.slug });
    open = null;
    await refresh();
  };
  return h("div", { class: "page" },
    h("div", { class: "titles" }, back("collection"), field(c.name, (name) => set({ name }), { "aria-label": "Name" })),
    h("div", { class: "props" },
      h("span", { class: "k" }, "Era"), h("div", { class: "v" }, eraControl(c.era, (era) => set({ era }))),
      h("span", { class: "k" }, "Description"), h("div", { class: "v" }, field(c.description, (description) => set({ description }), { placeholder: "Empty" }))),
    h("div", { class: "actions" }, btn("Delete collection", remove, { ico: "trash-2" })),
    h("section", {},
      h("div", { class: "tui-section-head" }, h("h2", {}, "Albums"),
        others.length ? pickButton("Add album", others.map((a) => ({ value: a.slug, label: title(a) })), (slug) => set({ albums: [...c.albums, slug] }), "Find an album") : null),
      albums.length
        ? sortable(albums, (a) => [h("span", { class: "tui-row-label" }, title(a)), actionsOf(iconBtn("trash-2", "Remove from the collection", () => set({ albums: c.albums.filter((s) => s !== a.slug) }), "is-small is-danger"))], (from, to) => set({ albums: moved(c.albums, from, to) }))
        : h("div", { class: "tui-empty" }, "No album yet.")));
}

// --- Starred ------------------------------------------------------------------
function renderStarred() {
  const starred = structuredClone(state.data.starred);
  const commit = () => save("starred", { starred });
  const SOURCES = [["all", "All"], ["current", "Current"], ["archive", "Archive"]];
  const sourceControl = (m) =>
    Array.isArray(m.source) ? h("span", { class: "meta" }, `${m.source.length} albums`) : segmented(SOURCES, m.source, (s) => ((m.source = s), commit()), "Albums");
  const mixRow = (m, i) => [
    h("span", { class: "mix" },
      field(m.name, (name) => ((m.name = name), commit()), { "aria-label": "Name" }),
      sourceControl(m),
      h("label", { class: "shuffle" }, h("input", { type: "checkbox", class: "switch", checked: m.random, onchange: (e) => ((m.random = e.target.checked), commit()) }), "Shuffle"),
      h("input", { class: "field", type: "number", min: "1", placeholder: "No cap", "aria-label": "Maximum images", value: m.count ?? "", onchange: (e) => ((m.count = e.target.value ? Number(e.target.value) : undefined), commit()) })),
    actionsOf(iconBtn("trash-2", "Delete the mix", () => (starred.mixes.splice(i, 1), commit()), "is-small is-danger")),
  ];
  const addMix = () => {
    let n = 1;
    while (starred.mixes.some((m) => m.id === `mix-${n}`)) n++;
    starred.mixes.push({ id: `mix-${n}`, name: "New mix", source: "all", random: false });
    commit();
  };
  const all = [
    ...state.data.albums.map((a) => ({ type: "album", slug: a.slug, label: title(a), group: "Albums" })),
    ...state.data.series.map((s) => ({ type: "series", slug: s.slug, label: s.name, group: "Series" })),
    ...state.data.collections.map((c) => ({ type: "collection", slug: c.slug, label: c.name, group: "Collections" })),
  ];
  const labelOf = (p) => {
    const x = all.find((y) => y.type === p.type && y.slug === p.slug);
    return x ? `${x.label}` : p.slug;
  };
  const kindOf = (p) => ({ album: "Album", series: "Series", collection: "Collection" })[p.type];
  const unpinned = all.filter((x) => !starred.pinned.some((p) => p.type === x.type && p.slug === x.slug));
  // The menu's groups: Albums, Series, Collections, each under its name
  const pinItems = ["Albums", "Series", "Collections"].flatMap((g) => {
    const xs = unpinned.filter((x) => x.group === g);
    return xs.length ? [{ heading: g }, ...xs.map((x) => ({ value: `${x.type}:${x.slug}`, label: x.label }))] : [];
  });
  return h("div", { class: "page" },
    h("p", { class: "note" }, "The Explore menu's first section. The first mix is the home page."),
    h("section", {},
      h("div", { class: "tui-section-head" }, h("h2", {}, "Mixes"), iconBtn("plus", "Add a mix", addMix)),
      starred.mixes.length
        ? sortable(starred.mixes, mixRow, (a, b) => ((starred.mixes = moved(starred.mixes, a, b)), commit()), () => ({ style: "cursor:default" }))
        : h("div", { class: "tui-empty" }, "No mix: the home page is empty.")),
    h("section", {},
      h("div", { class: "tui-section-head" }, h("h2", {}, "Pinned"),
        unpinned.length ? pickButton("Pin", pinItems, (v) => {
          const [type, slug] = v.split(":");
          starred.pinned.push({ type, slug });
          commit();
        }, "Find an album, series or collection") : null),
      starred.pinned.length
        ? sortable(starred.pinned, (p, i) => [h("span", { class: "tui-row-label" }, labelOf(p), " ", h("span", { class: "subtitle-inline" }, kindOf(p))), actionsOf(iconBtn("trash-2", "Unpin", () => (starred.pinned.splice(i, 1), commit()), "is-small is-danger"))], (a, b) => ((starred.pinned = moved(starred.pinned, a, b)), commit()), () => ({ style: "cursor:default" }))
        : h("div", { class: "tui-empty" }, "Nothing pinned.")));
}

// --- Publish -------------------------------------------------------------------
async function openPublish() {
  const body = h("div", { class: "dialog-body", style: "padding:0" }, h("p", { class: "note" }, "Checking…"));
  const message = h("input", { class: "field is-boxed", placeholder: "Update the gallery", "aria-label": "Commit message" });
  const go = btn("Publish", null, { primary: true });
  go.disabled = true;
  const d = dialog("Publish", [body, h("div", { class: "actions" }, btn("Close", () => d.close()), go)], { wide: true });
  let r;
  try {
    r = await request("/admin/api/publish");
  } catch {
    return d.close();
  }
  const nothing = !r.media.pending && !r.changes.length && !r.unpushed;
  body.replaceChildren(...[
    r.problems.length ? h("ul", { class: "problems" }, r.problems.map((p) => h("li", {}, p))) : null,
    r.media.error ? h("p", { class: "problems" }, "The cdn can't be reached:") : h("h3", {}, r.media.pending ? "Media to mirror" : "Media: in sync with the cdn."),
    r.media.pending || r.media.error ? h("pre", {}, r.media.text) : null,
    h("h3", {}, r.changes.length ? "Site changes" : "Site: nothing to commit."),
    r.changes.length ? h("pre", {}, r.changes.join("\n")) : null,
    r.unpushed ? h("p", { class: "note" }, `${r.unpushed} commit${r.unpushed === 1 ? "" : "s"} not pushed yet.`) : null,
    nothing ? null : message,
  ].filter(Boolean));
  go.disabled = nothing || r.problems.length > 0 || r.media.error;
  go.onclick = async () => {
    go.disabled = true;
    setLabel(go, "Publishing…");
    try {
      const log = await post("publish", { message: message.value.trim() }, "Publishing…");
      body.replaceChildren(h("p", {}, "Published. The site deploys in a minute or two."), h("pre", {}, log));
      go.remove();
    } catch {
      go.disabled = false;
      setLabel(go, "Publish");
    }
  };
  if (!nothing) message.focus();
}

// --- Page ------------------------------------------------------------------------
function render() {
  for (const b of document.querySelectorAll("#tabs .tui-tab")) b.setAttribute("aria-selected", String(b.dataset.tab === tab));
  let view;
  if (tab === "starred") view = renderStarred();
  else {
    const x = open && item(tab, open);
    if (!x) open = null;
    view = !x ? renderList(tab) : tab === "collection" ? renderCollection(x) : renderItem(tab, x);
  }
  main.replaceChildren(view);
  // The top bar takes the width of the page shown (admin.css)
  document.body.dataset.width = view.classList.contains("wide") ? "wide" : "";
  if (state.problems?.length) toast(state.problems.join(" "));
}

// The bar: back to the site, the theme (the kit's menu), the sections
$("#back").innerHTML = icon("chevron-left");
const themeBtn = $("#theme");
const themeIcon = () => (themeBtn.innerHTML = icon(THEMES.find((t) => t.value === currentTheme()).icon));
themeBtn.addEventListener("click", () => toggleMenu(themeBtn, THEMES.map((t) => ({ ...t, icon: iconNode(t.icon) })), currentTheme(), (v) => (setTheme(v), themeIcon())));
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => applyTheme(currentTheme()));
for (const b of document.querySelectorAll("#tabs .tui-tab")) {
  b.insertAdjacentHTML("afterbegin", icon(b.dataset.icon));
  b.addEventListener("click", () => {
    tab = b.dataset.tab;
    open = null;
    render();
  });
}
tabRow($("#tabs"), { shortcuts: true });
$("#publish").addEventListener("click", openPublish);
let saved = "system";
try {
  saved = localStorage.getItem("layout-theme") || "system";
} catch {}
applyTheme(saved);
themeIcon();
overlayScrollbars();
await load();
render();
