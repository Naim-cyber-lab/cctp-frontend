import { useEffect, useMemo, useState } from "react";
import { Archive, ChevronRight, Merge, Pencil, Plus, RotateCcw } from "lucide-react";
import { changeAgencyPrice, getAgencyPrices, getEconomicRatios, getPrestationProjects, keepPrestation, mergePrestation, saveDpgfCatalogItem, savePrestationDetails } from "../api/client";
import { usePrestations } from "../hooks/usePrestations";
import { UNITS, USAGE, amountText, findPrestations, fold, num, originText, sameUnit, unitText } from "../utils/prestations";
import { LibDrawer } from "./LibDrawer";
import { PrestationActivities } from "./PrestationLinks";
import { AddPrice, PriceBody, PriceDrawer, needsCheck } from "./PriceLibrary";
import "../library.css";
import "../price-library.css";

const errorText = (reason) => reason?.detail?.message || (typeof reason?.detail === "string" ? reason.detail : "") || reason?.message || "Une erreur est survenue";
const PAGE = 60, uses = (item) => item.usages.map((one) => USAGE[one]).join(" · "), plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;

/** Ce que l'agence précise : la désignation seulement pour ses propres prestations, le reste pour toutes. */
function EditForm({ item, families, onCancel, onSave, busy, onDirty }) {
  const [form, setForm] = useState({ label: item.label, unit: item.unit, description: item.note || "", family: item.family || "", characteristics: (item.characteristics || []).join("\n"), usages: item.usages });
  const set = (key) => (event) => { setForm({ ...form, [key]: event.target.value }); onDirty(); };
  return <form className="lib-form" data-prestation-form onSubmit={(event) => { event.preventDefault(); onSave(form); }}>
    {item.custom && <><label>Désignation<input required minLength={3} maxLength={200} data-prestation-label value={form.label} onChange={set("label")} /></label><label>Unité<select disabled={item.references > 0} value={form.unit} onChange={set("unit")}>{[...new Set([item.unit, ...UNITS])].map((one) => <option key={one}>{one}</option>)}</select></label>{item.references > 0 && <p className="lib-hint">L’unité ne change plus dès qu’un prix existe : créez une autre prestation.</p>}</>}
    <label>Description<textarea rows={3} maxLength={2000} data-prestation-description value={form.description} onChange={set("description")} /></label>
    <label>Caractéristiques techniques, une par ligne<textarea rows={4} data-prestation-characteristics placeholder={"Épaisseur : 98 mm\nRésistance au feu : EI 60"} value={form.characteristics} onChange={set("characteristics")} /></label>
    <label>Famille<input list="prestation-families" maxLength={120} data-prestation-family value={form.family} onChange={set("family")} /><datalist id="prestation-families">{families.map((one) => <option key={one} value={one} />)}</datalist></label>
    <fieldset className="lib-multi"><legend>Utilisable dans</legend>{Object.entries(USAGE).map(([id, label]) => <label key={id}><input type="checkbox" data-prestation-usage={id} checked={form.usages.includes(id)} onChange={(event) => { setForm({ ...form, usages: event.target.checked ? [...form.usages, id] : form.usages.filter((one) => one !== id) }); onDirty(); }} /> {label}</label>)}</fieldset>
    <div className="lib-actions"><button type="submit" className="lib-main" data-prestation-save disabled={busy || !form.usages.length}>Enregistrer</button><button type="button" onClick={onCancel}>Annuler</button></div></form>;
}

