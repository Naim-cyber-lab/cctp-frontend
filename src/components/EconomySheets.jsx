import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, Pencil } from "lucide-react";
import { archiveAgencyReference, createAgencyReference, getEconomicRatios, getEconomySheet, listAgencyReferences, listEconomySheets, updateAgencyReference } from "../api/client";
import { money } from "./DevisPlatrerie";
import { LibEmpty } from "./LibEmpty";
import { LibDrawer } from "./LibDrawer";
import { HistoryCheck } from "./HistoryCheck";
import { EconomicRatio } from "./EconomicRatio";
import "../library.css";

const FILTERS = [["all", "Tout"], ["agency", "Personnalisé par l’agence"], ["standard", "Standard Calepin"]];
const errorText = (reason) => reason?.detail?.message || reason?.message || "Une erreur est survenue";
const unitText = (unit) => String(unit || "").replace("m²_", "m² ").replace(/_/g, " ");
const day = (value) => new Date(value).toLocaleDateString("fr-FR");

/** Le prix affiché dans la liste et ce qu'il vaut : choisi par l'agence, observé dans ses dossiers, ou indicatif. Jamais l'un pour l'autre. */
const standing = (sheet) => sheet.agency ? { price: sheet.agency.unitPriceHT, label: "Référence agence", tone: "is-ok" }
  : sheet.history.operations ? { price: sheet.history.median, label: "Médiane historique, à définir comme référence", tone: "is-warn" }
    : sheet.ratio?.median != null && (sheet.ratio.projects > 1 || !sheet.standard) ? { price: sheet.ratio.median, label: "Ratio historique, à valider", tone: "is-warn" }
    : sheet.standard ? { price: sheet.standard.unitPriceHT, label: "Standard Calepin, indicatif", tone: "" } : { price: null, label: "Prix à renseigner", tone: "" };

