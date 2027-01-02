import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ChevronDown, FileSearch, Pencil, Plus, RotateCcw, SlidersHorizontal, Upload, X } from "lucide-react";
import { archiveAgencyReference, changeAgencyPrice, createAgencyPrice, createAgencyReference, decideHistoryItems, deletePriceLibraryFile, getAgencyPrices, getEconomicRatios, getEconomySheet, getPriceLibrary, keepPrestation, listAgencyReferences, listDpgfLineTypes, rejectDpgfHistoryLine, stagePriceImport, updateAgencyReference, validateDpgfHistoryLine } from "../api/client";
import { DpgfImportReview } from "./DpgfImportReview";
import { EstimateImport, HistoryProjectForm } from "./DpgfHistory";
import { HistoryCheck } from "./HistoryCheck";
import { HistorySource } from "./HistorySource";
import { LibEmpty } from "./LibEmpty";
import { LibDrawer } from "./LibDrawer";
import "../library.css";
import "../price-library.css";

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }), number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const day = (value) => new Date(value).toLocaleDateString("fr-FR");
const unitText = (unit) => String(unit || "").replace("m²_", "m² ").replace(/_/g, " ");
const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word, many = `${word}s`) => `${n} ${n > 1 ? many : word}`;
const errorText = (reason) => reason?.detail?.message || reason?.message || "Une erreur est survenue";
const UNITS = ["m²", "ml", "m³", "u", "ens", "forfait", "kg", "h"], PAGE = 60;
const ORIGINS = [["check", "À vérifier"], ["history", "Prix relevés"], ["all", "Tous les prix"]];
const CREATES = ["CREATE_MAIN_LINE", "CREATE_PLUS_VALUE", "CREATE_ACCESSORY_LINE", "CREATE_OPTION_LINE", "CREATE_ADMIN_LINE"];
const NONE = { lot: "", unit: "", kind: "", project: "", from: "", to: "", status: "", priced: "", family: "", usage: "" };
const live = (group) => group.references.filter((row) => row.status === "VALID");
const middle = (values) => { const list = [...values].sort((a, b) => a - b), half = list.length >> 1; return list.length % 2 ? list[half] : (list[half - 1] + list[half]) / 2; };
const dated = (row) => row.date ? day(row.date) : row.kind === "MANUAL" ? `Saisi le ${day(row.recordedAt)}` : "Date du prix inconnue";

/** Ce que vaut le prix affiché : choisi par l'agence, relevé dans ses dossiers, ou indicatif. Jamais l'un pour l'autre. */
function standing(group) {
  const seen = live(group).filter((row) => row.price), waiting = group.references.some((row) => row.status === "TO_CHECK");
  if (group.agency) return { price: group.agency.unitPriceHT, label: "Référence agence", tone: "is-ok" };
  if (group.history.operations) return { price: group.history.median, label: group.history.operations > 1 ? "Médiane historique" : "Prix historique", tone: "is-new" };
  if (!group.attached && seen.length) return { price: middle(seen.map((row) => row.price)), label: seen.length > 1 ? "Médiane historique" : "Prix historique", tone: "is-new" };
  if (group.standard) return { price: group.standard.unitPriceHT, label: "Standard Calepin, indicatif", tone: "" };
  if (waiting) return { price: group.references.find((row) => row.status === "TO_CHECK").price, label: "À vérifier", tone: "is-warn" };
  return { price: null, label: "Prix à renseigner", tone: "" };
}

/** Où la prestation peut servir : un prix global de faisabilité ne devient jamais une ligne de DPGF. */
const usagesOf = (group) => (!group.itemKey && group.references.length && group.references.every((row) => row.macro) ? ["Estimation"] : ["Estimation", "DPGF"]);
/** Ce qui attend l'utilisateur : un prix à valider, ou un prix validé sans prestation. Un prix global d'étude n'attend rien. */
export const needsCheck = (group) => group.references.some((row) => row.status === "TO_CHECK" || (!group.attached && row.status === "VALID" && !row.macro));

