// Passages d'un document à l'écran modifiés par une personnalisation. `hunks` vient du moteur : [{ before[], after[], previous, next }].
const norm = (value) => String(value || "").replace(/\s+/g, " ").trim();
const key = (value) => norm(value).replace(/^[-•–]\s+/, "").replace(/\s*\.$/, "");
const BLOCKS = "p, li, div, h1, h2, h3, h4, h5, h6";

const leaves = (root) => [...root.querySelectorAll(BLOCKS)].filter((node) => !node.querySelector(BLOCKS + ", table") && !node.closest("table") && norm(node.textContent));

const write = (node, text) => {
  const plain = norm(text).replace(/^[-•–]\s+/, ""), dot = /\.\s*$/.test(node.textContent) && !/[.:;!?]$/.test(plain);
  node.textContent = plain + (dot ? "." : ""); node.setAttribute("data-live-change", "");
};

/** Remplace dans `root` les passages trouvés mot pour mot. Un passage modifié à la main ne correspond plus : il est laissé tel quel et compté dans `kept`. */
export function applyHunks(root, hunks) {
  let nodes = leaves(root), from = 0, done = 0, kept = 0;
  const find = (text, start) => { const wanted = key(text); for (let i = start; i < nodes.length; i += 1) if (key(nodes[i].textContent) === wanted) return i; return -1; };
  for (const { before, after, previous, next } of hunks || []) {
    if (before.length) {
      let at = find(before[0], from); if (at < 0) at = find(before[0], 0);
      const run = at < 0 ? [] : before.map((line, i) => nodes[at + i]).filter((node, i) => node && key(node.textContent) === key(before[i]));
      if (run.length !== before.length) { if (!after.length || find(after[0], 0) < 0) kept += 1; continue; }
      after.slice(0, run.length).forEach((line, i) => write(run[i], line));
      let last = run[Math.min(after.length, run.length) - 1];
      after.slice(run.length).forEach((line) => { const added = run[run.length - 1].cloneNode(false); added.removeAttribute("id"); write(added, line); last.after(added); last = added; });
      run.slice(after.length).forEach((node) => { const list = node.parentElement; node.remove(); if (/^(UL|OL)$/.test(list?.tagName) && !list.children.length) list.remove(); });
      nodes = leaves(root); from = Math.max(0, at + after.length); done += 1;
    } else {
      let at = previous ? find(previous, Math.max(0, from - 1)) : -1, place = "after";
      if (at < 0 && next) { at = find(next, from); place = "before"; }
      if (at < 0) { kept += 1; continue; }
      const model = nodes[at], shape = /^H\d$/.test(model.tagName) ? document.createElement("p") : model.cloneNode(false); shape.removeAttribute("id");
      let last = model;
      after.forEach((line, i) => { const added = shape.cloneNode(false); write(added, line); if (place === "before" && i === 0) model.before(added); else last.after(added); last = added; });
      nodes = leaves(root); from = at + after.length; done += 1;
    }
  }
  return { done, kept };
}

/** Écrit les passages dans le vrai document. */
export function commitHunks(root, hunks) {
  const result = applyHunks(root, hunks);
  root.querySelectorAll("[data-live-change]").forEach((node) => node.removeAttribute("data-live-change"));
  return result;
}

let layer = null;
export function clearLivePreview() {
  if (!layer) return;
  layer.copy.remove(); layer.root.style.opacity = ""; document.body.classList.remove("is-live-preview"); layer = null;
}

/** Montre le résultat par-dessus la page, sur une copie : le document n'est jamais touché, un texte provisoire ne peut donc pas être enregistré. */
export function showLivePreview(root, hunks) {
  const scrolled = layer?.root === root; clearLivePreview();
  if (!root?.isConnected || !hunks?.length) return { done: 0, kept: 0 };
  const copy = root.cloneNode(true);
  [copy, ...copy.querySelectorAll("*")].forEach((node) => [...node.attributes].forEach(({ name }) => { if (name === "id" || name === "contenteditable" || name.startsWith("data-")) node.removeAttribute(name); }));
  const result = applyHunks(copy, hunks);
  if (!result.done) return result;
  copy.setAttribute("data-live-preview", ""); copy.setAttribute("aria-hidden", "true"); copy.classList.add("live-preview");
  const box = root.getBoundingClientRect();
  Object.assign(copy.style, { position: "absolute", top: "0", left: "0", width: `${box.width}px`, margin: "0", pointerEvents: "none", zIndex: "2" });
  root.parentElement.appendChild(copy);
  const own = copy.getBoundingClientRect(); copy.style.top = `${box.top - own.top}px`; copy.style.left = `${box.left - own.left}px`;
  root.style.opacity = "0"; document.body.classList.add("is-live-preview"); layer = { root, copy };
  const first = copy.querySelector("[data-live-change]"), seen = first?.getBoundingClientRect();
  if (seen && !scrolled && (seen.top < 120 || seen.bottom > window.innerHeight - 40)) first.scrollIntoView({ block: "center" });
  return result;
}
