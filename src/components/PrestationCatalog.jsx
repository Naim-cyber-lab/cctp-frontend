import { useEffect, useMemo, useState } from "react";
import { ChevronRight, Pencil, Plus } from "lucide-react";
import { getEconomySheet, keepPrestation, restoreDpgfCatalogItem, saveDpgfCatalogItem } from "../api/client";
import { usePrestations } from "../hooks/usePrestations";
import { LEVEL_TEXT, ORIGIN, UNITS, USAGE, amountText, findPrestations, num, optionFacts, originText, unitText } from "../utils/prestations";
import { HistorySource } from "./HistorySource";
import { LibDrawer } from "./LibDrawer";
import "../library.css";
import "../price-library.css";

const errorText = (reason) => reason?.detail?.message || reason?.message || "Une erreur est survenue";
const PAGE = 60, uses = (item) => item.usages.map((one) => USAGE[one]).join(" · ");

/** Une prestation : ce que c'est, où elle sert, et tous ses prix avec leur source. */
function Sheet({ item, items, canWrite, canPublish, onClose, onOpen, onOpenPrices, onOpenWork, onChanged }) {
  const [detail, setDetail] = useState(null), [form, setForm] = useState(null), [amount, setAmount] = useState(null), [source, setSource] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const agency = item.options.find((one) => one.level === "AGENCY"), others = item.options.filter((one) => one.level !== "AGENCY"), variants = items.filter((one) => one.group === item.group && one.key !== item.key);
  useEffect(() => { let live = true; setDetail(null); if (item.itemKey) getEconomySheet(item.itemKey).then((value) => live && setDetail(value), () => {}); return () => { live = false; }; }, [item.itemKey]);
  const act = async (fn, said, close) => { setBusy(true); setError(""); try { await fn(); await onChanged(said); setForm(null); setAmount(null); if (close) onClose(); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  const row = (one) => <li key={one.id}><div><b>{one.level === "HISTORY" ? one.label : ORIGIN[one.level]}</b><small>{[one.nature, optionFacts(one)].filter(Boolean).join(" · ")}</small>{one.scope && one.scope !== item.label && <small>« {one.scope} »</small>}</div><strong>{one.price ? amountText(one, item.unit) : "À renseigner"}</strong>{one.origin?.available && <span className="price-acts"><button type="button" data-prestation-source onClick={() => setSource(source === one ? null : one)}>{source === one ? "Fermer la source" : "Voir la source"}</button></span>}</li>;
  return <LibDrawer title={item.name} onClose={onClose} dirty={Boolean(form || amount)} data-prestation-sheet={item.key}>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {form ? <form className="lib-form" onSubmit={(event) => { event.preventDefault(); act(() => saveDpgfCatalogItem({ item_key: item.itemKey, mode: "ADD", label: form.label, unit: form.unit }), "Prestation modifiée. Les projets existants ne changent pas."); }}>
      <label>Désignation<input required minLength={3} maxLength={200} data-prestation-label value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} /></label><label>Unité<select disabled={item.options.length > 0} value={form.unit} onChange={(event) => setForm({ ...form, unit: event.target.value })}>{[...new Set([item.unit, ...UNITS])].map((one) => <option key={one}>{one}</option>)}</select></label>{item.options.length > 0 && <p className="lib-hint">L’unité ne change plus dès qu’un prix existe : créez une autre prestation.</p>}
      <div className="lib-actions"><button type="submit" className="lib-main" disabled={busy}>Enregistrer</button><button type="button" onClick={() => setForm(null)}>Annuler</button></div></form> : <>
      <dl className="lib-table">{[["Caractéristiques", item.description], ["Famille", item.family], ["Lot", item.lotLabel && `${item.lot} · ${item.lotLabel}`], ["Unité", unitText(item.unit)], ["Type", LEVEL_TEXT[item.level]], ["Utilisable dans", uses(item)], ["Créée par", item.custom ? "Votre agence" : item.itemKey ? "Calepin" : "Relevée dans vos documents"]].filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {item.custom && canPublish && <div className="lib-actions"><button type="button" data-prestation-edit onClick={() => setForm({ label: item.label, unit: item.unit })}><Pencil size={15} /> Modifier</button><button type="button" data-prestation-delete disabled={busy} onClick={() => window.confirm(`Retirer « ${item.label} » du catalogue ?\nLes projets qui l’utilisent la gardent.`) && act(() => restoreDpgfCatalogItem(item.catalogId), "Prestation retirée du catalogue.", true)}>Retirer du catalogue</button></div>}
      <section className="lib-price-main" data-prestation-agency><div><h3>Référence de mon agence</h3>{amount === null ? <b>{agency ? amountText(agency, item.unit) : "Pas encore définie"}</b> : <form onSubmit={(event) => { event.preventDefault(); if (num(amount) > 0) act(() => keepPrestation({ itemKey: item.itemKey, label: item.label, unit: item.unit, lot: item.lot, price: num(amount) }), "Référence de l’agence enregistrée."); }}><input autoFocus type="number" min="0" step="any" aria-label={`Prix de l’agence, en euros HT par ${unitText(item.unit)}`} data-prestation-price value={amount} onChange={(event) => setAmount(event.target.value)} /><button type="submit" className="lib-main" data-prestation-price-save disabled={busy || !(num(amount) > 0)}>Enregistrer</button><button type="button" onClick={() => setAmount(null)}>Annuler</button></form>}<p>Prix HT proposé en premier dans l’estimation{item.usages.includes("DPGF") ? " et la DPGF" : ""}.</p></div>{canWrite && amount === null && <button type="button" data-prestation-price-edit onClick={() => setAmount(agency ? String(agency.price) : "")}><Pencil size={15} /> {agency ? "Modifier" : "Définir"}</button>}</section>
      <section data-prestation-prices><h3>Autres prix</h3>{others.length || item.waiting.length ? <ul className="price-refs">{others.map(row)}{item.waiting.map((one) => row({ ...one, label: "À vérifier avant usage" }))}</ul> : <p className="lib-empty">Aucun autre prix connu.</p>}</section>
      {source && <HistorySource item={source.origin} onClose={() => setSource(null)} />}
      {variants.length > 0 && <section data-prestation-variants><h3>Variantes</h3><ul className="lib-list">{variants.map((one) => <li key={one.key}><div><b>{one.description || one.name}</b><p>{one.options.length ? amountText(one.options[0], one.unit) : "À chiffrer"}</p></div><button type="button" onClick={() => onOpen(one.key)}>Ouvrir</button></li>)}</ul></section>}
      {detail?.works?.length > 0 && <section data-prestation-works><h3>Ouvrages associés</h3><ul className="lib-list">{detail.works.map((work) => <li key={work.id}><div><b>{work.name}</b></div>{onOpenWork && <button type="button" onClick={() => onOpenWork(work.id)}>Voir l’ouvrage</button>}</li>)}</ul></section>}
      <div className="lib-actions"><button type="button" data-prestation-manage onClick={() => onOpenPrices(item)}>{item.level === "DETAILED" ? "Corriger, associer ou archiver ses prix" : "Voir le calcul du ratio"}</button></div></>}
  </LibDrawer>;
}

function NewPrestation({ lots, onClose, onDone }) {
  const [form, setForm] = useState({ label: "", unit: "u", lot: "06", price: "" }), [busy, setBusy] = useState(false), [error, setError] = useState(""), set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const save = async (event) => { event.preventDefault(); setBusy(true); setError(""); try { const done = await keepPrestation({ label: form.label, unit: form.unit, lot: form.lot, price: num(form.price) }); onDone(done); } catch (reason) { setError(errorText(reason)); setBusy(false); } };
  return <LibDrawer title="Nouvelle prestation" onClose={onClose} dirty={Boolean(form.label)} data-prestation-new-form>{error && <p className="lib-error" role="alert">{error}</p>}<form className="lib-form" onSubmit={save}>
    <label>Désignation<input autoFocus required minLength={3} maxLength={200} data-prestation-new-label value={form.label} onChange={set("label")} /></label><p className="lib-hint">Précisez les dimensions ou la performance dans le nom : deux variantes sont deux prestations.</p>
    <label>Lot<select data-prestation-new-lot value={form.lot} onChange={set("lot")}>{lots.map((one) => <option key={one.id} value={one.id}>{one.id} · {one.label}</option>)}</select></label>
    <div className="price-pair"><label>Unité<select data-prestation-new-unit value={form.unit} onChange={set("unit")}>{UNITS.map((one) => <option key={one}>{one}</option>)}</select></label><label>Prix HT de l’agence (facultatif)<input type="number" min="0.01" step="any" data-prestation-new-price value={form.price} onChange={set("price")} /></label></div>
    <div className="lib-actions"><button type="submit" className="lib-main" data-prestation-new-save disabled={busy}>Créer</button><button type="button" onClick={onClose}>Annuler</button></div></form></LibDrawer>;
}

/** ECO-LIB : le catalogue unique. Ce qui est ici est ce que proposent « Ajouter un poste » et « Ajouter une prestation ». */
export function PrestationCatalog({ query = "", canWrite, canPublish, onOpenPrices, onOpenWork }) {
  const { data, error, reload } = usePrestations(), [filters, setFilters] = useState({ family: "", lot: "", usage: "", origin: "" }), [open, setOpen] = useState(""), [adding, setAdding] = useState(false), [said, setSaid] = useState(""), [limit, setLimit] = useState(PAGE);
  const items = data?.items || [], set = (key) => (event) => { setFilters({ ...filters, [key]: event.target.value }); setLimit(PAGE); };
  const shown = useMemo(() => findPrestations(items, { query, family: filters.family, lot: filters.lot }).filter((one) => (!filters.usage || one.usages.includes(filters.usage)) && (!filters.origin || (filters.origin === "MINE" ? one.custom : filters.origin === "NONE" ? !one.options.length : one.options.some((price) => price.level === filters.origin)))), [items, query, filters]);
  const families = [...new Set(items.map((one) => one.family).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")), current = items.find((one) => one.key === open);
  const changed = async (text) => { await reload(); setSaid(text); };
  return <section className="lib" data-prestation-catalog>
    <div className="lib-filters"><select aria-label="Utilisable dans" data-catalog-filter="usage" value={filters.usage} onChange={set("usage")}><option value="">Estimation et DPGF</option><option value="ESTIMATION">Estimation</option><option value="DPGF">DPGF</option></select>
      <select aria-label="Famille" data-catalog-filter="family" value={filters.family} onChange={set("family")}><option value="">Toutes les familles</option>{families.map((one) => <option key={one}>{one}</option>)}</select>
      <select aria-label="Lot" data-catalog-filter="lot" value={filters.lot} onChange={set("lot")}><option value="">Tous les lots</option>{(data?.lots || []).filter((lot) => items.some((one) => one.lot === lot.id)).map((one) => <option key={one.id} value={one.id}>{one.id} · {one.label}</option>)}</select>
      <select aria-label="Origine" data-catalog-filter="origin" value={filters.origin} onChange={set("origin")}><option value="">Toutes les origines</option><option value="MINE">Créées par l’agence</option><option value="AGENCY">Avec un prix d’agence</option><option value="HISTORY">Avec un prix historique</option><option value="STANDARD">Avec un prix Standard Calepin</option><option value="NONE">Sans prix</option></select>
      {canWrite && <button type="button" className="lib-main" data-prestation-new onClick={() => setAdding(true)}><Plus size={15} /> Nouvelle prestation</button>}</div>
    <div aria-live="polite">{said && <p className="lib-done" data-catalog-message>{said}</p>}</div>
    {error && <p className="lib-error" role="alert">{error} <button type="button" onClick={reload}>Réessayer</button></p>}
    {!data ? !error && <p>Chargement…</p> : !shown.length ? <p className="lib-empty" data-catalog-empty>Aucune prestation ne correspond.</p> : <><p className="lib-hint">{shown.length} prestation{shown.length > 1 ? "s" : ""}</p>
      <ul className="lib-rows price-rows">{shown.slice(0, limit).map((item) => <li key={item.key}><button type="button" data-prestation-row={item.key} onClick={() => { setSaid(""); setOpen(item.key); }}><span><b>{item.name}</b>{item.description && <small>{item.description}</small>}<small>{[uses(item), item.level !== "DETAILED" && LEVEL_TEXT[item.level], item.family].filter(Boolean).join(" · ")}</small></span>
        <span className="price-now"><strong>{item.options.length ? amountText(item.options[0], item.unit) : "—"}</strong><em className={`lib-status ${{ AGENCY: "is-ok", HISTORY: "is-new" }[item.origin] || (item.waiting.length && !item.options.length ? "is-warn" : "")}`}>{originText(item) || `À chiffrer, par ${unitText(item.unit)}`}</em></span><ChevronRight size={18} aria-hidden="true" /></button></li>)}</ul></>}
    {shown.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)}>Afficher la suite</button>}
    {current && <Sheet key={current.key} item={current} items={items} canWrite={canWrite} canPublish={canPublish} onClose={() => setOpen("")} onOpen={setOpen} onOpenPrices={onOpenPrices} onOpenWork={onOpenWork} onChanged={changed} />}
    {adding && <NewPrestation lots={data?.lots || []} onClose={() => setAdding(false)} onDone={async (done) => { setAdding(false); await changed(done.created ? "Prestation créée. Elle est proposée dans l’estimation et la DPGF." : "Cette prestation existait déjà : elle n’a pas été créée une seconde fois."); }} />}
  </section>;
}
