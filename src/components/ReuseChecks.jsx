import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, TriangleAlert } from "lucide-react";
import { CHECK, KINDS, rangesOf, readChecks, writeChecks } from "../utils/reuseLeftovers";
import "../chapter-suggestions.css";

const NAMES = ["reuse-check", "reuse-check-current"];
const paint = (name, ranges, priority) => {
  if (typeof Highlight === "undefined" || !CSS.highlights) return;
  if (!ranges.length) { CSS.highlights.delete(name); return; }
  const highlight = new Highlight(...ranges); highlight.priority = priority; CSS.highlights.set(name, highlight);
};
const same = (a, b) => a.length === b.length && a.every((item, i) => item.term === b[i].term && item.kind === b[i].kind && item.count === b[i].count);

/** Bandeau « à vérifier » : ce qui, dans le texte repris, semble venir de l'ancien chantier. Rien n'est ajouté au texte : le surlignage n'existe qu'à l'écran. */
export function ReuseChecks({ getRoot, enabled, identity, onChange }) {
  const [items, setItems] = useState([]), [current, setCurrent] = useState(0);
  const strip = useRef(null), live = useRef({}); live.current = { getRoot, onChange, current };

  /** Un point par terme, avec tous ses emplacements ; un terme effacé ou corrigé par l'utilisateur disparaît de lui-même. */
  const scan = useCallback(() => {
    const page = live.current.getRoot(), found = new Map();
    page?.querySelectorAll(`[${CHECK}]`).forEach((element) => readChecks(element).forEach(([kind, term, whole]) => {
      const ranges = rangesOf(element, term), key = term.toLocaleLowerCase("fr");
      if (!ranges.length) return;
      const item = found.get(key) || { kind, term, whole: Boolean(whole), places: [] };
      item.places.push(...ranges.map((range) => ({ element, range }))); found.set(key, item);
    }));
    return [...found.values()];
  }, []);
  const refresh = useCallback(() => {
    const found = scan(), next = found.map(({ kind, term, whole, places }) => ({ kind, term, whole, count: places.length }));
    const at = Math.min(live.current.current, Math.max(0, next.length - 1));
    setItems((previous) => (same(previous, next) ? previous : next)); setCurrent(at);
    paint(NAMES[0], found.flatMap((item) => item.places.map((place) => place.range)), 4);
    paint(NAMES[1], (found[at]?.places || []).map((place) => place.range), 5);
  }, [scan]);
  useEffect(() => {
    const page = enabled ? getRoot() : null;
    if (!page) { setItems([]); NAMES.forEach((name) => paint(name, [])); return undefined; }
    refresh();
    let timer;
    const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(refresh, 250); });
    observer.observe(page, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: [CHECK] });
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [enabled, refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (enabled) refresh(); }, [current, enabled, refresh]);
  useEffect(() => () => NAMES.forEach((name) => paint(name, [])), []);
  const visible = enabled && items.length > 0;
  useEffect(() => {   // les crayons flottants suivent la page quand le bandeau apparaît ou disparaît
    const again = () => window.dispatchEvent(new Event("resize"));
    if (!visible || typeof ResizeObserver === "undefined") { again(); return undefined; }
    const observer = new ResizeObserver(again); observer.observe(strip.current);
    return () => observer.disconnect();
  }, [visible]);
  if (!visible) return null;

  const item = items[Math.min(current, items.length - 1)];
  const show = (index) => {
    const at = (index + items.length) % items.length, place = scan()[at]?.places[0];
    setCurrent(at);
    if (!place) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    place.range.startContainer.parentElement.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
    // le mot est sélectionné : il suffit de taper pour le remplacer
    live.current.getRoot().focus({ preventScroll: true });
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(place.range);
  };
  const settle = (terms, value = null) => {
    const page = live.current.getRoot();
    scan().filter((entry) => terms.includes(entry.term)).forEach((entry) => {
      if (value !== null) [...entry.places].reverse().forEach(({ range }) => { range.deleteContents(); range.insertNode(document.createTextNode(value)); });
    });
    const keys = terms.map((term) => term.toLocaleLowerCase("fr"));
    page.querySelectorAll(`[${CHECK}]`).forEach((element) => { if (value !== null) element.normalize(); writeChecks(element, readChecks(element).filter(([, term]) => !keys.includes(term.toLocaleLowerCase("fr")) && rangesOf(element, term).length)); });
    live.current.onChange(); refresh();
  };
  const own = String({ name: identity?.name, client: identity?.client, place: identity?.place }[item.kind] || "").trim();
  return (
    <section ref={strip} className="sgt sgt-check" data-reuse-checks aria-label="À vérifier dans le texte repris">
      <div className="sgt-bar">
        <TriangleAlert size={17} aria-hidden="true" />
        <p aria-live="polite"><b>À vérifier dans le texte repris</b>
          <button type="button" className="sgt-term" data-check-show title="Aller à cet endroit" onClick={() => show(current)}>« {item.term} »</button>
          <span>{KINDS[item.kind]}{item.count > 1 ? `, ${item.count} fois` : ""}</span></p>
        {items.length > 1 && <span className="sgt-steps">
          <button type="button" aria-label="Point précédent" onClick={() => show(current - 1)}><ChevronLeft size={15} /></button>
          <small data-check-count>{Math.min(current, items.length - 1) + 1} sur {items.length}</small>
          <button type="button" aria-label="Point suivant" data-check-next onClick={() => show(current + 1)}><ChevronRight size={15} /></button>
        </span>}
        {item.whole && own && own.length <= 60 && <button type="button" data-check-replace title={`Remplacer par « ${own} »`} onClick={() => settle([item.term], own)}><span>Mettre « {own} »</span></button>}
        <button type="button" data-check-ok title="Garder ce texte tel quel" onClick={() => settle([item.term])}><Check size={14} /> C’est bon</button>
        {items.length > 1 && <button type="button" className="sgt-all" data-check-all onClick={() => settle(items.map((entry) => entry.term))}>Tout est bon</button>}
      </div>
    </section>
  );
}
