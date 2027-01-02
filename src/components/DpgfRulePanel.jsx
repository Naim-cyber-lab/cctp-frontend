import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { apiFetch } from "../api/client";
import { usePanelGuard } from "../hooks/usePanelGuard";
import { openLibraryAt } from "../utils/openLibrary";
import "../library.css";
import "../dpgf-rule.css";

const CHOICES = {
  INCLUDE_IN_MAIN: ["Incluse dans l’ouvrage principal", "Son prix est compris dans celui de l’ouvrage."],
  CREATE_MAIN_LINE: ["Ligne séparée", "Elle garde sa propre quantité et son propre prix."],
  CREATE_PLUS_VALUE: ["Plus-value", "Elle s’ajoute au prix de l’ouvrage principal."],
  CREATE_ACCESSORY_LINE: ["Prestation complémentaire", "Ligne à part, rattachée à l’ouvrage principal."],
  CREATE_OPTION_LINE: ["Option", "Proposée en option au maître d’ouvrage."],
  DISABLE_LINE: ["Ne pas créer de ligne", "Elle n’apparaît pas dans la DPGF."],
};
const MAIN = ["INCLUDE_IN_MAIN", "CREATE_MAIN_LINE", "CREATE_PLUS_VALUE"], NO_LINE = ["INCLUDE_IN_MAIN", "DISABLE_LINE"], HOSTED = ["INCLUDE_IN_MAIN", "CREATE_PLUS_VALUE", "CREATE_ACCESSORY_LINE", "CREATE_OPTION_LINE"];
const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
const value = (info, label) => info.current.find((row) => row.label === label)?.value || "—";
const post = (path, body) => apiFetch(path, { method: "POST", body: JSON.stringify(body) });

// Choix en cours quand on part lire la question ou le CCTP : la fenêtre le retrouve au retour sur la DPGF.
let left = null;
export const pendingRule = (projectId) => (left?.projectId === projectId ? left : null);

/** DPGF-UX-10 : la chaîne complète qui a produit la ligne, avec les données du moteur. */
function Why({ origin, open, onToggle, onQuestion, onCctp, onSource, onRule }) {
  return <details className="lib-fold" data-inline-why open={open} onToggle={(event) => onToggle(event.currentTarget.open)}><summary>Pourquoi cette ligne existe ?</summary>
    <div className="dr-why">{!origin.known ? <p data-why-unknown>L’origine de cette ligne n’est pas connue : Calepin n’a gardé ni question, ni règle qui l’explique.</p> : <>
      <p className="lib-hint">Ligne automatique : elle suit vos réponses et vos règles.</p>
      <dl className="lib-table">
        <div><dt>Ouvrage concerné</dt><dd>{origin.work || "Projet"}{origin.location && <small>{origin.location}</small>}</dd></div>
        <div><dt>Déclencheur</dt><dd data-why-trigger>{origin.triggers.length ? origin.triggers.map((row) => <span key={row.id}>{row.label} <b>{row.answer}</b></span>) : "Aucune réponse enregistrée"}</dd></div>
        <div><dt>Condition</dt><dd>{origin.condition || "Non précisée"}</dd></div>
        <div><dt>Origine</dt><dd data-why-rules>{origin.rules.map((rule, index) => <span key={index}><b>{rule.origin}</b> {rule.text}</span>)}</dd></div>
        <div><dt>Prescription CCTP</dt><dd>{origin.passage.length ? <details data-why-passage><summary>Lire le passage du CCTP</summary>{origin.passage.map((line, index) => <p key={index}>{line}</p>)}</details> : origin.description || "Le CCTP de ce lot n’est pas encore rédigé."}</dd></div>
        <div><dt>Règle DPGF</dt><dd>{origin.treatment}{origin.code && <small>Poste {origin.code}</small>}</dd></div>
        <div><dt>Conséquence</dt><dd>{origin.outcome}</dd></div>
      </dl></>}
      <p className="dr-links">{onQuestion && origin.triggers.length > 0 && <button type="button" data-line-link-question onClick={onQuestion}>Voir la question d’origine</button>}
        {onCctp && origin.workId && <button type="button" data-line-link-work onClick={onCctp}>Voir le passage du CCTP</button>}
        {onSource && <button type="button" data-line-link-source onClick={onSource}>Consulter la source documentaire</button>}
        {onRule && <button type="button" data-line-link-rule onClick={onRule}>Modifier la règle</button>}</p></div></details>;
}