/** Réunir deux prestations : toujours un choix de l'utilisateur, avec ce qui va se passer écrit avant. */
function MergeForm({ item, items, busy, onCancel, onMerge }) {
  const [find, setFind] = useState(""), [into, setInto] = useState(""), words = fold(find).split(/\s+/).filter(Boolean);
  const near = items.filter((one) => one.itemKey && one.key !== item.key && !one.archived && sameUnit(one.unit, item.unit) && (one.itemKey === into || words.every((word) => fold(one.label).includes(word)))).slice(0, 30), target = items.find((one) => one.itemKey === into);
  return <form className="lib-form" data-prestation-merge-form onSubmit={(event) => { event.preventDefault(); if (target) onMerge(target); }}>
    <h3>Réunir avec une autre prestation</h3>
    <label>Prestation à garder, en {unitText(item.unit)}<input type="search" data-prestation-merge-search placeholder="Chercher" value={find} onChange={(event) => setFind(event.target.value)} /><select required size={Math.min(6, near.length + 1)} aria-label="Prestation à garder" data-prestation-merge-into value={into} onChange={(event) => setInto(event.target.value)}><option value="">Choisir…</option>{near.map((one) => <option key={one.itemKey} value={one.itemKey}>{one.label}</option>)}</select></label>
    {target && <p className="lib-hint" data-prestation-merge-note>Les prix de « {item.label} » rejoindront « {target.label} ». « {item.label} » sera archivée. Les projets gardent leurs lignes et leurs prix.</p>}
    <div className="lib-actions"><button type="submit" className="lib-main" data-prestation-merge-save disabled={busy || !target}>Réunir</button><button type="button" onClick={onCancel}>Annuler</button></div></form>;
}

function Projects({ item }) {
  const [data, setData] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const look = () => { setBusy(true); setError(""); getPrestationProjects(item.itemKey).then(setData, (reason) => setError(errorText(reason))).finally(() => setBusy(false)); };
  return <section data-prestation-projects><h3>Projets</h3>{error && <p className="lib-error" role="alert">{error}</p>}
    {!data ? <button type="button" data-prestation-projects-look disabled={busy} onClick={look}>{busy ? "Recherche…" : "Voir les projets qui l’utilisent"}</button>
      : data.projects.length ? <><ul className="lib-list">{data.projects.map((one) => <li key={one.id}><div><b>{one.name}</b><p>{one.uses.map((use) => USAGE[use]).join(" · ")}</p></div></li>)}</ul>{data.partial && <p className="lib-hint">Seuls vos projets les plus récents ont été consultés.</p>}</> : <p className="lib-empty">Aucun de vos projets {data.partial ? "récents " : ""}ne l’utilise.</p>}</section>;
}

