import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { downloadDevis, downloadDevisAs, previewDevisReimport } from "../api/client";
import { FREE, NAMES, asText, many, parseNumber, planBulk, sum, totalAfter, UNITS } from "../utils/dpgfGrid";

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
/** Fenêtre commune du tableur : titre, contenu, actions en bas. */
export function GridDialog({ title, wide = false, onClose, footer, children, ...rest }) {
  const box = useRef(null), before = useRef(document.activeElement);
  useEffect(() => { const back = before.current; (box.current.querySelector("[data-first]") || box.current).focus(); return () => back?.isConnected && back.focus?.({ preventScroll: true }); }, []);
  return createPortal(<div className="confirm-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section ref={box} tabIndex={-1} className={`dg-dialog${wide ? " is-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} {...rest} onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } }}>
      <header><h2>{title}</h2><button type="button" aria-label="Fermer" onClick={onClose}><X size={18} /></button></header>
      <div className="dg-dialog-body">{children}</div>{footer && <footer>{footer}</footer>}</section></div>, document.body);
}
export const Refused = ({ items, title = "Ce qui ne sera pas modifié" }) => items.length > 0 && <section data-refused><h3>{title} ({items.length})</h3><ul className="dg-list">{items.slice(0, 60).map((one, index) => <li key={index}><b>{one.where}</b> {one.name}<small>{one.why}</small></li>)}</ul>{items.length > 60 && <p>Et {items.length - 60} autres.</p>}</section>;

/** Collage avec des valeurs à écarter : on le dit avant d'écrire quoi que ce soit. */
export function PasteDialog({ plan, onApply, onClose }) {
  const n = plan.cells.length;
  return <GridDialog title="Coller dans la DPGF" onClose={onClose} data-paste-dialog footer={<><button type="button" onClick={onClose}>{n ? "Annuler" : "Fermer"}</button>{n > 0 && <button type="button" className="is-main" data-first data-paste-apply onClick={() => onApply(plan)}>Coller {many(n, "valeur")}</button>}</>}>
    <p>{n ? `${many(n, "valeur peut être collée", "valeurs peuvent être collées")}.` : "Aucune valeur ne peut être collée ici."}</p><Refused items={plan.refused} /></GridDialog>;
}

