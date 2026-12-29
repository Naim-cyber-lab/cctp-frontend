import { useMemo, useRef, useState } from "react";
import { ArrowLeft, Search, Trash2 } from "lucide-react";
import { keepPrestation } from "../api/client";
import { usePrestations } from "../hooks/usePrestations";
import { LEVEL_TEXT, UNITS, amountText, findPrestations, fold, num, originText, price, provenanceOf, sameUnit, unitText } from "../utils/prestations";
import { PrestaDialog } from "./PrestaDialog";
import { PriceOptions } from "./PriceOptions";

const PAGE = 50, BLANK = { label: "", unit: "u", family: "", lot: "" };
const plural = (n) => (n > 1 ? "s" : "");

/** ECO-ADD : une seule fenêtre pour ajouter un poste à l'estimation ou une prestation à la DPGF. On cherche, on coche, on vérifie quantités et prix, on ajoute. */
export function PrestationPicker({ usage, title, lot = null, department = "", project = "", existing = [], onAdd, onClose }) {
  const { data, error, reload } = usePrestations(usage, department, project);
  const [query, setQuery] = useState(""), [family, setFamily] = useState(""), [priced, setPriced] = useState(false), [wide, setWide] = useState(!lot), [limit, setLimit] = useState(PAGE);
  const [chosen, setChosen] = useState([]), [step, setStep] = useState("list"), [free, setFree] = useState(BLANK), [busy, setBusy] = useState(false), [fail, setFail] = useState("");
  const body = useRef(null), scroll = useRef(0), study = usage === "ESTIMATION";
  const items = data?.items || [], filters = { query, family, priced, usage };
  const found = useMemo(() => findPrestations(items, { ...filters, lot: wide ? "" : lot?.id }), [items, query, family, priced, wide, lot?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const elsewhere = useMemo(() => (wide ? 0 : findPrestations(items, filters).length - found.length), [items, found, wide]); // eslint-disable-line react-hooks/exhaustive-deps
  const families = useMemo(() => [...new Set(items.filter((one) => wide || one.lot === lot?.id).map((one) => one.family).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")), [items, wide, lot?.id]);
  const isOn = (item) => chosen.some((row) => row.item?.key === item.key);
  const toggle = (item) => setChosen(isOn(item) ? chosen.filter((row) => row.item?.key !== item.key) : [...chosen, { id: item.key, item, label: item.label, unit: item.unit, quantity: "", choice: item.options[0]?.id || "none", own: "", keep: false }]);
  const go = (next) => { if (step === "list") scroll.current = body.current?.scrollTop || 0; setFail(""); setStep(next); window.setTimeout(() => { if (body.current) body.current.scrollTop = next === "list" ? scroll.current : 0; }, 0); };
  const edit = (id, change) => setChosen(chosen.map((row) => (row.id === id ? { ...row, ...change } : row)));
  const twin = (row) => existing.find((one) => (row.item?.itemKey && one.itemKey === row.item.itemKey) || (fold(one.label) === fold(row.label) && sameUnit(one.unit, row.unit)));
  const addFree = () => { const label = free.label.trim(); setChosen([...chosen, { id: crypto.randomUUID(), item: null, label, unit: free.unit, family: free.family, lot: free.lot || lot?.id || "", quantity: "", choice: "own", own: "", keep: false }]); setFree(BLANK); go("confirm"); };
  const ready = chosen.length > 0 && chosen.every((row) => row.label.trim().length > 1 && (num(row.quantity) === null || num(row.quantity) >= 0) && (row.choice !== "own" || row.own === "" || num(row.own) > 0));
  const finish = async () => {
    setBusy(true); setFail("");
    try {
      const rows = [];
      for (const row of chosen) {
        const option = row.item?.options.find((one) => one.id === row.choice) || null, own = row.choice === "own" ? num(row.own) : null;
        let itemKey = row.item?.itemKey || "";
        if (row.keep && data?.canWrite) itemKey = (await keepPrestation({ itemKey: itemKey || null, label: row.label, unit: row.unit, lot: row.item?.lot || row.lot || lot?.id || "", price: own ?? null })).itemKey;
        rows.push({ item: row.item, itemKey, label: row.label.trim(), unit: row.unit, family: row.item?.family || row.family || "", quantity: num(row.quantity), option, price: option ? option.price : own, min: option?.min ?? null, max: option?.max ?? null, provenance: option ? provenanceOf(option) : own !== null ? { level: "OWN", label: "Prix saisi" } : null });
      }
      onAdd(rows);
    } catch (reason) { setFail(reason?.detail?.message || reason?.message || "L’ajout n’a pas abouti."); setBusy(false); }
  };
  const count = <span className="presta-count" aria-live="polite" data-presta-count={chosen.length}>{chosen.length ? `${chosen.length} sélectionnée${plural(chosen.length)}` : "Aucune sélection"}</span>;
  const footer = step === "list" ? <>{count}<button type="button" className="presta-link" data-presta-free onClick={() => { setFree({ ...BLANK, label: found.length ? "" : query.trim() }); go("free"); }}>+ Créer une prestation personnalisée</button><button type="button" className="presta-main" data-presta-next disabled={!chosen.length} onClick={() => go("confirm")}>Ajouter la sélection</button></>
    : step === "free" ? <><button type="button" onClick={() => go("list")}><ArrowLeft size={15} /> Retour</button><button type="button" className="presta-main" data-presta-free-save disabled={free.label.trim().length < 3} onClick={addFree}>Continuer</button></>
      : <><button type="button" data-presta-back disabled={busy} onClick={() => go("list")}><ArrowLeft size={15} /> Retour à la liste</button><button type="button" className="presta-main" data-presta-add disabled={busy || !ready} onClick={finish}>{busy ? "Ajout…" : `Ajouter ${chosen.length > 1 ? `les ${chosen.length} prestations` : "la prestation"}`}</button></>;
  return <PrestaDialog wide title={step === "free" ? "Créer une prestation" : step === "confirm" ? "Quantités et prix" : title} subtitle={step === "list" ? (lot && !wide ? `Lot ${lot.label}` : study ? "Postes d’étude, prestations détaillées, ratios et provisions" : "Tous les lots") : step === "confirm" ? "Tout reste modifiable ensuite." : ""} onClose={onClose} dirty={chosen.length > 0 && !busy} footer={footer} bodyRef={body} data-presta-picker={usage} data-presta-step={step}>
    {(error || fail) && <p className="presta-error" role="alert">{error || fail} {error && <button type="button" className="presta-link" onClick={reload}>Réessayer</button>}</p>}
    {step === "list" && <>
      <div className="presta-tools"><label className="presta-search"><Search size={17} aria-hidden="true" /><input type="search" autoFocus data-presta-search aria-label="Rechercher une prestation" placeholder="Rechercher : porte sectionnelle, cloison, résine…" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} /></label>
        <select aria-label="Famille" data-presta-family value={family} onChange={(event) => { setFamily(event.target.value); setLimit(PAGE); }}><option value="">Toutes les familles</option>{families.map((one) => <option key={one}>{one}</option>)}</select>
        <label className="presta-check"><input type="checkbox" data-presta-priced checked={priced} onChange={(event) => setPriced(event.target.checked)} /> Avec un prix</label></div>
      {!data ? !error && <p className="presta-hint" role="status">Chargement des prestations…</p> : <>
        <ul className="presta-list">{found.slice(0, limit).map((item) => <li key={item.key} className={isOn(item) ? "is-on" : ""}><label data-presta-item={item.key}><input type="checkbox" checked={isOn(item)} onChange={() => toggle(item)} />
          <span><b>{item.name}</b>{item.description && <small>{item.description}</small>}<small>{[item.family, item.level !== "DETAILED" && LEVEL_TEXT[item.level], wide && !study && item.lotLabel].filter(Boolean).join(" · ")}</small></span>
          <span className="presta-price"><strong>{amountText(item.options[0], item.unit)}</strong><small>{originText(item) || `par ${unitText(item.unit)}`}</small></span></label></li>)}</ul>
        {!found.length && <p className="presta-hint" data-presta-empty>Aucune prestation ne correspond{lot && !wide ? " dans ce lot" : ""}.</p>}
        {found.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)}>Afficher la suite ({found.length - limit})</button>}
        {lot && (wide ? <button type="button" className="presta-link" onClick={() => setWide(false)}>Revenir au lot {lot.label}</button> : elsewhere > 0 && <button type="button" className="presta-link" data-presta-wide onClick={() => setWide(true)}>Chercher dans tous les lots ({elsewhere} de plus)</button>)}</>}
    </>}
    {step === "free" && <form className="presta-form" data-presta-free-form onSubmit={(event) => { event.preventDefault(); if (free.label.trim().length > 2) addFree(); }}>
      <label>Désignation<input autoFocus data-presta-free-label maxLength={200} value={free.label} onChange={(event) => setFree({ ...free, label: event.target.value })} /></label>
      <div className="presta-pair"><label>Unité<select data-presta-free-unit value={free.unit} onChange={(event) => setFree({ ...free, unit: event.target.value })}>{UNITS.map((one) => <option key={one}>{one}</option>)}</select></label>
        {study && <label>Famille (facultatif)<input list="presta-families" value={free.family} onChange={(event) => setFree({ ...free, family: event.target.value })} /><datalist id="presta-families">{families.map((one) => <option key={one} value={one} />)}</datalist></label>}</div></form>}
    {step === "confirm" && <ul className="presta-confirm">{chosen.map((row) => { const same = twin(row), option = row.item?.options.find((one) => one.id === row.choice), unit = option ? option.price : row.choice === "own" ? num(row.own) : null, quantity = num(row.quantity); return <li key={row.id} data-presta-row={row.item?.key || "free"}>
      <div className="presta-row"><label className="presta-grow">Désignation<input data-presta-label maxLength={200} value={row.label} onChange={(event) => edit(row.id, { label: event.target.value })} /></label>
        <label>Quantité ({unitText(row.unit)})<input type="number" min="0" step="any" inputMode="decimal" placeholder="À renseigner" data-presta-qty value={row.quantity} onChange={(event) => edit(row.id, { quantity: event.target.value })} /></label>
        <button type="button" className="presta-x" aria-label={`Retirer ${row.label}`} data-presta-remove onClick={() => { const next = chosen.filter((one) => one.id !== row.id); setChosen(next); if (!next.length) go("list"); }}><Trash2 size={16} /></button></div>
      {same && <p className="presta-warn" data-presta-twin>Déjà présent : « {same.label} ». Vous pouvez l’ajouter quand même.</p>}
      <details open={!row.item || chosen.length === 1}><summary data-presta-price-toggle><span>Prix : <b>{option ? `${amountText(option, row.unit)}, ${option.level === "STANDARD" ? option.label : option.label[0].toLowerCase() + option.label.slice(1)}` : row.choice === "own" ? (unit ? `${price(unit)}/${unitText(row.unit)}, saisi par vous` : "à saisir") : "à chiffrer"}</b></span>{quantity !== null && unit !== null && <strong>{price(Math.round(quantity * unit * 100) / 100)} HT</strong>}</summary>
        <PriceOptions item={row.item} unit={row.unit} name={`price-${row.id}`} value={row.choice} onChange={(choice) => edit(row.id, { choice })} />
        {row.choice === "own" && <label className="presta-own">Prix unitaire HT (€/{unitText(row.unit)})<input type="number" min="0" step="any" data-presta-own value={row.own} onChange={(event) => edit(row.id, { own: event.target.value })} /></label>}
        {data?.canWrite && (!row.item || (row.choice === "own" && num(row.own) > 0)) && <label className="presta-check"><input type="checkbox" data-presta-keep checked={row.keep} onChange={(event) => edit(row.id, { keep: event.target.checked })} /> Enregistrer également {row.item ? "ce prix" : "cette prestation"} pour mon agence</label>}</details></li>; })}</ul>}
  </PrestaDialog>;
}