/** Une prestation : ce que c'est, où elle sert, tous ses prix avec leur source, ses ouvrages et ses activités. */
function Sheet({ item, items, families, prices, ratios, canWrite, canPublish, onClose, onOpen, onShow, onOpenRule, onOpenWork, onOpenActivity, onOpenRatio, onOpenPost, onChanged, onAddPrice }) {
  const [mode, setMode] = useState(""), [dirty, setDirty] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const variants = items.filter((one) => one.group === item.group && one.key !== item.key), group = prices?.groups.find((one) => one.key === item.key), standard = item.itemKey && !item.custom && !item.itemKey.startsWith("SVC.");
  const names = useMemo(() => Object.fromEntries((prices?.catalog || []).map((one) => [one.key, one])), [prices]);
  const act = async (fn, said, next) => { setBusy(true); setError(""); try { await fn(); setMode(""); setDirty(false); await onChanged(said); if (next !== undefined) onOpen(next); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  const save = (form) => act(async () => {
    if (item.custom && (form.label.trim() !== item.label || form.unit !== item.unit)) await saveDpgfCatalogItem({ item_key: item.itemKey, mode: "ADD", label: form.label, unit: form.unit });
    await savePrestationDetails(item.itemKey, { description: form.description, characteristics: form.characteristics.split("\n"), family: form.family === (item.family || "") ? undefined : form.family, usages: form.usages.length === item.usages.length && form.usages.every((one) => item.usages.includes(one)) ? undefined : form.usages });
  }, "Prestation modifiée. Les projets existants ne changent pas.");
  const facts = [["Description", item.note], ["Variante", item.description], ["Caractéristiques", item.characteristics?.length ? <ul>{item.characteristics.map((one) => <li key={one}>{one}</li>)}</ul> : null], ["Famille", item.family], ["Lot", item.lotLabel && `${item.lot} · ${item.lotLabel}`], ["Unité", unitText(item.unit)], ["Utilisable dans", uses(item)], ["Créée par", item.custom ? "Votre agence" : item.itemKey ? "Calepin" : "Relevée dans vos documents"]];
  return <LibDrawer title={item.name} onClose={onClose} dirty={dirty} data-prestation-sheet={item.key}>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {item.archived && <p className="lib-hint" data-prestation-archived>{item.mergedInto ? `Réunie avec « ${items.find((one) => one.itemKey === item.mergedInto)?.label || "une autre prestation"} ».` : "Archivée : elle n’est plus proposée dans vos projets."}</p>}
    {mode === "edit" ? <EditForm item={item} families={families} busy={busy} onDirty={() => setDirty(true)} onCancel={() => { setMode(""); setDirty(false); }} onSave={save} /> : mode === "merge" ? <MergeForm item={item} items={items} busy={busy} onCancel={() => setMode("")} onMerge={(target) => act(() => mergePrestation(item.itemKey, target.itemKey), `Prix réunis dans « ${target.label} ».`, target.key)} /> : <>
      <dl className="lib-table">{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {item.itemKey && canWrite && <div className="lib-actions">{!item.archived && <button type="button" data-prestation-edit disabled={item.custom && !canPublish} onClick={() => setMode("edit")}><Pencil size={15} /> Modifier</button>}
        {!item.archived && <button type="button" data-prestation-price-new disabled={!prices} onClick={onAddPrice}><Plus size={15} /> Ajouter un prix</button>}
        {item.custom && !item.archived && <button type="button" data-prestation-merge onClick={() => setMode("merge")}><Merge size={15} /> Réunir avec…</button>}
        {standard && onOpenPost && <button type="button" data-prestation-post onClick={() => onOpenPost(item.itemKey)}>Régler la ligne DPGF</button>}
        <button type="button" data-prestation-archive disabled={busy} onClick={() => act(() => savePrestationDetails(item.itemKey, { archived: !item.archived }), item.archived ? "Prestation restaurée." : "Prestation archivée. Les projets qui l’utilisent la gardent.", item.archived ? item.key : "")}>{item.archived ? <><RotateCcw size={15} /> Restaurer</> : <><Archive size={15} /> Archiver</>}</button></div>}
      {group ? <PriceBody group={group} groups={prices.groups} names={names} ratios={ratios} labels={{ economics: prices.economics, roles: prices.roles, taxes: prices.taxes }} works={prices.works || []} canWrite={canWrite} onReload={onChanged} onSay={onChanged} onCreated={onOpen} onShow={onShow} onOpenRule={onOpenRule} onOpenWork={onOpenWork} onOpenRatio={onOpenRatio} /> : <p>{prices ? "Aucun prix connu." : "Chargement des prix…"}</p>}
      {variants.length > 0 && <section data-prestation-variants><h3>Variantes</h3><ul className="lib-list">{variants.map((one) => <li key={one.key}><div><b>{one.description || one.name}</b><p>{one.options.length ? amountText(one.options[0], one.unit) : "À chiffrer"}</p></div><button type="button" onClick={() => onOpen(one.key)}>Ouvrir</button></li>)}</ul></section>}
      {item.itemKey && <><PrestationActivities item={item} onOpenActivity={onOpenActivity} /><Projects item={item} /></>}</>}
  </LibDrawer>;
}

function NewPrestation({ lots, items, onClose, onDone, onOpen }) {
  const [form, setForm] = useState({ label: "", unit: "u", lot: "06", price: "" }), [busy, setBusy] = useState(false), [error, setError] = useState(""), set = (key) => (event) => setForm({ ...form, [key]: event.target.value });
  const save = async (event) => { event.preventDefault(); setBusy(true); setError(""); try { const done = await keepPrestation({ label: form.label, unit: form.unit, lot: form.lot, price: num(form.price) }); onDone(done); } catch (reason) { setError(errorText(reason)); setBusy(false); } };
  const near = form.label.trim().length > 3 ? findPrestations(items, { query: form.label }).slice(0, 4) : [];
  return <LibDrawer title="Nouvelle prestation" onClose={onClose} dirty={Boolean(form.label)} data-prestation-new-form>{error && <p className="lib-error" role="alert">{error}</p>}<form className="lib-form" onSubmit={save}>
    <label>Désignation<input autoFocus required minLength={3} maxLength={200} data-prestation-new-label value={form.label} onChange={set("label")} /></label><p className="lib-hint">Précisez les dimensions ou la performance dans le nom : deux variantes sont deux prestations.</p>
    {near.length > 0 && <div data-prestation-new-near><p className="lib-hint">Déjà au catalogue :</p><ul className="lib-list">{near.map((one) => <li key={one.key}><div><b>{one.label}</b></div><button type="button" onClick={() => onOpen(one.key)}>Ouvrir</button></li>)}</ul></div>}
    <label>Lot<select data-prestation-new-lot value={form.lot} onChange={set("lot")}>{lots.map((one) => <option key={one.id} value={one.id}>{one.id} · {one.label}</option>)}</select></label>
    <div className="price-pair"><label>Unité<select data-prestation-new-unit value={form.unit} onChange={set("unit")}>{UNITS.map((one) => <option key={one}>{one}</option>)}</select></label><label>Prix HT de l’agence (facultatif)<input type="number" min="0.01" step="any" data-prestation-new-price value={form.price} onChange={set("price")} /></label></div>
    <div className="lib-actions"><button type="submit" className="lib-main" data-prestation-new-save disabled={busy}>Créer</button><button type="button" onClick={onClose}>Annuler</button></div></form></LibDrawer>;
}

/** LIB-ECO-UX : le catalogue unique. Une ligne par prestation, tous ses prix dans sa fiche. C'est la liste que proposent l'estimation, la DPGF et le planning. */
export function PrestationCatalog({ query = "", start = "", canWrite, canPublish, onOpenCheck, onOpenRatio, onOpenRule, onOpenWork, onOpenActivity, onOpenPost }) {
  const [filters, setFilters] = useState({ family: "", lot: "", usage: "", origin: "" }), old = filters.origin === "ARCHIVED", { data, error, reload } = usePrestations("", "", "", true);
  const [open, setOpen] = useState(start), [show, setShow] = useState(null), [adding, setAdding] = useState(false), [pricing, setPricing] = useState(false), [said, setSaid] = useState(""), [limit, setLimit] = useState(PAGE), [prices, setPrices] = useState(null), [ratios, setRatios] = useState({}), [fail, setFail] = useState("");
  const every = useMemo(() => (data?.items || []).filter((one) => one.level === "DETAILED"), [data]), items = useMemo(() => every.filter((one) => one.archived === old), [every, old]), set = (key) => (event) => { setFilters({ ...filters, [key]: event.target.value }); setLimit(PAGE); };
  const loadPrices = () => getAgencyPrices().then((value) => { setPrices(value); setFail(""); }, (reason) => setFail(errorText(reason)));
  useEffect(() => { loadPrices(); getEconomicRatios().then(({ ratios: list }) => setRatios(Object.fromEntries(list.flatMap((one) => one.dossiers.flatMap((dossier) => dossier.kept.map((id) => [id, one]))))), () => {}); }, []);
  const shown = useMemo(() => findPrestations(items, { query, family: filters.family, lot: filters.lot }).filter((one) => (!filters.usage || one.usages.includes(filters.usage)) && (!filters.origin || old || (filters.origin === "MINE" ? one.custom : filters.origin === "NONE" ? !one.options.length : one.options.some((price) => price.level === filters.origin)))), [items, query, filters, old]);
  const families = [...new Set(every.map((one) => one.family).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr")), current = every.find((one) => one.key === open), waiting = (prices?.groups || []).filter(needsCheck).length;
  const changed = async (text) => { await Promise.all([reload(), loadPrices()]); if (text) setSaid(text); };
  const row = show && prices?.groups.flatMap((group) => group.references).find((one) => one.id === show.id);
  return <section className="lib" data-prestation-catalog>
    <div className="lib-filters"><select aria-label="Utilisable dans" data-catalog-filter="usage" value={filters.usage} onChange={set("usage")}><option value="">Estimation et DPGF</option><option value="ESTIMATION">Estimation</option><option value="DPGF">DPGF</option></select>
      <select aria-label="Famille" data-catalog-filter="family" value={filters.family} onChange={set("family")}><option value="">Toutes les familles</option>{families.map((one) => <option key={one}>{one}</option>)}</select>
      <select aria-label="Lot" data-catalog-filter="lot" value={filters.lot} onChange={set("lot")}><option value="">Tous les lots</option>{(data?.lots || []).filter((lot) => items.some((one) => one.lot === lot.id)).map((one) => <option key={one.id} value={one.id}>{one.id} · {one.label}</option>)}</select>
      <select aria-label="Origine" data-catalog-filter="origin" value={filters.origin} onChange={set("origin")}><option value="">Toutes les origines</option><option value="MINE">Créées par l’agence</option><option value="AGENCY">Avec un prix d’agence</option><option value="HISTORY">Avec un prix historique</option><option value="STANDARD">Avec un prix Standard Calepin</option><option value="NONE">Sans prix</option><option value="ARCHIVED">Archivées</option></select>
      {canWrite && <button type="button" className="lib-main" data-prestation-new onClick={() => setAdding(true)}><Plus size={15} /> Nouvelle prestation</button>}</div>
    {waiting > 0 && <p className="price-attach" data-catalog-waiting><span>{waiting > 1 ? `${waiting} désignations relevées dans vos documents attendent` : "Une désignation relevée dans vos documents attend"} une vérification.</span> <button type="button" data-catalog-check onClick={onOpenCheck}>Vérifier les prix</button></p>}
    <div aria-live="polite">{said && <p className="lib-done" data-catalog-message>{said}</p>}</div>
    {(error || fail) && <p className="lib-error" role="alert">{error || fail} <button type="button" onClick={() => changed()}>Réessayer</button></p>}
    {!data ? !error && <p>Chargement…</p> : !shown.length ? <p className="lib-empty" data-catalog-empty>{old ? "Aucune prestation archivée." : "Aucune prestation ne correspond."}</p> : <><p className="lib-hint" data-catalog-count>{plural(shown.length, "prestation")}</p>
      <ul className="lib-rows price-rows is-catalog">{shown.slice(0, limit).map((item) => <li key={item.key}><button type="button" data-prestation-row={item.key} onClick={() => { setSaid(""); setOpen(item.key); }}><span><b>{item.name}</b>{item.description && <small>{item.description}</small>}<small>{[item.lotLabel, item.family].filter(Boolean).join(" · ")}</small></span>
        <span className="price-now"><strong>{item.options.length ? amountText(item.options[0], item.unit) : "—"}</strong><em className={`lib-status ${{ AGENCY: "is-ok", HISTORY: "is-new" }[item.origin] || (item.waiting.length && !item.options.length ? "is-warn" : "")}`}>{originText(item) || `À chiffrer, par ${unitText(item.unit)}`}</em><small data-prestation-references>{item.references ? `${item.references} prix connu${item.references > 1 ? "s" : ""}` : "Aucun prix"}</small></span><ChevronRight size={18} aria-hidden="true" /></button></li>)}</ul></>}
    {shown.length > limit && <button type="button" onClick={() => setLimit(limit + PAGE)}>Afficher la suite</button>}
    {row && <PriceDrawer key={row.id} row={row} group={show.home} start={show.edit} canWrite={canWrite} natures={prices.natures} labels={{ economics: prices.economics, roles: prices.roles, taxes: prices.taxes }} works={prices.works || []} onClose={() => setShow(null)} onSave={async (body) => { const done = await changeAgencyPrice(row.id, body); setShow({ ...show, id: done.id, edit: false }); await changed("Correction enregistrée. La valeur lue dans le document est conservée."); }} />}
    {pricing && current && prices && <AddPrice catalog={prices.catalog} itemKey={current.itemKey} onClose={() => setPricing(false)} onSaved={async (text) => { setPricing(false); await changed(text); }} />}
    {current && !row && !pricing && <Sheet key={current.key} item={current} items={every} families={families} prices={prices} ratios={ratios} canWrite={canWrite} canPublish={canPublish} onClose={() => setOpen("")} onOpen={setOpen} onShow={(one, home, edit) => setShow({ id: one.id, home, edit })} onOpenRule={onOpenRule} onOpenWork={onOpenWork} onOpenActivity={onOpenActivity} onOpenRatio={onOpenRatio} onOpenPost={onOpenPost} onChanged={changed} onAddPrice={() => setPricing(true)} />}
    {adding && <NewPrestation lots={data?.lots || []} items={items} onClose={() => setAdding(false)} onOpen={(key) => { setAdding(false); setOpen(key); }} onDone={async (done) => { setAdding(false); await changed(done.created ? "Prestation créée. Elle est proposée dans l’estimation et la DPGF." : "Cette prestation existait déjà : elle n’a pas été créée une seconde fois."); }} />}
  </section>;
}