const KINDS = { unit: "Changer l’unité", quantity: "Même quantité", price: "Même prix unitaire", percent: "Augmenter ou baisser les prix", move: "Déplacer vers un autre lot" };
export const BULK = KINDS;
/** Modification de plusieurs postes : aperçu, postes incompatibles, puis application. */
export function BulkDialog({ kind, rows, lots, onApply, onClose }) {
  const units = [...new Set(rows.map((row) => row.unit))].sort((a, b) => rows.filter((row) => row.unit === b).length - rows.filter((row) => row.unit === a).length);
  const [text, setText] = useState(kind === "unit" ? units[0] : ""), [unit, setUnit] = useState(units[0]), number = parseNumber(text.replace(/^[+-]/, "")), minus = text.trim().startsWith("-");
  const choice = kind === "unit" || kind === "move", ready = choice ? Boolean(text) : number.ok && number.value !== null && (!minus || (kind === "percent" && number.value <= 100));
  const plan = ready ? planBulk(rows, kind, choice ? text : kind === "percent" && minus ? -number.value : number.value, unit) : { changes: [], refused: [] };
  const shown = (change, value) => (change.field === "unitPrice" ? (value === null ? "aucun" : euro.format(value)) : change.field === "quantity" ? (value === null ? "aucune" : asText(value)) : change.field === "lotId" ? lots.find((lot) => lot.lotId === value)?.designation || "Hors lot" : value);
  const before = sum(rows), after = totalAfter(rows, plan.changes);
  return <GridDialog title={`${KINDS[kind]} (${many(rows.length, "poste")})`} wide onClose={onClose} data-bulk-dialog={kind} footer={<><button type="button" onClick={onClose}>Annuler</button><button type="button" className="is-main" data-bulk-apply disabled={!plan.changes.length} onClick={() => onApply(KINDS[kind], plan.changes)}>{plan.changes.length ? `Modifier ${many(plan.changes.length, "poste")}` : "Modifier"}</button></>}>
    <form className="dg-fields" onSubmit={(event) => { event.preventDefault(); if (plan.changes.length) onApply(KINDS[kind], plan.changes); }}>
      {kind === "unit" && <label>Nouvelle unité<select data-first data-bulk-value value={text} onChange={(event) => setText(event.target.value)}>{[...new Set([...units, ...UNITS])].map((one) => <option key={one}>{one}</option>)}</select></label>}
      {kind === "move" && <label>Lot<select data-first data-bulk-value value={text} onChange={(event) => setText(event.target.value)}><option value="">Choisir un lot</option>{lots.map((lot) => <option key={lot.lotId} value={lot.lotId}>{lot.designation}</option>)}</select></label>}
      {!choice && <label>{{ quantity: "Quantité", price: "Prix unitaire HT", percent: "Variation en %" }[kind]}<input data-first data-bulk-value inputMode="decimal" value={text} placeholder={kind === "percent" ? "Ex. 5 ou -3" : ""} aria-invalid={Boolean(text) && !ready} onChange={(event) => setText(event.target.value)} /></label>}
      {["quantity", "price"].includes(kind) && units.length > 1 && <label>Pour les postes au<select data-bulk-unit value={unit} onChange={(event) => setUnit(event.target.value)}>{units.map((one) => <option key={one}>{one}</option>)}</select></label>}
    </form>
    {plan.changes.length > 0 && <section data-bulk-preview><h3>Ce qui va changer</h3><ul className="dg-list">{plan.changes.slice(0, 60).map((change) => <li key={change.row.key}><b>{change.row.number}</b> {change.row.designation}<small>{shown(change, change.before)} → <b>{shown(change, change.value)}</b></small></li>)}</ul>{plan.changes.length > 60 && <p>Et {plan.changes.length - 60} autres.</p>}
      {before !== after && <p data-bulk-total>Total HT de la sélection : {euro.format(before)} avant, <b>{euro.format(after)}</b> après.</p>}
      {["price", "percent"].includes(kind) && <p>Un prix signalé « à vérifier » le reste : ce changement ne vaut pas vérification.</p>}</section>}
    <Refused items={plan.refused} /></GridDialog>;
}

/** Suppression : ce qui disparaît, ce qui reste. Annulable ensuite. */
export function DeleteDialog({ rows, tasks, onApply, onSource, onWhy, onClose }) {
  const made = rows.filter((row) => !row.manual), one = rows.length === 1 && rows[0], planned = rows.filter((row) => tasks[row.key]?.length);
  const extra = made.length === 1 && one ? { "data-devis-exclude-dialog": "" } : planned.length ? { "data-dpgf-delete-dialog": "" } : {};
  return <GridDialog title={one ? "Supprimer ce poste de la DPGF" : `Supprimer ${rows.length} postes de la DPGF`} onClose={onClose} data-delete-dialog {...extra} footer={<><button type="button" data-delete-cancel onClick={onClose}>Annuler</button>
    {planned.length > 0 && <button type="button" data-dpgf-delete-line-and-task onClick={() => onApply(rows, planned.flatMap((row) => tasks[row.key]))}>Supprimer aussi {planned.length > 1 ? "les tâches" : "la tâche"} du planning</button>}
    <button type="button" className="is-danger" data-first {...(extra["data-devis-exclude-dialog"] === "" ? { "data-devis-exclude-confirm": "" } : planned.length ? { "data-dpgf-delete-line-only": "" } : { "data-delete-confirm": "" })} onClick={() => onApply(rows, [])}>{planned.length ? "Supprimer seulement de la DPGF" : "Supprimer de la DPGF"}</button></>}>
    {one ? <p>« {one.designation || "Poste sans désignation"} »</p> : <ul className="dg-list">{rows.slice(0, 12).map((row) => <li key={row.key}><b>{row.number}</b> {row.designation}</li>)}{rows.length > 12 && <li>Et {rows.length - 12} autres.</li>}</ul>}
    {made.length > 0 && <p>{made.length === rows.length ? (one ? "Ce poste vient du CCTP." : "Ces postes viennent du CCTP.") : `${many(made.length, "poste vient", "postes viennent")} du CCTP.`} L’ouvrage et ses réponses restent dans le CCTP. Le poste ne compte plus dans le total ni dans l’export, et ne revient pas tout seul : vous pourrez le rétablir sous le tableau.</p>}
    {planned.length > 0 && <p>{planned.length > 1 ? `${planned.length} postes sont liés` : "Ce poste est lié"} au planning. La tâche n’est pas supprimée sans votre accord.</p>}
    {one && made.length > 0 && <p className="dg-links">{onSource && <button type="button" data-devis-exclude-source onClick={() => onSource(one)}>Modifier plutôt la réponse du CCTP</button>}<button type="button" data-devis-exclude-why onClick={() => onWhy(one)}>Pourquoi ce poste existe ?</button></p>}
  </GridDialog>;
}