/** DPGF-UX-09 : choisir comment chiffrer une prestation, pour ce projet d'abord, et pour l'agence si on le demande.
 *  `onApplied` recharge la DPGF ; `onOpen({ workId, questionId, sheet })` quitte la page ; le choix en cours est retrouvé au retour. */
/** `dock` : le panneau est une rubrique de la fiche du poste, à droite du tableur. { view: "rule" | "price" | "origin" | "cctp", wanted, head, price, cctp, onLeave, onStay }.
 *  Sans `dock`, c'est la fenêtre seule, inchangée. */
export function DpgfRulePanel({ target, onClose, onApplied, beforeApply, onOpen, startWhy = false, dock = null }) {
  const [info, setInfo] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(""), [done, setDone] = useState(null);
  const [choice, setChoice] = useState(""), [host, setHost] = useState(""), [reason, setReason] = useState(""), [agency, setAgency] = useState(false);
  const [test, setTest] = useState(null), [why, setWhy] = useState(startWhy), panel = useRef(null), choices = useRef(null), turn = useRef(0);
  const load = () => post("/personalization/resolve", target).then((next) => { setInfo(next); setChoice(""); setReason(""); setTest(null); setHost(next.project.defaultHost || ""); return next; });
  const resume = (next) => { const saved = pendingRule(target.projectId); left = null; if (saved?.lineKey === target.entityId && next) { setChoice(saved.choice); setHost(saved.host); setReason(saved.reason); setAgency(saved.agency); } };
  useEffect(() => { load().then(resume).catch((why_) => setError(why_.message || "Cette ligne est introuvable.")); }, [target.entityId, target.projectId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (dock) return undefined; document.body.classList.add("inline-drawer-open"); return () => document.body.classList.remove("inline-drawer-open"); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [gone, setGone] = useState(false);
  const own = info?.project.own, now = own && !own.suspended ? own.treatment : info?.options.find((one) => one.current)?.value, picked = choice || now;
  const wantsHost = HOSTED.includes(picked) && (info?.project.hosts.length || 0) > 0, moved = Boolean(info) && wantsHost && host !== (info.project.defaultHost || "");
  const dirty = Boolean(info) && !done && ((choice && choice !== now) || moved), needsReason = info?.project.isMain && NO_LINE.includes(picked) && dirty;
  const impossible = picked === "INCLUDE_IN_MAIN" && info && !info.project.hosts.length;
  const ready = dirty && !impossible && !busy && !(needsReason && !reason.trim()) && !(picked === "INCLUDE_IN_MAIN" && !host);
  const body = useMemo(() => ({ projectId: target.projectId, lineKey: target.entityId, treatment: picked, parentKey: wantsHost && host ? host : null, reason }), [target.projectId, target.entityId, picked, wantsHost, host, reason]);
  const canProject = info?.project.canApply && !info.project.frozen, canAgency = info?.permissions.canEdit;

  // la simulation suit le choix ; une réponse en retard ne remplace jamais la dernière
  const simulate = () => { const mine = ++turn.current; return post("/personalization/dpgf-line/preview", body).then((next) => mine === turn.current && setTest(next)); };
  useEffect(() => {
    if (!dirty || impossible || (picked === "INCLUDE_IN_MAIN" && !host)) { turn.current += 1; setTest(null); return undefined; }
    const timer = setTimeout(() => simulate().catch(() => setTest(null)), 250); return () => clearTimeout(timer);
  }, [dirty, impossible, picked, host]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (name, work) => { setBusy(name); setError(""); try { await work(); return true; } catch (reason_) { setError(reason_.message || "Action impossible."); return false; } finally { setBusy(""); } };
  const saveDraft = () => post("/personalization/dpgf-line/draft", body);
  const apply = () => run("apply", async () => {
    await beforeApply?.();
    await post("/personalization/dpgf-line/apply", body);
    let draft = null, failed = "";
    if (agency) { try { draft = await saveDraft(); } catch (reason_) { failed = reason_.message || "erreur"; } }   // le projet est déjà à jour : l'échec de l'agence est dit à part
    await onApplied?.(); await load();
    setDone({ text: draft ? "Appliqué à ce projet et enregistré en brouillon pour votre agence." : "Appliqué à ce projet.", draft });
    if (failed) setError(`Le projet est à jour, mais la règle de l’agence n’a pas été enregistrée : ${failed}`);
  });
  const draftOnly = () => run("draft", async () => { const draft = await saveDraft(); await load(); setDone({ text: "Brouillon enregistré pour votre agence. Ce projet ne change pas.", draft }); });
  const undo = () => run("undo", async () => { await beforeApply?.(); await post("/personalization/dpgf-line/undo", { projectId: target.projectId, lineKey: target.entityId }); await onApplied?.();
    // la règle de l'agence peut retirer la ligne de la DPGF : il n'y a alors plus rien à régler ici
    try { await load(); setDone({ text: "La règle habituelle s’applique de nouveau à cette ligne." }); } catch { setGone(true); } });
  const publish = () => run("publish", async () => { await apiFetch(`/dpgf-rules/${encodeURIComponent(done.draft.rule.rule_key)}/publish`, { method: "POST", body: JSON.stringify({}) }); setDone({ text: "Règle publiée : vos prochains projets l’utiliseront. Les projets gelés ne changent pas." }); await load(); });
  const { requestClose, dialog } = usePanelGuard({ node: panel, dirty: () => dirty, onClose: dock ? dock.onLeave : onClose, onSave: canProject ? () => (ready ? apply() : false) : null, onStay: dock?.onStay, outside: !dock, ignoreKey: dock?.ignoreKey });
  useEffect(() => { if (dock?.wanted && dock.wanted !== target.entityId) requestClose(); }, [dock?.wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  const view = dock?.view || "all", on = (name) => view === "all" || view === name;
  const away = (go) => { left = { projectId: target.projectId, lineKey: target.entityId, choice, host, reason, agency }; go(); };

  const pick = (next) => { setChoice(next); setDone(null); setError(""); };
  const radio = (option) => <label key={option.value} className="dr-choice"><input type="radio" name="dpgf-treatment" data-inline-option={option.value} checked={picked === option.value} onChange={() => pick(option.value)} /><span><b>{CHOICES[option.value]?.[0] || option.label}</b>{option.value === now && <em>Actuel</em>}<small>{CHOICES[option.value]?.[1]}</small></span></label>;
  const others = info?.options.filter((one) => !MAIN.includes(one.value)) || [], hostName = info?.project.hosts.find((one) => one.key === host), label = CHOICES[now]?.[0] || value(info || { current: [] }, "Traitement économique");
  const badges = info && <p className="dr-badges"><span className="lib-status" data-rule-level>{own ? "Règle de ce projet" : info.agency?.status === "PUBLISHED" ? "Règle de mon agence" : "Standard Calepin"}</span>{info.origin.code && <span className="lib-status">{info.origin.code}</span>}</p>;
  return <aside ref={panel} className={`inline-drawer lib dr${dock ? " is-docked" : ""}`} role="dialog" aria-modal="false" aria-label={dock ? "Fiche du poste" : "Modifier la règle de chiffrage"} data-inline-drawer data-dpgf-rule-panel data-panel-view={dock ? view : undefined}>
    {dock ? dock.head(requestClose) : <header><div><h2>Modifier la règle de chiffrage</h2><h3 data-inline-title>{info?.title || "Chargement…"}</h3>
      {badges}</div>
      <button type="button" className="lib-icon" aria-label="Fermer" data-inline-close onClick={requestClose}><X size={18} /></button></header>}{dialog}
    {view === "price" && <div className="dr-body">{dock.price}</div>}
    {view === "cctp" && <div className="dr-body">{dock.cctp(info, away)}</div>}
    {["price", "cctp"].includes(view) ? null : gone ? <div className="dr-body"><p data-rule-gone>La règle de votre agence s’applique de nouveau : cette prestation n’est plus chiffrée à part dans ce projet. Vous pouvez changer cette règle dans la bibliothèque, rubrique DPGF.</p></div> : info && <div className="dr-body">
      {dock && view === "rule" && badges}
      {on("rule") && <><p data-inline-current data-dpgf-current>Chiffrage actuel : <b>{label}</b>{value(info, "Rattachée à") !== "—" && <>, rattachée à « {value(info, "Rattachée à")} »</>}</p>
      {own?.suspended && <p className="dr-warn" data-rule-suspended>L’ouvrage qui comprenait cette prestation n’existe plus dans le projet. Elle est de nouveau chiffrée à part : choisissez un autre rattachement ou rétablissez la règle habituelle.</p>}
      {info.project.frozen && <p className="dr-warn" data-rule-frozen>Cette DPGF est gelée : elle ne change plus. Dégelez-la pour appliquer un choix à ce projet.</p>}
      {(canProject || canAgency) && <section ref={choices} data-inline-options><h4>Comment chiffrer cette prestation ?</h4>{info.options.filter((one) => MAIN.includes(one.value)).map(radio)}
        <details open={others.some((one) => one.value === picked) || undefined} data-dpgf-other-choices><summary>Autres possibilités</summary>{others.map(radio)}</details></section>}
      {impossible && <p className="dr-warn" role="alert" data-rule-impossible>Aucun ouvrage principal de ce projet ne peut comprendre cette prestation. Gardez une ligne séparée.</p>}
      {wantsHost && (canProject || canAgency) && <label className="dr-field">Ouvrage principal de rattachement<select data-rule-host value={host} onChange={(event) => { setHost(event.target.value); setDone(null); }}><option value="">Choisir un ouvrage</option>{info.project.hosts.map((one) => <option key={one.key} value={one.key}>{one.label}{one.work && one.work !== one.label ? ` (${one.work})` : ""}</option>)}</select></label>}
      {needsReason && <label className="dr-field">Pourquoi cet ouvrage principal n’est-il plus chiffré à part ?<textarea rows={2} maxLength={300} data-rule-reason value={reason} onChange={(event) => setReason(event.target.value)} /></label>}
      {test && <section className="dr-impact" data-inline-impact aria-live="polite"><h4>Impact sur le projet</h4>{test.problem ? <p className="dr-warn">{test.problem}</p> : <>
        <div className="dr-sides"><div data-impact-before><h5>Avant</h5>{test.before.length ? <ul>{test.before.map((name, index) => <li key={index}>{name}</li>)}</ul> : <p>Aucune ligne</p>}</div><div data-impact-after><h5>Après</h5>{test.after.length ? <ul>{test.after.map((name, index) => <li key={index}>{name}</li>)}</ul> : <p>Aucune ligne</p>}</div></div>
        {NO_LINE.includes(picked) && <p>La ligne séparée disparaît{hostName ? ` : son prix est à compter dans « ${hostName.label} »` : ""}. La prescription technique reste dans le CCTP.</p>}
        {test.totalBefore !== test.totalAfter && <p data-impact-total>Total HT : {money.format(test.totalBefore)} avant, <b>{money.format(test.totalAfter)}</b> après.</p>}
        {test.savedEntries && <p className="dr-warn" data-impact-kept>La quantité et le prix déjà saisis ne sont pas ajoutés à l’ouvrage principal. Ils restent enregistrés et reviennent si vous rétablissez la ligne.</p>}
        {test.hostHasPrice && <p className="dr-warn" data-impact-price>L’ouvrage principal a déjà un prix : il sera marqué « à vérifier ».</p>}
        {!test.changed && !moved && <p>Rien ne change dans ce projet.</p>}</>}</section>}
      {canProject && canAgency && <label className="dr-check"><input type="checkbox" data-rule-agency checked={agency} onChange={(event) => setAgency(event.target.checked)} /> Enregistrer également cette règle pour mon agence</label>}
      {(canProject || canAgency) && <p className="lib-hint" data-dpgf-scope>{!canProject ? "Ce choix sera un brouillon pour votre agence. Ce projet ne change pas." : agency ? "Le projet actuel change tout de suite. Pour l’agence, c’est un brouillon jusqu’à sa publication." : "La modification concerne uniquement le projet actuel."}</p>}</>}
      {on("origin") && <Why origin={{ ...info.origin, outcome: now === "INCLUDE_IN_MAIN" ? `Aucune ligne : comprise dans « ${info.origin.parent || "l’ouvrage principal"} »` : now === "DISABLE_LINE" ? "Aucune ligne dans la DPGF" : `Une ligne, unité ${info.origin.unit || "non précisée"}${info.origin.parent ? `, rattachée à « ${info.origin.parent} »` : ""}` }} open={why || view === "origin"} onToggle={setWhy}
        onQuestion={onOpen && (() => away(() => onOpen({ workId: info.origin.workId, questionId: info.origin.triggers[0]?.id })))} onCctp={onOpen && (() => away(() => onOpen({ workId: info.origin.workId })))}
        onSource={onOpen && info.origin.hasSource ? () => away(() => onOpen({ workId: info.origin.workId, sheet: "source" })) : null} onRule={(canProject || canAgency) && (() => { if (dock) { dock.onView("rule"); return; } setWhy(false); choices.current?.scrollIntoView({ block: "center" }); choices.current?.querySelector("input:checked")?.focus(); })} />}
      {on("rule") && <details className="lib-fold" data-dpgf-technical><summary>Paramètres avancés</summary><dl className="lib-table">{["Unité", "Quantité", "Localisation", "Rattachée à"].map((name) => <div key={name}><dt>{name}</dt><dd>{value(info, name)}</dd></div>)}
        <div data-inline-standard><dt>Standard Calepin</dt><dd>{info.standard.text}</dd></div><div data-inline-agency><dt>Mon agence</dt><dd>{info.agency ? `${info.agency.name}, ${info.agency.effectLabel}, ${info.agency.status === "PUBLISHED" ? "publiée" : "brouillon"} (version ${info.agency.version})` : "Aucune règle : le Standard s’applique."}</dd></div></dl>
        <button type="button" data-inline-library onClick={() => away(() => openLibraryAt(target.projectId, info.libraryTarget))}>Voir dans la Bibliothèque</button></details>}
    </div>}
    {(on("rule") || dirty || error || done) && <footer>{error && <p className="lib-error" role="alert" data-inline-error>{error}</p>}
      {done && <div className="lib-done" role="status" data-inline-saved>{done.text}{done.draft && (info?.permissions.canPublish ? <button type="button" data-rule-publish disabled={Boolean(busy)} onClick={publish}>{busy === "publish" ? "Publication…" : "Publier pour l’agence"}</button> : <span>Un administrateur de l’agence doit la publier.</span>)}</div>}
      {info && !gone && (canProject || canAgency) && <div className="dr-actions">
        <button type="button" data-inline-cancel onClick={requestClose}>{done ? "Fermer" : "Annuler"}</button>
        {own && !dirty && canProject && <button type="button" data-rule-undo disabled={Boolean(busy)} onClick={undo}>Rétablir la règle habituelle</button>}
        {!done && <button type="button" data-inline-preview disabled={!ready} onClick={() => run("test", async () => { await simulate(); panel.current?.querySelector("[data-inline-impact]")?.scrollIntoView({ block: "nearest" }); })}>Tester sur ce projet</button>}
        {!done && canAgency && <button type="button" data-inline-draft disabled={!ready} onClick={draftOnly}>Enregistrer uniquement pour l’agence</button>}
        {!done && canProject && <button type="button" className="lib-main" data-rule-apply disabled={!ready} onClick={apply}>{busy === "apply" ? "Application…" : agency ? "Appliquer et enregistrer pour l’agence" : "Appliquer au projet"}</button>}</div>}</footer>}
  </aside>;
}
