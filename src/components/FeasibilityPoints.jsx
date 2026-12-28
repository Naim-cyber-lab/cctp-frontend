import { useEffect, useRef, useState } from "react";
import { FeasibilityRulesBanner, WhyPoint } from "./FeasibilityRulesLibrary";
import { InlinePersonalizationTrigger } from "./InlinePersonalization";
import { PointAnswer } from "./PointAnswer";
import { PointPicker } from "./FeasibilityLibrary";
import { PointRuleDrawer, setAt } from "./PointRuleDrawer";
import { ThreadView, useThreadSummary } from "./ProjectThreads";
import { MessageCircle } from "lucide-react";
import { actOnFeasibilityConsistency, apiFetch, actOnFeasibilityIssue, getFeasibilityChecklist, patchFeasibilityChecklist, refreshFeasibilityChecklist, uploadAttachment } from "../api/client";

// Points à traiter (FEAS V2.4) : UNE liste pour ce qui s'appelait « Analyse » et « Études & actions ». Un point = une carte (raison, impact, état, responsable, actions) ; jamais deux lignes pour le même sujet.
const CATEGORIES = [["PROGRAM", "Programme"], ["TECHNICAL", "Technique"], ["REGULATORY", "Réglementaire"], ["SITE", "Site"], ["ECONOMIC", "Économie"], ["SCHEDULE", "Planning"]];
const AXIS_CATEGORY = { PROGRAM: "PROGRAM", TECHNICAL: "TECHNICAL", REGULATORY: "REGULATORY", ECONOMIC: "ECONOMIC", SCHEDULE_OPERATION: "SCHEDULE" };
const TAG_CATEGORY = { FOUNDATIONS: "SITE", STRUCTURE: "TECHNICAL", DECONSTRUCTION: "TECHNICAL", ENERGY: "TECHNICAL", REGULATORY: "REGULATORY", CALENDAR: "SCHEDULE", OPERATIONS: "SCHEDULE", ACCESSIBILITY: "ECONOMIC", ECONOMIC: "ECONOMIC" };
const DOC_CATEGORY_OF = { "new-geotechnical": "geotechnique", "renovation-asbestos": "diagnostics", "old-building-structure": "diagnostics", "lead-known": "diagnostics", "reg-plu": "urbanisme", "new-topography": "topographie", "renovation-survey": "plans", "tech-plans-unreliable": "plans" };
const CANON_STATE = { TO_ORDER: ["À faire", "todo"], TO_DO: ["À faire", "todo"], ORDERED: ["Prévu", "planned"], IN_PROGRESS: ["Prévu", "planned"], AVAILABLE: ["Traité", "done"], NOT_REQUIRED: ["Non applicable", "na"], CANCELLED: ["Annulé", "na"] };
const RESPONSIBLES = ["MOE", "MOA", "BET", "ARCHITECTE", "CLIENT"];
const SUBJECTS = [["amiante", /amiante/], ["structure", /structur/], ["sol", /geotech|\bsol\b|donnees de sol/], ["energie", /energ/], ["phasage", /phasage|site occupe/], ["patrimoine", /patrimon|abf/], ["accessibilite", /accessib|ascenseur/]];
const fold = (text) => String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
const subjectsOf = (text) => SUBJECTS.filter(([, re]) => re.test(fold(text))).map(([key]) => key);
const errorText = (reason) => reason?.detail?.message || reason?.message || "Une erreur est survenue";

/** 1073 : commentaires d'un point à traiter, dans le fil de discussion du projet (système collaboratif existant, droits du projet).
 *  Un commentaire ne change ni le statut du point ni les réponses, et n'apparaît dans aucun livrable ; la conclusion technique passe par « Renseigner la conclusion ». */
function PointComments({ projectId, summary, entityId, label }) {
  const [open, setOpen] = useState(false);
  const entry = summary?.byEntity?.[`FEASIBILITY:FEAS_POINT:${entityId}`];
  const count = entry?.messages || 0;
  return <details className="feas-comments" data-point-comments open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary data-thread-btn={`FEASIBILITY:FEAS_POINT:${entityId}`} aria-label={count ? `${count} commentaire${count > 1 ? "s" : ""}` : "Commenter"}><MessageCircle size={14} />{count > 0 ? <em data-point-comments-count>{count}</em> : <span>Commenter</span>}</summary>
    {open && <>
      <small className="muted" data-point-comments-scope>Visible par les personnes ayant accès au projet, et retrouvable dans les discussions du projet. Un commentaire ne modifie ni le statut du point, ni les réponses, et n’apparaît dans aucun livrable.</small>
      <ThreadView inline target={{ projectId, module: "FEASIBILITY", entityType: "FEAS_POINT", entityId, label, fromProject: true }} onBack={() => setOpen(false)} />
    </>}
  </details>;
}