/** Un prix relevé : ce que disait le document, la source à côté, et la correction. Le document n'est jamais modifié. */
export function PriceDrawer({ row, group, canWrite, natures, labels, works, start, onClose, onSave }) {
  const from = { designation: row.designation, unit: row.unit, unitPrice: row.price ?? "", quantity: row.quantity ?? "", date: row.date || "", project: row.project || "", economic: row.economic, role: row.role, ...(row.status === "TO_CHECK" ? { tax: row.tax } : {}), workTemplateId: row.workTemplateId || "" };
  const [form, setForm] = useState(start ? from : null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value }), line = row.id.startsWith("line:"), item = row.id.startsWith("item:");
  const changed = form && Object.keys(from).filter((key) => String(form[key]) !== String(from[key]));
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try { await onSave(Object.fromEntries(changed.map((key) => [key, ["unitPrice", "quantity"].includes(key) ? (form[key] === "" ? null : Number(form[key])) : form[key] || (key === "date" ? null : form[key])]))); setForm(null); }
    catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  const facts = [["Document", row.document || "Aucun document"], ["Nature du prix", row.nature], ["Mesure", labels.economics[row.economic]], ["Place dans l’ouvrage", labels.roles[row.role]], ["Taxe", row.tax === "TTC" ? "TTC : à convertir avant de valider" : ""], ["Ouvrage associé", works.find((one) => one.id === row.workTemplateId)?.name], ["Emplacement", row.origin ? (row.origin.source.sheet ? `Feuille ${row.origin.source.sheet}, ligne ${row.origin.source.row}` : row.origin.source.page ? `Page ${row.origin.source.page}` : "") : row.place], ["Désignation d’origine", row.origin?.original.designation], ["Projet", row.project], ["Quantité", row.quantity ? `${number.format(row.quantity)} ${unitText(row.unit)}` : ""], ["Prix unitaire HT", row.price ? `${euro.format(row.price)}/${unitText(row.unit)}${row.derived ? " (calculé d’après le montant)" : ""}` : "À renseigner"], ["Montant HT", row.amount ? euro.format(row.amount) : ""], ["Date du prix", row.date ? day(row.date) : "Inconnue"], ["Ajouté au Calepin le", row.recordedAt && day(row.recordedAt)]];
  return <LibDrawer title={row.designation} onClose={onClose} dirty={Boolean(changed?.length)} data-price-source-drawer={row.id}>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {!form ? <><dl className="lib-table" data-price-facts>{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd><span>{value}</span></dd></div>)}</dl>
      {canWrite && row.editable && <button type="button" data-price-edit onClick={() => setForm(from)}><Pencil size={15} /> Corriger ce prix</button>}</>
      : <form className="lib-form" data-price-edit-form onSubmit={save}>
        <label>Désignation<input required minLength={3} data-price-field="designation" value={form.designation} onChange={set("designation")} /></label>
        <div className="price-pair"><label>Prix unitaire HT (€)<input required type="number" min="0.01" step="any" data-price-field="unitPrice" value={form.unitPrice} onChange={set("unitPrice")} /></label><label>Unité<input required data-price-field="unit" value={form.unit} onChange={set("unit")} /></label></div>
        <div className="price-pair">{(line || row.origin) && <label>Quantité<input type="number" min="0" step="any" data-price-field="quantity" value={form.quantity} onChange={set("quantity")} /></label>}<label>Date du prix<input type="date" data-price-field="date" value={form.date} onChange={set("date")} /></label></div>
        {!item && <label>Projet d’origine<input data-price-field="project" value={form.project} onChange={set("project")} /></label>}
        {row.imported && <><div className="price-pair">{[["economic", "Ce que mesure le prix", labels.economics], ["role", "Place dans l’ouvrage", labels.roles]].map(([key, label, choices]) => <label key={key}>{label}<select data-price-field={key} value={form[key]} onChange={set(key)}>{Object.entries(choices).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>)}</div>
          <div className="price-pair">{form.tax && <label>Taxe<select data-price-field="tax" value={form.tax} onChange={set("tax")}>{Object.keys(labels.taxes).map((id) => <option key={id}>{id}</option>)}</select></label>}{works.length > 0 && <label>Ouvrage de l’agence (facultatif)<select data-price-field="workTemplateId" value={form.workTemplateId} onChange={set("workTemplateId")}><option value="">Aucun</option>{works.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}</select></label>}</div></>}
        <p className="lib-hint">Seule la bibliothèque change. Le document d’origine reste tel quel{group.agency ? ", et la référence de votre agence aussi" : ""}.</p>
        <div className="lib-actions"><button type="submit" className="lib-main" data-price-save disabled={busy || !changed.length}>Enregistrer</button><button type="button" onClick={() => setForm(null)}>Annuler</button></div></form>}
    {row.origin?.available ? <HistorySource item={row.origin} onClose={onClose} /> : row.document ? <p className="lib-hint" data-price-no-source>Le fichier d’origine n’a pas été gardé avec ce prix. Réimportez-le pour voir la ligne.</p> : null}
  </LibDrawer>;
}

