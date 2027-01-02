import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, CalendarRange, ChevronDown, ChevronRight, ClipboardPaste, Columns3, Copy, CopyPlus, FileText, GripVertical, HelpCircle, Library, ListEnd, ListFilter, ListStart, Move, Pencil, Plus, Redo2, Replace, Save, Search, SlidersHorizontal, Tag, Trash2, Undo2, X, ArrowDownToLine } from "lucide-react";
import { deletePlanningTask, getPlanningProjection } from "../api/client";
import { useThreadSummary } from "./ProjectThreads";
import { PlanningUnmatchedLines } from "./PlanningUnmatchedLines";
import { PrestationEditor } from "./PrestationEditor";
import { PrestationPicker } from "./PrestationPicker";
import { SaveReferenceModal } from "./DevisPlatrerie";
import { DpgfLinePanel } from "./DpgfLinePanel";
import { pendingRule } from "./DpgfRulePanel";
import { BULK, BulkDialog, DeleteDialog, PasteDialog } from "./DpgfDialogs";
import { MoveDialog, ReplaceDialog, useGridDrag } from "./DpgfMove";
import { DpgfRow } from "./DpgfRow";
import { openTarget } from "../utils/openDeliverable";
import { FIELD, FREE, cellText, chaptersOf, isCheck, isTodo, lockOf, many, parseTable, placeChapter, placeNew, placeRows, planPaste, sum, toTable } from "../utils/dpgfGrid";
import "../dpgf-grid.css";

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const COLS = { num: ["N°", 58], name: ["Désignation", 300], desc: ["Description", 240], unit: ["Unité", 88], qty: ["Quantité", 96], price: ["PU HT", 110], total: ["Total HT", 124], status: ["Statut", 142] };
const ORDER = Object.keys(COLS), HIDEABLE = ["num", "desc", "unit", "status"], KEY = "calepin.dpgf.view";
const BLANK = { widths: {}, hidden: [], order: [], loose: false };   // loose : la désignation ne reste pas figée
const GRIP = 54;
const readView = () => { try { return { ...BLANK, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return BLANK; } };
const fold = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Petite fenêtre sous un bouton : se ferme d'un clic ailleurs ou avec Échap. */
function Popover({ icon: Icon, label, badge, children, ...rest }) {
  const [open, setOpen] = useState(false), box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const out = (event) => !box.current?.contains(event.target) && setOpen(false), esc = (event) => { if (event.key === "Escape") { event.stopPropagation(); setOpen(false); box.current?.querySelector("button")?.focus(); } };
    document.addEventListener("mousedown", out, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("mousedown", out, true); document.removeEventListener("keydown", esc, true); };
  }, [open]);
  return <div className="dg-pop" ref={box}><button type="button" aria-haspopup="true" aria-expanded={open} {...rest} onClick={() => setOpen(!open)}><Icon size={15} /> {label}{badge > 0 && <b>{badge}</b>}</button>{open && <div className="dg-pop-body">{children}</div>}</div>;
}

/** Menu d'un poste : bouton « ⋯ », clic droit ou touche Menu. */
function RowMenu({ row, count = 1, x, y, back, items, onClose }) {
  const box = useRef(null), [at, setAt] = useState({ left: x, top: y });
  useLayoutEffect(() => { const size = box.current.getBoundingClientRect(); setAt({ left: Math.max(8, Math.min(x, window.innerWidth - size.width - 8)), top: Math.max(8, y + size.height > window.innerHeight - 8 ? Math.min(y, window.innerHeight) - size.height - 8 : y) }); box.current.querySelector("button")?.focus(); }, [x, y]);
  useEffect(() => { const out = (event) => !box.current?.contains(event.target) && onClose(); document.addEventListener("mousedown", out, true); window.addEventListener("resize", onClose); return () => { document.removeEventListener("mousedown", out, true); window.removeEventListener("resize", onClose); }; }, [onClose]);
  const key = (event) => {
    const list = [...box.current.querySelectorAll("button")], at_ = list.indexOf(document.activeElement);
    const next = { ArrowDown: list[(at_ + 1) % list.length], ArrowUp: list[(at_ - 1 + list.length) % list.length], Home: list[0], End: list.at(-1) }[event.key];
    if (next) { event.preventDefault(); next.focus(); } else if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); event.stopPropagation(); onClose(); back?.focus?.(); }
  };
  return createPortal(<div ref={box} className="dg-menu" role="menu" aria-label={`Actions du poste ${row.number}`} data-row-menu-open style={at} onKeyDown={key}><header>{count > 1 ? <b>{count} postes sélectionnés</b> : <>Poste {row.number}<b>{row.designation || "Sans désignation"}</b></>}</header>
    {items.map(([id, label, run, attrs, Icon, keys]) => id === "-" ? <hr key={label} /> : <button key={id} type="button" role="menuitem" data-row-action={id} className={id === "delete" ? "is-danger" : undefined} {...attrs} onClick={() => { onClose(); run(); }}>{Icon && <Icon size={16} aria-hidden="true" />}<span>{label}</span>{keys && <kbd>{keys}</kbd>}</button>)}</div>, document.body);
}

