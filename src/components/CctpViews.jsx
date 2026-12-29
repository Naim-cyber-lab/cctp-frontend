import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, FileText, Pencil } from "lucide-react";
import { articleEnd, readBlocks } from "../utils/cctpCompare";
import { bareTitle, titleKey } from "../utils/chapterSuggestions";
import "../cctp-views.css";

const VIEWS = [["draft", "Lots de travaux"], ["assistant", "Rédaction"], ["preview", "Document final"]];
/** CCTP-UX-08 : les trois vues du CCTP, toujours au même endroit. */
export function CctpViews({ view, onView, onHover, children }) {
  return <div className="cv" data-cctp-views><nav aria-label="Vues du CCTP">{VIEWS.map(([id, label]) => <button key={id} type="button" data-cctp-view={id} aria-current={view === id ? "page" : undefined} onClick={() => onView(id)} onMouseEnter={() => onHover?.(id)} onFocus={() => onHover?.(id)}>{label}</button>)}</nav>{children}</div>;
}

const nameOf = (work) => String(work.answers?.["Q-W01"] || work.label || "");
/** Articles de la page : titre, élément, niveau, ouvrage du questionnaire ou ancien ouvrage inséré qui l'a produit. Deux ouvrages de même nom sont associés dans l'ordre. */
export function articlesIn(root, works = []) {
  const blocks = readBlocks(root), left = works.map((work) => ({ id: work.id, key: titleKey(nameOf(work)) }));
  return blocks.flatMap((block, index) => {
    if (!block.level) return [];
    const key = titleKey(block.text), at = left.findIndex((work) => work.key && work.key === key), work = at >= 0 ? left.splice(at, 1)[0] : null;
    return [{ element: block.element, title: bareTitle(block.text), text: block.text, level: block.level, workId: work?.id || null, past: work ? null : block.element.getAttribute("data-past-work"), reused: work ? null : block.element.getAttribute("data-reuse-from"), end: () => blocks.slice(index + 1, articleEnd(blocks, index)).map((one) => one.element) }];
  });
}
export const findArticle = (root, works, target) => { const rows = articlesIn(root, works); return rows.find((row) => target.workId && row.workId === target.workId) || rows.find((row) => target.title && titleKey(row.title) === titleKey(target.title)) || null; };
/** Montre l'article dès qu'il est dans la page (elle peut encore se charger). */
export function showArticle(getRoot, works, target) {
  let tries = 0, timer = 0;
  const look = () => { const found = findArticle(getRoot(), works, target); if (found) { found.element.scrollIntoView({ block: "center" }); found.element.animate?.([{ backgroundColor: "#ffe99a" }, { backgroundColor: "#ffe99a", offset: 0.6 }, { backgroundColor: "transparent" }], 2400); /* sans toucher au texte enregistré */ } else if (++tries < 25) timer = setTimeout(look, 160); };
  timer = setTimeout(look, 60); return () => clearTimeout(timer);
}

const useOutside = (open, box, close) => useEffect(() => {
  if (!open) return undefined;
  const away = (event) => { if (!box.current?.contains(event.target)) close(); };
  document.addEventListener("pointerdown", away); return () => document.removeEventListener("pointerdown", away);
}, [open]); // eslint-disable-line react-hooks/exhaustive-deps

/** Sommaire repliable du lot. L'article à l'écran est mis en évidence. `signature` : relu quand le texte change. */
export function LotOutline({ title, getRoot, works, signature, onOpenWork }) {
  const [rows, setRows] = useState([]), [active, setActive] = useState(-1), [open, setOpen] = useState(() => { try { return localStorage.getItem("calepin.sommaire") !== "0"; } catch { return true; } });
  const names = works.map((work) => `${work.id}:${nameOf(work)}`).join("|"), list = useRef(null);
  // tout de suite à l'ouverture (sa place ne décale pas la page ensuite), puis après chaque pause de saisie
  useEffect(() => { if (!rows.length) { setRows(articlesIn(getRoot(), works)); return undefined; } const timer = setTimeout(() => setRows(articlesIn(getRoot(), works)), 250); return () => clearTimeout(timer); }, [signature, names]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let frame = 0;
    const follow = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { const top = Math.max(140, window.innerHeight * 0.35); let now = -1; rows.forEach((row, index) => { if (row.element.isConnected && row.element.getBoundingClientRect().top <= top) now = index; }); setActive(now < 0 && rows.length ? 0 : now); }); };
    follow(); window.addEventListener("scroll", follow, true);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", follow, true); };
  }, [rows]);
  useEffect(() => { const box = list.current, node = box?.querySelector("[aria-current]"); if (node && (node.offsetTop < box.scrollTop || node.offsetTop + node.offsetHeight > box.scrollTop + box.clientHeight)) box.scrollTop = node.offsetTop - box.clientHeight / 3; }, [active]);
  const turn = () => { setOpen(!open); try { localStorage.setItem("calepin.sommaire", open ? "0" : "1"); } catch { /* préférence non gardée */ } };
  if (!rows.length) return null;
  return <aside className={`cv-outline ${open ? "" : "is-closed"}`} data-lot-outline>
    <button type="button" className="cv-outline-head" aria-expanded={open} data-lot-outline-toggle onClick={turn}><b>Sommaire</b>{open && <span>{title}</span>}<ChevronDown size={16} aria-hidden="true" /></button>
    {open && <ul ref={list}>{rows.map((row, index) => <li key={index} style={{ "--depth": Math.min(3, Math.max(0, row.level - 1)) }}>
      <button type="button" aria-current={index === active ? "true" : undefined} data-outline-article onClick={() => row.element.scrollIntoView({ block: "start", behavior: "smooth" })}>{row.title}</button>
      {(row.workId || row.past || row.reused) && onOpenWork && <button type="button" className="cv-edit" data-outline-work={row.workId || row.past || ""} aria-label={`Modifier l’ouvrage : ${row.title}`} title="Modifier l’ouvrage" onClick={() => onOpenWork(row)}><Pencil size={14} /></button>}</li>)}</ul>}
  </aside>;
}

