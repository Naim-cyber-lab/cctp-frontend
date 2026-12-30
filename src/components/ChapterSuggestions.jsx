import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Lightbulb, Plus, Undo2, X } from "lucide-react";
import { getChapterReuseSources, getReuseContent } from "../api/client";
import { alignBlocks, articleEnd, naturalPlace, readBlocks, sourceBlocks } from "../utils/cctpCompare";
import { missingArticles, titleKey, usualArticles } from "../utils/chapterSuggestions";
import { renumberArticles } from "../utils/renumberArticles";
import { markLeftovers } from "../utils/reuseLeftovers";
import "../chapter-suggestions.css";

const read = (key) => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* mémoire du navigateur indisponible */ } };
const FEW = 6;
const sameList = (a, b) => a.length === b.length && a.every((item, i) => item === b[i]);

/** Bandeau au-dessus de la page : les articles que l'agence écrit d'habitude dans ce lot et qui manquent ici. */
export function ChapterSuggestions({ cctpId, chapterId, chapterNumber = 1, identity, getRoot, enabled, onChange, onUndo }) {
  const memory = `suggestions:${cctpId}:${chapterId}`;
  const [usual, setUsual] = useState(null), [missing, setMissing] = useState([]), [dismissed, setDismissed] = useState(() => read(memory) || []);
  const [open, setOpen] = useState(false), [shown, setShown] = useState(""), [picked, setPicked] = useState({}), [busy, setBusy] = useState(""), [error, setError] = useState(""), [done, setDone] = useState(null), [all, setAll] = useState(false);
  const strip = useRef(null);
  const live = useRef({}); live.current = { getRoot, onChange, onUndo, usual, done, chapterNumber };
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { setDismissed(read(memory) || []); setUsual(null); setMissing([]); setDone(null); setOpen(false); setAll(false); }, [memory]);

  // demandé une seule fois, quand la page est déjà utilisable : ne retarde ni l'ouverture ni la frappe
  useEffect(() => {
    if (!enabled || usual) return undefined;
    let current = true;
    const timer = setTimeout(() => getChapterReuseSources(cctpId, chapterId).then((sources) => current && setUsual(usualArticles(sources)), () => {}), 900);
    return () => { current = false; clearTimeout(timer); };
  }, [enabled, usual, cctpId, chapterId]);

  const refresh = useCallback(() => {
    const page = live.current.getRoot(), { usual: known, done: last } = live.current;
    if (!page || !known) return;
    const next = missingArticles(known.articles, readBlocks(page));
    setMissing((previous) => (sameList(previous, next) ? previous : next));
    if (last && page.innerHTML !== last.html) setDone(null);   // le texte a changé : « Annuler » ne porterait plus sur cet ajout
  }, []);
  useEffect(() => {
    const page = enabled && usual?.articles.length ? getRoot() : null;
    if (!page) return undefined;
    refresh();
    let timer;
    const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(refresh, 500); });
    observer.observe(page, { childList: true, subtree: true, characterData: true });
    return () => { clearTimeout(timer); observer.disconnect(); };
  }, [enabled, usual, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => missing.filter((item) => !dismissed.includes(item.key)), [missing, dismissed]);
  const hidden = missing.length - list.length;
  const keep = (next) => { setDismissed(next); write(memory, next); };
  const versionOf = (item) => item.versions[(picked[item.key] || 0) % item.versions.length];

  const add = async (item) => {
    const version = versionOf(item), { source } = version;
    setBusy(item.key); setError("");
    try {
      let blocks = [];
      const find = () => blocks.findIndex((block, i) => block.level && titleKey(block.text) === version.key && articleEnd(blocks, i) > i + 1);
      const found = await getReuseContent(cctpId, { type: source.type, id: source.id, chapterId });
      if (!alive.current) return;
      blocks = sourceBlocks(found.html);
      if (find() < 0) blocks = sourceBlocks("", found.content || source.content);
      const at = find(), page = live.current.getRoot();
      if (at < 0 || !page?.isConnected) throw new Error("Cet article n’est plus dans l’ancien CCTP.");
      const local = readBlocks(page), place = naturalPlace(blocks, local, alignBlocks(blocks, local), at);
      const nodes = blocks.slice(at, articleEnd(blocks, at)).map((block) => {
        const copy = document.importNode(block.element, true);
        copy.setAttribute("data-reuse-from", `Repris de « ${source.title} » le ${new Date().toLocaleDateString("fr-FR")}`);
        const text = block.level && document.createTreeWalker(copy, NodeFilter.SHOW_TEXT).nextNode();
        if (text) text.data = text.data.replace(/^(\s*)\d+[A-Za-z]?(?=\.)/, (_, space) => space + Math.max(1, Number(live.current.chapterNumber) || 1));
        return copy;
      });
      const target = place && local[place.index]?.element;
      if (target) target[place.where === "before" ? "before" : "after"](...nodes); else page.append(...nodes);
      const shifted = renumberArticles(page, nodes);
      markLeftovers(page, nodes, found.identity || { name: source.title }, identity);
      live.current.onChange();
      setDone({ title: item.title, shifted, html: page.innerHTML });
      const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      nodes[0].scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
      nodes.slice(0, 60).forEach((node) => node.animate?.([{ backgroundColor: "#bfe9cc" }, { backgroundColor: "#bfe9cc", offset: 0.5 }, { backgroundColor: "transparent" }], { duration: 2200 }));
      refresh();
    } catch (reason) { if (alive.current) setError(reason.message || "L’article n’a pas pu être ajouté."); }
    finally { if (alive.current) setBusy(""); }
  };
  const undo = () => { live.current.onUndo(); setDone(null); };

  const visible = Boolean(enabled && usual && (list.length || done || (open && hidden)));
  // la page descend ou remonte avec le bandeau : les crayons flottants se replacent en face de leur passage
  useEffect(() => {
    const again = () => window.dispatchEvent(new Event("resize"));
    if (!visible || !strip.current || typeof ResizeObserver === "undefined") { again(); return undefined; }
    const observer = new ResizeObserver(again);
    observer.observe(strip.current);
    return () => observer.disconnect();
  }, [visible]);

  if (!visible) return null;
  const first = list[0], many = (n) => `${n} article${n > 1 ? "s" : ""}`;
  return (
    <section ref={strip} className="sgt" data-suggestions aria-label="Articles habituels de l’agence">
      <div className="sgt-bar" aria-live="polite">
        <Lightbulb size={17} aria-hidden="true" />
        {done
          ? <p data-suggestion-done><b>« {done.title} » ajouté à sa place.</b>{done.shifted > 0 && <span>La numérotation qui suit a été décalée.</span>}</p>
          : first
            ? <p><b>{list.length > 1 ? `${many(list.length)} que vous écrivez d’habitude manquent ici` : "Un article que vous écrivez d’habitude manque ici"}</b><span>{first.title}{list.length > 1 ? `, ${list[1].title}${list.length > 2 ? "…" : ""}` : ""}</span></p>
            : <p><b>Tous les articles proposés sont écartés</b></p>}
        {done && <button type="button" data-suggestion-undo onClick={undo}><Undo2 size={14} /> Annuler</button>}
        {(list.length > 0 || open) && <button type="button" className="sgt-open" data-suggestions-open aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Replier" : done ? `Encore ${list.length}` : "Voir"} <ChevronDown size={14} /></button>}
      </div>
      {open && (
        <div className="sgt-list">
          {error && <p role="alert">{error}</p>}
          <ul>
            {(all ? list : list.slice(0, FEW)).map((item) => {
              const version = versionOf(item), at = item.versions.indexOf(version), more = shown === item.key;
              const turn = (step) => setPicked({ ...picked, [item.key]: (at + step + item.versions.length) % item.versions.length });
              return (
                <li key={item.key} data-suggestion>
                  <div className="sgt-title"><b>{item.title}</b><small>Dans {item.count} de vos {usual.total} derniers CCTP</small></div>
                  <button type="button" className={`sgt-text${more ? " is-open" : ""}`} aria-expanded={more} title={more ? "Réduire" : "Lire tout l’article"} onClick={() => setShown(more ? "" : item.key)}>
                    {(more ? version.lines : version.lines.slice(0, 2)).map((line, i) => <span key={i}>{line}</span>)}
                  </button>
                  <div className="sgt-actions">
                    <span className="sgt-version">
                      {item.versions.length > 1 && <button type="button" aria-label="Version précédente" onClick={() => turn(-1)}><ChevronLeft size={15} /></button>}
                      <small data-suggestion-version title={version.source.title}>{item.versions.length > 1 ? `${at + 1}/${item.versions.length} · ` : "De "}{version.source.title}</small>
                      {item.versions.length > 1 && <button type="button" aria-label="Version suivante" data-suggestion-next onClick={() => turn(1)}><ChevronRight size={15} /></button>}
                    </span>
                    <button type="button" data-suggestion-dismiss title="Ne plus proposer cet article dans ce CCTP" onClick={() => keep([...dismissed, item.key])}><X size={14} /> Pas ici</button>
                    <button type="button" className="sgt-add" data-suggestion-add disabled={Boolean(busy)} onClick={() => add(item)}><Plus size={14} /> {busy === item.key ? "Ajout…" : "Ajouter"}</button>
                  </div>
                </li>
              );
            })}
          </ul>
          {!all && list.length > FEW && <button type="button" className="sgt-again" data-suggestions-all onClick={() => setAll(true)}>Voir {list.length - FEW > 1 ? `les ${list.length - FEW} autres articles` : "l’autre article"}</button>}
          {hidden > 0 && <button type="button" className="sgt-again" data-suggestions-again onClick={() => keep([])}>Revoir {hidden > 1 ? `les ${hidden} articles écartés` : "l’article écarté"}</button>}
        </div>
      )}
    </section>
  );
}
