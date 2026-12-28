import { useCallback, useEffect, useState } from "react";
import { ChevronRight, Pencil } from "lucide-react";
import { getDpgfCatalog, getEconomySheet, listDpgfRules, listEconomySheets, restoreDpgfCatalogItem, saveDpgfCatalogItem } from "../api/client";
import { money } from "./DevisPlatrerie";
import { LibDrawer } from "./LibDrawer";
import "../library.css";

const STATE_LABEL = { STANDARD: "Standard Calepin", REPLACED: "Personnalisé par l’agence", ADDED: "Créé par l’agence", DISABLED: "Désactivé par l’agence" };
const EMPTY = { label: "", unit: "", kind: "MAIN" };
const CREATES = new Set(["CREATE_MAIN_LINE", "CREATE_PLUS_VALUE", "CREATE_ACCESSORY_LINE", "CREATE_OPTION_LINE", "CREATE_ADMIN_LINE"]), REMOVES = new Set(["DISABLE_LINE", "INCLUDE_IN_MAIN"]);

/** Ce que le moteur DPGF fait réellement de ce poste, en une phrase. */
const appears = (item, rules) => {
  const live = rules.filter((rule) => rule.status === "PUBLISHED"), removed = live.find((rule) => REMOVES.has(rule.effect)), made = live.find((rule) => CREATES.has(rule.effect));
  if (item.state === "DISABLED") return { code: "off", short: "Désactivé", text: "Vous l’avez désactivé : Calepin ne le crée plus dans vos nouvelles DPGF." };
  if (removed) return { code: "off", short: "Retiré par une règle", text: `Votre règle « ${removed.name} » empêche la création d’une ligne séparée.` };
  if (item.state !== "ADDED") return { code: "auto", short: "Automatique", text: `Calepin crée la ligne quand le CCTP du projet contient l’ouvrage ou l’exigence correspondante.${made ? ` Votre règle « ${made.name} » la crée aussi.` : ""}` };
  if (made) return { code: "auto", short: "Créé par votre règle", text: `Votre règle publiée « ${made.name} » crée cette ligne dans les nouvelles DPGF.` };
  return { code: "manual", short: "Ajout manuel", text: "Aucune règle publiée ne le crée : il n’apparaît jamais seul. Ajoutez la ligne à la main dans la DPGF du projet, ou créez une règle de chiffrage." };
};

