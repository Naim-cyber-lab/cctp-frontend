import { useCallback, useEffect, useState } from "react";
import { StandardEmptyState } from "./StandardEmptyState";
import { archiveDpgfRule, getDpgfCatalog, detectDpgfRuleCandidates, dismissDpgfRuleCandidate, draftDpgfRuleCandidate, getDpgfRuleImpact, listDpgfRuleCandidates, listDpgfRules, publishDpgfRule, saveDpgfCatalogItem, saveDpgfRule } from "../api/client";

import { RuleCard } from "./RuleCard";

const STATUS = { DRAFT: "Brouillon", PUBLISHED: "Publiée", ARCHIVED: "Archivée" };
// Résultat en français pour chaque effet : jamais le code technique de l'effet.
const RESULT_OF = {
  INCLUDE_IN_MAIN: (t) => `${t ? `« ${t} »` : "Cette prestation"} reste comprise dans le poste principal : aucune ligne séparée.`,
  CREATE_MAIN_LINE: (t) => `Une ligne principale ${t ? `« ${t} » ` : ""}apparaît dans la DPGF.`,
  CREATE_PLUS_VALUE: (t) => `Une plus-value ${t ? `« ${t} » ` : ""}s'ajoute au poste principal dans la DPGF.`,
  CREATE_ACCESSORY_LINE: (t) => `Un poste accessoire ${t ? `« ${t} » ` : ""}apparaît dans la DPGF.`,
  CREATE_OPTION_LINE: (t) => `Une option ${t ? `« ${t} » ` : ""}apparaît dans la DPGF, hors montant de base.`,
  CREATE_ADMIN_LINE: (t) => `Un poste administratif ${t ? `« ${t} » ` : ""}apparaît dans la DPGF.`,
  DISABLE_LINE: (t) => `${t ? `« ${t} » ` : "La ligne "}n'est pas créée dans la DPGF.`,
};
// Postes du Standard Calepin : ce que Calepin fait de chacun, en français (jamais de code technique).
const EFFECT_OF_KIND = { MAIN: "CREATE_MAIN_LINE", PLUS_VALUE: "CREATE_PLUS_VALUE", ACCESSORY: "CREATE_ACCESSORY_LINE", OPTION: "CREATE_OPTION_LINE", ADMIN: "CREATE_ADMIN_LINE" };
const KIND_GROUP = { MAIN: "Lignes principales", PLUS_VALUE: "Plus-values", ACCESSORY: "Postes accessoires", OPTION: "Options", ADMIN: "Postes administratifs", ALLOWANCE: "Prestations forfaitaires", PROJECT: "Postes généraux du projet", DEPOSE: "Dépose", REPRISE: "Reprises" };
const EFFECT_HELP = {
  CREATE_MAIN_LINE: "Une ligne spécifique est créée dans la DPGF, avec sa propre quantité et son propre prix.",
  CREATE_PLUS_VALUE: "Une ligne économique distincte est créée en complément de l’ouvrage principal.",
  CREATE_ACCESSORY_LINE: "Une ligne complémentaire est rattachée à l’ouvrage principal.",
  CREATE_OPTION_LINE: "Proposée en option au maître d’ouvrage, hors montant de base.",
  CREATE_ADMIN_LINE: "Un poste administratif ou général (installation, études…) apparaît dans la DPGF.",
  INCLUDE_IN_MAIN: "Aucune ligne séparée : le prix est compris dans l’ouvrage principal.",
  DISABLE_LINE: "Cette prestation n’apparaît pas dans la DPGF.",
};
const QUANTITY_HELP = {
  FROM_QUESTIONNAIRE: "La quantité est celle renseignée dans le questionnaire du CCTP pour cet ouvrage.",
  TO_FILL: "Calepin crée la ligne sans quantité : elle est à renseigner à la main dans la DPGF.",
  SUM_OF_LOCATIONS: "La quantité est la somme des quantités de chaque localisation (RDC, R+1…).",
};
const NEEDS_TARGET = new Set(["CREATE_MAIN_LINE", "CREATE_PLUS_VALUE", "CREATE_ACCESSORY_LINE", "CREATE_OPTION_LINE", "CREATE_ADMIN_LINE"]);
const EMPTY = { name: "", effect: "CREATE_PLUS_VALUE", target_catalog_item: "", quantity_policy: "FROM_QUESTIONNAIRE", description: "" };