/** Livrable à exporter. Le cadre destiné aux entreprises ne contient aucun prix de l'agence. */
export function ExportDialog({ projectId, name, start = "internal", onClose }) {
  const [mode, setMode] = useState(start), [descriptions, setDescriptions] = useState(true), [quantities, setQuantities] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const run = async () => { setBusy(true); setError(""); try { if (mode === "detail") await downloadDevis(projectId, name, true); else await downloadDevisAs(projectId, mode === "company" ? `${name} - cadre entreprises` : name, { mode, descriptions, quantities }); onClose(); } catch (reason) { setError(reason.message); setBusy(false); } };
  const options = [["internal", "Estimation interne du maître d’œuvre", "Quantités, prix, montants et sous-totaux. Ce fichier peut être modifié dans Excel puis réimporté."], ["company", "Cadre de DPGF destiné aux entreprises", "Les prix sont à remplir par l’entreprise ; les totaux se calculent tout seuls. Aucun prix de votre agence n’y figure."], ["detail", "Tableau détaillé avec colonnes de suivi", "Avec vos prix. Ajoute le type de poste, le rattachement et la règle. À garder en interne."]];
  return <GridDialog title="Exporter la DPGF" onClose={onClose} data-export-dialog footer={<><button type="button" onClick={onClose}>Annuler</button><button type="button" className="is-main" data-first data-export-run disabled={busy} onClick={run}>{busy ? "Préparation…" : "Télécharger le fichier Excel"}</button></>}>
    <fieldset className="dg-choices"><legend>Document à produire</legend>{options.map(([value, label, help]) => <label key={value}><input type="radio" name="dpgf-export" data-export-mode={value} {...(value === "detail" ? { "data-devis-export-canonical": "" } : {})} checked={mode === value} onChange={() => setMode(value)} /><span><b>{label}</b><small>{help}</small></span></label>)}</fieldset>
    {mode !== "detail" && <label className="dg-tick"><input type="checkbox" data-export-descriptions checked={descriptions} onChange={(event) => setDescriptions(event.target.checked)} /> Ajouter les descriptions</label>}
    {mode === "company" && <label className="dg-tick"><input type="checkbox" data-export-quantities checked={quantities} onChange={(event) => setQuantities(event.target.checked)} /> Préremplir les quantités</label>}
    {error && <p className="dg-error" role="alert">{error}</p>}</GridDialog>;
}

