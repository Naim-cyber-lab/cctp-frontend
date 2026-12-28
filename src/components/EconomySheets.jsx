import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Pencil } from "lucide-react";
import { archiveAgencyReference, createAgencyReference, getEconomySheet, listAgencyReferences, listEconomySheets, updateAgencyReference } from "../api/client";
import { money } from "./DevisPlatrerie";
import { LibDrawer } from "./LibDrawer";
import { HistoryCheck } from "./HistoryCheck";
import "../library.css";

const FILTERS = [["all", "Tout"], ["agency", "Personnalisé par l’agence"], ["history", "Historique"], ["standard", "Standard Calepin"]];
const errorText = (reason) => reason?.detail?.message || reason?.message || "Une erreur est survenue";
const unitText = (unit) => String(unit || "").replace("m²_", "m² ").replace(/_/g, " ");
const day = (value) => new Date(value).toLocaleDateString("fr-FR");
const CREATES = ["CREATE_MAIN_LINE", "CREATE_PLUS_VALUE", "CREATE_ACCESSORY_LINE", "CREATE_OPTION_LINE", "CREATE_ADMIN_LINE"];

/** Le prix affiché dans la liste et ce qu'il vaut : choisi par l'agence, observé dans ses dossiers, ou indicatif. Jamais l'un pour l'autre. */
const standing = (sheet) => sheet.agency ? { price: sheet.agency.unitPriceHT, label: "Référence agence", tone: "is-ok" }
  : sheet.history.operations ? { price: sheet.history.median, label: "Médiane historique, à définir comme référence", tone: "is-warn" }
    : sheet.standard ? { price: sheet.standard.unitPriceHT, label: "Standard Calepin, indicatif", tone: "" } : { price: null, label: "Prix à renseigner", tone: "" };