/** Choix du poste concerné : recherche, groupes par type de ligne, origine Standard / Agence, et création d'un poste propre à l'agence (jamais limité aux postes du Standard). */
function PostPicker({ catalog, value, onPick, onCreated }) {
  const [query, setQuery] = useState(""), [creating, setCreating] = useState(false), [draft, setDraft] = useState({ label: "", unit: "forfait", kind: "MAIN" }), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const needle = query.trim().toLowerCase();
  const shown = catalog.filter((item) => !needle || `${item.label} ${item.code}`.toLowerCase().includes(needle));
  const groups = Object.entries(shown.reduce((acc, item) => { (acc[item.kind] ||= []).push(item); return acc; }, {}));
  const current = catalog.find((item) => item.code === value);
  const create = async () => {
    setBusy(true); setError("");
    try { const item = await saveDpgfCatalogItem({ mode: "ADD", label: draft.label.trim(), unit: draft.unit.trim() || "forfait", kind: draft.kind }); await onCreated(item); setCreating(false); setDraft({ label: "", unit: "forfait", kind: "MAIN" }); }
    catch (reason) { setError(reason?.detail?.message || reason?.message || "Création impossible."); } finally { setBusy(false); }
  };
  return <div data-dpgf-post-picker style={{ display: "grid", gap: 6 }}>
    {current && <p data-dpgf-post-current style={{ margin: 0 }}>Poste choisi : <b>{current.label}</b> <span className="tpl-badge" style={{ marginLeft: 4 }}>{current.origin === "AGENCY" ? "Agence" : "Standard Calepin"}</span></p>}
    <input type="search" data-dpgf-post-search aria-label="Rechercher un poste" placeholder="🔍 Rechercher un poste…" value={query} onChange={(e) => setQuery(e.target.value)} />
    <div className="dpgf-post-list" data-dpgf-post-list>
      {!groups.length && <p className="muted" style={{ margin: 6 }}>Aucun poste ne correspond : vous pouvez le créer ci-dessous.</p>}
      {groups.map(([kind, items]) => <details key={kind} open={Boolean(needle) || items.some((item) => item.code === value)} data-dpgf-post-group={kind}><summary><b>{KIND_GROUP[kind] || kind}</b> <small className="muted">({items.length})</small></summary>
        <ul style={{ listStyle: "none", margin: "4px 0", padding: 0, display: "grid", gap: 2 }}>{items.map((item) => <li key={item.code}><button type="button" className="dpgf-post-option" data-dpgf-post-option={item.code} data-selected={item.code === value ? "true" : "false"} onClick={() => onPick(item.code)}><span>{item.label}</span> <small className="muted">{item.unit ? `${item.unit} · ` : ""}{item.origin === "AGENCY" ? "Agence" : "Standard"}</small></button></li>)}</ul></details>)}
    </div>
    {!creating ? <button type="button" className="link-button" data-dpgf-post-new onClick={() => setCreating(true)} style={{ justifySelf: "start" }}>+ Créer un nouveau poste</button>
      : <div data-dpgf-post-form className="dpgf-rule-card" style={{ display: "grid", gap: 6 }}><b>Nouveau poste DPGF de l’agence</b>
        <label>Désignation<input data-dpgf-post-label value={draft.label} maxLength={200} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Ex. Protection spécifique des locaux occupés" /></label>
        <label>Type de ligne<select data-dpgf-post-kind value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })}>{Object.entries(KIND_GROUP).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></label>
        <label>Unité<input data-dpgf-post-unit value={draft.unit} maxLength={20} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} placeholder="forfait, m², ml…" /></label>
        {error && <div className="err" role="alert">{error}</div>}
        <span style={{ display: "flex", gap: 8 }}><button type="button" className="secondary" onClick={() => setCreating(false)}>Annuler</button><button type="button" className="primary" data-dpgf-post-create disabled={busy || !draft.label.trim()} onClick={create}>Créer et utiliser ce poste</button></span></div>}
  </div>;
}