const label = (field, value) => (value === null || value === undefined || value === "" ? "vide" : field === "unitPrice" ? euro.format(value) : field === "quantity" ? asText(value) : value);
/** Réimport d'un export Calepin modifié dans Excel : chaque différence est montrée et se choisit. Rien ne part vers les prix de l'agence. */
export function ReimportDialog({ devis, edits, lots, onClose }) {
  const [diff, setDiff] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [picked, setPicked] = useState(new Set()), input = useRef(null);
  const lotIds = new Set([...lots.map((lot) => lot.lotId), FREE]);
  const load = async (file) => {
    if (!file) return;
    setBusy(true); setError(""); setDiff(null);
    try { await devis.settle(); const next = await previewDevisReimport(devis.cctpId, file); await devis.reload(); setDiff(next); setPicked(new Set([...next.changes.map((one, i) => (one.conflict ? null : `c${i}`)), ...next.added.map((_, i) => `a${i}`)].filter(Boolean))); } catch (reason) { setError(reason.message); } finally { setBusy(false); if (input.current) input.current.value = ""; }
  };
  const has = (id) => picked.has(id), toggle = (id) => setPicked((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  const apply = () => {
    const chosen = diff.changes.filter((_, i) => has(`c${i}`)), added = diff.added.filter((_, i) => has(`a${i}`)), removed = diff.removed.filter((_, i) => has(`r${i}`));
    if (chosen.length) edits.apply("Réimport Excel", chosen.map((one) => ({ key: one.key, field: one.field, value: one.value })));
    if (added.length) edits.insert(added.map((one) => ({ row: { id: crypto.randomUUID(), lotId: lotIds.has(one.lotId) ? one.lotId : FREE, designation: one.designation, shortDescription: one.description, unit: one.unit, quantity: { value: one.quantity }, unitPrice: one.unitPrice } })), "Postes réimportés");
    if (removed.length) edits.remove(removed, "Suppression par réimport");
    edits.setNotice({ text: `Réimport terminé : ${many(chosen.length, "valeur changée", "valeurs changées")}, ${many(added.length, "poste ajouté", "postes ajoutés")}, ${many(removed.length, "supprimé")}.`, undo: true });
    onClose();
  };
  const line = (id, where, name, text, warn) => <li key={id}><label><input type="checkbox" data-reimport-pick={id} checked={has(id)} onChange={() => toggle(id)} /><span>{where && <b>{where}</b>} {name}<small>{text}</small>{warn && <small className="is-warn">{warn}</small>}</span></label></li>;
  const group = (title, prefix, items, render) => items.length > 0 && <section data-reimport-group={prefix}><h3>{title} ({items.length})</h3><ul className="dg-list">{items.map(render)}</ul></section>;
  const changes = diff?.changes.map((one, i) => ({ ...one, id: `c${i}` })) || [], row = (one) => line(one.id, `Ligne ${one.row}`, one.designation, <>{NAMES[one.field]} : {label(one.field, one.current)} → <b>{label(one.field, one.value)}</b></>, one.conflict && `Aussi modifié dans Calepin depuis l’export (valeur exportée : ${label(one.field, one.exported)}).`);
  const nothing = diff && !changes.length && !diff.added.length && !diff.removed.length;
  return <GridDialog title="Réimporter une DPGF modifiée dans Excel" wide onClose={onClose} data-reimport-dialog footer={<><button type="button" onClick={onClose}>{nothing ? "Fermer" : "Annuler"}</button>{diff && !nothing && <button type="button" className="is-main" data-reimport-apply disabled={!picked.size} onClick={apply}>Appliquer {many(picked.size, "changement")}</button>}</>}>
    {!diff && <><p>Choisissez l’« Estimation interne » exportée depuis ce projet, puis modifiée dans Excel. Vous verrez les différences avant d’appliquer quoi que ce soit.</p><p>L’offre d’une entreprise s’importe dans Consultation.</p></>}
    <label className="dg-file"><input ref={input} data-first type="file" accept=".xlsx" data-reimport-file disabled={busy} onChange={(event) => load(event.target.files?.[0])} />{busy ? "Lecture du fichier…" : diff ? "Choisir un autre fichier" : "Choisir le fichier Excel"}</label>
    {error && <p className="dg-error" role="alert" data-reimport-error>{error}</p>}
    {nothing && <p data-reimport-same>Aucune différence à appliquer entre ce fichier et la DPGF.</p>}
    {group("Conflits à trancher", "conflict", changes.filter((one) => one.conflict), row)}
    {group("Quantités", "quantity", changes.filter((one) => !one.conflict && one.field === "quantity"), row)}
    {group("Prix", "price", changes.filter((one) => !one.conflict && one.field === "unitPrice"), row)}
    {group("Autres changements", "other", changes.filter((one) => !one.conflict && !["quantity", "unitPrice"].includes(one.field)), row)}
    {group("Postes ajoutés", "added", diff?.added || [], (one, i) => line(`a${i}`, `Ligne ${one.row}`, one.designation, `${one.unit} · quantité ${label("quantity", one.quantity)} · prix ${label("unitPrice", one.unitPrice)}`))}
    {group("Postes absents du fichier", "removed", diff?.removed || [], (one, i) => line(`r${i}`, "", one.designation, "Cochez pour le supprimer de la DPGF."))}
    {diff && <Refused title="Lignes non reconnues ou non reprises" items={[...diff.unknown, ...diff.ignored].map((one) => ({ where: `Ligne ${one.row}`, name: one.designation, why: one.reason }))} />}
  </GridDialog>;
}