function PriceSheet({ sheet, canWrite, onClose, onChanged, onOpenPrice }) {
  const [detail, setDetail] = useState(null), [versions, setVersions] = useState(null), [price, setPrice] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const { itemKey, unit, agency, standard, history } = sheet, start = agency?.unitPriceHT ?? "";
  useEffect(() => { let live = true; getEconomySheet(itemKey).then((value) => live && setDetail(value), (reason) => live && setError(errorText(reason))); return () => { live = false; }; }, [itemKey]);
  const act = async (fn) => { setBusy(true); setError(""); try { await fn(); await onChanged(); setVersions(null); setPrice(null); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  const keep = (value) => act(() => (sheet.agencyReferenceId ? updateAgencyReference(sheet.agencyReferenceId, { unit_price_eur: value }) : createAgencyReference({ item_key: itemKey, granularity: sheet.granularity, unit, unit_price_eur: value })));
  const adopt = (value) => <button type="button" data-sheet-adopt disabled={busy} onClick={() => { if (!agency || window.confirm(`Remplacer votre référence de ${money.format(agency.unitPriceHT)} par ${money.format(value)} ?\nL’ancienne valeur reste dans l’historique.`)) keep(value); }}>Définir comme référence</button>;
  const showVersions = async () => { if (versions) { setVersions(null); return; } setVersions((await listAgencyReferences({ item_key: itemKey, include_archived: "true" }).catch(() => ({ references: [] }))).references || []); };
  return <LibDrawer title={sheet.label} onClose={onClose} dirty={price !== null && String(price) !== String(start)} data-price-sheet={itemKey} data-customized={sheet.customized ? "1" : "0"}>
    {error && <p className="lib-error" role="alert" data-economy-error>{error}</p>}
    <section className="lib-price-main" data-sheet-agency><div><h3>Référence de mon agence</h3>
      {price === null ? <b>{agency ? `${money.format(agency.unitPriceHT)}/${unitText(unit)}` : "Pas encore définie"}</b>
        : <form onSubmit={(event) => { event.preventDefault(); if (Number(price) > 0) keep(Number(price)); }}><input autoFocus type="number" min="0" step="any" aria-label={`Prix de l’agence, en euros HT par ${unitText(unit)}`} data-sheet-edit-price value={price} onChange={(event) => setPrice(event.target.value)} /><button type="submit" className="lib-main" data-sheet-save disabled={busy || !(Number(price) > 0)}>Enregistrer</button><button type="button" onClick={() => setPrice(null)}>Annuler</button></form>}
      <p>Prix HT proposé en premier dans vos projets.</p></div>
      {canWrite && price === null && <button type="button" data-sheet-edit onClick={() => setPrice(start)}><Pencil size={15} /> {agency ? "Modifier" : "Définir"}</button>}</section>
    {sheet.ratio?.dossiers.length > 0 && <EconomicRatio key={sheet.ratio.dossiers.map((one) => one.key + one.lines.length).join()} ratio={sheet.ratio} canWrite={canWrite} onSaved={onChanged} onOpenPrice={onOpenPrice} />}
    {detail?.near.length > 0 && <section data-sheet-near><h3>Ratios gardés de vos anciennes études</h3><p className="lib-hint">Rapprochés par leur désignation et leur unité. À vous de choisir s’ils deviennent votre référence.</p>
      <ul className="lib-list">{detail.near.map((row, index) => <li key={index}><div><b>{row.designation}</b><p>{money.format(row.price)}/{row.unit}, {row.source}, {day(row.date)}</p></div>{canWrite && adopt(row.price)}</li>)}</ul></section>}
    <section data-sheet-standard><h3>Standard Calepin</h3>{standard ? <p><b>{money.format(standard.unitPriceHT)}/{unitText(unit)}</b> <span className="lib-status">Indicatif</span>{standard.min != null && standard.max != null && <><br />Fourchette {money.format(standard.min)} – {money.format(standard.max)}/{unitText(unit)}</>}<br /><small>{standard.label}</small></p> : <p className="lib-empty">Pas de prix indicatif pour ce poste.</p>}</section>
    {detail && !detail.near.length && !sheet.ratio?.dossiers.length && <section data-sheet-no-ratio><h3>Vos anciennes études</h3><p className="lib-empty">Aucun ratio gardé pour ce poste, dans la même unité.</p></section>}
    <div className="lib-actions">
      {sheet.versions > 0 && <button type="button" data-sheet-versions aria-expanded={Boolean(versions)} onClick={showVersions}>{sheet.versions} version{sheet.versions > 1 ? "s" : ""} antérieure{sheet.versions > 1 ? "s" : ""}</button>}
      {canWrite && sheet.customized && <button type="button" data-sheet-revert disabled={busy} onClick={() => window.confirm("Retirer la référence de votre agence pour ce poste ?\nElle reste dans l’historique.") && act(async () => { await archiveAgencyReference(sheet.agencyReferenceId); onClose(); })}>Retirer ma référence</button>}
    </div>
    {versions && <ul data-sheet-version-list>{versions.flatMap((ref) => [...(ref.versions || []).map((v, i) => <li key={`${ref.agency_price_reference_id}-${i}`}>{money.format(v.unit_price_eur)} jusqu’au {day(v.replaced_at)}</li>), ...(ref.status === "ARCHIVED" ? [<li key={`${ref.agency_price_reference_id}-a`}>{money.format(ref.unit_price_eur)}, retirée</li>] : [])])}</ul>}
  </LibDrawer>;
}

/** Faisabilité › Estimation : une ligne par poste ; la fiche réunit référence agence, ratios gardés et standard Calepin. */
export function EconomySheets({ canWrite, query = "", origin, onOriginChange, openKey = "", checkPrices, onOpenPrice, onImport }) {
  const granularity = "FEASIBILITY", [data, setData] = useState(null), [error, setError] = useState(""), [unit, setUnit] = useState(""), [open, setOpen] = useState(openKey);
  const asked = useRef(0);   // filtres enchaînés : seule la dernière demande compte
  const load = useCallback(async () => {
    const turn = ++asked.current;
    try { const [found, ratios] = await Promise.all([listEconomySheets({ granularity, origin, ...(query.trim() ? { q: query.trim() } : {}) }), getEconomicRatios().catch(() => ({ ratios: [] }))]); if (turn !== asked.current) return; setData({ ...found, sheets: found.sheets.map((sheet) => ({ ...sheet, granularity, ratio: ratios.ratios.find((one) => one.itemKey === sheet.itemKey) })).sort((a, b) => Number(Boolean(b.agency || b.ratio?.projects)) - Number(Boolean(a.agency || a.ratio?.projects))) }); setError(""); } catch (reason) { if (turn === asked.current) setError(errorText(reason)); }
  }, [origin, query, granularity]);
  useEffect(() => { load(); }, [load]);
  const sheets = data?.sheets || [], units = [...new Set(sheets.map((sheet) => sheet.unit))].sort(), shown = sheets.filter((sheet) => !unit || sheet.unit === unit);
  const [last, setLast] = useState(null), current = sheets.find((sheet) => sheet.itemKey === open) || (last?.itemKey === open ? last : null);   // la fiche reste ouverte même si le filtre ne garde plus le poste
  useEffect(() => { if (current && current !== last) setLast(current); }, [current, last]);
  return <section className="lib" data-economy-sheets>
    <div className="lib-filters">
      <nav className="library-filters" aria-label="Origine" data-library-origin-filters>{FILTERS.map(([id, label]) => <button key={id} type="button" className={origin === id ? "lib-main" : ""} data-library-origin={id} aria-pressed={origin === id} onClick={() => onOriginChange(id)}>{label}</button>)}</nav>
      <select aria-label="Unité" data-economy-unit value={unit} onChange={(event) => setUnit(event.target.value)}><option value="">Toutes les unités</option>{units.map((one) => <option key={one} value={one}>{unitText(one)}</option>)}</select>
    </div>
    {error && <p className="lib-error" role="alert" data-economy-error>{error}</p>}
    <HistoryCheck section="feasprices" start={checkPrices} onChanged={load} />
    {!data ? !error && <p>Chargement…</p> : !shown.length && !query.trim() && origin === "agency" ? <LibEmpty data-economy-empty onImport={onImport} onStandard={() => onOriginChange("standard")}>Définissez une référence depuis un poste, ou importez vos anciennes études.</LibEmpty> : !shown.length ? <p className="lib-empty" data-economy-empty>{"Aucun poste ne correspond à ce filtre."}</p>
      : <ul className="lib-rows">{shown.map((sheet) => { const now = standing(sheet); return <li key={sheet.itemKey} data-economy-sheet={sheet.itemKey} data-customized={sheet.customized ? "1" : "0"}><button type="button" data-economy-open onClick={() => setOpen(sheet.itemKey)}>
        <span><b>{sheet.label}</b><small>Ratio par {unitText(sheet.unit)}{sheet.ratio?.projects ? ` · ${sheet.ratio.projects} ancien${sheet.ratio.projects > 1 ? "s" : ""} dossier${sheet.ratio.projects > 1 ? "s" : ""}` : ""}</small><em className={`lib-status ${now.tone}`}>{now.label}</em></span>
        <strong>{now.price === null ? "" : `${money.format(now.price)}/${unitText(sheet.unit)}`}</strong><ChevronRight size={18} aria-hidden="true" /></button></li>; })}</ul>}
    {current && <PriceSheet key={current.itemKey} sheet={current} canWrite={canWrite} onClose={() => setOpen("")} onChanged={load} onOpenPrice={onOpenPrice} />}
  </section>;
}