/** Bibliothèque › DPGF › Règles de génération CCTP → DPGF : ce que Calepin fait d'une exigence du CCTP dans la DPGF. Brouillon, publication, archivage ; les projets existants ne changent jamais seuls. */
export function DpgfGenerationRules({ canPublish = true, focusKey = "", onOpenPrices }) {
  const [candidates, setCandidates] = useState(null);
  const [data, setData] = useState(null);
  const [catalog, setCatalog] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [standard, setStandard] = useState(null);      // { loading, error, items } : panneau « Règles Standard Calepin » (lecture seule)
  const openStandard = async () => {
    setStandard((s) => ({ items: s?.items || [], loading: !s?.items?.length, error: "" }));
    setTimeout(() => document.querySelector("[data-dpgf-standard-panel]")?.scrollIntoView?.({ behavior: "smooth", block: "start" }), 50);
    try { const result = await getDpgfCatalog(); setStandard({ items: (result.items || []).filter((i) => i.origin === "CALEPIN_STANDARD" || i.standard), loading: false, error: "" }); }
    catch { setStandard({ items: [], loading: false, error: "Impossible de charger les règles Standard. Réessayez." }); }
  };
  const [impact, setImpact] = useState(null);          // { rule_key, version, data, projectId } : aperçu d'impact ouvert
  const [conflictPrompt, setConflictPrompt] = useState(null);   // { rule, conflicts } : publication bloquée par un conflit
  const openImpact = async (rule, projectId = "") => {
    setError("");
    try { setImpact({ rule_key: rule.rule_key, version: rule.version, projectId, data: await getDpgfRuleImpact(rule.rule_key, { version: rule.version, cctpId: projectId || undefined }) }); }
    catch (e) { setError(e.message || "Aperçu impossible."); }
  };
  const publish = async (rule, acknowledge = false) => {
    setBusy(true); setError(""); setMessage("");
    try { await publishDpgfRule(rule.rule_key, rule.version, acknowledge); setConflictPrompt(null); setImpact(null); await load(); setMessage("Règle publiée pour les nouveaux projets. Les projets existants ne changent pas."); }
    catch (e) { if (e.detail?.code === "RULE_CONFLICT") setConflictPrompt({ rule, conflicts: e.detail.conflicts || [] }); else setError(e.message || "Publication impossible."); }
    finally { setBusy(false); }
  };
  const load = useCallback(async () => { try { setData(await listDpgfRules()); } catch (e) { setError(e.message || "Lecture impossible."); } }, []);
  const reloadCatalog = useCallback(async () => { try { const r = await getDpgfCatalog(); setCatalog((r.items || []).filter((i) => i.state !== "DISABLED" && i.code)); } catch { /* la liste reste vide : le poste peut être créé */ } }, []);
  useEffect(() => { load(); reloadCatalog(); }, [load, reloadCatalog]);
  const act = async (fn, done) => { setBusy(true); setError(""); setMessage(""); try { await fn(); await load(); setMessage(done); } catch (e) { setError(e.message || "Action impossible."); } finally { setBusy(false); } };
  const needsTarget = NEEDS_TARGET.has(form.effect);
  const edit = (rule) => { setEditing(rule.rule_key); setForm({ name: rule.name, effect: rule.effect, target_catalog_item: rule.target_catalog_item || "", quantity_policy: rule.quantity_policy, description: rule.description || "" }); setOpen(true); };
  const save = () => act(async () => { await saveDpgfRule({ ...form, rule_key: editing || undefined, target_catalog_item: form.target_catalog_item || null }); setForm(EMPTY); setEditing(null); setOpen(false); }, "Brouillon enregistré. Publiez-le pour l’appliquer aux nouveaux projets.");
  if (!data) return error ? <p className="err" role="alert" data-dpgf-rules-error>{error}</p> : <p className="pln-muted">Chargement des règles…</p>;
  return <section data-dpgf-generation-rules>
    <p className="pln-muted">Ces règles décident comment les ouvrages et exigences du CCTP deviennent des lignes de la DPGF. Une règle publiée s’applique aux nouveaux projets ; <b>vos projets existants gardent leur version</b>.</p>
    <section data-dpgf-rule-suggestions className="card" style={{ margin: "8px 0" }}>
      <b>Suggestions issues de vos anciens dossiers</b>
      <p className="pln-muted" style={{ margin: "4px 0" }}>Calepin relit les lignes que vous avez validées dans l’historique et signale les régularités répétées. Une suggestion n’est pas une règle : elle ne s’applique à rien tant que vous ne la transformez pas en brouillon, puis ne la publiez.</p>
      <button type="button" className="secondary" data-dpgf-suggest-run disabled={busy} onClick={() => act(async () => { const result = await detectDpgfRuleCandidates(); setCandidates(result.candidates); }, "Suggestions mises à jour.")}>Chercher dans mes anciens dossiers</button>
      {candidates && !candidates.length && <p className="pln-muted" data-dpgf-suggest-empty>Aucune régularité répétée (au moins 3 dossiers, 70 %) à vous proposer pour l’instant.</p>}
      {candidates && candidates.length > 0 && <ul className="plain-list" data-dpgf-suggest-list>{candidates.map((c) => <li key={c.id} data-dpgf-suggestion={c.target}>
        <span data-dpgf-suggestion-text>{c.statement}</span> <small className="muted">({c.effectLabel} · {c.support.projectsWithRole}/{c.support.projects} dossiers)</small>
        <small className="muted" style={{ display: "block" }}>{(c.support.examples || []).map((e) => `${e.project} : ${e.designation}`).join(" · ")}</small>
        <span className="pln-inline"><button type="button" className="link-button" data-dpgf-suggestion-draft disabled={busy} onClick={() => act(async () => { await draftDpgfRuleCandidate(c.id); setCandidates((await listDpgfRuleCandidates()).candidates); }, "Brouillon créé : relisez-le, simulez son impact, puis publiez-le.")}>Créer un brouillon de règle</button>
          <button type="button" className="link-button" data-dpgf-suggestion-dismiss disabled={busy} onClick={() => act(async () => { await dismissDpgfRuleCandidate(c.id); setCandidates((await listDpgfRuleCandidates()).candidates); }, "Suggestion écartée.")}>Écarter</button></span></li>)}</ul>}
    </section>
    <p className="pln-muted" data-dpgf-rules-priority>Ordre de priorité : règle du projet, puis règle de l’agence, puis Standard Calepin.</p>
    {error && <div className="err" role="alert" data-dpgf-rules-error>{error}</div>}
    {message && <p className="ok" role="status" data-dpgf-rules-message>{message}</p>}
    <button type="button" className="primary" data-dpgf-rule-new onClick={() => { setEditing(null); setForm(EMPTY); setOpen(true); }}>+ Nouvelle règle</button>
    {open && <>
      <div className="dpgf-drawer-backdrop" onMouseDown={() => { setOpen(false); setEditing(null); }} />
      <aside className="dpgf-rule-drawer" role="dialog" aria-modal="true" aria-label="Règle de génération DPGF" data-dpgf-rule-form>
        {/* DPGF-RULE-EDITOR-01 : la règle se compose en panneau dédié, en blocs métier : nom, poste (recherchable ou créé par l'agence), façon de chiffrer, quantité, description, résumé */}
        <header className="dpgf-rule-head"><div><small className="muted">{editing ? "Modifier la règle" : "Nouvelle règle de l’agence"}</small><h3 style={{ margin: 0 }}>{form.name.trim() || "Sans nom"}</h3></div><button type="button" className="link-button" aria-label="Fermer" data-dpgf-rule-close onClick={() => { setOpen(false); setEditing(null); }}>✕</button></header>
        <div className="dpgf-rule-body">
          <section className="dpgf-rule-card"><h4>1. Nom de la règle</h4>
            <input data-dpgf-rule-name aria-label="Nom de la règle" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Ex. Parement hydrofuge en plus-value" />
            <small className="muted">Ce nom sert à identifier la règle dans votre Bibliothèque.</small></section>
          <section className="dpgf-rule-card"><h4>2. Quand s’applique-t-elle ?</h4>
            <p className="muted" style={{ margin: 0 }}>La règle s’applique lorsque le CCTP du projet contient l’ouvrage ou l’exigence qui correspond au poste choisi ci-dessous. Les conditions détaillées sur les questions du CCTP (ET / OU) ne sont pas encore modifiables ici.</p></section>
          {needsTarget && <section className="dpgf-rule-card"><h4>3. Poste concerné</h4>
            <PostPicker catalog={catalog} value={form.target_catalog_item} onPick={(code) => setForm({ ...form, target_catalog_item: code })} onCreated={async (item) => { await reloadCatalog(); setForm((current) => ({ ...current, target_catalog_item: item.item_key })); }} /></section>}
          <section className="dpgf-rule-card"><h4>{needsTarget ? "4" : "3"}. Comment chiffrer cette prestation ?</h4>
            <div data-dpgf-rule-effect role="radiogroup" style={{ display: "grid", gap: 6 }}>{data.effects.map((x) => <label key={x.code} className="dpgf-radio" data-dpgf-rule-effect-option={x.code} data-selected={form.effect === x.code ? "true" : "false"}><input type="radio" name="dpgf-effect" checked={form.effect === x.code} onChange={() => setForm({ ...form, effect: x.code })} /> <span><b>{x.label}</b><small className="muted" style={{ display: "block" }}>{EFFECT_HELP[x.code] || ""}</small></span></label>)}</div></section>
          <section className="dpgf-rule-card"><h4>{needsTarget ? "5" : "4"}. Quelle quantité utiliser ?</h4>
            <div data-dpgf-rule-quantity role="radiogroup" style={{ display: "grid", gap: 6 }}>{data.quantityPolicies.map((x) => <label key={x.code} className="dpgf-radio" data-dpgf-rule-quantity-option={x.code} data-selected={form.quantity_policy === x.code ? "true" : "false"}><input type="radio" name="dpgf-quantity" checked={form.quantity_policy === x.code} onChange={() => setForm({ ...form, quantity_policy: x.code })} /> <span><b>{x.label}</b><small className="muted" style={{ display: "block" }}>{QUANTITY_HELP[x.code] || ""}</small></span></label>)}</div></section>
          <section className="dpgf-rule-card"><h4>{needsTarget ? "6" : "5"}. Description <small className="muted">(facultatif)</small></h4>
            <textarea rows={3} aria-label="Description de la règle" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Ex. Traitement des ébrasements et raccords de menuiseries, y compris profilés, renforts et finitions." /></section>
          <section className="dpgf-rule-card dpgf-rule-summary" data-dpgf-rule-summary><h4>Résumé</h4>
            <p style={{ margin: 0 }}>{(() => { const target = catalog.find((c) => c.code === form.target_catalog_item)?.label; const what = RESULT_OF[form.effect] ? RESULT_OF[form.effect](target || form.name.trim()) : (data.effects.find((x) => x.code === form.effect)?.label || ""); return <>Lorsque le CCTP contient {target ? <>« {target} »</> : "le poste concerné"} : {what} <span className="muted">Quantité : {(data.quantityPolicies.find((x) => x.code === form.quantity_policy)?.label || "").toLowerCase()}.</span></>; })()}</p></section>
        </div>
        <footer className="dpgf-rule-foot"><button type="button" className="secondary" onClick={() => { setOpen(false); setEditing(null); }}>Annuler</button> <button type="button" className="primary" data-dpgf-rule-save disabled={busy || !form.name.trim() || (needsTarget && !form.target_catalog_item)} onClick={save}>Enregistrer le brouillon</button></footer>
      </aside></>}
    {conflictPrompt && <div className="err" role="alert" data-dpgf-rule-conflict>
      <b>Conflit avec une autre règle de l’agence</b>
      <ul>{conflictPrompt.conflicts.map((c, i) => <li key={i} data-dpgf-conflict={c.code}>{c.message}</li>)}</ul>
      <button type="button" className="secondary" onClick={() => setConflictPrompt(null)}>Corriger avant de publier</button>{" "}
      <button type="button" className="primary" data-dpgf-rule-publish-anyway disabled={busy} onClick={() => publish(conflictPrompt.rule, true)}>Publier malgré le conflit</button>
    </div>}
    {impact && <aside className="card" data-dpgf-impact style={{ display: "grid", gap: 8, margin: "10px 0" }}>
      <div style={{ display: "flex", justifyContent: "space-between" }}><b>Impact de « {impact.data.rule} » (version {impact.data.version})</b><button type="button" className="link-button" data-dpgf-impact-close onClick={() => setImpact(null)}>Fermer</button></div>
      <section><h4>Ce que fait actuellement Calepin</h4><p data-dpgf-impact-standard>{impact.data.whatCalepinDoes}</p></section>
      <section><h4>Votre personnalisation</h4><p data-dpgf-impact-custom>{impact.data.yourCustomization}</p></section>
      <section><h4>Impact</h4><p data-dpgf-impact-text>{impact.data.impact}</p></section>
      {impact.data.conflicts.length > 0 && <section data-dpgf-impact-conflicts><h4>Conflits à examiner</h4><ul>{impact.data.conflicts.map((c, i) => <li key={i} data-dpgf-conflict={c.code}>{c.message}</li>)}</ul></section>}
      <section><h4>Tester cette règle sur un projet</h4>
        <select data-dpgf-impact-project aria-label="Projet à simuler" value={impact.projectId} onChange={(e) => openImpact({ rule_key: impact.rule_key, version: impact.version }, e.target.value)}>
          <option value="">Choisir un projet…</option>{impact.data.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        {impact.data.simulation && <div data-dpgf-simulation>
          <p><b>Avant</b> : {impact.data.simulation.before} lignes DPGF · <b>Après</b> : {impact.data.simulation.after} lignes</p>
          {impact.data.simulation.added.length > 0 && <ul>{impact.data.simulation.added.map((l, i) => <li key={i}>+ {l.designation} ({l.unit || "—"}) · quantité {l.quantity}</li>)}</ul>}
          {impact.data.simulation.removed.length > 0 && <ul>{impact.data.simulation.removed.map((l, i) => <li key={i}>− {l.designation}</li>)}</ul>}
          <p className="pln-muted" data-dpgf-simulation-note>{impact.data.simulation.note} Simulation : le projet n’est pas modifié.</p></div>}
      </section>
      {impact.data.adoptionSummary && <ul data-rule-adoption-summary>
        <li>{impact.data.adoptionSummary.future} projet{impact.data.adoptionSummary.future > 1 ? "s" : ""} sans saisie : la règle s’appliquera telle quelle.</li>
        <li>{impact.data.adoptionSummary.canUpdate} projet{impact.data.adoptionSummary.canUpdate > 1 ? "s" : ""} en cours : une mise à jour pourra leur être proposée.</li>
        <li>{impact.data.adoptionSummary.frozen} projet{impact.data.adoptionSummary.frozen > 1 ? "s" : ""} déjà envoyé{impact.data.adoptionSummary.frozen > 1 ? "s" : ""} en consultation : non modifié{impact.data.adoptionSummary.frozen > 1 ? "s" : ""}.</li></ul>}
      <small className="pln-muted">{impact.data.inProgressNote}</small>
    </aside>}
    {!data.agency.length && <StandardEmptyState data-dpgf-rules-empty subject="règle de génération DPGF" onStandard={openStandard} createSelector="[data-dpgf-rule-new]" />}
    {standard && <section className="card" data-dpgf-standard-panel style={{ margin: "10px 0", display: "grid", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>Règles Standard Calepin — CCTP → DPGF</b><button type="button" className="link-button" data-dpgf-standard-close onClick={() => setStandard(null)}>Fermer</button></div>
      <p className="pln-muted" style={{ margin: 0 }}>Ce que Calepin crée par défaut dans la DPGF à partir des ouvrages du CCTP. Le Standard n’est pas modifiable : pour votre agence, partez d’un poste avec « Adapter pour mon agence ».</p>
      {standard.loading && <p className="pln-muted" data-dpgf-standard-loading>Chargement des règles Standard…</p>}
      {standard.error && <div className="err" role="alert" data-dpgf-standard-error>{standard.error} <button type="button" className="link-button" onClick={openStandard}>Réessayer</button></div>}
      {Object.entries((standard.items || []).reduce((groups, item) => { (groups[item.standard?.kind || item.kind] ||= []).push(item); return groups; }, {})).map(([kind, items]) => <section key={kind} data-dpgf-standard-group={kind}>
        <h4 style={{ margin: "6px 0 4px" }}>{KIND_GROUP[kind] || kind}</h4>
        <ul className="plain-list" style={{ display: "grid", gap: 6 }}>{items.map((item) => <li key={item.code} data-dpgf-standard-rule={item.code}>
          <b>{item.standard?.label || item.label}</b>{(item.standard?.unit || item.unit) ? <small className="muted"> · {item.standard?.unit || item.unit}</small> : null}
          <small className="muted" style={{ display: "block" }}>{RESULT_OF[EFFECT_OF_KIND[kind]] ? RESULT_OF[EFFECT_OF_KIND[kind]](item.standard?.label || item.label) : "Poste général du projet : proposé selon les contraintes du chantier."}</small>
          {EFFECT_OF_KIND[kind] && <button type="button" className="link-button" data-dpgf-standard-adapt onClick={() => { setEditing(null); setForm({ ...EMPTY, name: item.standard?.label || item.label, effect: EFFECT_OF_KIND[kind], target_catalog_item: item.code }); setOpen(true); setTimeout(() => document.querySelector("[data-dpgf-rule-form]")?.scrollIntoView?.({ behavior: "smooth", block: "center" }), 50); }}>Adapter pour mon agence</button>}
        </li>)}</ul></section>)}
    </section>}
    <ul className="plain-list" data-dpgf-rules-list style={{ display: "grid", gap: 12 }}>{data.agency.map((rule) => <li key={rule.rule_key} data-dpgf-rule={rule.rule_key} data-status={rule.status} data-focused={focusKey === rule.rule_key ? "true" : "false"} style={focusKey === rule.rule_key ? { outline: "2px solid var(--accent, #315f51)", borderRadius: 12 } : undefined} ref={focusKey === rule.rule_key ? (node) => node?.scrollIntoView?.({ block: "center" }) : undefined}>
      {(() => { const target = catalog.find((c) => c.code === rule.target_catalog_item)?.label; return <RuleCard name={rule.name} badge={<><span data-dpgf-rule-status>{STATUS[rule.status]}</span> · version {rule.version}</>} origin="Personnalisé par l’agence"
        trigger={target ? `Exigence ou ouvrage du CCTP concernant « ${target} »` : "Exigence ou ouvrage du CCTP"} when={rule.description || "Lorsque cet ouvrage ou cette exigence existe dans le CCTP du projet."} does={rule.effectLabel}
        result={RESULT_OF[rule.effect] ? RESULT_OF[rule.effect](target) : ""}>
        {rule.status === "DRAFT" && <button type="button" className="link-button" data-dpgf-rule-edit onClick={() => edit(rule)}>Modifier</button>}
        {rule.status === "PUBLISHED" && <button type="button" className="link-button" data-dpgf-rule-newversion onClick={() => edit(rule)}>Nouvelle version</button>}
        <button type="button" className="link-button" data-dpgf-rule-impact onClick={() => openImpact(rule)}>Voir l’impact</button>
        {rule.target_catalog_item && onOpenPrices && <button type="button" className="link-button" data-dpgf-rule-prices onClick={() => onOpenPrices(rule.target_catalog_item)}>Voir les références de prix associées</button>}
        {rule.status === "DRAFT" && canPublish && <button type="button" className="link-button" data-dpgf-rule-publish disabled={busy} onClick={() => publish(rule)}>Publier</button>}
        {rule.status !== "ARCHIVED" && canPublish && <button type="button" className="link-button" data-dpgf-rule-archive disabled={busy} onClick={() => act(() => archiveDpgfRule(rule.rule_key), "Règle archivée.")}>Archiver</button>}
      </RuleCard>; })()}</li>)}</ul>
  </section>;
}
