import { useCallback, useEffect, useRef, useState } from "react";
import "../cctp-workspace.css";

const read = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key, value) => { try { localStorage.setItem(key, value); } catch { /* préférence non gardée */ } };

/** Largeur d'un volet, retenue d'une visite à l'autre. */
export function usePanelWidth(key, { initial, min, max }) {
  const fit = (value) => Math.round(Math.min(max, Math.max(min, value)));
  const [width, setWidth] = useState(() => fit(Number(read(key)) || initial));
  const change = (value) => { const next = fit(value); setWidth(next); write(key, String(next)); };
  return { width, onWidth: change, initial, min, max };
}
/** Volet ouvert ou replié, retenu aussi. */
export function usePanelOpen(key, fallback = true) {
  const [open, setOpen] = useState(() => { const saved = read(key); return saved === null ? fallback : saved !== "0"; });
  return [open, (next) => { setOpen(next); write(key, next ? "1" : "0"); }];
}
/** Bord d'un volet : se tire à la souris, se règle aux flèches ; un double-clic remet la largeur d'origine. */
export function PanelResizer({ width, onWidth, initial, min, max, label }) {
  const start = useRef(null);
  return <div className="sp-resizer" role="separator" tabIndex={0} aria-orientation="vertical" aria-label={label} title="Tirer pour élargir, double-clic pour la largeur d’origine" aria-valuenow={width} aria-valuemin={min} aria-valuemax={max} data-panel-resizer
    onPointerDown={(event) => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); start.current = { x: event.clientX, width }; }}
    onPointerMove={(event) => start.current && onWidth(start.current.width + event.clientX - start.current.x)}
    onPointerUp={() => { start.current = null; }} onPointerCancel={() => { start.current = null; }} onDoubleClick={() => onWidth(initial)}
    onKeyDown={(event) => { const step = { ArrowLeft: -16, ArrowRight: 16 }[event.key]; if (step) { event.preventDefault(); onWidth(width + step); } }} />;
}
/** Hauteur restante sous les menus : la page occupe l'écran et chaque volet défile seul. */
export function useFullHeight() {
  const clean = useRef(null);
  useEffect(() => () => clean.current?.(), []);
  return useCallback((node) => {
    clean.current?.(); clean.current = null;
    if (!node) return;
    const fit = () => node.style.setProperty("--page-top", `${Math.round(node.getBoundingClientRect().top + window.scrollY)}px`);
    fit();
    const watch = new ResizeObserver(fit); watch.observe(document.body); window.addEventListener("resize", fit);
    clean.current = () => { watch.disconnect(); window.removeEventListener("resize", fit); };
  }, []);
}

/** Chapitres repliés d'un sommaire, retenus. Un chapitre replié masque tout ce qui est d'un niveau inférieur. */
export function useFolds(key, rows) {
  const [folded, setFolded] = useState(() => { try { return new Set(JSON.parse(read(key) || "[]")); } catch { return new Set(); } });
  const keep = (next) => { setFolded(next); write(key, JSON.stringify([...next])); };
  let limit = null;
  const shown = rows.map((row, index) => {
    if (limit !== null && row.level > limit) return { ...row, index, hidden: true };
    limit = folded.has(row.id) ? row.level : null;
    return { ...row, index, hidden: false, parent: (rows[index + 1]?.level ?? -1) > row.level, closed: folded.has(row.id) };
  });
  const parents = rows.filter((row, index) => (rows[index + 1]?.level ?? -1) > row.level).map((row) => row.id);
  return { shown, parents, allClosed: parents.length > 0 && parents.every((id) => folded.has(id)),
    toggle: (id) => { const next = new Set(folded); if (!next.delete(id)) next.add(id); keep(next); },
    toggleAll: () => keep(parents.every((id) => folded.has(id)) ? new Set() : new Set(parents)) };
}