/** Tous les prix d'une prestation et ce qu'on peut en faire. Le même contenu sert au catalogue et aux prix à vérifier. */
export function PriceBody({ ratios, labels, works, onOpenRatio, group, canWrite, names, groups, onReload, onShow, onOpenRule, onOpenWork, onSay, onCreated }) {
  const [detail, setDetail] = useState(null), [versions, setVersions] = useState(null), [price, setPrice] = useState(null), [target, setTarget] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), [old, setOld] = useState(false);
  const { itemKey, unit, agency, standard, history } = group, start = agency?.unitPriceHT ?? "", rule = group.rules?.[0];
  useEffect(() => { if (!itemKey || detail) return undefined; let on = true; getEconomySheet(itemKey).then((value) => on && setDetail(value), () => {}); return () => { on = false; }; }, [itemKey, detail]);
  const act = async (fn, said) => { setBusy(true); setError(""); try { await fn(); await onReload(); setVersions(null); setPrice(null); if (said) onSay(said); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  const keep = (value, key = itemKey, note) => (group.agencyReferenceId && key === itemKey ? updateAgencyReference(group.agencyReferenceId, { unit_price_eur: value }) : createAgencyReference({ item_key: key, granularity: "DPGF", unit, unit_price_eur: value, ...(note ? { note } : {}) }));
  const adopt = (value) => { if (!agency || window.confirm(`Remplacer votre référence de ${euro.format(agency.unitPriceHT)} par ${euro.format(value)} ?\nL’ancienne valeur reste dans l’historique.`)) act(() => keep(value), "Référence de l’agence enregistrée."); };
  const decide = (row, valid) => act(async () => {
    const [kind, id] = row.id.split(":");
    if (kind === "item") await decideHistoryItems([id], valid ? "VALID" : "REJECTED");
    else if (!valid) await rejectDpgfHistoryLine(id);
    else try { await validateDpgfHistoryLine(id); } catch (reason) { if (reason?.detail?.code === "DERIVED_PRICE_CONFIRMATION_REQUIRED" && window.confirm(reason.detail.message)) await validateDpgfHistoryLine(id, { confirmDerived: true }); else throw reason; }
  }, valid ? "Prix validé." : "Prix rejeté : il ne sera pas proposé.");
  const attach = (rows, key) => act(async () => { for (const row of rows) await changeAgencyPrice(row.id, { itemKey: key }); }, `Rattaché à « ${names[key]?.label || group.label} ».`);
  const create = (rows) => act(async () => { const { itemKey: key } = await keepPrestation({ label: group.label, unit, lot: group.lot || "" }); for (const row of rows) await changeAgencyPrice(row.id, { itemKey: key }); onCreated?.(key); }, `Prestation « ${group.label} » créée avec ses prix.`);
  const near = itemKey ? groups.filter((one) => !one.attached && one.suggestions.includes(itemKey) && one.references.some((row) => row.status === "VALID")).slice(0, 6) : [];
  const rows = group.references.filter((row) => old || row.status !== "ARCHIVED"), archived = group.references.filter((row) => row.status === "ARCHIVED").length;
  const movable = group.references.filter((row) => row.editable && row.status !== "ARCHIVED");
  const choices = Object.values(names).filter((one) => fold(one.unit) === fold(unit)), pick = target || group.suggestions?.[0] || "";
  const showVersions = async () => setVersions(versions ? null : (await listAgencyReferences({ item_key: itemKey, include_archived: "true" }).catch(() => ({ references: [] }))).references || []);
  return <div className="price-body" data-price-sheet={group.itemKey || group.key} data-customized={group.customized ? "1" : "0"}>
      {error && <p className="lib-error" role="alert" data-economy-error>{error}</p>}
      {group.attached ? <div className="price-three">
        <section data-sheet-agency><h4>Référence agence</h4>{price === null ? <><b>{agency ? `${euro.format(agency.unitPriceHT)}/${unitText(unit)}` : "Pas encore définie"}</b><small>Proposée en premier dans vos projets</small>{canWrite && <button type="button" data-sheet-edit onClick={() => setPrice(start)}><Pencil size={14} /> {agency ? "Modifier" : "Définir"}</button>}</>
          : <form onSubmit={(event) => { event.preventDefault(); if (Number(price) > 0) act(() => keep(Number(price)), "Référence de l’agence enregistrée."); }}><input autoFocus type="number" min="0" step="any" aria-label={`Prix de l’agence, en euros HT par ${unitText(unit)}`} data-sheet-edit-price value={price} onChange={(event) => setPrice(event.target.value)} /><button type="submit" className="lib-main" data-sheet-save disabled={busy || !(Number(price) > 0)}>Enregistrer</button><button type="button" onClick={() => setPrice(null)}>Annuler</button></form>}</section>
        <section data-sheet-history><h4>Historique</h4><b data-sheet-median>{history.median === null ? "Aucun prix compté" : `${euro.format(history.median)}/${unitText(unit)}`}</b><small>{history.operations > 1 ? `Médiane de ${history.operations} prix, de ${euro.format(history.min)} à ${euro.format(history.max)}` : history.operations ? "Un seul prix : pas encore proposé dans la DPGF" : "Validez ou rattachez un prix"}</small>{canWrite && history.median !== null && agency?.unitPriceHT !== history.median && <button type="button" data-sheet-adopt disabled={busy} onClick={() => adopt(history.median)}>Définir comme référence</button>}</section>
        <section data-sheet-standard><h4>Standard Calepin</h4><b>{standard ? `${euro.format(standard.unitPriceHT)}/${unitText(unit)}` : "Aucun"}</b><small>{standard ? standard.min != null && standard.max != null ? `Indicatif, de ${euro.format(standard.min)} à ${euro.format(standard.max)}` : "Indicatif" : "Pas de prix indicatif pour cette prestation"}</small></section>
      </div> : canWrite && movable.length > 0 ? <form className="price-attach" data-price-attach onSubmit={(event) => { event.preventDefault(); if (pick) attach(movable, pick); }}><label>Prestation correspondante<select data-price-attach-to value={pick} onChange={(event) => setTarget(event.target.value)}><option value="">Choisir une prestation en {unitText(unit) || "unité inconnue"}…</option>{group.suggestions.length > 0 && <optgroup label="Les plus proches">{group.suggestions.map((key) => <option key={key} value={key}>{names[key]?.label}</option>)}</optgroup>}<optgroup label="Toutes les prestations de même unité">{choices.filter((one) => !group.suggestions.includes(one.key)).map((one) => <option key={one.key} value={one.key}>{one.label}</option>)}</optgroup></select></label><button type="submit" className="lib-main" data-price-attach-save disabled={busy || !pick}>Associer</button><button type="button" data-price-create disabled={busy || !unit} onClick={() => create(movable)}>Créer une prestation</button><p className="lib-hint">Associé et validé, ce prix compte dans l’historique de la prestation. Il ne devient pas la référence de votre agence.</p></form> : null}
      {(rows.length > 0 || archived > 0) && <section data-price-references><h4>Prix relevés</h4>{rows.length > 0 && <ul className="price-refs">{rows.map((row) => <li key={row.id} data-price-row={row.id} data-price-source={row.natureKey} data-price-kind={row.kind} data-status={row.status} data-sheet-observation={row.counted ? "counted" : "info"}>
        <div><b>{row.document || row.project || row.nature}</b><small>{[row.nature, dated(row), row.quantity && `Quantité : ${number.format(row.quantity)} ${unitText(row.unit)}`, row.document && row.project, fold(row.designation) !== fold(group.label) && `« ${row.designation} »`].filter(Boolean).join(" · ")}</small>{group.attached && row.why && row.status !== "ARCHIVED" && <small className="price-why">{row.why}</small>}{row.macro && <small>Prix global de faisabilité</small>}{(row.role !== "BASE" || row.economic !== "UNIT" || row.tax === "TTC" || row.workTemplateId) && <small data-price-class>{[row.economic !== "UNIT" && labels.economics[row.economic], row.role !== "BASE" && labels.roles[row.role], row.tax === "TTC" && "TTC : saisissez le prix HT avant de valider", row.workTemplateId && `Ouvrage : ${works.find((one) => one.id === row.workTemplateId)?.name || "retiré"}`].filter(Boolean).join(" · ")}</small>}{ratios[row.id] && onOpenRatio && <button type="button" className="price-ratio" data-price-ratio={ratios[row.id].itemKey} onClick={() => onOpenRatio(ratios[row.id].itemKey)}>Sert au ratio « {ratios[row.id].label} »</button>}</div>
        <strong>{row.price ? `${euro.format(row.price)}/${unitText(row.unit)}` : "À renseigner"}</strong>
        <span className="price-acts">{row.status === "ARCHIVED" ? <em className="lib-status">Archivé</em> : row.status === "TO_CHECK" && canWrite && <><button type="button" className="lib-main" data-price-validate disabled={busy} onClick={() => decide(row, true)}>Valider</button><button type="button" data-price-reject disabled={busy} onClick={() => decide(row, false)}>Rejeter</button></>}
          {group.attached && canWrite && row.status === "VALID" && (row.counted ? agency?.unitPriceHT !== row.price && <button type="button" data-price-adopt disabled={busy} onClick={() => adopt(row.price)}>Définir comme référence agence</button> : row.editable && !row.macro && <button type="button" data-price-attach-one disabled={busy} onClick={() => attach([row], itemKey)}>Rattacher à cette prestation</button>)}
          <button type="button" data-price-open-source onClick={() => onShow(row, group)}><FileSearch size={14} /> Voir la source</button>
          {canWrite && row.editable && <><button type="button" className="lib-icon" data-price-modify aria-label={`Corriger ${row.designation}`} title="Corriger" onClick={() => onShow(row, group, true)}><Pencil size={15} /></button>
            {row.status === "VALID" && group.attached && <button type="button" className="lib-icon" data-price-detach aria-label={`Détacher ${row.designation} de cette prestation`} title="Détacher de cette prestation" disabled={busy} onClick={() => act(() => changeAgencyPrice(row.id, { itemKey: "" }), "Prix détaché : il attend une autre prestation.")}><X size={15} /></button>}
            {row.status !== "TO_CHECK" && <button type="button" className="lib-icon" data-price-archive aria-label={`${row.status === "ARCHIVED" ? "Restaurer" : "Archiver"} ${row.designation}`} title={row.status === "ARCHIVED" ? "Restaurer" : "Archiver"} disabled={busy} onClick={() => act(() => changeAgencyPrice(row.id, { status: row.status === "ARCHIVED" ? "ACTIVE" : "ARCHIVED" }), row.status === "ARCHIVED" ? "Prix restauré." : "Prix archivé : il n’est plus proposé.")}>{row.status === "ARCHIVED" ? <RotateCcw size={15} /> : <Archive size={15} />}</button>}</>}</span></li>)}</ul>}
        {archived > 0 && <button type="button" data-price-show-archived aria-expanded={old} onClick={() => setOld(!old)}>{old ? "Masquer les prix archivés" : `Voir ${plural(archived, "prix archivé", "prix archivés")}`}</button>}</section>}
      {group.scoped.length > 0 && <section data-price-scoped><h4>Références réservées à une composition</h4><ul className="price-refs">{group.scoped.map((ref) => <li key={ref.id} data-agency-ref={ref.id}><div><b>{ref.scope.replaceAll("|", ", ")}</b><small>Proposée seulement pour les lignes de cette composition</small></div><strong>{euro.format(ref.price)}/{unitText(unit)}</strong><span className="price-acts">{canWrite && <button type="button" disabled={busy} data-agency-archive onClick={() => act(() => archiveAgencyReference(ref.id), "Référence archivée.")}>Archiver</button>}</span></li>)}</ul></section>}
      {near.length > 0 && <section data-sheet-near><h4>Prix importés qui ressemblent à cette prestation</h4><ul className="price-refs">{near.map((one) => <li key={one.key}><div><b>{one.label}</b><small>{plural(live(one).length, "prix relevé", "prix relevés")}, pas encore compté{live(one).length > 1 ? "s" : ""}</small></div><strong>{euro.format(standing(one).price)}/{unitText(one.unit)}</strong><span className="price-acts">{canWrite && live(one).some((row) => row.editable) && <button type="button" data-sheet-attach disabled={busy} onClick={() => attach(live(one).filter((row) => row.editable), itemKey)}>Rattacher à cette prestation</button>}</span></li>)}</ul></section>}
      {itemKey && detail && <section data-sheet-works><h4>Ouvrages associés</h4>{detail.works.length ? <div className="lib-actions">{detail.works.map((work) => onOpenWork ? <button key={work.id} type="button" data-sheet-work={work.id} onClick={() => onOpenWork(work.id)}>{work.name}</button> : <span key={work.id}>{work.name}</span>)}</div> : <p className="lib-empty">Aucun de vos ouvrages enregistrés ne produit cette prestation.</p>}</section>}
      {itemKey && (rule || group.versions > 0 || (canWrite && group.customized)) && <div className="lib-actions">
        {rule && <button type="button" data-sheet-rule onClick={() => onOpenRule?.(rule.rule_key)}>{CREATES.includes(rule.effect) ? "Voir la règle DPGF qui crée cette prestation" : "Voir la règle DPGF qui agit sur ce poste"}</button>}
        {group.versions > 0 && <button type="button" data-sheet-versions aria-expanded={Boolean(versions)} onClick={showVersions}>{plural(group.versions, "version antérieure", "versions antérieures")}</button>}
        {canWrite && group.customized && <button type="button" data-sheet-revert disabled={busy} onClick={() => window.confirm("Retirer la référence de votre agence pour cette prestation ?\nElle reste dans l’historique.") && act(() => archiveAgencyReference(group.agencyReferenceId), "Référence retirée.")}>Retirer ma référence</button>}</div>}
      {versions && <ul data-sheet-version-list>{versions.flatMap((ref) => [...(ref.versions || []).map((one, index) => <li key={`${ref.agency_price_reference_id}-${index}`}>{euro.format(one.unit_price_eur)} jusqu’au {day(one.replaced_at)}</li>), ...(ref.status === "ARCHIVED" ? [<li key={`${ref.agency_price_reference_id}-a`}>{euro.format(ref.unit_price_eur)}, retirée</li>] : [])])}</ul>}
    </div>;
}

function Group({ open, onToggle, ...rest }) {
  const { group } = rest, { unit } = group, now = standing(group), shown = live(group).length, waiting = group.references.filter((row) => row.status === "TO_CHECK").length;
  return <li data-economy-sheet={group.itemKey || group.key} data-attached={group.attached ? "1" : "0"} data-customized={group.customized ? "1" : "0"} className={open ? "is-open" : ""}>
    <button type="button" data-economy-open aria-expanded={open} onClick={onToggle}>
      <span><b>{group.label}</b><small data-price-usage>{[usagesOf(group).join(" · "), group.lot && `Lot ${group.lot}`, shown ? plural(shown, "prix relevé", "prix relevés") : "Aucun prix relevé", waiting > 0 && `${waiting} à vérifier`].filter(Boolean).join(" · ")}</small></span>
      <span className="price-now"><strong>{now.price === null ? "—" : `${euro.format(now.price)}/${unitText(unit)}`}</strong><em className={`lib-status ${now.tone}`}>{now.label}</em>{!group.attached && <em className="lib-status is-warn" data-price-unattached>Prestation à associer</em>}</span><ChevronDown size={18} aria-hidden="true" /></button>
    {open && <PriceBody {...rest} />}
  </li>;
}

export function AddPrice({ catalog, itemKey = "", onClose, onSaved }) {
  const [form, setForm] = useState({ use: itemKey ? "seen" : "agency", itemKey, designation: "", unit: "m²", unitPrice: "", quantity: "", date: "", project: "", nature: "MANUAL", scope: "", min: "", max: "", note: "" }), [find, setFind] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const set = (key) => (event) => setForm({ ...form, [key]: event.target.value }), agency = form.use === "agency", poste = catalog.find((one) => one.key === form.itemKey), value = (text) => (text === "" ? null : Number(text));
  const list = catalog.filter((one) => one.key === form.itemKey || fold(find).split(/\s+/).every((word) => fold(one.label).includes(word)));
  const save = async (event) => {
    event.preventDefault(); setBusy(true); setError("");
    try {
      if (agency) await createAgencyReference({ item_key: form.itemKey, granularity: "DPGF", unit: poste.unit, unit_price_eur: value(form.unitPrice), min_unit_price_eur: value(form.min), max_unit_price_eur: value(form.max), scope_signature: form.scope.trim() || null, economic_date: form.date.slice(0, 7) || null, note: form.note.trim() || null });
      else await createAgencyPrice({ designation: form.designation.trim() || poste?.label, unit: poste?.unit || form.unit, unitPrice: value(form.unitPrice), quantity: value(form.quantity), date: form.date || null, project: form.project.trim(), nature: form.nature, itemKey: form.itemKey });
      onSaved(agency ? "Référence de l’agence enregistrée." : "Prix relevé enregistré.");
    } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  return <LibDrawer title="Ajouter un prix" onClose={onClose} dirty={Boolean(form.unitPrice || form.designation)} data-price-add-form>
    {error && <p className="lib-error" role="alert">{error}</p>}
    <form className="lib-form" onSubmit={save}>
      <fieldset className="price-use"><legend>Ce prix est</legend>{[["agency", "La référence de mon agence", "Proposée en premier dans vos projets."], ["seen", "Un prix relevé sur un ancien projet", "Il compte dans l’historique de la prestation."]].map(([id, label, help]) => <label key={id}><input type="radio" name="price-use" data-price-use={id} checked={form.use === id} onChange={() => setForm({ ...form, use: id })} /><span><b>{label}</b><small>{help}</small></span></label>)}</fieldset>
      <label>Poste{!agency && " (facultatif)"}<input type="search" placeholder="Chercher une prestation" data-price-add-search value={find} onChange={(event) => setFind(event.target.value)} /><select required={agency} aria-label="Poste" data-price-add-item value={form.itemKey} onChange={set("itemKey")}><option value="">Choisir…</option>{list.map((one) => <option key={one.key} value={one.key}>{one.label} ({unitText(one.unit)})</option>)}</select></label>
      {!agency && <label>Désignation dans l’ancien projet<input required={!form.itemKey} minLength={3} data-price-add-designation value={form.designation} onChange={set("designation")} /></label>}
      <div className="price-pair"><label>Prix unitaire HT (€)<input required type="number" min="0.01" step="any" data-price-add-price value={form.unitPrice} onChange={set("unitPrice")} /></label><label>Unité{poste ? <input readOnly value={unitText(poste.unit)} /> : <select data-price-add-unit value={form.unit} onChange={set("unit")}>{UNITS.map((one) => <option key={one}>{one}</option>)}</select>}</label></div>
      {!agency && <><div className="price-pair"><label>Projet<input data-price-add-project value={form.project} onChange={set("project")} /></label><label>Quantité<input type="number" min="0" step="any" value={form.quantity} onChange={set("quantity")} /></label></div>
        <label>Origine du prix<select data-price-add-source value={form.nature} onChange={set("nature")}><option value="MANUAL">Saisie manuelle</option><option value="MOE_ESTIMATE">Estimation MOE</option><option value="COMPANY_OFFER">Offre d’entreprise</option><option value="AWARDED_OFFER">Marché signé</option><option value="IMPORTED_QUOTE">Devis</option></select></label></>}
      <label>Date du prix<input type="date" data-price-add-date value={form.date} onChange={set("date")} /></label>
      {agency && <details><summary>Précisions facultatives</summary><div className="lib-form"><div className="price-pair"><label>Prix minimum<input type="number" min="0" step="any" value={form.min} onChange={set("min")} /></label><label>Prix maximum<input type="number" min="0" step="any" value={form.max} onChange={set("max")} /></label></div><label>Réservée à une composition<input placeholder="Ex. 98/48|EI60" data-price-add-scope value={form.scope} onChange={set("scope")} /></label><label>Note<input value={form.note} onChange={set("note")} /></label></div></details>}
      <div className="lib-actions"><button type="submit" className="lib-main" data-price-add-save disabled={busy}>Enregistrer</button><button type="button" onClick={onClose}>Annuler</button></div>
    </form></LibDrawer>;
}

/** LIB-ECO-UX, « Prix à vérifier » : les prix relevés qui attendent une validation ou une prestation, puis tous les prix relevés, avec leur source. */
export function PriceLibrary({ query = "", start = {}, canWrite, onOpenRatio, onOpenRule, onOpenWork, onImport }) {
  const [data, setData] = useState(null), [origin, setOrigin] = useState(start.origin || "check"), [filters, setFilters] = useState(NONE), [more, setMore] = useState(false), [open, setOpen] = useState(start.open || ""), [ratios, setRatios] = useState({}), [show, setShow] = useState(null), [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(Boolean(start.add)), [other, setOther] = useState(""), [types, setTypes] = useState([]), [legacy, setLegacy] = useState([]), [said, setSaid] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false), [turn, setTurn] = useState(0);
  const file = useRef(null), asked = useRef(0);
  const load = useCallback(async () => { const mine = ++asked.current; try { const value = await getAgencyPrices(); if (mine !== asked.current) return; setData(value); setError(""); getEconomicRatios().then(({ ratios: list }) => { if (mine === asked.current) setRatios(Object.fromEntries(list.flatMap((one) => one.dossiers.flatMap((dossier) => dossier.kept.map((id) => [id, one]))))); }, () => {}); } catch (reason) { if (mine === asked.current) setError(errorText(reason)); } }, []);
  useEffect(() => { load(); getPriceLibrary().then((value) => setLegacy(value.files || [])).catch(() => {}); }, [load]);
  useEffect(() => { setLimit(PAGE); }, [query, origin, filters]);
  useEffect(() => { if (data && start.open) document.querySelector(`[data-price-sheet="${CSS.escape(start.open)}"]`)?.closest("li")?.scrollIntoView({ block: "start" }); }, [Boolean(data)]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = data?.groups || [], names = useMemo(() => Object.fromEntries((data?.catalog || []).map((one) => [one.key, one])), [data]);
  const every = groups.flatMap((group) => group.references), kinds = [...new Set(every.map((row) => row.kind))], projects = [...new Set(every.map((row) => row.project).filter(Boolean))].sort(), lots = [...new Set(groups.map((group) => group.lot).filter(Boolean))].sort(), units = [...new Set(groups.map((group) => group.unit).filter(Boolean))].sort();
  const families = [...new Set(groups.map((one) => one.family).filter(Boolean).map((one) => one[0].toUpperCase() + one.slice(1)))].sort((a, b) => a.localeCompare(b, "fr"));
  const set = (key) => (event) => setFilters({ ...filters, [key]: event.target.value }), advanced = ["family", "usage", "project", "from", "to", "status", "priced"].filter((key) => filters[key]).length;
  const words = fold(query).split(/\s+/).filter(Boolean);
  const shown = groups.filter((group) => {
    if (!group.attached && !filters.status && group.references.length > 0 && group.references.every((row) => row.status === "ARCHIVED")) return false;   // seulement des prix archivés : visibles avec le filtre « Archivé »
    const text = fold([group.label, group.itemKey, group.lot, ...group.references.flatMap((row) => [row.designation, row.document, row.project])].join(" "));
    if (!words.every((word) => text.includes(word)) || (filters.lot && group.lot !== filters.lot) || (filters.unit && group.unit !== filters.unit)) return false;
    if ((filters.family && fold(group.family) !== fold(filters.family)) || (filters.usage === "DPGF" && usagesOf(group).length < 2)) return false;
    if (origin === "history" && !live(group).length) return false;
    if (origin === "check" && !needsCheck(group)) return false;
    if (filters.priced && (standing(group).price !== null) !== (filters.priced === "yes")) return false;
    const byRow = filters.kind || filters.project || filters.from || filters.to || filters.status;
    return !byRow || group.references.some((row) => (!filters.kind || row.kind === filters.kind) && (!filters.project || row.project === filters.project) && (!filters.from || (row.date && row.date >= filters.from)) && (!filters.to || (row.date && row.date <= filters.to)) && (filters.status ? row.status === filters.status : row.status !== "ARCHIVED"));
  });
  const seen = groups.some((group) => group.attached && !group.agency && !group.references.length);
  const upload = async (event) => {
    const chosen = event.target.files?.[0]; event.target.value = "";
    if (!chosen) return;
    setBusy(true); setError(""); setSaid("");
    try { const done = await stagePriceImport(chosen); await load(); setTurn(turn + 1); setOrigin(done.toCheck ? "check" : "all"); setSaid(`${done.toCheck ? `${done.toCheck} prix à vérifier` : "Aucun nouveau prix"} dans ${done.file}${done.already ? `, ${done.already} déjà connu${done.already > 1 ? "s" : ""}` : ""}.`); }
    catch (reason) { setError(errorText(reason)); } finally { setBusy(false); }
  };
  const extra = (kind) => { setOther(kind); if (!types.length) listDpgfLineTypes().then((value) => setTypes(value.types || [])).catch(() => {}); };
  const current = show && every.find((row) => row.id === show.id);
  return <section className="lib price-hub" data-economy-sheets data-price-library>
    <div className="price-head"><nav className="library-filters" aria-label="Origine du prix" data-library-origin-filters>{ORIGINS.map(([id, label]) => <button key={id} type="button" className={origin === id ? "lib-main" : ""} data-library-origin={id} aria-pressed={origin === id} onClick={() => setOrigin(id)}>{label}</button>)}</nav>
      {canWrite && <div className="lib-pair"><button type="button" data-economy-import disabled={busy} onClick={() => file.current?.click()}><Upload size={15} /> {busy ? "Lecture…" : "Importer"}</button><input ref={file} type="file" hidden accept=".xlsx,.xlsm,.csv,.txt" data-price-library-file onChange={upload} /><button type="button" className="lib-main" data-economy-add onClick={() => setAdding(true)}><Plus size={15} /> Ajouter un prix</button></div>}</div>
    <div className="lib-filters" data-price-filters>
      <select data-price-filter="lot" aria-label="Lot" value={filters.lot} onChange={set("lot")}><option value="">Tous les lots</option>{lots.map((lot) => <option key={lot} value={lot}>Lot {lot}</option>)}</select>
      <select data-price-filter="unit" data-economy-unit aria-label="Unité" value={filters.unit} onChange={set("unit")}><option value="">Toutes les unités</option>{units.map((unit) => <option key={unit} value={unit}>{unitText(unit)}</option>)}</select>
      <select data-price-filter="source" aria-label="Document source" value={filters.kind} onChange={set("kind")}><option value="">Toutes les sources</option>{kinds.map((kind) => <option key={kind} value={kind}>{data.kinds[kind]}</option>)}</select>
      <button type="button" data-price-more aria-expanded={more} onClick={() => setMore(!more)}><SlidersHorizontal size={15} /> Filtres avancés{advanced ? ` (${advanced})` : ""}</button>
      {(advanced > 0 || filters.lot || filters.unit || filters.kind) && <button type="button" data-price-clear onClick={() => setFilters(NONE)}>Effacer les filtres</button>}
    </div>
    {more && <div className="price-more" data-price-advanced><label>Famille<select data-price-filter="family" value={filters.family} onChange={set("family")}><option value="">Toutes</option>{families.map((one) => <option key={one}>{one}</option>)}</select></label><label>Utilisable dans<select data-price-filter="usage" value={filters.usage} onChange={set("usage")}><option value="">Estimation ou DPGF</option><option value="DPGF">DPGF</option></select></label><label>Projet source<select data-price-filter="project" value={filters.project} onChange={set("project")}><option value="">Tous</option>{projects.map((one) => <option key={one}>{one}</option>)}</select></label><label>Prix daté du<input type="date" data-price-filter="dateFrom" value={filters.from} onChange={set("from")} /></label><label>au<input type="date" data-price-filter="dateTo" value={filters.to} onChange={set("to")} /></label><label>Statut<select data-price-filter="status" value={filters.status} onChange={set("status")}><option value="">Validés et à vérifier</option><option value="VALID">Validés</option><option value="TO_CHECK">À vérifier</option><option value="ARCHIVED">Archivés</option></select></label><label>Disponibilité<select data-price-filter="priced" value={filters.priced} onChange={set("priced")}><option value="">Toutes</option><option value="yes">Avec un prix</option><option value="no">Sans prix renseigné</option></select></label></div>}
    {said && <p className="lib-done" role="status" data-price-library-message>{said}</p>}
    {error && <p className="lib-error" role="alert" data-economy-error>{error}</p>}
    <HistoryCheck key={turn} section="dpgf" start={start.check} onChanged={load} />
    <DpgfImportReview canWrite={canWrite} quiet onChanged={load} />
    {!data ? !error && <p>Chargement…</p> : !shown.length && !query.trim() && origin === "history" ? <LibEmpty data-economy-empty onImport={onImport}>Importez une ancienne DPGF, un devis ou une estimation.</LibEmpty> : !shown.length ? <p className="lib-empty" data-economy-empty>{origin === "history" ? "Aucun prix relevé ici. Importez une ancienne DPGF, un devis ou une estimation." : origin === "check" ? "Aucun prix à vérifier. Les prix de vos anciens documents arrivent ici avant de rejoindre le catalogue." : "Aucun prix ne correspond à ces filtres."}</p>
      : <><p className="lib-hint" data-price-count>{plural(shown.length, "désignation")}{origin === "all" && seen ? ", vos prix d’abord" : ""}</p><ul className="lib-rows price-rows">{shown.filter((group, index) => index < limit || group.key === open).map((group) => <Group key={group.key} ratios={ratios} labels={{ economics: data.economics, roles: data.roles, taxes: data.taxes }} works={data.works || []} onOpenRatio={onOpenRatio} group={group} groups={groups} names={names} canWrite={canWrite} open={open === group.key} onToggle={() => setOpen(open === group.key ? "" : group.key)} onReload={load} onSay={setSaid} onShow={(row, home, edit) => setShow({ id: row.id, home, edit })} onOpenRule={onOpenRule} onOpenWork={onOpenWork} />)}</ul></>}
    {shown.length > limit && <button type="button" data-price-next onClick={() => setLimit(limit + PAGE)}>Afficher la suite</button>}
    {canWrite && <details className="price-other" data-price-other><summary>Autres façons d’ajouter des prix</summary><div className="lib-actions"><button type="button" data-dpgf-add-project onClick={() => extra("project")}>Saisir une ancienne DPGF ligne par ligne</button><button type="button" data-dpgf-import-estimate onClick={() => extra("estimate")}>Importer une estimation avec sa région</button></div>
      {legacy.length > 0 && <div data-price-library-files-wrap><h4>Anciens imports</h4><ul className="price-refs" data-price-library-files>{legacy.map((one) => <li key={one.name}><div><b>{one.name}</b><small>{one.count} prix</small></div><button type="button" onClick={async () => { if (!window.confirm(`Retirer les ${one.count} prix de « ${one.name} » ?\nIls seront supprimés de la bibliothèque.`)) return; await deletePriceLibraryFile(one.name).then((value) => setLegacy(value?.files || []), (reason) => setError(errorText(reason))); load(); }}>Retirer</button></li>)}</ul></div>}</details>}
    {show && current && <PriceDrawer key={current.id} labels={{ economics: data.economics, roles: data.roles, taxes: data.taxes }} works={data.works || []} row={current} group={show.home} start={show.edit} canWrite={canWrite} natures={data.natures} onClose={() => setShow(null)} onSave={async (body) => { const done = await changeAgencyPrice(current.id, body); setShow({ ...show, id: done.id, edit: false }); await load(); setSaid("Correction enregistrée."); }} />}
    {adding && data && <AddPrice catalog={data.catalog} onClose={() => setAdding(false)} onSaved={async (text) => { setAdding(false); setSaid(text); await load(); }} />}
    {other && <LibDrawer title={other === "project" ? "Saisir une ancienne DPGF" : "Importer une estimation"} onClose={() => setOther("")} data-price-other-drawer={other}>{error && <p className="lib-error" role="alert">{error}</p>}{other === "project" ? <HistoryProjectForm types={types} onError={setError} onDone={async () => { setOther(""); setOrigin("check"); await load(); }} /> : <EstimateImport types={types} onError={setError} onDone={load} />}</LibDrawer>}
  </section>;
}
