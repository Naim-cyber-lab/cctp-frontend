// Identité stable des contrôles : data-control-id est posé à partir du registre produit (libellé unique → controlId).
// Les libellés partagés par plusieurs contrôles restent sans identifiant : l'assistant les départage par la page (jamais de devinette).
import registry from "../data/controlRegistry.json";

const SELECTOR = "button,[role=tab],[role=menuitem],a[href],select,summary,[role=button]";
const fold = (text) => String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const unmatched = new Map();

function tag(root) {
  const nodes = root.nodeType === 1 ? [root, ...root.querySelectorAll(SELECTOR)] : [];
  for (const el of nodes) {
    if (!el.matches?.(SELECTOR) || el.hasAttribute("data-control-id") || el.closest(".site-assistant")) continue;
    const label = fold(el.getAttribute("aria-label") || el.getAttribute("title") || el.textContent).slice(0, 120);
    if (!label) continue;
    const id = registry[label];
    if (id) el.setAttribute("data-control-id", id); else unmatched.set(label, (unmatched.get(label) || 0) + 1);
  }
}

export function installControlIds() {
  if (typeof document === "undefined" || window.__controlIdsInstalled) return () => {};
  window.__controlIdsInstalled = true;
  let queued = false;
  const pending = new Set();
  const flush = () => { queued = false; pending.forEach((node) => { if (node.isConnected) tag(node); }); pending.clear(); };
  const observer = new MutationObserver((records) => {
    records.forEach((record) => record.addedNodes.forEach((node) => node.nodeType === 1 && pending.add(node)));
    if (!queued && pending.size) { queued = true; setTimeout(flush, 50); }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  tag(document.body);
  // couverture : libellés rendus sans identifiant (à comparer au registre avant une release)
  window.__controlCoverage = () => ({ matched: document.querySelectorAll("[data-control-id]").length, unmatched: [...unmatched.entries()].sort((a, b) => b[1] - a[1]) });
  return () => { observer.disconnect(); window.__controlIdsInstalled = false; };
}
