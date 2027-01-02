import { useEffect, useRef, useState } from "react";
import { GridDialog, Refused } from "./DpgfDialogs";
import { many } from "../utils/dpgfGrid";

/** Ranger des postes sous un autre ouvrage : où, à quelle place, et ce qui ne change pas. `to` : destination déjà choisie en faisant glisser. */
export function MoveDialog({ rows, chapters, to, onApply, onClose }) {
  const from = new Set(rows.map((row) => row.chapter)), [target, setTarget] = useState(to?.chapter || ""), [place, setPlace] = useState("end");
  const moving = new Set(rows.map((row) => row.key)), chosen = chapters.find((one) => one.key === target), made = rows.filter((row) => !row.manual), list = chapters.filter((one) => from.size > 1 || !from.has(one.key));
  const title = (one) => (one.title ? `${one.number}. ${one.title}` : "Postes du lot");
  const apply = () => onApply(to || (place === "end" ? { chapter: target, key: null } : { chapter: target, key: place, side: "before" }));
  return <GridDialog title={rows.length > 1 ? `Déplacer ${rows.length} postes vers un autre ouvrage` : "Déplacer le poste vers un autre ouvrage"} onClose={onClose} data-move-dialog footer={<><button type="button" onClick={onClose}>Annuler</button><button type="button" className="is-main" data-move-apply disabled={!chosen} {...(to ? { "data-first": "" } : {})} onClick={apply}>Déplacer</button></>}>
    {to ? <p>{rows.length > 1 ? `${rows.length} postes vont` : `« ${rows[0].designation || "Poste sans désignation"} » va`} être rattaché{rows.length > 1 ? "s" : ""} à <b>{title(chosen)}</b> dans la DPGF.</p>
      : <form className="dg-fields" onSubmit={(event) => { event.preventDefault(); if (chosen) apply(); }}>
        <label>Ouvrage<select data-first data-move-target value={target} onChange={(event) => { setTarget(event.target.value); setPlace("end"); }}><option value="">Choisir un ouvrage</option>{list.map((one) => <option key={one.key} value={one.key}>{title(one)}</option>)}</select></label>
        {chosen && <label>Place<select data-move-place value={place} onChange={(event) => setPlace(event.target.value)}><option value="end">À la fin</option>{chosen.rows.filter((row) => !moving.has(row.key)).map((row) => <option key={row.key} value={row.key}>Avant {row.number} {row.designation.slice(0, 60)}</option>)}</select></label>}</form>}
    {!list.length && <p>Ce lot n’a pas d’autre ouvrage.</p>}
    {made.length > 0 && <p>{made.length === rows.length ? (rows.length > 1 ? "Ces postes viennent" : "Ce poste vient") : `${many(made.length, "poste vient", "postes viennent")}`} du CCTP. {made.length > 1 ? "Ils gardent leur" : "Il garde son"} lien avec l’ouvrage décrit dans le CCTP. Seuls le rangement et le sous-total changent dans la DPGF.</p>}
    <p>Les quantités, les prix et les activités de planning ne changent pas.</p>
  </GridDialog>;
}

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Rechercher et remplacer dans les désignations et descriptions : chaque changement est montré avant d'être écrit. */
export function ReplaceDialog({ rows, picked, onApply, onClose }) {
  const [find, setFind] = useState(""), [put, setPut] = useState(""), [only, setOnly] = useState(picked.size > 0), [exact, setExact] = useState(false);
  const scope = only && picked.size ? rows.filter((row) => picked.has(row.key)) : rows, cells = [], refused = [];
  if (find.trim()) { const rule = new RegExp(escape(find), exact ? "g" : "gi");
    for (const row of scope) for (const [field, value, max] of [["designation", row.designation, 300], ["description", row.description, 500]]) {
      const next = value.replace(rule, () => put);
      if (next === value) continue;
      if (row.manual) cells.push({ key: row.key, field, value: next.slice(0, max), before: value, number: row.number }); else if (field === "designation") refused.push({ where: row.number, name: value, why: "Ce texte vient du CCTP : modifiez-le dans l’ouvrage" });
    } }
  const run = () => cells.length && onApply(cells.map(({ key, field, value }) => ({ key, field, value })));
  return <GridDialog title="Rechercher et remplacer" wide onClose={onClose} data-replace-dialog footer={<><button type="button" onClick={onClose}>Annuler</button><button type="button" className="is-main" data-replace-apply disabled={!cells.length} onClick={run}>{cells.length ? `Remplacer dans ${many(new Set(cells.map((one) => one.key)).size, "poste")}` : "Remplacer"}</button></>}>
    <form className="dg-fields" onSubmit={(event) => { event.preventDefault(); run(); }}><label>Rechercher<input data-first data-replace-find value={find} onChange={(event) => setFind(event.target.value)} /></label><label>Remplacer par<input data-replace-with value={put} onChange={(event) => setPut(event.target.value)} /></label><button type="submit" hidden /></form>
    <label className="dg-tick"><input type="checkbox" checked={exact} onChange={(event) => setExact(event.target.checked)} /> Respecter les majuscules</label>
    {picked.size > 0 && <label className="dg-tick"><input type="checkbox" data-replace-only checked={only} onChange={(event) => setOnly(event.target.checked)} /> Seulement dans la sélection ({many(picked.size, "poste")})</label>}
    {cells.length > 0 && <section data-replace-preview><h3>Ce qui va changer</h3><ul className="dg-list">{cells.slice(0, 60).map((one) => <li key={one.key + one.field}><b>{one.number}</b> {one.value || "(vide)"}<small>Avant : {one.before}</small></li>)}</ul>{cells.length > 60 && <p>Et {cells.length - 60} autres.</p>}</section>}
    {find.trim() && !cells.length && !refused.length && <p role="status">Aucun poste ne contient ce texte.</p>}
    <Refused items={refused} /></GridDialog>;
}