/** Fiche d'un poste : désignation, unité, type de ligne, prix, ouvrages associés et condition d'apparition. */
function PostSheet({ item, start, kinds, rules, sheet, canEdit, busy, error, onClose, onSave, onAct, onOpenPrices, onOpenRule, onOpenWork }) {
  const [form, setForm] = useState(start), [detail, setDetail] = useState(null);
  useEffect(() => { if (!item) return undefined; let live = true; getEconomySheet(item.code).then((value) => live && setDetail(value), () => live && setDetail({ works: [], observations: [] })); return () => { live = false; }; }, [item?.code]); // eslint-disable-line react-hooks/exhaustive-deps
  const initial = item ? { label: item.label, unit: item.unit, kind: item.kind } : EMPTY, dirty = Boolean(form && ["label", "unit", "kind"].some((key) => form[key] !== initial[key]));
  const how = item && appears(item, rules), price = sheet?.agency ? [sheet.agency.unitPriceHT, "référence agence"] : sheet?.history.operations ? [sheet.history.median, "médiane de vos dossiers"] : sheet?.standard ? [sheet.standard.unitPriceHT, "Standard Calepin, indicatif"] : null;
  return <LibDrawer title={item?.label || "Nouveau poste"} onClose={onClose} dirty={dirty} data-post-sheet={item?.code || "new"}>
    {error && <p className="lib-error" role="alert">{error}</p>}
    {item && <p><span className={`lib-status ${item.origin === "AGENCY" ? "is-ok" : ""}`}>{STATE_LABEL[item.state]}</span></p>}
    {form ? <form className="lib-form" data-dpgf-item-form onSubmit={(event) => { event.preventDefault(); if (form.label.trim()) onSave(form); }}>
      <label>Désignation<input data-dpgf-item-label maxLength={200} value={form.label} onChange={(event) => setForm({ ...form, label: event.target.value })} /></label>
      <label>Unité<input data-dpgf-item-unit maxLength={20} value={form.unit} placeholder="m², ml, u, forfait…" onChange={(event) => setForm({ ...form, unit: event.target.value })} /></label>
      <label>Type de ligne<select data-dpgf-item-kind value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>{kinds.map((kind) => <option key={kind.code} value={kind.code}>{kind.label}</option>)}</select></label>
      {!item && <p className="lib-hint">Un nouveau poste est disponible pour ajout manuel. Il devient automatique seulement avec une règle de chiffrage publiée.</p>}
      <div className="lib-actions"><button type="submit" className="lib-main" data-dpgf-item-save disabled={busy || !form.label.trim()}>Enregistrer pour mon agence</button><button type="button" onClick={() => (item ? setForm(null) : onClose())}>Annuler</button></div>
    </form> : <>
      <dl className="lib-table"><div><dt>Unité</dt><dd>{item.unit || "Non précisée"}</dd></div><div><dt>Type de ligne</dt><dd>{kinds.find((kind) => kind.code === item.kind)?.label || item.kind}</dd></div>
        {item.state === "REPLACED" && <div><dt>Désignation Calepin</dt><dd>{item.standard.label}</dd></div>}
        <div><dt>Prix de référence</dt><dd data-post-price>{price ? <span>{money.format(price[0])}/{sheet.unit}<small> {price[1]}</small></span> : "À renseigner dans chaque projet"}</dd></div></dl>
      {canEdit && <div className="lib-actions">
        {item.state !== "DISABLED" && <button type="button" data-dpgf-item-edit onClick={() => setForm(initial)}><Pencil size={15} /> Modifier</button>}
        {item.state !== "DISABLED" && item.state !== "ADDED" && <button type="button" data-dpgf-item-disable disabled={busy} onClick={() => onAct(() => saveDpgfCatalogItem({ item_key: item.code, mode: "DISABLE" }), "Poste désactivé pour votre agence.")}>Désactiver</button>}
        {item.overrideId && <button type="button" data-dpgf-item-restore disabled={busy} onClick={() => (item.state !== "ADDED" || window.confirm(`Supprimer le poste « ${item.label} » ?`)) && onAct(() => restoreDpgfCatalogItem(item.overrideId), item.state === "ADDED" ? "Poste supprimé." : "Standard Calepin rétabli.")}>{item.state === "ADDED" ? "Supprimer" : "Rétablir le standard"}</button>}</div>}
      <section><h3>Comment ce poste apparaît-il ?</h3><p data-post-how={how.code}>{how.text}</p></section>
      <section data-post-works><h3>Ouvrages associés</h3>{!detail ? <p>Chargement…</p> : detail.works.length ? <ul className="lib-list">{detail.works.map((work) => <li key={work.id}><div><b>{work.name}</b></div><button type="button" onClick={() => onOpenWork?.(work.id)}>Voir l’ouvrage</button></li>)}</ul> : <p className="lib-empty">Aucun de vos ouvrages enregistrés ne produit ce poste.</p>}</section>
      <div className="lib-actions">{sheet && <button type="button" data-post-prices onClick={() => onOpenPrices?.(item.code)}>Consulter les prix{detail?.observations.length ? ` (${detail.observations.length} relevé${detail.observations.length > 1 ? "s" : ""})` : ""}</button>}
        {rules.length > 0 ? <button type="button" data-post-rule onClick={() => onOpenRule?.(rules[0].rule_key)}>Consulter la règle</button> : item.state === "ADDED" && canEdit && <button type="button" data-post-rule-new onClick={() => onOpenRule?.("")}>Créer une règle de chiffrage</button>}</div>
    </>}
  </LibDrawer>;
}

