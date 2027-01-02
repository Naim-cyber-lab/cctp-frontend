import { useCallback, useRef, useState } from "react";
import { layoutNow, many, valueOf } from "../utils/dpgfGrid";

const same = (a, b) => (a ?? "") === (b ?? "");
const main = (row) => JSON.stringify([row.designation, row.shortDescription || row.description || "", row.unit, row.quantity?.value ?? null, row.unitPrice ?? null, row.lotId || "LIBRE"]);

/** Modifications de la DPGF, annulables une à une. Tout passe par useDevis : la grille n'a pas de données à elle.
 *  Annuler relit d'abord la DPGF : une valeur changée entre-temps par quelqu'un d'autre n'est pas remplacée. */
export function useDpgfEdits(devis) {
  const undos = useRef([]), redos = useRef([]), queue = useRef(Promise.resolve()), [, refresh] = useState(0), [notice, setNotice] = useState(null);
  const now = useRef(devis); now.current = devis;
  const find = (key) => { const data = now.current.latest.current; const line = data?.lines.find((one) => one.stableKey === key); return line ? { line, manual: false } : { line: data?.manualLines.find((one) => String(one.id) === key), manual: true }; };
  const read = useCallback((key, field) => { const { line, manual } = find(key); return line ? valueOf(line, field, manual) : null; }, []);
  /** Écrit des cellules : [{ key, field, value, from? }]. `keepCheck` : un prix changé en groupe ne vaut pas vérification. */
  const write = useCallback((cells, { keepCheck = false } = {}) => {
    const manual = new Map();
    for (const cell of cells) {
      const found = find(cell.key);
      if (!found.line) continue;
      if (!found.manual) {
        now.current.patchLine(found.line, cell.field === "unit" ? (cell.value === null || cell.value === found.line.ruleUnit ? { resetUnit: true } : { unit: cell.value }) : cell.field === "unitPrice" ? { unitPrice: cell.value, _provenance: cell.from || null, ...(keepCheck ? { _keepCheck: true } : {}) } : { quantity: cell.value });
        continue;
      }
      const change = manual.get(cell.key) || {};
      if (cell.field === "quantity") change.quantity = { ...found.line.quantity, value: cell.value };
      else if (cell.field === "unitPrice") { change.unitPrice = cell.value; change.priceProvenance = cell.from || null; }
      else change[cell.field === "description" ? "shortDescription" : cell.field] = cell.value;
      manual.set(cell.key, change);
    }
    if (manual.size) now.current.writeManual((rows) => rows.map((row) => (manual.has(String(row.id)) ? { ...row, ...manual.get(String(row.id)) } : row)));
  }, []);
  const record = useCallback((op) => { undos.current = [...undos.current.slice(-99), op]; redos.current = []; refresh((n) => n + 1); }, []);
  /** Applique et retient. Renvoie le nombre de cellules vraiment changées. */
  const apply = useCallback((label, cells, options) => {
    const steps = cells.map((cell) => ({ key: cell.key, field: cell.field, before: read(cell.key, cell.field), after: { value: cell.value, from: cell.from || null } })).filter((step) => step.before && !same(step.before.value, step.after.value));
    if (!steps.length) return 0;
    write(steps.map((step) => ({ key: step.key, field: step.field, ...step.after })), options);
    record({ label, cells: steps });
    return steps.length;
  }, [read, record, write]);
  /** Fin de saisie dans une cellule déjà écrite au fil de la frappe. */
  const typed = useCallback((key, field, before) => { const after = read(key, field); if (before && after && !same(before.value, after.value)) record({ label: "Saisie", cells: [{ key, field, before, after }] }); }, [read, record]);

  const insert = useCallback((rows, label, place) => {   // rows : [{ row, after? }] ; place : leur rangement
    now.current.writeManual((list) => { const next = [...list]; for (const { row, after } of rows) { const at = after ? next.findIndex((one) => one.id === after) : -1; if (after === null) next.unshift(row); else if (at >= 0) next.splice(at + 1, 0, row); else next.push(row); } return next; });
    const before = place && layoutNow(now.current.latest.current.layout, place);
    if (place) now.current.writeLayout(place);
    if (label) record({ label, added: rows, ...(place ? { layout: { before, after: place } } : {}) });
  }, [record]);
  /** Ranger autrement : l’ordre et le chapitre des postes, rien d’autre. */
  const arrange = useCallback((label, place) => { const before = layoutNow(now.current.latest.current.layout, place); if (JSON.stringify(before) === JSON.stringify(place)) return false; now.current.writeLayout(place); record({ label, layout: { before, after: place } }); return true; }, [record]);
  const remove = useCallback((rows, label = "Suppression") => {
    const list = now.current.latest.current.manualLines, manual = rows.filter((row) => row.manual).map((row) => { const at = list.findIndex((one) => String(one.id) === row.key); return { row: list[at], after: at > 0 ? list[at - 1].id : null }; }).filter((one) => one.row);
    const excluded = rows.filter((row) => !row.manual).map((row) => row.key);
    if (manual.length) now.current.removeManual(manual.map((one) => one.row.id));
    if (excluded.length) now.current.setExcluded(excluded, true);
    record({ label, removed: manual, excluded });
  }, [record]);

  const play = useCallback((from, to, back) => {
    const step = async () => {
      const op = from.current.at(-1);
      if (!op) return;
      from.current = from.current.slice(0, -1);   // retirée tout de suite : une action faite pendant l’attente reste annulable
      await now.current.settle(); await now.current.reload();
      let kept = 0; const sides = (cell) => (back ? [cell.after, cell.before] : [cell.before, cell.after]);
      if (op.cells) {
        const good = op.cells.filter((cell) => { const here = read(cell.key, cell.field); const fine = here && same(here.value, sides(cell)[0].value); if (!fine) kept += 1; return fine; });
        write(good.map((cell) => ({ key: cell.key, field: cell.field, ...sides(cell)[1] })), { keepCheck: true });
      }
      const putBack = back ? op.removed : op.added, takeOut = back ? op.added : op.removed;
      if (takeOut?.length) { const gone = takeOut.filter(({ row }) => { const { line } = find(String(row.id)); const fine = line && main(line) === main(row); if (!fine) kept += 1; return fine; }); if (gone.length) now.current.removeManual(gone.map(({ row }) => row.id)); }
      if (putBack?.length) insert(putBack.filter(({ row }) => !find(String(row.id)).line));
      if (op.layout) {
        const [from_, to_] = back ? [op.layout.after, op.layout.before] : [op.layout.before, op.layout.after], here = layoutNow(now.current.latest.current.layout, from_);
        const same_ = Object.entries(from_).every(([name, part]) => Object.entries(part).every(([key, value]) => JSON.stringify(here[name][key]) === JSON.stringify(value ?? null)));
        if (same_) now.current.writeLayout(to_); else kept += 1;
      }
      if (op.excluded?.length) now.current.setExcluded(op.excluded, !back);
      to.current = [...to.current, op]; refresh((n) => n + 1);
      setNotice({ text: `${back ? "Annulé" : "Rétabli"} : ${op.label.toLowerCase()}.${kept ? ` ${many(kept, "valeur changée", "valeurs changées")} depuis : ${kept > 1 ? "elles sont gardées" : "elle est gardée"}.` : ""}` });
    };
    queue.current = queue.current.then(step, step);
    return queue.current;
  }, [insert, read, write]);
  return { read, write, apply, typed, insert, arrange, remove, record, notice, setNotice, undo: () => play(undos, redos, true), redo: () => play(redos, undos, false), canUndo: undos.current.length > 0, canRedo: redos.current.length > 0 };
}