/** Actions de l'article survolé ou contenant le curseur : modifier l'ouvrage, passer à l'autre vue. `actions(article)` renvoie [{ id, label, icon, run }]. */
export function ArticleTools({ getRoot, works, actions }) {
  const [place, setPlace] = useState(null), box = useRef(null), latest = useRef({}); latest.current = { works, actions, getRoot };
  const show = useCallback((node) => {
    const root = latest.current.getRoot(node);
    if (!root || !root.contains(node)) return;
    const rows = articlesIn(root, latest.current.works(root)); let found = null;
    for (const row of rows) { if (row.element === node || row.element.contains(node) || row.element.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) found = row; else break; }
    const items = found ? latest.current.actions(found, root) : [];
    if (!items.length) { setPlace(null); return; }
    const rect = found.element.getBoundingClientRect(), limit = root.getBoundingClientRect();
    if (rect.bottom < 90 || rect.top > window.innerHeight - 20) { setPlace(null); return; }
    setPlace({ top: rect.top - 5, right: Math.max(12, window.innerWidth - limit.right + 10), items, title: found.title });
  }, []);
  useEffect(() => {
    let timer = 0, back = 0, last = null;
    const over = (event) => { last = event.target; if (box.current?.contains(event.target)) { clearTimeout(timer); return; } const heading = event.target; clearTimeout(timer); timer = setTimeout(() => { const root = latest.current.getRoot(heading); if (root?.contains(heading)) show(heading); else setPlace(null); }, 140); };
    const caret = () => { const node = document.getSelection()?.anchorNode; const at = node?.nodeType === 3 ? node.parentElement : node; if (at && latest.current.getRoot(at)?.contains(at)) show(at); };
    // pendant le défilement les boutons s'effacent, puis reviennent sur l'article resté sous la souris
    const hide = () => { setPlace(null); clearTimeout(back); back = setTimeout(() => { if (last?.isConnected && latest.current.getRoot(last)?.contains(last)) show(last); }, 220); };
    document.addEventListener("mouseover", over); document.addEventListener("keyup", caret); window.addEventListener("scroll", hide, true); window.addEventListener("resize", hide);
    return () => { clearTimeout(timer); clearTimeout(back); document.removeEventListener("mouseover", over); document.removeEventListener("keyup", caret); window.removeEventListener("scroll", hide, true); window.removeEventListener("resize", hide); };
  }, [show]);
  return place && createPortal(<div ref={box} className="cv-tools" data-article-tools role="group" aria-label={`Actions : ${place.title}`} style={{ top: place.top, right: place.right }}>{place.items.map((item) => <button key={item.id} type="button" data-article-action={item.id} title={item.label} onMouseDown={(event) => event.preventDefault()} onClick={() => { setPlace(null); item.run(); }}>{item.id === "work" ? <Pencil size={14} aria-hidden="true" /> : <FileText size={14} aria-hidden="true" />}{item.label}</button>)}</div>, document.body);
}

/** « Mes réponses » : le questionnaire, et les passages qu'il a écrits. */
export function AnswersMenu({ count, onQuestionnaire, onPassages, disabled, analyze }) {
  const [open, setOpen] = useState(false), box = useRef(null);
  useOutside(open, box, () => setOpen(false));
  return <div className="cv-answers" ref={box}><button type="button" className="secondary" data-editor-questionnaire data-analyze-documents={analyze ? "" : undefined} disabled={disabled} onClick={onQuestionnaire}>Mes réponses</button>
    {count > 0 && <><button type="button" className="secondary cv-more" aria-label="Autres actions sur mes réponses" aria-haspopup="menu" aria-expanded={open} data-answers-more onClick={() => setOpen(!open)}><ChevronDown size={15} /></button>
      {open && <div className="sel-bar-menu row-more-menu editor-more-menu" role="menu"><button type="button" role="menuitem" data-trace-toggle onClick={() => { setOpen(false); onPassages(); }}>Voir les passages écrits avec mes réponses (<b data-trace-count>{count}</b>)</button></div>}</>}</div>;
}