/** Tableur d'un lot. Les postes restent ceux de la DPGF (moteur, règles, prix) : la grille les affiche et transmet les saisies. */
export function DpgfGrid({ devis, edits, lotId, lotTitle, lots, moveLots, editable, canRead = true, onOpenWork, notes, lead }) {
  const { data, cctpId } = devis;
  const [view, setView] = useState(readView), [folded, setFolded] = useState(new Set()), [filter, setFilter] = useState("all"), [query, setQuery] = useState(""), [kinds, setKinds] = useState({ source: "", unit: "", type: "" });
  const [picked, setPicked] = useState(new Set()), [range, setRange] = useState(null), [menu, setMenu] = useState(null), [dialog, setDialog] = useState(null), [adding, setAdding] = useState(false), [editing, setEditing] = useState(null), [saving, setSaving] = useState(null), [assoc, setAssoc] = useState(null);
  const [panel, setPanel] = useState(() => { const left = lotId === "06" && pendingRule(cctpId); return left ? { key: left.lineKey, tab: "origin" } : null; }), [wanted, setWanted] = useState(null);
  const table = useRef(null), mode = useRef("nav"), extend = useRef(false), lastCheck = useRef(null), focusNext = useRef(null);
  const keepView = (next) => { setView(next); try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* préférence non gardée */ } };
  useEffect(() => { const reset = () => { keepView(BLANK); setFolded(new Set()); setFilter("all"); setQuery(""); setKinds({ source: "", unit: "", type: "" }); }; window.addEventListener("calepin:dpgf-reset-view", reset); return () => window.removeEventListener("calepin:dpgf-reset-view", reset); }, []);

  // --- lignes affichées ---
  const chapters = useMemo(() => chaptersOf(data, lotId), [data, lotId]), all = useMemo(() => chapters.flatMap((one) => one.rows), [chapters]);
  const fits = (row) => (filter === "all" || (filter === "todo" ? isTodo(row) : isCheck(row))) && (!kinds.source || (kinds.source === "manual") === row.manual) && (!kinds.unit || row.unit === kinds.unit) && (!kinds.type || row.type === kinds.type) && (!query.trim() || fold(query).split(/\s+/).filter(Boolean).every((word) => fold(`${row.number} ${row.designation} ${row.description} ${row.line.templateCode || ""}`).includes(word)));
  const filtering = filter !== "all" || Boolean(query.trim()) || Object.values(kinds).some(Boolean), held = useRef({ sign: "", keys: new Set() });
  // un poste qu'on est en train de compléter ne disparaît pas de la liste « À compléter » sous les doigts
  const sign = JSON.stringify([filter, query, kinds, lotId]); if (held.current.sign !== sign) held.current = { sign, keys: new Set(all.filter(fits).map((row) => row.key)) };
  const shown = chapters.map((chapter) => ({ ...chapter, all: chapter.rows, rows: filtering ? chapter.rows.filter((row) => fits(row) || held.current.keys.has(row.key)) : chapter.rows })).filter((chapter) => chapter.rows.length);
  const rows = shown.flatMap((chapter) => (chapter.title && folded.has(chapter.key) ? [] : chapter.rows));
  const order = useMemo(() => [...view.order.filter((col) => ORDER.includes(col)), ...ORDER.filter((col) => !view.order.includes(col))], [view.order]), cols = useMemo(() => order.filter((col) => !view.hidden.includes(col)), [order, view.hidden]), grid = cols.filter((col) => col !== "num");
  const todo = all.filter(isTodo).length, check = all.filter(isCheck).length, total = sum(all), partial = all.some((row) => row.amount === null), selected = all.filter((row) => picked.has(row.key));
  const rowAt = (key) => rows.findIndex((row) => row.key === key), byKey = (key) => all.find((row) => row.key === key);

  // --- planning et discussions ---
  const threads = useThreadSummary(cctpId), [projection, setProjection] = useState({}), [tick, setTick] = useState(0);
  useEffect(() => { let live = true; if (!cctpId || devis.saving) return undefined; getPlanningProjection(cctpId).then((result) => live && setProjection(result?.exists ? result.projection || {} : {})).catch(() => live && setProjection({})); return () => { live = false; }; }, [cctpId, devis.saving, all.length, tick]);
  const tasks = Object.fromEntries(Object.entries(projection).filter(([, one]) => one.state === "TASK" && one.task_ids?.length).map(([key, one]) => [key, one.task_ids]));

  // --- déplacement ---
  const cell = (key, col) => table.current?.querySelector(`tr[data-row="${CSS.escape(key)}"] [data-c="${col}"]`);
  const go = (key, col) => { const target = cell(key, col); if (!target) return false; target.focus({ preventScroll: true }); target.scrollIntoView({ block: "nearest", inline: "nearest" }); target.select?.(); return true; };
  useEffect(() => { if (focusNext.current && go(...focusNext.current)) focusNext.current = null; });
  const span = range && (() => { const r = [rowAt(range.key), rowAt(range.toKey)], c = [grid.indexOf(range.col), grid.indexOf(range.toCol)]; return r.includes(-1) || c.includes(-1) ? null : { r1: Math.min(...r), r2: Math.max(...r), c1: Math.min(...c), c2: Math.max(...c) }; })();
  const wide = span && (span.r1 !== span.r2 || span.c1 !== span.c2), rangeCols = wide ? grid.slice(span.c1, span.c2 + 1).join(" ") : "";
  const place = (event) => { const target = event.target.closest?.("[data-c]"), line = target?.closest("tr[data-row]"); return target && line && target.dataset.c !== "num" ? { target, key: line.dataset.row, col: target.dataset.c } : null; };

  const onFocus = (event) => { const here = place(event); if (!here || extend.current) return; mode.current = "nav"; setRange({ key: here.key, col: here.col, toKey: here.key, toCol: here.col }); if (panel && panel.key !== here.key) follow(here.key); };
  const timer = useRef(null);
  const follow = (key) => { clearTimeout(timer.current); timer.current = setTimeout(() => setWanted(key), 250); };
  useEffect(() => () => clearTimeout(timer.current), []);
  const onMouseDown = (event) => {
    const here = place(event); if (!here || event.button !== 0) return;
    if (event.shiftKey && range) { event.preventDefault(); setRange({ ...range, toKey: here.key, toCol: here.col }); return; }
    if (here.target === document.activeElement) { if (wide) setRange({ key: here.key, col: here.col, toKey: here.key, toCol: here.col }); mode.current = "edit"; } else if (here.target.matches("input")) requestAnimationFrame(() => mode.current === "nav" && here.target === document.activeElement && here.target.select());
  };
  const onMouseOver = (event) => { const here = event.buttons === 1 && range && place(event); if (!here || (here.key === range.toKey && here.col === range.toCol) || (here.key === range.key && here.col === range.col && !wide)) return; window.getSelection()?.removeAllRanges(); setRange({ ...range, toKey: here.key, toCol: here.col }); };
  const clear = () => { const cells = []; for (let r = span.r1; r <= span.r2; r += 1) for (let c = span.c1; c <= span.c2; c += 1) if (!lockOf(rows[r], grid[c]) && grid[c] !== "unit") cells.push({ key: rows[r].key, field: FIELD[grid[c]], value: ["qty", "price"].includes(grid[c]) ? null : "" }); if (cells.length) edits.apply("Contenu effacé", cells); };
  const onKeyDown = (event) => {
    const mod = event.ctrlKey || event.metaKey, letter = event.key.toLowerCase();
    if (mod && (letter === "z" || letter === "y") && editable) { event.preventDefault(); document.activeElement?.blur?.(); const here = range; (letter === "y" || event.shiftKey ? edits.redo() : edits.undo()).then(() => here && document.activeElement === document.body && go(here.key, here.col)); return; }
    if (mod && letter === "h" && editable) { event.preventDefault(); setDialog({ kind: "replace" }); return; }
    const here = place(event); if (!here || !range) return;
    if (mod && letter === "d" && editable) { event.preventDefault(); fillDown(); return; }
    if (event.altKey && ["ArrowUp", "ArrowDown"].includes(event.key) && editable) { event.preventDefault(); nudge(byKey(here.key), event.key === "ArrowUp" ? -1 : 1, here.col); return; }
    const input = here.target.matches("input"), editingCell = mode.current === "edit", at = rowAt(here.key), c = grid.indexOf(here.col);
    if (event.key === "F2") { event.preventDefault(); if (input) { mode.current = "edit"; here.target.setSelectionRange(here.target.value.length, here.target.value.length); } else if (here.target.matches("select")) here.target.showPicker?.(); return; }
    const move = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    if (move && !mod && !event.altKey && !(editingCell && input && move[1])) {
      event.preventDefault();
      if (event.shiftKey) { const r = Math.max(0, Math.min(rows.length - 1, rowAt(range.toKey) + move[0])), k = Math.max(0, Math.min(grid.length - 1, grid.indexOf(range.toCol) + move[1])); setRange({ ...range, toKey: rows[r].key, toCol: grid[k] }); cell(rows[r].key, grid[k])?.scrollIntoView({ block: "nearest", inline: "nearest" }); return; }
      const next = rows[at + move[0]]; if (next && grid[c + move[1]]) go(next.key, grid[c + move[1]]); return;
    }
    if (event.key === "Enter") { event.preventDefault(); const next = rows[at + (event.shiftKey ? -1 : 1)]; if (next) go(next.key, here.col); else { here.target.blur(); go(here.key, here.col); } return; }
    if (event.key === "Tab" && !mod) {
      const stops = (row) => grid.filter((col) => FIELD[col] && !lockOf(row, col)), step = event.shiftKey ? -1 : 1; let r = at, list = stops(rows[r]), k = step > 0 ? list.findIndex((col) => grid.indexOf(col) > c) : list.findLastIndex((col) => grid.indexOf(col) < c);
      if (k < 0) { r += step; if (!rows[r]) return; list = stops(rows[r]); k = step > 0 ? 0 : list.length - 1; }
      event.preventDefault(); go(rows[r].key, list[k]); return;
    }
    if (event.key === "Home" && !editingCell) { event.preventDefault(); go(rows[mod ? 0 : at].key, grid[0]); return; }
    if (event.key === "End" && !editingCell) { event.preventDefault(); go(rows[mod ? rows.length - 1 : at].key, grid.at(-1)); return; }
    if (mod && letter === "a" && !editingCell) { event.preventDefault(); setRange({ key: here.key, col: here.col, toKey: here.key, toCol: here.col, ...(rows.length ? { key: rows[0].key, col: grid[0], toKey: rows.at(-1).key, toCol: grid.at(-1) } : {}) }); return; }
    if ((event.key === "Delete" || event.key === "Backspace") && editable && !editingCell && mode.current === "nav" && span) { event.preventDefault(); clear(); return; }
    if (event.key === "Escape" && wide) { event.stopPropagation(); setRange({ key: here.key, col: here.col, toKey: here.key, toCol: here.col }); }
  };
  // le raccourci répond aussi quand aucune cellule n’est choisie (après une fenêtre ou un bouton)
  const shortcut = useRef(null); shortcut.current = onKeyDown;
  useEffect(() => { const key = (event) => { if (event.target === document.body && (event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase()) && !document.querySelector("[aria-modal=true]")) shortcut.current(event); }; document.addEventListener("keydown", key); return () => document.removeEventListener("keydown", key); }, []);
  const onCopy = (event) => { if (!span || mode.current === "edit" || (mode.current === "type" && !wide) || !place(event)) return; event.preventDefault(); event.clipboardData.setData("text/plain", toTable(rows.slice(span.r1, span.r2 + 1).map((row) => grid.slice(span.c1, span.c2 + 1).map((col) => cellText(row, col))))); if (event.type === "cut" && editable) clear(); };
  const write = (plan, how = ["Collage", "valeur collée", "valeurs collées"]) => { if (range) focusNext.current = [range.key, range.col]; const n = edits.apply(how[0], plan.cells); setDialog(null); edits.setNotice({ text: `${many(n, how[1], how[2])}.`, undo: n > 0 }); };
  const onPaste = (event) => {
    if (!editable || !span || !place(event)) return;
    const matrix = parseTable(event.clipboardData.getData("text/plain")), single = matrix.length === 1 && matrix[0].length === 1;
    if (single && mode.current !== "nav" && !wide) return;   // on est en train d'écrire dans la cellule : collage habituel
    event.preventDefault(); document.activeElement?.blur?.();
    const plan = planPaste({ rows, cols: grid, startRow: span.r1, startCol: span.c1, matrix, fillRows: span.r2 - span.r1 + 1, fillCols: span.c2 - span.c1 + 1 });
    if (plan.refused.length) setDialog({ kind: "paste", plan }); else if (plan.cells.length) write(plan);
    focusNext.current = plan.refused.length ? null : [range.key, range.col];
  };

  // --- actions ---
  const openPanel = (key, tab) => { if (panel && panel.key !== key) { setPanel((old) => ({ ...old, next: tab })); setWanted(key); } else setPanel({ key, tab }); };
  const leave = () => { const next = wanted; setWanted(null); setPanel((old) => (next ? { key: next, tab: old?.next || old?.tab || "rule" } : null)); };
  const copyOf = (row) => ({ id: crypto.randomUUID(), lotId, designation: row.designation, shortDescription: row.description, unit: row.unit, quantity: { value: row.quantity }, unitPrice: row.price, itemKey: row.manual ? row.line.itemKey || "" : "", origin: "MANUAL", priceProvenance: row.line.priceProvenance?.label ? row.line.priceProvenance : null });
  const inChapterOrder = (list) => all.filter((row) => list.some((one) => one.key === row.key));
  const reveal = () => { setFilter("all"); setQuery(""); setKinds({ source: "", unit: "", type: "" }); };
  // un poste nouveau s'affiche à côté de celui d'où il part, dans le même ouvrage
  const addNear = (pairs, side, label) => {
    const plain = pairs.every(({ next }) => next.manual && next.chapter === "MANUAL") && !data.layout?.rows?.[`${lotId}:MANUAL`] && side === "after";
    edits.insert(pairs.map(({ row, next }) => ({ row, after: next.manual ? next.line.id : undefined })), label, plain ? null : placeNew(chapters, lotId, pairs.map(({ row, next }) => ({ id: row.id, next: next.key })), side));
  };
  const duplicate = (list) => { const pairs = inChapterOrder(list).map((next) => ({ row: copyOf(next), next })), made = list.some((row) => !row.manual); addNear(pairs, "after", pairs.length > 1 ? "Duplication de postes" : "Duplication"); focusNext.current = [pairs[0].row.id, "name"]; setPicked(new Set()); edits.setNotice({ text: `${pairs.length > 1 ? `${pairs.length} postes dupliqués.` : "Poste dupliqué."}${made ? " Une copie ne suit pas le CCTP." : ""}`, undo: true }); };
  const blank = () => ({ id: crypto.randomUUID(), lotId, designation: "", shortDescription: "", unit: "u", quantity: { value: null }, unitPrice: null });
  const addBlank = () => { const row = blank(); reveal(); setFolded((old) => { const next = new Set(old); next.delete("MANUAL"); return next; }); edits.insert([{ row }], "Ajout d’un poste"); focusNext.current = [row.id, "name"]; };
  const insertBy = (next, side) => { const row = blank(); reveal(); addNear([{ row, next }], side, "Insertion d’un poste"); focusNext.current = [row.id, "name"]; };
  const fillDown = () => { if (!span || span.r1 === span.r2) { edits.setNotice({ text: "Sélectionnez d’abord la cellule à recopier et celles du dessous." }); return; } const first = grid.slice(span.c1, span.c2 + 1).map((col) => cellText(rows[span.r1], col)), plan = planPaste({ rows, cols: grid, startRow: span.r1 + 1, startCol: span.c1, matrix: Array.from({ length: span.r2 - span.r1 }, () => first) }); if (plan.refused.length) setDialog({ kind: "paste", plan }); else if (plan.cells.length) write(plan, ["Recopie vers le bas", "valeur recopiée", "valeurs recopiées"]); };
  const clip = useRef(null), lineText = (list) => toTable(list.map((row) => ["num", "name", "desc", "unit", "qty", "price", "total"].map((col) => cellText(row, col))));
  const copyRows = (list) => { const ordered = inChapterOrder(list), text = lineText(ordered); clip.current = { text, rows: ordered }; navigator.clipboard?.writeText(text).then(() => edits.setNotice({ text: `${many(ordered.length, "poste copié", "postes copiés")}.` }), () => edits.setNotice({ text: "Le navigateur a refusé l’accès au presse-papiers. Utilisez Ctrl+C." })); };
  const pasteBy = async (next, col) => {
    let text = null; try { text = await navigator.clipboard.readText(); } catch { /* accès refusé : on garde la copie faite ici */ }
    if (clip.current && (text === null || text.replace(/\r/g, "") === clip.current.text)) { const list = clip.current.rows.map(copyOf); edits.insert(list.map((row) => ({ row, after: next.manual ? next.line.id : undefined })), "Collage de postes", placeNew(chapters, lotId, list.map((row) => ({ id: row.id, next: next.key })))); focusNext.current = [list[0].id, "name"]; edits.setNotice({ text: `${many(list.length, "poste collé", "postes collés")}.`, undo: true }); return; }
    if (!text) { edits.setNotice({ text: text === null ? "Le navigateur a refusé l’accès au presse-papiers. Utilisez Ctrl+V dans une cellule." : "Le presse-papiers est vide." }); return; }
    const plan = planPaste({ rows, cols: grid, startRow: rowAt(next.key), startCol: Math.max(0, grid.indexOf(col)), matrix: parseTable(text) }); if (plan.refused.length) setDialog({ kind: "paste", plan }); else if (plan.cells.length) write(plan);
  };
  const moveTo = (list, at) => { const ordered = inChapterOrder(list), away = ordered.some((row) => row.chapter !== at.chapter); if (!edits.arrange(ordered.length > 1 ? "Déplacement de postes" : "Déplacement d’un poste", placeRows(chapters, lotId, ordered, at))) return; if (away) { setPicked(new Set()); setFolded((old) => { const next = new Set(old); next.delete(at.chapter); return next; }); } edits.setNotice({ text: `${many(ordered.length, "poste déplacé", "postes déplacés")}.`, undo: true }); };
  const nudge = (row, by, col) => { const list = chapters.find((one) => one.key === row.chapter).rows, next = list[list.findIndex((one) => one.key === row.key) + by]; if (!next) return; focusNext.current = [row.key, col]; moveTo([row], { chapter: row.chapter, key: next.key, side: by < 0 ? "before" : "after" }); };
  const moveChapter = (key, at) => { const patch = placeChapter(chapters, lotId, key, at); if (patch && edits.arrange("Déplacement d’un ouvrage", patch)) edits.setNotice({ text: "Ouvrage déplacé. La numérotation est mise à jour.", undo: true }); };
  const box = useRef(null), line = useRef(null);
  // largeur visible : les titres d’ouvrage s’y tiennent quand le tableau défile sur le côté
  useEffect(() => { const node = box.current; if (!node || !window.ResizeObserver) return undefined; const seen = new ResizeObserver(() => node.style.setProperty("--dg-view", `${node.clientWidth}px`)); seen.observe(node); return () => seen.disconnect(); }, []);
  const drag = useGridDrag({ box, line, onDrop: (kind, keys, at) => {
    if (kind === "chapter") { moveChapter(keys[0], at); return; }
    const list = keys.map(byKey).filter(Boolean);
    if (!list.length || (list.length === 1 && at.key === list[0].key)) return;
    if (list.some((row) => row.chapter !== at.chapter)) setDialog({ kind: "place", rows: list, to: at }); else moveTo(list, at);
  } });
  const removeRows = async (list, taskIds) => { setDialog(null); for (const id of taskIds) { try { await deletePlanningTask(cctpId, id); } catch { /* la tâche reste visible dans le planning */ } } edits.remove(list); setPicked(new Set()); if (panel && list.some((row) => row.key === panel.key)) setPanel(null); setTick((n) => n + 1); edits.setNotice({ text: `${many(list.length, "poste supprimé", "postes supprimés")} de la DPGF.`, undo: true }); };
  const ask = (list) => { if (list.length === 1 && list[0].manual && !tasks[list[0].key]) removeRows(list, []); else setDialog({ kind: "delete", rows: list }); };
  const keepPrices = async () => { const good = selected.filter((row) => !row.manual && row.price !== null).map((row) => row.key); const result = await devis.validatePrices(good); if (result) edits.setNotice({ text: `${many(result.created + result.updated, "prix ajouté", "prix ajoutés")} à l’historique de votre agence${result.unchanged ? `, ${result.unchanged} déjà enregistré${result.unchanged > 1 ? "s" : ""}` : ""}${selected.length - good.length ? `. ${many(selected.length - good.length, "poste écarté", "postes écartés")} : sans prix, ou ajouté à la main` : ""}.` }); };
  const group = (row) => (picked.has(row.key) && selected.length > 1 ? selected : [row]);
  const menuItems = (row, col) => { const list = group(row), one = list.length === 1; return [
    one && !row.manual && ["rule", "Modifier le poste", () => openPanel(row.key, "rule"), { "data-inline-personalize": row.key }, Pencil],
    one && row.manual && editable && ["edit", "Modifier le poste", () => setEditing(row), { "data-devis-manual-edit": "" }, Pencil],
    ["copy", one ? "Copier" : "Copier les postes", () => copyRows(list), {}, Copy],
    editable && ["paste", "Coller", () => pasteBy(row, col), {}, ClipboardPaste],
    editable && ["duplicate", one ? "Dupliquer" : "Dupliquer les postes", () => duplicate(list), {}, CopyPlus],
    editable && wide && ["fill", "Recopier vers le bas", fillDown, {}, ArrowDownToLine, "Ctrl+D"],
    editable && one && ["above", "Insérer un poste au-dessus", () => insertBy(row, "before"), {}, ListStart],
    editable && one && ["below", "Insérer un poste en dessous", () => insertBy(row, "after"), {}, ListEnd],
    editable && chapters.length > 1 && ["move", "Déplacer vers un autre ouvrage", () => setDialog({ kind: "place", rows: list }), {}, Move],
    one && ["-", "s1"],
    one && !row.manual && canRead && ["cctp", "Voir l’ouvrage dans le CCTP", () => openPanel(row.key, "cctp"), {}, FileText],
    one && tasks[row.key] && ["planning", "Voir les activités de planning associées", () => openTarget({ module: "planning", key: tasks[row.key][0] }), {}, CalendarRange],
    one && ["why", "Pourquoi ce poste existe ?", () => openPanel(row.key, "origin"), {}, HelpCircle],
    one && ["prices", "Consulter les références de prix", () => openPanel(row.key, "price"), {}, Tag],
    one && editable && row.price !== null && ["save", "Enregistrer le prix dans ma bibliothèque", () => setSaving(row), { "data-devis-save-reference": "" }, Save],
    editable && ["-", "s2"],
    editable && ["delete", one ? "Supprimer le poste" : `Supprimer ${list.length} postes`, () => ask(list), one ? (row.manual ? { "data-devis-manual-remove": "" } : { "data-devis-exclude": row.key }) : {}, Trash2],
  ].filter(Boolean); };
  const api = useRef({});
  api.current = {
    read: edits.read, typed: edits.typed, live: (key, field, value, from) => { if (mode.current === "nav") mode.current = "type"; edits.write([{ key, field, value, from }]); }, set: (label, cells) => edits.apply(label, cells),
    open: (row, tab) => openPanel(row.key, tab === "issues" ? "price" : tab), menu: (row, x, y, back) => setMenu({ row: byKey(row.key) || row, x, y, back, col: back?.closest?.("[data-c]")?.dataset.c || "name" }), drag: (row, event) => drag("row", group(byKey(row.key) || row).map((one) => one.key))(event), plan: (row) => setAssoc(row.key), edit: setEditing, savePrice: setSaving,
    focus: (key, col) => { if (view.hidden.includes(col)) keepView({ ...view, hidden: view.hidden.filter((one) => one !== col) }); focusNext.current = [key, col]; setFolded(new Set()); setRange((old) => old && { ...old }); },
    check: (row, shift) => { const from = shift && lastCheck.current ? rowAt(lastCheck.current) : -1, to = rowAt(row.key), on = !picked.has(row.key); setPicked((old) => { const next = new Set(old); for (const one of from >= 0 ? rows.slice(Math.min(from, to), Math.max(from, to) + 1) : [row]) if (on) next.add(one.key); else next.delete(one.key); return next; }); lastCheck.current = row.key; },
  };
  const closeMenu = useCallback(() => setMenu(null), []);

  // --- colonnes ---
  const widthOf = (col) => view.widths[col] || COLS[col][1];
  const resize = (col) => (event) => { event.preventDefault(); event.stopPropagation(); const x = event.clientX, from = event.currentTarget.parentElement.offsetWidth; const move = (next) => keepView({ ...view, widths: { ...view.widths, [col]: Math.max(52, Math.min(900, Math.round(from + next.clientX - x))) } }), stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); }; window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); };
  const step = (col) => (event) => { const by = { ArrowLeft: -16, ArrowRight: 16 }[event.key]; if (by) { event.preventDefault(); keepView({ ...view, widths: { ...view.widths, [col]: Math.max(52, event.currentTarget.parentElement.offsetWidth + by) } }); } };
  const moveCol = (col, by) => { const next = [...order], at = next.indexOf(col), to = at + by; if (to < 0 || to >= next.length) return; next.splice(at, 1); next.splice(to, 0, col); keepView({ ...view, order: next }); };
  const dragCol = (col) => (event) => { if (event.button !== 0 || event.target.closest("i")) return; const head = event.currentTarget, x = event.clientX; let over = null; const cells = [...head.parentElement.querySelectorAll("th[data-col]")];
    const move = (next) => { if (!over && Math.abs(next.clientX - x) < 6) return; next.preventDefault(); document.body.classList.add("dg-dragging"); cells.forEach((one) => one.classList.remove("is-before", "is-after")); const hit = cells.find((one) => { const at = one.getBoundingClientRect(); return next.clientX >= at.left && next.clientX < at.right; }) || cells.at(-1), at = hit.getBoundingClientRect(), side = next.clientX > at.left + at.width / 2 ? "after" : "before"; over = { col: hit.dataset.col, side }; hit.classList.add(`is-${side}`); };
    const stop = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", stop); document.body.classList.remove("dg-dragging"); cells.forEach((one) => one.classList.remove("is-before", "is-after")); if (!over || over.col === col) return; const next = order.filter((one) => one !== col); next.splice(next.indexOf(over.col) + (over.side === "after" ? 1 : 0), 0, col); keepView({ ...view, order: next }); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", stop); };
  const numFirst = cols[0] === "num" && cols[1] === "name", minWidth = GRIP + 78 + cols.reduce((width, col) => width + widthOf(col), 0), allFolded = shown.length > 0 && shown.every((one) => !one.title || folded.has(one.key)), types = [...new Set(all.map((row) => row.type))], units = [...new Set(all.map((row) => row.unit))].filter(Boolean);
  const chip = (id, label, n, attrs) => <button type="button" role="tab" aria-selected={filter === id} data-dpgf-filter={id} className={filter === id ? "on" : ""} {...attrs} onClick={() => setFilter(id)}>{label} <span {...(id === "todo" ? { "data-dpgf-todo-count": "" } : {})}>{n}</span></button>;
  const visiblePicked = rows.length > 0 && rows.every((row) => picked.has(row.key)), current = panel && byKey(panel.key);

  return <section className="dg" data-devis-lot-panel={lotId} data-dpgf-grid data-devis-platrerie={data.lines.length && lotId === "06" ? "" : undefined} onKeyDown={onKeyDown}>
    <div className="dg-bar">{lead}
      {editable && <><button type="button" className="is-main" data-devis-add-blank onClick={addBlank}><Plus size={15} /> Ajouter un poste</button><button type="button" data-devis-add onClick={() => setAdding(true)}><Library size={15} /> Bibliothèque</button></>}
      <Popover icon={ListFilter} label="Filtres" badge={Object.values(kinds).filter(Boolean).length} data-dpgf-more-filters="">{[["source", "Origine", [["engine", "Créés depuis le CCTP"], ["manual", "Ajoutés"]]], ["type", "Type de poste", types.map((one) => [one, one])], ["unit", "Unité", units.map((one) => [one, one])]].map(([key, name, list]) => <label key={key}>{name}<select data-dpgf-kind={key} value={kinds[key]} onChange={(event) => setKinds({ ...kinds, [key]: event.target.value })}><option value="">Tous</option>{list.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>)}</Popover>
      <Popover icon={Columns3} label="Colonnes" data-dpgf-columns=""><ul className="dg-columns">{order.map((col, at) => <li key={col}><label className="dg-tick"><input type="checkbox" data-column-toggle={col} disabled={!HIDEABLE.includes(col)} checked={!view.hidden.includes(col)} onChange={(event) => keepView({ ...view, hidden: event.target.checked ? view.hidden.filter((one) => one !== col) : [...view.hidden, col] })} /> {COLS[col][0]}</label><button type="button" data-column-up={col} disabled={!at} aria-label={`Placer « ${COLS[col][0]} » avant`} onClick={() => moveCol(col, -1)}><ArrowUp size={14} /></button><button type="button" data-column-down={col} disabled={at === order.length - 1} aria-label={`Placer « ${COLS[col][0]} » après`} onClick={() => moveCol(col, 1)}><ArrowDown size={14} /></button></li>)}</ul><label className="dg-tick"><input type="checkbox" data-column-freeze checked={!view.loose} onChange={(event) => keepView({ ...view, loose: !event.target.checked })} /> Garder la désignation visible</label><button type="button" data-columns-reset onClick={() => keepView(BLANK)}>Largeurs et colonnes d’origine</button></Popover>
      {editable && <span className="dg-pair"><button type="button" aria-label="Annuler la dernière modification" title="Annuler (Ctrl+Z)" data-dpgf-undo disabled={!edits.canUndo} onClick={() => edits.undo()}><Undo2 size={16} /></button><button type="button" aria-label="Rétablir" title="Rétablir (Ctrl+Y)" data-dpgf-redo disabled={!edits.canRedo} onClick={() => edits.redo()}><Redo2 size={16} /></button></span>}
      <div className="dg-sum"><small>{partial ? "Total HT partiel du lot" : "Total HT du lot"}</small><b data-devis-lot-total data-partial={partial || undefined}>{euro.format(total)}</b></div>
    </div>
    <div className="dg-bar is-second">
      {selected.length === 0 ? <div className="dg-chips" role="tablist" aria-label="Postes affichés" data-dpgf-filters data-dpgf-completeness={todo + check > 0 ? "INCOMPLETE" : "COMPLETE"}>{chip("all", "Tous", all.length)}{chip("todo", "À compléter", todo, { "data-todo": todo })}{chip("check", "À vérifier", check)}</div>
        : <div className="dg-bulk" role="toolbar" aria-label="Actions sur la sélection" data-bulk-bar><b>{selected.length} poste{selected.length > 1 ? "s" : ""} sélectionné{selected.length > 1 ? "s" : ""}</b>{editable && <><button type="button" data-bulk="duplicate" onClick={() => duplicate(selected)}><CopyPlus size={15} /> Dupliquer</button>{chapters.length > 1 && <button type="button" data-bulk="place" onClick={() => setDialog({ kind: "place", rows: selected })}><Move size={15} /> Déplacer</button>}
          <Popover icon={SlidersHorizontal} label="Modifier" data-bulk-more="">{Object.entries(BULK).filter(([kind]) => kind !== "move" || moveLots.length > 1).map(([kind, text]) => <button key={kind} type="button" data-bulk={kind} onClick={() => setDialog({ kind: "bulk", op: kind, rows: selected })}>{text}</button>)}<button type="button" data-bulk="history" onClick={keepPrices}>Ajouter les prix à l’historique</button></Popover>
          <button type="button" className="is-danger" data-bulk="delete" aria-label="Supprimer la sélection" title="Supprimer" onClick={() => setDialog({ kind: "delete", rows: selected })}><Trash2 size={16} /></button></>}<button type="button" className="dg-close" aria-label="Tout désélectionner" title="Tout désélectionner" data-bulk-clear onClick={() => setPicked(new Set())}><X size={16} /></button></div>}
      <label className="dg-search"><Search size={14} /><input type="search" data-dpgf-search placeholder="Rechercher un poste" aria-label="Rechercher un poste" value={query} onChange={(event) => setQuery(event.target.value)} /></label>{editable && <button type="button" data-dpgf-replace title="Rechercher et remplacer (Ctrl+H)" onClick={() => setDialog({ kind: "replace" })}><Replace size={15} /> Remplacer</button>}
    </div>
    <div className={`dg-main${panel ? " has-panel" : ""}`}>
      <div className="dg-scroll" data-grid-scroll ref={box}><div ref={line} className="dg-drop" data-drop-line hidden />
        {notes?.before}
        {all.length > 0 && <table ref={table} className={`dg-table${view.loose ? "" : " is-frozen"}${numFirst ? " is-num-first" : ""}`} data-devis-main style={{ minWidth, "--at-num": `${GRIP}px`, "--at-name": `${GRIP + (numFirst ? widthOf("num") : 0)}px` }} onFocus={onFocus} onMouseDown={onMouseDown} onMouseOver={onMouseOver} onDoubleClick={(event) => { if (place(event)) mode.current = "edit"; }} onCopy={onCopy} onCut={onCopy} onPaste={onPaste}>
          <colgroup><col style={{ width: GRIP }} />{cols.map((col) => <col key={col} style={{ width: col === "name" && !view.widths.name ? undefined : widthOf(col) }} />)}<col style={{ width: 78 }} /></colgroup>
          <thead><tr><th className="dg-check"><input type="checkbox" data-check-all aria-label="Sélectionner tous les postes affichés" checked={visiblePicked} onChange={() => setPicked(visiblePicked ? new Set() : new Set(rows.map((row) => row.key)))} /></th>
            {cols.map((col) => <th key={col} data-col={col} title="Glisser pour changer l’ordre des colonnes" className={["qty", "price", "total"].includes(col) ? "is-num" : ""} onPointerDown={dragCol(col)}>{COLS[col][0]}<i role="separator" tabIndex={0} aria-orientation="vertical" aria-label={`Largeur de la colonne ${COLS[col][0]}`} data-column-resize={col} onPointerDown={resize(col)} onKeyDown={step(col)} onDoubleClick={() => { const { [col]: _, ...widths } = view.widths; keepView({ ...view, widths }); }} /></th>)}
            <th className="dg-act"><button type="button" title={allFolded ? "Tout déplier" : "Tout replier"} aria-label={allFolded ? "Tout déplier" : "Tout replier"} data-fold-all onClick={() => setFolded(allFolded ? new Set() : new Set(shown.map((one) => one.key)))}>{allFolded ? <ChevronRight size={15} /> : <ChevronDown size={15} />}</button></th></tr></thead>
          {shown.map((chapter) => { const closed = Boolean(chapter.title) && folded.has(chapter.key), open = chapter.all.filter((row) => row.amount === null).length; return <tbody key={chapter.key} data-body={chapter.key}>
            {chapter.title && <tr className="dg-chapter" data-chapter={chapter.key}><td colSpan={cols.length + 2}><div>{editable && shown.length > 1 && <button type="button" className="dg-grip" data-drag-chapter={chapter.key} title="Glisser pour déplacer l’ouvrage entier" aria-label={`Déplacer l’ouvrage ${chapter.number}. ${chapter.title} (flèches haut et bas)`} onPointerDown={drag("chapter", [chapter.key])} onKeyDown={(event) => { const by = { ArrowUp: -1, ArrowDown: 1 }[event.key], next = by && chapters[chapters.findIndex((one) => one.key === chapter.key) + by]; if (next) { event.preventDefault(); moveChapter(chapter.key, { key: next.key, side: by < 0 ? "before" : "after" }); } }}><GripVertical size={15} /></button>}<button type="button" data-chapter-fold aria-expanded={!closed} onClick={() => setFolded((old) => { const next = new Set(old); if (!next.delete(chapter.key)) next.add(chapter.key); return next; })}>{closed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}<span>{chapter.number}. {chapter.title}</span><small>{many(chapter.all.length, "poste")}</small></button><span data-chapter-total>{open > 0 && <small>{open === chapter.all.length ? "À chiffrer" : `Partiel, ${open} à chiffrer`}</small>}<b>{open === chapter.all.length ? "—" : euro.format(chapter.total)}</b></span></div></td></tr>}
            {!closed && chapter.rows.map((row) => { const at = wide ? rowAt(row.key) : -1; return <DpgfRow key={row.key} {...{ row, cols, editable, api, threads }} projectId={cctpId} checked={picked.has(row.key)} active={panel?.key === row.key} range={wide && at >= span.r1 && at <= span.r2 ? rangeCols : ""} planning={projection[row.key]} />; })}</tbody>; })}
        </table>}
        {all.length === 0 && !notes?.empty && <div className="dg-empty" data-grid-empty><b>Aucun poste dans ce lot</b><p>{editable ? "Ajoutez un poste vide, ou choisissez une prestation dans la bibliothèque." : "Rien n’a encore été chiffré ici."}</p></div>}
        {notes?.empty}
        {all.length > 0 && rows.length === 0 && shown.length === 0 && <p className="dg-empty" role="status" data-dpgf-todo-empty>{filter === "todo" ? "Aucun poste à compléter." : filter === "check" ? "Aucun poste à vérifier." : "Aucun poste ne correspond."} <button type="button" data-dpgf-todo-all onClick={() => { setFilter("all"); setQuery(""); setKinds({ source: "", unit: "", type: "" }); }}>Voir tous les postes</button></p>}
        {notes?.after({ open: (key) => openPanel(key, "rule") })}
      </div>
      {panel && <DpgfLinePanel row={current} rowKey={panel.key} tab={panel.tab} {...{ wanted, editable, devis, api, onOpenWork }} planning={projection[panel.key]} onTab={(tab) => setPanel({ ...panel, tab })} onLeave={leave} onStay={() => { setWanted(null); if (current) go(panel.key, "qty"); }} onChanged={() => setTick((n) => n + 1)} />}
    </div>
    {edits.notice && <Notice key={edits.notice.text} notice={edits.notice} edits={edits} />}
    {menu && <RowMenu {...menu} count={group(menu.row).length} items={menuItems(menu.row, menu.col)} onClose={closeMenu} />}
    {dialog?.kind === "paste" && <PasteDialog plan={dialog.plan} onApply={write} onClose={() => { if (range) focusNext.current = [range.key, range.col]; setDialog(null); }} />}
    {dialog?.kind === "bulk" && <BulkDialog kind={dialog.op} rows={dialog.rows} lots={moveLots} onClose={() => setDialog(null)} onApply={(label, changes) => { const n = edits.apply(label, changes.map((one) => ({ key: one.row.key, field: one.field, value: one.value })), { keepCheck: true }); setDialog(null); if (dialog.op === "move") setPicked(new Set()); edits.setNotice({ text: `${many(n, "poste modifié", "postes modifiés")}.`, undo: true }); }} />}
    {dialog?.kind === "place" && <MoveDialog rows={dialog.rows} chapters={chapters} to={dialog.to} onClose={() => setDialog(null)} onApply={(at) => { setDialog(null); moveTo(dialog.rows, at); }} />}
    {dialog?.kind === "replace" && <ReplaceDialog rows={all} picked={picked} onClose={() => setDialog(null)} onApply={(cells) => { const n = edits.apply("Remplacement", cells); setDialog(null); edits.setNotice({ text: `${many(n, "texte remplacé", "textes remplacés")}.`, undo: true }); }} />}
    {dialog?.kind === "delete" && <DeleteDialog rows={dialog.rows} tasks={tasks} onClose={() => setDialog(null)} onApply={removeRows} onSource={canRead && ((row) => { setDialog(null); onOpenWork?.({ workId: row.line.workId, questionId: row.line.sourceQuestionIds?.[0] }); })} onWhy={(row) => { setDialog(null); openPanel(row.key, "origin"); }} />}
    {assoc && createPortal(<PlanningUnmatchedLines projectId={cctpId} revision={0} onlyKey={assoc} onClose={() => setAssoc(null)} onChanged={() => setTick((n) => n + 1)} />, document.body)}
    {saving && <SaveReferenceModal line={saving.line} devis={devis} onClose={() => setSaving(null)} />}
    {adding && <PrestationPicker usage="DPGF" title="Ajouter une prestation" lot={lotId === FREE ? null : { id: lotId, label: lotTitle }} project={cctpId} existing={all.map((row) => ({ itemKey: row.manual ? row.line.itemKey : row.line.catalogCode || row.line.templateCode, label: row.designation, unit: row.unit }))} onClose={() => setAdding(false)}
      onAdd={(list) => { setAdding(false); const ids = devis.addPrestations(lotId, list); edits.record({ label: "Ajout depuis la bibliothèque", added: devis.latest.current.manualLines.filter((row) => ids.includes(row.id)).map((row) => ({ row })) }); focusNext.current = [ids[0], "qty"]; edits.setNotice({ text: `${ids.length > 1 ? `${ids.length} prestations ajoutées` : "Prestation ajoutée"} à la DPGF. Le CCTP n’a pas changé.`, undo: true, added: true }); }} />}
    {editing && <PrestationEditor usage="DPGF" title="Modifier la prestation" project={cctpId} lots={lots} value={{ label: editing.designation, description: editing.description, lotId, quantity: editing.quantity, unit: editing.unit, price: editing.price, itemKey: editing.line.itemKey, assumptions: editing.line.priceProvenance?.assumptions, provenance: editing.line.priceProvenance }} onClose={() => setEditing(null)}
      onSave={(form) => { const from = form.provenance === undefined ? editing.line.priceProvenance : form.provenance, source = from || form.assumptions ? { ...(from || {}), assumptions: form.assumptions || "" } : null;
        if (form.price === editing.price) devis.updateManual(editing.line.id, { priceProvenance: source });
        if ((form.itemKey || "") !== (editing.line.itemKey || "")) devis.updateManual(editing.line.id, { itemKey: form.itemKey.slice(0, 60), priceProvenance: source });
        edits.apply("Prestation modifiée", [{ field: "designation", value: form.label }, { field: "description", value: form.description }, { field: "unit", value: form.unit }, { field: "quantity", value: form.quantity }, { field: "unitPrice", value: form.price, from: source }, { field: "lotId", value: form.lotId || lotId }].map((one) => ({ key: editing.key, ...one }))); setEditing(null);
        edits.setNotice({ text: "Prestation modifiée dans la DPGF. Le CCTP n’a pas changé.", undo: true, added: true }); }} />}
  </section>;
}

function Notice({ notice, edits }) {
  useEffect(() => { const timer = setTimeout(() => edits.setNotice(null), 9000); return () => clearTimeout(timer); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="dg-notice" role="status" data-dpgf-notice {...(notice.added ? { "data-devis-added": "" } : {})}>{notice.text}{notice.undo && <button type="button" data-notice-undo onClick={() => edits.undo()}>Annuler</button>}<button type="button" aria-label="Fermer" onClick={() => edits.setNotice(null)}><X size={15} /></button></div>;
}