function PriceSheet({ sheet, canWrite, onClose, onChanged, onOpenRule, onOpenOperations, onOpenWork }) {
  const [detail, setDetail] = useState(null), [versions, setVersions] = useState(null), [price, setPrice] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const { itemKey, unit, agency, standard, history } = sheet, start = agency?.unitPriceHT ?? "";
  useEffect(() => { let live = true; getEconomySheet(itemKey).then((value) => live && setDetail(value), (reason) => live && setError(errorText(reason))); return () => { live = false; }; }, [itemKey]);
  const act = async (fn) => { setBusy(true); setError(""); try { await fn(); await onChanged(); setVersions(null); setPrice(null); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  const keep = (value) => act(() => (sheet.agencyReferenceId ? updateAgencyReference(sheet.agencyReferenceId, { unit_price_eur: value }) : createAgencyReference({ item_key: itemKey, granularity: sheet.granularity, unit, unit_price_eur: value })));
  const adopt = (value) => <button type="button" data-sheet-adopt disabled={busy} onClick={() => { if (!agency || window.confirm(`Remplacer votre référence de ${money.format(agency.unitPriceHT)} par ${money.format(value)} ?\nL’ancienne valeur reste dans l’historique.`)) keep(value); }}>Définir comme référence</button>;
  const showVersions = async () => { if (versions) { setVersions(null); return; } setVersions((await listAgencyReferences({ item_key: itemKey, include_archived: "true" }).catch(() => ({ references: [] }))).references || []); };
  const rule = sheet.rules?.[0];
  return <LibDrawer title={sheet.label} onClose={onClose} dirty={price !== null && String(price) !== String(start)} data-price-sheet={itemKey} data-customized={sheet.customized ? "1" : "0"}>
    {error && <p className="lib-error" role="alert" data-economy-error>{error}</p>}
    <section className="lib-price-main" data-sheet-agency><div><h3>Référence de mon agence</h3>
      {price === null ? <b>{agency ? `${money.format(agency.unitPriceHT)}/${unitText(unit)}` : "Pas encore définie"}</b>
        : <form onSubmit={(event) => { event.preventDefault(); if (Number(price) > 0) keep(Number(price)); }}><input autoFocus type="number" min="0" step="any" aria-label={`Prix de l’agence, en euros HT par ${unitText(unit)}`} data-sheet-edit-price value={price} onChange={(event) => setPrice(event.target.value)} /><button type="submit" className="lib-main" data-sheet-save disabled={busy || !(Number(price) > 0)}>Enregistrer</button><button type="button" onClick={() => setPrice(null)}>Annuler</button></form>}
      <p>Prix HT proposé en premier dans vos projets.</p></div>
      {canWrite && price === null && <button type="button" data-sheet-edit onClick={() => setPrice(start)}><Pencil size={15} /> {agency ? "Modifier" : "Définir"}</button>}</section>
    {sheet.granularity === "DPGF" && <section data-sheet-history><h3>Prix relevés dans vos dossiers</h3>
      {!detail ? !error && <p>Chargement…</p> : detail.observations.length ? <><div className="lib-scroll"><table className="lib-prices"><thead><tr><th scope="col">Projet</th><th scope="col">Nature</th><th scope="col">PU HT</th></tr></thead>
        <tbody>{detail.observations.map((row, index) => <tr key={index} data-sheet-observation={row.counted ? "counted" : "info"}><td>{row.project || "Projet non précisé"}<small>{[row.date && day(row.date), row.place, row.quantity && `${row.quantity} ${row.unit}`, row.source].filter(Boolean).join(", ")}</small></td><td>{row.nature}{row.why && <small>{row.why}, non compté</small>}</td><td>{money.format(row.price)}/{row.unit}</td></tr>)}</tbody></table></div>
        {detail.median !== null ? <p className="lib-median" data-sheet-median><span>Médiane de {detail.counted} prix validé{detail.counted > 1 ? "s" : ""}</span><b>{money.format(detail.median)}/{unitText(unit)}</b>{canWrite && agency?.unitPriceHT !== detail.median && adopt(detail.median)}</p> : <p className="lib-hint">Aucun de ces prix n’est encore validé : pas de médiane.</p>}</>
        : <p className="lib-empty">Aucun prix rattaché à ce poste.</p>}
      {history.operations > 0 && <button type="button" data-sheet-operations onClick={() => onOpenOperations?.(sheet)}>Voir les anciennes DPGF</button>}</section>}
    {detail?.near.length > 0 && <section data-sheet-near><h3>{sheet.granularity === "DPGF" ? "Prix importés qui ressemblent à ce poste" : "Ratios gardés de vos anciennes études"}</h3><p className="lib-hint">Rapprochés par leur désignation et leur unité. {sheet.granularity === "DPGF" ? "Ils ne sont pas comptés dans la médiane." : "À vous de choisir s’ils deviennent votre référence."}</p>
      <ul className="lib-list">{detail.near.map((row, index) => <li key={index}><div><b>{row.designation}</b><p>{money.format(row.price)}/{row.unit}, {row.source}, {day(row.date)}</p></div>{canWrite && adopt(row.price)}</li>)}</ul></section>}
    <section data-sheet-standard><h3>Standard Calepin</h3>{standard ? <p><b>{money.format(standard.unitPriceHT)}/{unitText(unit)}</b> <span className="lib-status">Indicatif</span>{standard.min != null && standard.max != null && <><br />Fourchette {money.format(standard.min)} – {money.format(standard.max)}/{unitText(unit)}</>}<br /><small>{standard.label}</small></p> : <p className="lib-empty">Pas de prix indicatif pour ce poste.</p>}</section>
    {detail && sheet.granularity === "FEASIBILITY" && !detail.near.length && <section data-sheet-no-ratio><h3>Vos anciennes études</h3><p className="lib-empty">Aucun ratio gardé pour ce poste, dans la même unité.</p></section>}
    {detail && sheet.granularity === "DPGF" && <section data-sheet-works><h3>Ouvrages associés</h3>{detail.works.length ? <ul className="lib-list">{detail.works.map((work) => <li key={work.id}><div><b>{work.name}</b></div>{onOpenWork && <button type="button" data-sheet-work={work.id} onClick={() => onOpenWork(work.id)}>Voir l’ouvrage</button>}</li>)}</ul> : <p className="lib-empty">Aucun de vos ouvrages enregistrés ne produit ce poste.</p>}</section>}
    <div className="lib-actions">
      {rule && <button type="button" data-sheet-rule onClick={() => onOpenRule?.(rule.rule_key)}>{CREATES.includes(rule.effect) ? "Voir la règle DPGF qui crée ce poste" : "Voir la règle DPGF qui agit sur ce poste"}</button>}
      {sheet.versions > 0 && <button type="button" data-sheet-versions aria-expanded={Boolean(versions)} onClick={showVersions}>{sheet.versions} version{sheet.versions > 1 ? "s" : ""} antérieure{sheet.versions > 1 ? "s" : ""}</button>}
      {canWrite && sheet.customized && <button type="button" data-sheet-revert disabled={busy} onClick={() => window.confirm("Retirer la référence de votre agence pour ce poste ?\nElle reste dans l’historique.") && act(async () => { await archiveAgencyReference(sheet.agencyReferenceId); onClose(); })}>Retirer ma référence</button>}
    </div>
    {versions && <ul data-sheet-version-list>{versions.flatMap((ref) => [...(ref.versions || []).map((v, i) => <li key={`${ref.agency_price_reference_id}-${i}`}>{money.format(v.unit_price_eur)} jusqu’au {day(v.replaced_at)}</li>), ...(ref.status === "ARCHIVED" ? [<li key={`${ref.agency_price_reference_id}-a`}>{money.format(ref.unit_price_eur)}, retirée</li>] : [])])}</ul>}
  </LibDrawer>;
}

/** LIB-UX-09, DPGF › Prix et références : une ligne par poste ; la fiche réunit référence agence, prix relevés, prix importés proches et standard Calepin. */
export function EconomySheets({ onNavigateSection, onOpenRule, canWrite, query = "", origin, onOriginChange, onOpenOperations, onOpenWork, openKey = "", granularity = "DPGF", checkPrices }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [unit, setUnit] = useState(""), [open, setOpen] = useState(openKey);
  const asked = useRef(0);   // filtres enchaînés : seule la dernière demande compte
  const load = useCallback(async () => {
    const turn = ++asked.current;
    try { const found = await listEconomySheets({ granularity, origin, ...(query.trim() ? { q: query.trim() } : {}) }); if (turn !== asked.current) return; setData({ ...found, sheets: found.sheets.map((sheet) => ({ ...sheet, granularity })) }); setError(""); } catch (reason) { if (turn === asked.current) setError(errorText(reason)); }
  }, [origin, query, granularity]);
  useEffect(() => { load(); }, [load]);
  const sheets = data?.sheets || [], units = [...new Set(sheets.map((sheet) => sheet.unit))].sort(), shown = sheets.filter((sheet) => !unit || sheet.unit === unit);
  const [last, setLast] = useState(null), current = sheets.find((sheet) => sheet.itemKey === open) || (last?.itemKey === open ? last : null);   // la fiche reste ouverte même si le filtre ne garde plus le poste
  useEffect(() => { if (current && current !== last) setLast(current); }, [current, last]);
  return <section className="lib" data-economy-sheets>
    <div className="lib-filters">
      <nav className="library-filters" aria-label="Origine" data-library-origin-filters>{FILTERS.filter(([id]) => granularity === "DPGF" || id !== "history").map(([id, label]) => <button key={id} type="button" className={origin === id ? "lib-main" : ""} data-library-origin={id} aria-pressed={origin === id} onClick={() => onOriginChange(id)}>{label}</button>)}</nav>
      <select aria-label="Unité" data-economy-unit value={unit} onChange={(event) => setUnit(event.target.value)}><option value="">Toutes les unités</option>{units.map((one) => <option key={one} value={one}>{unitText(one)}</option>)}</select>
      {canWrite && granularity === "DPGF" && <button type="button" className="lib-main" data-economy-add onClick={() => onNavigateSection?.("references", { add: true })}>Ajouter un prix</button>}
      {canWrite && granularity === "DPGF" && <button type="button" data-economy-import onClick={() => onNavigateSection?.("historical")}>Importer des prix</button>}
    </div>
    {error && <p className="lib-error" role="alert" data-economy-error>{error}</p>}
    <HistoryCheck section={granularity === "DPGF" ? "dpgf" : "feasprices"} start={checkPrices} onChanged={load} />
    {!data ? !error && <p>Chargement…</p> : !shown.length ? <p className="lib-empty" data-economy-empty>{origin === "agency" || origin === "history" ? "Aucun prix de votre agence ici pour l’instant. Importez vos anciennes DPGF ou définissez une référence depuis un poste." : "Aucun poste ne correspond à ce filtre."}</p>
      : <ul className="lib-rows">{shown.map((sheet) => { const now = standing(sheet); return <li key={sheet.itemKey} data-economy-sheet={sheet.itemKey} data-customized={sheet.customized ? "1" : "0"}><button type="button" data-economy-open onClick={() => setOpen(sheet.itemKey)}>
        <span><b>{sheet.label}</b><small>{granularity === "FEASIBILITY" ? `Ratio par ${unitText(sheet.unit)}` : sheet.history.operations ? `${sheet.history.operations} prix relevé${sheet.history.operations > 1 ? "s" : ""}` : "Aucun prix relevé"}</small><em className={`lib-status ${now.tone}`}>{now.label}</em></span>
        <strong>{now.price === null ? "" : `${money.format(now.price)}/${unitText(sheet.unit)}`}</strong><ChevronRight size={18} aria-hidden="true" /></button></li>; })}</ul>}
    {current && <PriceSheet key={current.itemKey} sheet={current} canWrite={canWrite} onClose={() => setOpen("")} onChanged={load} onOpenRule={onOpenRule} onOpenOperations={onOpenOperations} onOpenWork={onOpenWork} />}
  </section>;
}
