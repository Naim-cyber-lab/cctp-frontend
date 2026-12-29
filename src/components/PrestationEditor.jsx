import { useMemo, useState } from "react";
import { keepPrestation } from "../api/client";
import { usePrestations } from "../hooks/usePrestations";
import { UNITS, fold, num, price, provenanceOf, sameUnit, unitText } from "../utils/prestations";
import { PrestaDialog } from "./PrestaDialog";
import { PriceOptions } from "./PriceOptions";

const show = (value) => (value === null || value === undefined ? "" : String(value));
const TYPES = [["WORKS", "Travaux"], ["ALLOWANCE", "Provision"], ["REFERENCE_VALUE", "Valeur de référence"], ["TOTAL_OPERATION", "Coût total de l’opération"]];

/** ECO-ADD-05 / FEAS-EST-03 : régler un poste déjà ajouté. Le changement vaut pour ce projet ; l'agence n'est modifiée que si la case est cochée. */
export function PrestationEditor({ usage, title = "Modifier le poste", value, department = "", project = "", surfaces = [], zones = [], families = [], lots = [], onSave, onClose }) {
  const study = usage === "ESTIMATION", { data } = usePrestations(usage, department, project);
  const start = useMemo(() => ({ label: value.label || "", description: value.description || "", family: value.family || "", lotId: value.lotId || "", quantity: show(value.quantity), unit: value.unit || "u", method: value.method || (value.unit === "forfait" ? "LUMP" : "UNIT"), basis: value.basis || "", mode: value.price == null && value.min != null ? "RANGE" : "PRICE",
    price: show(value.price), min: show(value.min), max: show(value.max), assumptions: value.assumptions || "", source: value.source || "", type: value.type || "WORKS", zone: value.zone || "", optional: Boolean(value.optional), group: value.group || "", choice: value.price == null && value.min == null ? "none" : "kept" }), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [form, setForm] = useState(start), [keep, setKeep] = useState(false), [busy, setBusy] = useState(false), [fail, setFail] = useState("");
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value });
  const item = data?.items.find((one) => value.itemKey && one.itemKey === value.itemKey) || data?.items.find((one) => fold(one.label) === fold(form.label)) || null;
  const usable = item && sameUnit(item.unit, form.unit) && form.method !== "LUMP" ? item : null;
  const own = (change) => setForm({ ...form, ...change, choice: "own" });
  const choose = (id) => { const option = usable?.options.find((one) => one.id === id); setForm({ ...form, choice: id, ...(option ? { mode: "PRICE", price: show(option.price), min: show(option.min), max: show(option.max) } : id === "none" ? { price: "", min: "", max: "" } : {}) }); };
  const method = (next) => setForm({ ...form, method: next, ...(next === "LUMP" ? { unit: "forfait", quantity: "1", basis: "" } : form.method === "LUMP" ? { unit: value.unit && value.unit !== "forfait" ? value.unit : "u", quantity: "" } : {}) });
  const quantity = num(form.quantity), pu = form.mode === "PRICE" ? num(form.price) : null, low = num(form.min), high = num(form.max), ranged = form.mode === "RANGE" && low !== null && high !== null;
  const wrong = form.label.trim().length < 2 ? "Indiquez la désignation." : (pu !== null && !(pu > 0)) || (low !== null && low < 0) ? "Le prix doit être supérieur à 0." : form.mode === "RANGE" && (low === null) !== (high === null) ? "Indiquez le minimum et le maximum." : ranged && low > high ? "Le minimum dépasse le maximum." : quantity !== null && quantity < 0 ? "La quantité ne peut pas être négative." : "";
  const total = quantity === null ? "" : pu !== null ? `${price(Math.round(quantity * pu * 100) / 100)} HT` : ranged ? `${price(quantity * low)} – ${price(quantity * high)} HT` : "";
  const dirty = JSON.stringify(form) !== JSON.stringify(start) || keep, canKeep = data?.canWrite && form.method !== "LUMP" && form.label.trim().length > 2;
  const save = async () => {
    if (wrong) return; setBusy(true); setFail("");
    try {
      const option = usable?.options.find((one) => one.id === form.choice) || null;
      let itemKey = value.itemKey || "";
      if (keep && canKeep) itemKey = (await keepPrestation({ itemKey: itemKey || item?.itemKey || null, label: form.label, unit: form.unit, lot: form.lotId || item?.lot || "", price: pu, min: pu !== null ? low : null, max: pu !== null ? high : null, note: form.assumptions || null })).itemKey;
      onSave({ ...form, label: form.label.trim(), quantity, price: pu, min: low, max: high, itemKey, item, option, priceChanged: form.choice !== "kept" || form.mode !== start.mode, provenance: form.choice === "kept" ? undefined : option ? provenanceOf(option) : pu !== null || ranged ? { level: "OWN", label: "Prix saisi" } : null, kept: keep && canKeep });
    } catch (reason) { setFail(reason?.detail?.message || reason?.message || "L’enregistrement n’a pas abouti."); setBusy(false); }
  };
  return <PrestaDialog wide title={title} onClose={onClose} dirty={dirty && !busy} data-presta-editor={usage}
    footer={<><span className="presta-count">{wrong ? <em role="alert">{wrong}</em> : total ? <>Total : <b data-editor-total>{total}</b></> : "Total à compléter"}</span><button type="button" onClick={onClose}>Annuler</button><button type="button" className="presta-main" data-editor-save disabled={busy || Boolean(wrong)} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</button></>}>
    {fail && <p className="presta-error" role="alert">{fail}</p>}
    <div className="presta-form">
      <label>Désignation<input data-editor-label maxLength={200} value={form.label} onChange={set("label")} /></label>
      <label>Caractéristiques<input data-editor-description maxLength={400} placeholder="Dimensions, matériau, performance…" value={form.description} onChange={set("description")} /></label>
      {study && <div className="presta-pair"><label>Famille<input list="editor-families" data-editor-family value={form.family} onChange={set("family")} /><datalist id="editor-families">{families.map((one) => <option key={one} value={one} />)}</datalist></label>
        <label>Nature du montant<select data-editor-type value={form.type} onChange={set("type")}>{TYPES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label></div>}
      {lots.length > 1 && <label>Lot<select data-editor-lot value={form.lotId} onChange={set("lotId")}>{lots.map((one) => <option key={one.lotId} value={one.lotId}>{one.designation}</option>)}</select></label>}
      <fieldset><legend>Mode de calcul</legend><div className="presta-seg">{[["UNIT", "Quantité × prix"], ["LUMP", "Forfait"], ...(study ? [["RATIO", "Ratio sur une surface"]] : [])].map(([id, label]) => <button key={id} type="button" aria-pressed={form.method === id} data-editor-method={id} onClick={() => method(id)}>{label}</button>)}</div></fieldset>
      {form.method === "RATIO" && surfaces.length > 0 && <label>Surface du cadrage<select data-editor-basis value={form.basis} onChange={(event) => { const found = surfaces.find((one) => one.key === event.target.value); setForm({ ...form, basis: event.target.value, ...(found ? { quantity: show(found.value) } : {}) }); }}><option value="">Saisir la surface</option>{surfaces.map((one) => <option key={one.key} value={one.key}>{one.label} : {one.value.toLocaleString("fr-FR")} {one.unit || "m²"}</option>)}</select></label>}
      {form.method !== "LUMP" && <div className="presta-pair"><label>Quantité<input type="number" min="0" step="any" inputMode="decimal" data-editor-qty value={form.quantity} disabled={Boolean(form.basis)} onChange={set("quantity")} /></label><label>Unité<select data-editor-unit value={form.unit} onChange={set("unit")}>{[...new Set([form.unit, ...UNITS])].map((one) => <option key={one} value={one}>{unitText(one)}</option>)}</select></label></div>}
      <fieldset><legend>{form.method === "LUMP" ? "Montant" : "Prix unitaire"} HT</legend>
        {study && <div className="presta-seg">{[["PRICE", "Un prix"], ["RANGE", "Une fourchette"]].map(([id, label]) => <button key={id} type="button" aria-pressed={form.mode === id} data-editor-mode={id} onClick={() => own({ mode: id })}>{label}</button>)}</div>}
        {form.mode === "RANGE" ? <div className="presta-pair"><label>Minimum (€)<input type="number" min="0" step="any" data-editor-min value={form.min} onChange={(event) => own({ min: event.target.value })} /></label><label>Maximum (€)<input type="number" min="0" step="any" data-editor-max value={form.max} onChange={(event) => own({ max: event.target.value })} /></label></div>
          : <label>{form.method === "LUMP" ? "Montant (€)" : `Prix (€/${unitText(form.unit)})`}<input type="number" min="0" step="any" inputMode="decimal" placeholder="À chiffrer" data-editor-price value={form.price} onChange={(event) => own({ price: event.target.value, min: "", max: "" })} /></label>}
        {value.provenance?.label && form.choice === "kept" && <p className="presta-hint" data-editor-provenance>Origine actuelle : {value.provenance.label}{value.provenance.source ? `, ${value.provenance.source}` : ""}</p>}
        {usable ? <details open={form.choice === "none" || usable.options.some((one) => one.id === form.choice)} data-editor-references><summary>Consulter les prix connus ({usable.options.length})</summary><PriceOptions item={usable} unit={form.unit} name="editor-price" value={form.choice} onChange={choose} /></details>
          : data && <p className="presta-hint" data-editor-no-reference>{item && form.method !== "LUMP" ? `Les prix connus sont par ${unitText(item.unit)} : ils ne se comparent pas à un prix par ${unitText(form.unit)}.` : "Aucun prix connu pour cette prestation."}</p>}</fieldset>
      <label>Hypothèses<textarea rows={2} data-editor-assumptions maxLength={600} placeholder="Ce que le prix comprend ou exclut" value={form.assumptions} onChange={set("assumptions")} /></label>
      {study && <><div className="presta-pair"><label>Source (facultatif)<input data-editor-source value={form.source} onChange={set("source")} /></label>{zones.length > 0 && <label>Zone<select data-editor-zone value={form.zone} onChange={set("zone")}><option value="">Sans zone</option>{zones.map((one) => <option key={one}>{one}</option>)}</select></label>}</div>
        <label className="presta-check"><input type="checkbox" data-editor-optional checked={form.optional} onChange={set("optional")} /> C’est une option, à inclure ou non dans l’estimation</label>
        {form.optional && <label>Variante de (facultatif)<input data-editor-group placeholder="Ex. chauffage" value={form.group} onChange={set("group")} /><small>Dans un même groupe, une seule option est comptée à la fois.</small></label>}</>}
      {canKeep && <label className="presta-check presta-keep"><input type="checkbox" data-editor-keep checked={keep} onChange={(event) => setKeep(event.target.checked)} /> <span>Enregistrer également cette prestation{pu !== null ? " et son prix" : ""} pour mon agence<small>Sinon, le changement ne concerne que ce projet.</small></span></label>}
      {value.provenance?.sourceNote && <p className="presta-hint">{value.provenance.sourceNote}</p>}
    </div></PrestaDialog>;
}