/** 1083 : la règle qui a créé le point (moteur du cadrage ou analyse) ; null pour un point saisi à la main. */
const ruleOf = (inv) => inv.rule_id || (inv.legacy_key && inv.rule_key ? `ANA-${inv.rule_key}` : null);
const scopeOf = (inv) => (/^FIC-SCOPE-(.+)$/.exec(inv.rule_id || "") || [])[1] || null;

export function PointsToTreat({ legacy, questions = {}, state, update, settle, refresh }) {
  const { data, id, editable, run, goTab } = legacy;
  const [answered, setAnswered] = useState("");   // 1103 : dernière question à laquelle on vient de répondre ici
  const [checklist, setChecklist] = useState(null), [showClosed, setShowClosed] = useState(false), [note, setNote] = useState({}), [fail, setFail] = useState(""), [concl, setConcl] = useState({});   // 1072 : conclusion obligatoire pour résoudre une investigation
  const threadSummaryData = useThreadSummary(id);   // pastilles 💬 des points (COLLAB)
  const [ruleFor, setRuleFor] = useState(null);   // 1085 : la modale vit dans cet écran ; en sortir la ferme et rien ne reste sélectionné
  useEffect(() => setRuleFor(null), [id]);
  const rulePoint = ruleFor ? (state.investigations || []).find((inv) => inv.id === ruleFor) : null;
  const openRule = (inv) => { setRuleFor(inv.id); window.dispatchEvent(new CustomEvent("calepin:inline-personalize", { detail: { entityType: "feas_issue", entityId: ruleOf(inv), projectId: id, noHost: true } })); };
  const fileInput = useRef(null), uploadFor = useRef(null);
  useEffect(() => { getFeasibilityChecklist(id).then(setChecklist).catch(() => setChecklist({ items: [], canEdit: false })); }, [id, data.updatedAt]);

  // --- UNE liste persistée (state.investigations) : points de l'analyse, du cadrage détaillé et saisis à la main ; le serveur les fusionne sans doublon ---
  const cards = (state.investigations || []).map((inv, index) => ({ inv, index })).map(({ inv, index }) => {
    const [stateLabel, stateKey] = CANON_STATE[inv.status] || [inv.status, "todo"];
    const legacy = Boolean(inv.legacy_key);
    const settled = inv.status === "NOT_REQUIRED" && !inv.user_confirmed && Boolean(inv.result_summary) && !inv.closed_by_rule;   // fermé par une réponse, pas écarté
    return { key: `C-${inv.id}`, origin: legacy ? "ANALYSIS" : "CANON", category: inv.category || TAG_CATEGORY[(inv.blocking_for || [])[0]] || "PROGRAM", title: inv.label, reason: inv.purpose || inv.result_summary, impact: inv.impact || ((inv.blocking_for || []).length ? "Conditionne le chiffrage et la décision." : null),
      stateKey: inv.reserve_retained && stateKey === "todo" ? "todo" : stateKey, stateLabel: inv.reserve_retained && stateKey === "todo" ? "Retenu comme réserve" : settled ? "Traité" : stateLabel, question: questions[inv.id] || null, closed: ["AVAILABLE", "NOT_REQUIRED", "CANCELLED"].includes(inv.status), inv, index,
      kind: inv.item_type === "DOCUMENT" ? "DOCUMENT" : ["VALIDATION", "ACTION"].includes(inv.item_type) ? "CONFIRM" : "STUDY" };
  });
  const open = cards.filter((card) => !card.closed);
  const count = (kind) => open.filter((card) => card.kind === kind).length;

  const actLegacy = (issue, action, extra = {}) => run(() => actOnFeasibilityIssue(id, issue.id, { action, ...extra }));
  const issueOf = (card) => ({ id: card.inv.legacy_issue_id, ruleKey: card.inv.rule_key });
  const handleLegacy = async (issue, action) => {
    if (["fill", "fix_framing", "choose_value", "add_hypothesis"].includes(action)) return goTab("cadrage");
    if (action === "review_estimate") return goTab("estimation");
    if (action === "comment") { setNote({ ...note, [issue.id]: note[issue.id] ?? "" }); return null; }
    if (action === "add_document") { uploadFor.current = { legacy: issue }; fileInput.current?.click(); return null; }
    return actLegacy(issue, action);
  };
  const setCanon = (index, change) => update((s) => { Object.assign(s.investigations[index], change, { user_confirmed: true }); });
  const upload = async (files) => {
    const target = uploadFor.current;
    if (!target || !files.length) return;
    setFail("");
    try {
      for (const file of files) await uploadAttachment(id, "", file, target.legacy ? (DOC_CATEGORY_OF[target.legacy.ruleKey] || "etudes") : "etudes", "FEASIBILITY");
      if (target.legacy) await run(() => refreshFeasibilityChecklist(id)); // le document reçu clôt le point (réévaluation automatique)
      setCanon(target.index, { status: "AVAILABLE", result_summary: `Document reçu : ${files.map((f) => f.name).join(", ")}` });
    } catch (reason) { setFail(errorText(reason)); }
  };
  const addPoint = () => update((s) => { s.investigations.push({ id: `INV-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, label: "Nouveau point à traiter", status: "TO_DO", item_type: "OTHER", origin: "USER", result_summary: null, source_refs: [], blocking_for: [], trigger_refs: [], auto_generated: false, user_confirmed: true }); });

  // LIB-UX-06 : points gardés par l'agence, copiés dans ce projet ; ils restent « à faire » et aucune conclusion d'un ancien projet ne suit
  const [picking, setPicking] = useState(false), [kept, setKept] = useState({});
  const addFromLibrary = (points) => { setPicking(false); update((s) => { points.forEach((point) => s.investigations.push({ id: `INV-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, label: point.title, status: "TO_DO", item_type: point.itemType, origin: "USER", category: point.category, purpose: point.description || null, impact: point.impact || null, user_note: point.action || null, result_summary: null, source_refs: [], blocking_for: [], trigger_refs: [], auto_generated: false, user_confirmed: true })); }); };
  const keep = (card) => apiFetch("/feasibility-points", { method: "POST", body: JSON.stringify({ title: card.title, description: card.inv.purpose || "", impact: card.inv.impact || "", category: card.category, itemType: ["STUDY", "DOCUMENT", "VALIDATION", "ACTION"].includes(card.inv.item_type) ? card.inv.item_type : "STUDY", cctpId: id }) })
    .then(() => setKept((now) => ({ ...now, [card.key]: "Gardé dans votre bibliothèque." })), (reason) => setKept((now) => ({ ...now, [card.key]: errorText(reason) })));

  return <section className="feas-panel feas-points" data-feasibility-panel="points" data-overall-status={data.analysis?.overall?.status}>
    <input ref={fileInput} type="file" hidden multiple data-issue-file onChange={(event) => { upload([...event.target.files]); event.target.value = ""; }} />
    <h2>Ce qu’il reste à sécuriser</h2>
    <p className="feas-intro">Les éléments qui doivent encore être vérifiés, obtenus ou décidés.</p>
    <p className="feas-note" data-points-summary>{open.length} point{open.length > 1 ? "s" : ""} identifié{open.length > 1 ? "s" : ""} · {count("DOCUMENT")} document{count("DOCUMENT") > 1 ? "s" : ""} à obtenir · {count("CONFIRM")} décision{count("CONFIRM") > 1 ? "s" : ""} ou confirmation{count("CONFIRM") > 1 ? "s" : ""} · {count("STUDY")} vérification{count("STUDY") > 1 ? "s" : ""}</p>
    {fail && <div className="err" role="alert" data-points-error>{fail}</div>}
    {answered && <p className="points-answered" role="status" data-points-answered>Réponse enregistrée dans le cadrage : {answered}. Les points, l’estimation et la notice sont à jour.</p>}
    {(data.consistency || []).length > 0 && <section className="feas-consistency" data-consistency-section><h3>Incohérences à lever</h3>
      <ul>{data.consistency.map((item) => <li key={item.id} className={`feas-consistency-item st-${item.status}`} data-consistency={item.ruleKey} data-consistency-status={item.status}><b>{item.typeLabel}</b><p>{item.message}</p>
        {editable && <span className="feas-issue-actions">{item.actions.map((action) => <button key={action.id} type="button" data-consistency-action={action.id} onClick={() => (action.id === "fix_framing" ? goTab("cadrage") : run(() => actOnFeasibilityConsistency(id, item.id, { action: action.id })))}>{action.label}</button>)}</span>}</li>)}</ul></section>}
    <label className="inline-check"><input type="checkbox" data-points-show-closed checked={showClosed} onChange={(event) => setShowClosed(event.target.checked)} /> Afficher les points traités</label>
    {editable && <p style={{ display: "flex", flexWrap: "wrap", gap: 8 }}><button type="button" className="secondary" data-points-add onClick={addPoint}>+ Ajouter un point</button> <button type="button" className="secondary" data-points-library-open onClick={() => setPicking(true)}>Reprendre un point de mon agence</button></p>}
    {picking && <PointPicker existing={cards.map((card) => card.title)} onAdd={addFromLibrary} onClose={() => setPicking(false)} />}
    {CATEGORIES.map(([key, label]) => {
      const shown = cards.filter((card) => card.category === key && (showClosed || !card.closed));
      return <details key={key} className="feas-axis" data-points-category={key} open={shown.length > 0}><summary><b>{label}</b><span className="feas-badge" data-points-count>{shown.length ? `${shown.length} point${shown.length > 1 ? "s" : ""}` : "Rien à signaler"}</span></summary>
        <FeasibilityRulesBanner id={id} editable={editable} onChanged={() => window.location.reload()} />
        <ul className="feas-issues">{shown.map((card) => <li key={card.key} className={`feas-issue state-${card.stateKey}`} data-point={card.key} data-point-id={card.inv.id ?? undefined} data-point-rule={card.inv.rule_id ?? undefined} data-point-origin={card.origin} data-point-state={card.stateKey}
          {...(card.origin === "ANALYSIS" ? { "data-issue": card.inv.rule_key, "data-issue-state": card.stateKey } : {})}>
          <div className="feas-issue-main">
            <div className="feas-issue-head"><b data-point-title>{card.title}</b>{ruleOf(card.inv) && <InlinePersonalizationTrigger onOpen={() => openRule(card.inv)} />}<span className={`feas-badge st-${card.stateKey}`} data-point-state-label>{card.stateLabel}</span></div>
            {card.reason && <p data-point-reason>{card.reason}</p>}
            {ruleOf(card.inv) ? <WhyPoint id={id} ruleId={ruleOf(card.inv)} /> : <small className="muted" data-point-by-hand>Point ajouté à la main sur ce projet.{editable && card.title !== "Nouveau point à traiter" && (kept[card.key] ? <> <span role="status" data-point-kept>{kept[card.key]}</span></> : <> <button type="button" className="link-button" data-point-keep onClick={() => keep(card)}>Garder pour mes prochaines études</button></>)}</small>}
            {card.impact && <p className="muted" data-point-impact><b>Impact :</b> {card.impact}</p>}
            {card.stateKey === "planned" && <small className="feas-planned" role="status" data-point-planned>Action prévue, conclusion en attente. Le point reste ouvert jusqu’à sa résolution.</small>}
            {card.inv.result_summary && card.inv.status === "AVAILABLE" && <small data-point-result>{card.inv.result_summary}</small>}
            {card.question && <PointAnswer key={`${card.inv.id}:${JSON.stringify(card.question.value ?? "")}`} projectId={id} question={card.question} editable={editable} update={update} settle={settle} refresh={refresh} onAnswered={setAnswered} />}
            {note[card.key] !== undefined && <div className="feas-edit"><textarea rows={2} value={note[card.key]} data-issue-note placeholder="Commentaire du MOE" onChange={(event) => setNote({ ...note, [card.key]: event.target.value })} />
              <button type="button" className="secondary" data-issue-note-save disabled={!note[card.key].trim()} onClick={() => { setCanon(card.index, { user_note: note[card.key].trim() }); const next = { ...note }; delete next[card.key]; setNote(next); }}>Enregistrer</button></div>}
            {card.inv.user_note && note[card.key] === undefined && <small className="muted" data-point-note>Note : {card.inv.user_note}</small>}
            <PointComments projectId={id} summary={threadSummaryData} entityId={String(card.inv.id ?? card.key)} label={card.title} />
            <label className="feas-responsible">Responsable <select data-point-responsible disabled={!editable} value={card.inv.owner || ""} onChange={(event) => setCanon(card.index, { owner: event.target.value || null })}>
              <option value="">—</option>{RESPONSIBLES.map((name) => <option key={name}>{name}</option>)}</select></label>
          </div>
          {editable && concl[card.key] !== undefined && <div className="feas-conclusion" data-point-conclusion={card.key}>
            <label>{card.kind === "DOCUMENT" ? "Ce que dit le document obtenu" : "Conclusion de l’investigation"}<textarea rows={3} data-point-conclusion-text value={concl[card.key]} placeholder="Ex. Diagnostic amiante reçu le 12/01 : absence d’amiante dans les cloisons à démolir." onChange={(event) => setConcl({ ...concl, [card.key]: event.target.value })} /></label>
            <small className="muted">Le point n’est marqué « Traité » qu’avec une conclusion : elle est conservée dans le projet et consultable ensuite.</small>
            <span className="feas-issue-actions"><button type="button" className="primary" data-point-conclusion-save disabled={concl[card.key].trim().length < 10} onClick={() => { setCanon(card.index, { status: "AVAILABLE", result_summary: concl[card.key].trim() }); const next = { ...concl }; delete next[card.key]; setConcl(next); }}>Enregistrer la conclusion</button><button type="button" onClick={() => { const next = { ...concl }; delete next[card.key]; setConcl(next); }}>Annuler</button></span></div>}
          {editable && <span className="feas-issue-actions">
            {(card.inv.legacy_actions || []).filter((action) => ["fill", "fix_framing", "choose_value", "add_hypothesis", "review_estimate"].includes(action.id) && !(card.question && ["fill", "fix_framing"].includes(action.id))).map((action) => <button key={action.id} type="button" data-issue-action={action.id} onClick={() => handleLegacy(issueOf(card), action.id)}>{action.label}</button>)}
            {!card.closed && card.stateKey !== "planned" && (!card.question || card.question.follow) && <button type="button" data-point-action="plan" title="Indique que cette action est prévue, mais qu’elle n’a pas encore été réalisée. Le point restera ouvert jusqu’à sa résolution." onClick={() => setCanon(card.index, { status: "ORDERED" })}>Marquer comme prévu</button>}
            {card.stateKey === "planned" && <button type="button" data-point-action="unplan" onClick={() => setCanon(card.index, { status: "TO_DO" })}>Remettre à faire</button>}
            {!card.closed && (!card.question || (card.question.follow && card.kind !== "CONFIRM")) && <button type="button" data-point-action="resolve" onClick={() => (scopeOf(card.inv) ? openRule(card.inv) : card.kind === "CONFIRM" ? setCanon(card.index, { status: "AVAILABLE" }) : setConcl({ ...concl, [card.key]: concl[card.key] ?? (card.inv.result_summary || "") }))}>{card.kind === "CONFIRM" ? "Confirmer" : "Renseigner la conclusion"}</button>}
            {!card.closed && <button type="button" data-point-action="na" onClick={() => (scopeOf(card.inv) ? openRule(card.inv) : setCanon(card.index, { status: "NOT_REQUIRED" }))}>Non applicable</button>}
            {card.closed && <button type="button" data-point-action="reopen" onClick={() => (scopeOf(card.inv) ? update((s) => setAt(s, `project.cadrage_drivers.interventions.${scopeOf(card.inv)}`, "UNKNOWN")) : setCanon(card.index, { status: "TO_DO" }))}>Rouvrir</button>}</span>}
        </li>)}</ul>
        {!shown.length && <p className="feas-note" data-points-clear>Pas de point à traiter dans cette catégorie à ce stade.</p>}
      </details>;
    })}
    {rulePoint && <PointRuleDrawer key={rulePoint.id} id={id} point={rulePoint} editable={editable} update={update} settle={settle} refresh={refresh} goTab={goTab} onClose={() => setRuleFor(null)} />}
  </section>;
}