/** Glisser des postes ou un ouvrage entier. Le trait d'insertion est posé directement dans la page : rien n'est recalculé pendant le mouvement, même avec des centaines de postes. */
export function useGridDrag({ box, line, onDrop }) {
  const drop = useRef(null); drop.current = onDrop;
  const stop = useRef(null);
  useEffect(() => () => stop.current?.(), []);
  return (kind, keys) => (event) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation();
    const scroll = box.current, mark = line.current, startY = event.clientY; let target = null, moved = false, y = event.clientY, frame = 0;
    const aim = () => {
      const area = scroll.getBoundingClientRect(), inside = y > area.top - 30 && y < area.bottom + 30, found = [...scroll.querySelectorAll(kind === "chapter" ? "tbody[data-body]" : "tr.dg-row, tr.dg-chapter")].map((node) => ({ node, at: node.getBoundingClientRect() }));
      target = null; mark.hidden = true;
      if (!inside || !found.length) return;
      const near = kind === "chapter" ? found.find(({ at }) => y < at.bottom) || found.at(-1) : found.filter(({ node }) => node.matches(".dg-row")).find(({ at }) => y >= at.top && y < at.bottom) || found.find(({ at, node }) => node.matches(".dg-chapter") && y >= at.top && y < at.bottom) || found.at(-1);
      const after = y > near.at.top + near.at.height / 2; let edge = after ? near.at.bottom : near.at.top;
      if (kind === "chapter") target = { key: near.node.dataset.body, side: after ? "after" : "before" };
      else if (near.node.matches(".dg-chapter")) { const first = near.node.nextElementSibling; target = { chapter: near.node.dataset.chapter, key: first?.dataset.row || null, side: "before" }; edge = near.at.bottom; }
      else target = { chapter: near.node.parentElement.dataset.body, key: near.node.dataset.row, side: after ? "after" : "before" };
      if (edge < area.top || edge > area.bottom + 2) return;
      mark.hidden = false; mark.style.top = `${edge - area.top + scroll.scrollTop - 1}px`; mark.style.left = `${scroll.scrollLeft}px`; mark.style.width = `${scroll.clientWidth}px`;
    };
    const tick = () => { const area = scroll.getBoundingClientRect(), by = y < area.top + 60 ? -12 : y > area.bottom - 40 ? 12 : 0; if (moved && by) { scroll.scrollTop += by; aim(); } frame = requestAnimationFrame(tick); };
    const move = (next) => { y = next.clientY; if (!moved && Math.abs(y - startY) < 4) return; if (!moved) { moved = true; document.body.classList.add("dg-dragging"); for (const key of keys) scroll.querySelector(kind === "chapter" ? `tbody[data-body="${CSS.escape(key)}"]` : `tr[data-row="${CSS.escape(key)}"]`)?.classList.add("is-moving"); } aim(); };
    const end = () => { cancelAnimationFrame(frame); mark.hidden = true; document.body.classList.remove("dg-dragging"); scroll.querySelectorAll(".is-moving").forEach((node) => node.classList.remove("is-moving")); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", end); document.removeEventListener("keydown", esc, true); stop.current = null; };
    const up = () => { const at = moved && target; end(); if (at) drop.current(kind, keys, at); };
    const esc = (key) => { if (key.key === "Escape") { key.preventDefault(); key.stopPropagation(); end(); } };
    stop.current = end; window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", end); document.addEventListener("keydown", esc, true); frame = requestAnimationFrame(tick);
  };
}