/** LIB-UX-10, DPGF › Postes de travaux. Le Standard Calepin n'est jamais modifié : l'agence peut personnaliser un poste, le désactiver, ou en créer un. */
export function DpgfStructure({ query = "", canEdit = true, onOpenPrices, onOpenRule, onOpenWork }) {
  const [data, setData] = useState(null), [rules, setRules] = useState([]), [prices, setPrices] = useState({});
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null), [origin, setOrigin] = useState(""), [active, setActive] = useState("active");   // open : { code } d'un poste, ou { code: null } pour un nouveau
  const load = useCallback(async () => { try { setData(await getDpgfCatalog()); } catch (e) { setError(e.message || "Lecture impossible."); } }, []);
  useEffect(() => {
    load();
    listDpgfRules().then((value) => setRules((value.agency || []).filter((rule) => rule.status !== "ARCHIVED"))).catch(() => {});
    listEconomySheets({ granularity: "DPGF", origin: "all" }).then((value) => setPrices(Object.fromEntries(value.sheets.map((sheet) => [sheet.itemKey, sheet])))).catch(() => {});
  }, [load]);
  const act = async (fn, done, close = true) => { setBusy(true); setError(""); setMessage(""); try { await fn(); await load(); setMessage(done); if (close) setOpen(null); } catch (e) { setError(e?.detail?.message || e.message || "Action impossible."); } finally { setBusy(false); } };
  if (!data) return error ? <p className="err" role="alert" data-dpgf-structure-error>{error}</p> : <p className="pln-muted" data-dpgf-structure-loading>Chargement des postes…</p>;
  const needle = query.trim().toLowerCase(), rulesOf = (code) => rules.filter((rule) => rule.target_catalog_item === code);
  const items = data.items.filter((item) => (!needle || `${item.label} ${item.code}`.toLowerCase().includes(needle)) && (!origin || item.origin === origin) && (active === "all" || (item.state === "DISABLED") === (active === "off")));
  const current = open?.code ? data.items.find((item) => item.code === open.code) : null;
  const save = (form) => act(() => saveDpgfCatalogItem(current ? { item_key: current.code, mode: current.state === "ADDED" ? "ADD" : "REPLACE", ...form } : { mode: "ADD", ...form }), current ? "Poste personnalisé pour votre agence. Le standard n’est pas modifié." : "Poste créé, disponible pour ajout manuel.");
  return <section className="lib" data-dpgf-structure>
    <div className="lib-filters"><select aria-label="Origine" data-post-origin value={origin} onChange={(event) => setOrigin(event.target.value)}><option value="">Toutes les origines</option><option value="AGENCY">Agence</option><option value="CALEPIN_STANDARD">Calepin</option></select>
      <select aria-label="Statut" data-post-active value={active} onChange={(event) => setActive(event.target.value)}><option value="active">Actifs</option><option value="off">Désactivés</option><option value="all">Tous</option></select>
      {canEdit && <button type="button" className="lib-main" data-dpgf-item-new onClick={() => { setError(""); setOpen({ code: null }); }}>Nouveau poste</button>}</div>
    {error && !open && <p className="lib-error" role="alert" data-dpgf-structure-error>{error}</p>}
    <div aria-live="polite">{message && <p className="lib-done" data-dpgf-structure-message>{message}</p>}</div>
    {!items.length ? <p className="lib-empty" data-dpgf-structure-empty>Aucun poste ne correspond à ces filtres.</p>
      : <ul className="lib-rows" data-dpgf-structure-table>{items.map((item) => { const how = appears(item, rulesOf(item.code)); return <li key={item.code} data-dpgf-structure-row={item.code} data-state={item.state}><button type="button" data-post-open onClick={() => { setError(""); setOpen({ code: item.code }); }}>
        <span><b>{item.label}</b><small>{[data.kinds.find((kind) => kind.code === item.kind)?.label, item.unit, how.short].filter(Boolean).join(", ")}</small></span><em className={`lib-status ${item.origin === "AGENCY" ? "is-ok" : ""}`} data-dpgf-item-origin>{STATE_LABEL[item.state]}</em><ChevronRight size={18} aria-hidden="true" /></button></li>; })}</ul>}
    {open && (current || !open.code) && <PostSheet key={open.code || "new"} item={current} start={current ? null : EMPTY} kinds={data.kinds} rules={current ? rulesOf(current.code) : []} sheet={current && prices[current.code]} canEdit={canEdit} busy={busy} error={error} onClose={() => { setOpen(null); setError(""); }} onSave={save} onAct={act} onOpenPrices={onOpenPrices} onOpenRule={onOpenRule} onOpenWork={onOpenWork} />}
  </section>;
}
