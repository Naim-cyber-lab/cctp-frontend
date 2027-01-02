import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, FileText, PanelLeftClose, PanelLeftOpen, Pencil } from "lucide-react";
import { articleEnd, readBlocks } from "../utils/cctpCompare";
import { bareTitle, titleKey } from "../utils/chapterSuggestions";
import { PanelResizer, useFolds, usePanelOpen, usePanelWidth } from "./SidePanel";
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

const OUTLINE = { initial: 340, min: 220, max: 560 };
/** Titre tel qu'écrit, séparé de son numéro. Rien n'est inventé : un titre sans numéro reste sans numéro. */
const numberOf = (text, title) => { const whole = String(text || "").trim(), at = title ? whole.lastIndexOf(title) : -1; return at > 0 ? whole.slice(0, at).replace(/[\s–—:-]+$/, "") : ""; };

/** Cadre commun aux sommaires de la rédaction et du document final : largeur réglable, masquable, chapitres repliables, article lu mis en évidence. */
function OutlinePanel({ rows, active, memory, subtitle, className = "", onGo, action, partAttr, ...rest }) {
  const [open, setOpen] = usePanelOpen("calepin.sommaire"), size = usePanelWidth("calepin.sommaire.largeur", OUTLINE), folds = useFolds(`calepin.sommaire.plis.${memory}`, rows), list = useRef(null);
  const current = folds.shown.filter((row) => !row.hidden && row.index <= active).at(-1)?.index ?? -1;   // chapitre replié : c'est lui qui est mis en évidence
  useEffect(() => { const box = list.current, node = box?.querySelector("[aria-current]"); if (node && (node.offsetTop < box.scrollTop || node.offsetTop + node.offsetHeight > box.scrollTop + box.clientHeight)) box.scrollTop = node.offsetTop - box.clientHeight / 3; }, [current, open]);
  return <aside className={`cv-outline ${className}${open ? "" : " is-closed"}`} style={{ "--outline-width": `${size.width}px` }} aria-label="Sommaire" {...rest}>
    <div className="cv-outline-head">{open && <><b>Sommaire</b>{subtitle && <span>{subtitle}</span>}{folds.parents.length > 0 && <button type="button" data-outline-fold-all aria-label={folds.allClosed ? "Tout déplier" : "Tout replier"} title={folds.allClosed ? "Tout déplier" : "Tout replier"} onClick={folds.toggleAll}>{folds.allClosed ? <ChevronsUpDown size={16} /> : <ChevronsDownUp size={16} />}</button>}</>}
      <button type="button" aria-expanded={open} data-lot-outline-toggle aria-label={open ? "Masquer le sommaire" : "Afficher le sommaire"} title={open ? "Masquer le sommaire" : "Afficher le sommaire"} onClick={() => setOpen(!open)}>{open ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}</button></div>
    {open && <ul ref={list}>{folds.shown.map((row) => !row.hidden && <li key={row.id} className={row.parent ? "is-parent" : ""} style={{ "--depth": Math.min(4, row.depth) }}>
      {row.parent ? <button type="button" className="cv-fold" data-outline-fold aria-expanded={!row.closed} aria-label={`${row.closed ? "Déplier" : "Replier"} : ${row.title}`} onClick={() => folds.toggle(row.id)}>{row.closed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}</button> : <i className="cv-fold" aria-hidden="true" />}
      <button type="button" className="cv-article" aria-current={row.index === current ? "true" : undefined} {...{ [row.lot ? "data-toc-link" : partAttr]: "" }} onClick={(event) => onGo(row, event)}>{row.number && <small>{row.number}</small>}<span>{row.title}</span></button>{action?.(row)}</li>)}</ul>}
    {open && <PanelResizer {...size} label="Largeur du sommaire" />}
  </aside>;
}
/** Hauteur de lecture : un tiers de l'écran, puis elle descend en approchant de la fin, sinon les derniers articles ne seraient jamais atteints. */
function readingLine(node) {
  const line = Math.max(140, window.innerHeight * 0.35); let box = node?.parentElement;
  while (box && !(box.scrollHeight > box.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  box = box || document.scrollingElement;
  const room = box.scrollHeight - box.clientHeight, left = room - box.scrollTop, bottom = box === document.scrollingElement ? window.innerHeight : box.getBoundingClientRect().bottom;
  return room > 1 ? Math.max(line, bottom - left) : line;
}
/** Dernière ligne du sommaire dont le titre est passé sous le haut de l'écran. */
function useReading(rows, nodeOf) {
  const [active, setActive] = useState(-1), until = useRef(0);   // un article choisi dans le sommaire reste désigné pendant que la page s'y rend
  useEffect(() => {
    let frame = 0;
    const follow = () => { if (Date.now() < until.current) return; cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { const top = readingLine(rows.length ? nodeOf(rows[0]) : null); let now = -1; rows.forEach((row, index) => { const node = nodeOf(row); if (node?.isConnected && node.getBoundingClientRect().top <= top) now = index; }); setActive(now < 0 && rows.length ? 0 : now); }); };
    follow(); window.addEventListener("scroll", follow, true);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("scroll", follow, true); };
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps
  return [active, (index) => { until.current = Date.now() + 1200; setActive(index); }];
}

/** Sommaire du lot. `signature` : relu quand le texte change. `memory` : ce qui identifie le lot pour retenir les chapitres repliés. */
export function LotOutline({ getRoot, works, signature, memory, onOpenWork }) {
  const [rows, setRows] = useState([]), names = works.map((work) => `${work.id}:${nameOf(work)}`).join("|");
  const look = () => { const seen = {}, found = articlesIn(getRoot(), works), top = Math.min(...found.map((row) => row.level)); setRows(found.map((row) => { const key = titleKey(row.title); seen[key] = (seen[key] || 0) + 1; return { ...row, id: `${key}#${seen[key]}`, depth: row.level - top, number: numberOf(row.text, row.title) }; })); };
  // tout de suite à l'ouverture (sa place ne décale pas la page ensuite), puis après chaque pause de saisie
  useEffect(() => { if (!rows.length) { look(); return undefined; } const timer = setTimeout(look, 250); return () => clearTimeout(timer); }, [signature, names]); // eslint-disable-line react-hooks/exhaustive-deps
  const [active, choose] = useReading(rows, (row) => row.element);
  if (!rows.length) return null;
  return <OutlinePanel data-lot-outline rows={rows} active={active} memory={memory} partAttr="data-outline-article" onGo={(row) => { choose(row.index); row.element.scrollIntoView({ block: "start", behavior: "smooth" }); }}
    action={(row) => (row.workId || row.past || row.reused) && onOpenWork && <button type="button" className="cv-edit" data-outline-work={row.workId || row.past || ""} aria-label={`Modifier l’ouvrage : ${row.title}`} title="Modifier l’ouvrage" onClick={() => onOpenWork(row)}><Pencil size={14} /></button>} />;
}

/** Sommaire du document final : tous les lots, avec leurs articles. `lots` : [{ id, number, title, parts: [{ id, number, title, depth }] }]. */
export function FinalOutline({ lots, subtitle, memory, onGo }) {
  const signature = JSON.stringify(lots), rows = useMemo(() => lots.flatMap((lot) => [{ id: lot.id, lot: true, number: lot.number, title: lot.title, level: 0, depth: 0 }, ...lot.parts.map((part) => ({ ...part, level: Math.max(1, part.depth), depth: Math.max(1, part.depth) }))]), [signature]); // eslint-disable-line react-hooks/exhaustive-deps
  const [active, choose] = useReading(rows, (row) => document.getElementById(row.id));
  return <OutlinePanel className="outline" data-final-outline rows={rows} active={active} memory={memory} subtitle={subtitle} partAttr="data-outline-part" onGo={(row, event) => { choose(row.index); onGo(event, row.id, row.number, row.title); }} />;
}

/** Article sous les yeux : celui du curseur s'il est à l'écran, sinon le dernier dont le titre est dans la partie haute de la fenêtre. */
export function articleInView(root, works) {
  const selection = document.getSelection(), node = selection?.rangeCount ? selection.anchorNode : null, caret = node && node !== root && root.contains(node) ? (node.nodeType === 3 ? node.parentElement : node) : null, place = caret?.getBoundingClientRect();
  const typing = place && place.bottom > 0 && place.top < window.innerHeight;
  let found = null;
  for (const row of articlesIn(root, works)) { if (typing ? row.element.contains(caret) || row.element.compareDocumentPosition(caret) & Node.DOCUMENT_POSITION_FOLLOWING : row.element.getBoundingClientRect().top < window.innerHeight * 0.6) found = row; else break; }
  return found;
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
