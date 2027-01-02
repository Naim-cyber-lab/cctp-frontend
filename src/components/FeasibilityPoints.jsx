import { useEffect, useMemo, useRef, useState } from "react";
import { FeasibilityRulesBanner, WhyPoint } from "./FeasibilityRulesLibrary";
import { InlinePersonalizationTrigger } from "./InlinePersonalization";
import { PointAnswer } from "./PointAnswer";
import { PointPicker } from "./FeasibilityLibrary";
import { PointRuleDrawer, setAt } from "./PointRuleDrawer";
import { ThreadView, useThreadSummary } from "./ProjectThreads";
import { CategorySection, CategoryTools } from "./CategorySection";
import { LibDrawer } from "./LibDrawer";
import { SourceViewer } from "./SourceViewer";
import { Building2, CalendarDays, ChevronDown, ClipboardList, MapPin, MessageCircle, Search, ShieldAlert, Wallet } from "lucide-react";
import "../feasibility-points.css";
import { actOnFeasibilityConsistency, apiFetch, actOnFeasibilityIssue, getFeasibilityChecklist, patchFeasibilityChecklist, refreshFeasibilityChecklist, uploadAttachment } from "../api/client";

// Points à traiter (FEAS V2.4) : UNE liste pour ce qui s'appelait « Analyse » et « Études & actions ». Un point = une carte (raison, impact, état, responsable, actions) ; jamais deux lignes pour le même sujet.
const CATEGORIES = [["PROGRAM", "Programme", ClipboardList], ["TECHNICAL", "Existant et technique", Building2], ["SITE", "Site", MapPin], ["REGULATORY", "Réglementaire", ShieldAlert], ["ECONOMIC", "Budget et estimation", Wallet], ["SCHEDULE", "Calendrier", CalendarDays]];
const CATEGORY_NAME = Object.fromEntries(CATEGORIES);
const AXIS_CATEGORY = { PROGRAM: "PROGRAM", TECHNICAL: "TECHNICAL", REGULATORY: "REGULATORY", ECONOMIC: "ECONOMIC", SCHEDULE_OPERATION: "SCHEDULE" };
export const TAG_CATEGORY = { FOUNDATIONS: "SITE", STRUCTURE: "TECHNICAL", DECONSTRUCTION: "TECHNICAL", ENERGY: "TECHNICAL", REGULATORY: "REGULATORY", CALENDAR: "SCHEDULE", OPERATIONS: "SCHEDULE", ACCESSIBILITY: "ECONOMIC", ECONOMIC: "ECONOMIC" };
const DOC_CATEGORY_OF = { "new-geotechnical": "geotechnique", "renovation-asbestos": "diagnostics", "old-building-structure": "diagnostics", "lead-known": "diagnostics", "reg-plu": "urbanisme", "new-topography": "topographie", "renovation-survey": "plans", "tech-plans-unreliable": "plans" };
const CANON_STATE = { TO_ORDER: ["À faire", "todo"], TO_DO: ["À faire", "todo"], ORDERED: ["Prévu", "planned"], IN_PROGRESS: ["Prévu", "planned"], AVAILABLE: ["Traité", "done"], NOT_REQUIRED: ["Non applicable", "na"], CANCELLED: ["Annulé", "na"] };
const RESPONSIBLES = ["MOE", "MOA", "BET", "ARCHITECTE", "CLIENT"];
const fold = (text) => String(text || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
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

const PRIORITY = { CRITICAL: ["Critique", "Peut remettre en cause la faisabilité"], IMPORTANT: ["Important", "Joue sur le coût, le programme ou le délai"], TO_CONFIRM: ["À confirmer", "Fiabilise l’étude"], COMPLEMENTARY: ["Complémentaire", "Utile, mais non déterminant"] };
const RANK = Object.keys(PRIORITY);
const KIND = { CONFIRM: ["décision ou confirmation", "décisions ou confirmations"], STUDY: ["vérification", "vérifications"], DOCUMENT: ["document à obtenir", "documents à obtenir"] };
const STATES = [["todo", "À faire"], ["planned", "Prévu"], ["postponed", "Reporté"], ["done", "Traité"]];
const FACT_OF = { project_nature: "nature", building_type: "destination", area_affected_floor_area_m2: "area_m2", area_existing_floor_area_m2: "existing_area", levels: "levels", asbestos_status: "asbestos_status", budget_ceiling_eur: "budget_amount", target_date: "delivery", site_address: "address", programme_summary: "need" };
const DOC_LABEL = /\.(pdf|docx?|xlsx?|png|jpe?g)$/i;
const today = () => new Date().toISOString().slice(0, 10);
const frDate = (iso) => iso.split("-").reverse().join("/");
const plain = (text) => fold(text).replace(/[^a-z0-9]+/g, " ").trim();
/** Une description qui ne fait que répéter l'intitulé n'apprend rien : on ne l'affiche pas. */
const adds = (text, title) => Boolean(text) && !plain(title).includes(plain(text));
const openAt = {};   // sections ouvertes, gardées quand on passe d'un onglet à l'autre

function Badge({ code }) { return code ? <span className={`pt-prio is-${code}`} data-point-priority={code} title={PRIORITY[code][1]}>{PRIORITY[code][0]}</span> : null; }

export function PointsToTreat({ legacy, questions = {}, meta, state, update, settle, refresh }) {
  const { data, id, editable, run, goTab } = legacy;
  const [answered, setAnswered] = useState("");   // 1103 : dernière question à laquelle on vient de répondre ici
  const [showClosed, setShowClosed] = useState(false), [note, setNote] = useState({}), [fail, setFail] = useState(""), [concl, setConcl] = useState({});   // 1072 : conclusion obligatoire pour résoudre une investigation
  const threadSummaryData = useThreadSummary(id);   // pastilles 💬 des points (COLLAB)
  const [ruleFor, setRuleFor] = useState(null);   // 1085 : la modale vit dans cet écran ; en sortir la ferme et rien ne reste sélectionné
  const [current, setCurrent] = useState(null), [draft, setDraft] = useState(false), [edit, setEdit] = useState(null), [later, setLater] = useState(null), [source, setSource] = useState(null);
  const [filter, setFilter] = useState({ q: "", priority: "", category: "", kind: "", state: "" });
  const [openIds, setOpenIds] = useState(() => openAt[id] || []);
  const setOpened = (next) => setOpenIds((now) => (openAt[id] = typeof next === "function" ? next(now) : next));
  const toggle = (key) => setOpened((now) => (now.includes(key) ? now.filter((one) => one !== key) : [...now, key]));
  useEffect(() => { setRuleFor(null); setCurrent(null); }, [id]);
  const rulePoint = ruleFor ? (state.investigations || []).find((inv) => inv.id === ruleFor) : null;
  const openRule = (inv) => { setRuleFor(inv.id); window.dispatchEvent(new CustomEvent("calepin:inline-personalize", { detail: { entityType: "feas_issue", entityId: ruleOf(inv), projectId: id, noHost: true } })); };
  const fileInput = useRef(null), uploadFor = useRef(null);
  useEffect(() => { getFeasibilityChecklist(id).catch(() => null); }, [id, data.updatedAt]);

  // --- UNE liste persistée (state.investigations) : points de l'analyse, du cadrage détaillé et saisis à la main ; le serveur les fusionne sans doublon ---
  const cards = useMemo(() => (state.investigations || []).map((inv, index) => {
    const [stateLabel, stateKey] = CANON_STATE[inv.status] || [inv.status, "todo"], about = meta?.points?.[inv.id] || {};
    const settled = inv.status === "NOT_REQUIRED" && !inv.user_confirmed && Boolean(inv.result_summary) && !inv.closed_by_rule;   // fermé par une réponse, pas écarté
    const postponed = stateKey === "todo" && inv.postponed_until > today();
    const priority = RANK.includes(inv.user_priority) ? inv.user_priority : about.priority || null, blocking = (inv.blocking_for || []).length > 0;
    return { key: `C-${inv.id}`, id: inv.id, origin: inv.legacy_key ? "ANALYSIS" : "CANON", category: inv.category || TAG_CATEGORY[(inv.blocking_for || [])[0]] || "PROGRAM", title: inv.label, reason: inv.user_description || inv.purpose || inv.result_summary, impact: inv.impact || (blocking ? "Conditionne le chiffrage et la décision." : null), effect: about.effect || inv.impact || null,
      priority, group: about.group || null, stateKey, view: postponed ? "postponed" : stateKey === "na" ? "done" : stateKey, stateLabel: inv.reserve_retained && stateKey === "todo" ? "Retenu comme réserve" : postponed ? `Reporté au ${frDate(inv.postponed_until)}` : settled ? "Traité" : stateLabel, question: questions[inv.id] || null, closed: ["AVAILABLE", "NOT_REQUIRED", "CANCELLED"].includes(inv.status), inv, index,
      kind: inv.item_type === "DOCUMENT" ? "DOCUMENT" : ["VALIDATION", "ACTION"].includes(inv.item_type) ? "CONFIRM" : "STUDY" };
  }), [state.investigations, questions, meta]);
  const open = cards.filter((card) => !card.closed);
  const count = (kind) => open.filter((card) => card.kind === kind).length;
  const words = plain(filter.q), withClosed = showClosed || filter.state === "done";
  const matches = (card) => (withClosed || !card.closed) && (!filter.priority || card.priority === filter.priority) && (!filter.category || card.category === filter.category) && (!filter.kind || card.kind === filter.kind) && (!filter.state || card.view === filter.state)
    && (!words || words.split(" ").every((word) => plain(`${card.title} ${card.reason || ""} ${card.effect || ""}`).includes(word)));
  const filtering = Boolean(words || filter.priority || filter.category || filter.kind || filter.state);
  const weight = (card) => (card.closed ? 10 : 0) + (card.priority ? RANK.indexOf(card.priority) : 2);
  const sections = CATEGORIES.map(([key, label, icon]) => {
    const list = cards.filter((card) => card.category === key && matches(card)).sort((a, b) => weight(a) - weight(b)), rows = [];
    for (const card of list) {
      const mates = card.group && !card.closed ? list.filter((one) => one.group === card.group && !one.closed) : [];
      if (mates.length < 2) rows.push({ card });
      else if (mates[0] === card) rows.push({ group: `${key}-${card.group}`, title: meta?.groups?.[card.group] || card.title, cards: mates });
    }
    return { key, label, icon, list, rows, left: list.filter((card) => !card.closed) };
  });
  const order = sections.flatMap((section) => section.rows.flatMap((row) => row.cards || [row.card]));
  const card = current ? cards.find((one) => one.id === current) : null;
  const place = useRef(0), at = order.findIndex((one) => one.id === current);
  if (at >= 0) place.current = at;
  const nextCard = card && (at >= 0 ? order.slice(at + 1) : order.slice(place.current)).concat(order).find((one) => one.id !== current && !one.closed);
  const show = (cardId) => { setCurrent(cardId); setEdit(null); setLater(null); setAnswered(""); };
  const pending = Boolean(card) && (draft || Boolean(edit) || concl[card.key] !== undefined && concl[card.key].trim() !== (card.inv.result_summary || "") || Boolean(note[card.key]?.trim()));
  const goNext = () => { if (!pending || window.confirm("Votre saisie n’est pas enregistrée.\nPasser au point suivant sans enregistrer ?")) { forget(card.key); show(nextCard.id); } };
  const forget = (key) => { setConcl(({ [key]: _, ...rest }) => rest); setNote(({ [key]: _, ...rest }) => rest); setEdit(null); };

  const handleLegacy = (action) => goTab(action === "review_estimate" ? "estimation" : "cadrage");
  const change = (index, values) => update((s) => { Object.assign(s.investigations[index], values); });   // responsable, note, report, description : le point suit toujours le cadrage
  const setCanon = (index, values) => change(index, { ...values, user_confirmed: true });
  const upload = async (files) => {
    const target = uploadFor.current;
    if (!target || !files.length) return;
    setFail("");
    try {
      for (const file of files) await uploadAttachment(id, "", file, DOC_CATEGORY_OF[target.inv.rule_key] || "etudes", "FEASIBILITY");
      if (target.inv.legacy_key) await run(() => refreshFeasibilityChecklist(id)); // le document reçu clôt le point (réévaluation automatique)
      setCanon(target.index, { status: "AVAILABLE", result_summary: `Document reçu : ${files.map((f) => f.name).join(", ")}` });
    } catch (reason) { setFail(errorText(reason)); }
  };
  const blank = (values) => ({ id: `INV-${crypto.randomUUID().slice(0, 6).toUpperCase()}`, status: "TO_DO", item_type: "OTHER", origin: "USER", result_summary: null, source_refs: [], blocking_for: [], trigger_refs: [], auto_generated: false, user_confirmed: true, ...values });
  const addPoint = () => { const point = blank({ label: "Nouveau point à traiter", category: filter.category || "PROGRAM" }); setFilter({ q: "", priority: "", category: "", kind: "", state: "" }); update((s) => { s.investigations.push(point); }); show(point.id); setEdit({ title: "", description: "", category: point.category, priority: "" }); };

  // LIB-UX-06 : points gardés par l'agence, copiés dans ce projet ; ils restent « à faire » et aucune conclusion d'un ancien projet ne suit
  const [picking, setPicking] = useState(false), [kept, setKept] = useState({});
  const addFromLibrary = (points) => { setPicking(false); setOpened((now) => [...new Set([...now, ...points.map((point) => point.category)])]); update((s) => { points.forEach((point) => s.investigations.push(blank({ label: point.title, item_type: point.itemType, category: point.category, purpose: point.description || null, impact: point.impact || null, user_note: point.action || null }))); }); };
  const keep = (one) => apiFetch("/feasibility-points", { method: "POST", body: JSON.stringify({ title: one.title, description: one.inv.purpose || "", impact: one.inv.impact || "", category: one.category, itemType: ["STUDY", "DOCUMENT", "VALIDATION", "ACTION"].includes(one.inv.item_type) ? one.inv.item_type : "STUDY", cctpId: id }) })
    .then(() => setKept((now) => ({ ...now, [one.key]: "Gardé dans votre bibliothèque." })), (reason) => setKept((now) => ({ ...now, [one.key]: errorText(reason) })));
  const saveEdit = () => {
    const manual = !ruleOf(card.inv), text = edit.description.trim();
    change(card.index, manual ? { label: edit.title.trim() || card.title, purpose: text || null, category: edit.category, user_priority: edit.priority || null } : { user_description: text && text !== (card.inv.purpose || "") ? text : null, user_priority: edit.priority || null });
    if (manual) setOpened((now) => [...new Set([...now, edit.category])]);
    setEdit(null);
  };

  const row = (one) => <li key={one.key} className={`pt-row state-${one.view}`} data-point={one.key} data-point-id={one.id ?? undefined} data-point-rule={one.inv.rule_id ?? undefined} data-point-origin={one.origin} data-point-state={one.stateKey} {...(one.origin === "ANALYSIS" ? { "data-issue": one.inv.rule_key, "data-issue-state": one.stateKey } : {})}>
    <button type="button" className="pt-open" data-point-open onClick={() => show(one.id)}><b data-point-title>{one.title}</b>{adds(one.effect, one.title) && <small data-point-effect>{one.effect}</small>}</button>
    <span className="pt-tags"><Badge code={one.closed ? null : one.priority} /><span className={`pt-state is-${one.view}`} data-point-state-label>{one.stateLabel}</span>
      {threadSummaryData?.byEntity?.[`FEASIBILITY:FEAS_POINT:${one.id}`]?.messages > 0 && <span className="pt-talk"><MessageCircle size={14} aria-hidden="true" />{threadSummaryData.byEntity[`FEASIBILITY:FEAS_POINT:${one.id}`].messages}<span className="pt-sr"> commentaires</span></span>}</span>
    <button type="button" className="pt-treat" data-point-treat aria-label={`${one.closed ? "Voir" : "Traiter"} : ${one.title}`} onClick={() => show(one.id)}>{one.closed ? "Voir" : "Traiter"}</button>
  </li>;
  const pick = (name, label, options, all = "Toutes") => <label className="pt-pick"><span>{label}</span><select value={filter[name]} data-points-filter={name} onChange={(event) => setFilter({ ...filter, [name]: event.target.value })}><option value="">{all}</option>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>;
  const counter = (kind, n, [one, many]) => <button type="button" className={`pt-count${filter.kind === kind ? " is-active" : ""}`} aria-pressed={filter.kind === kind} data-points-kind-filter={kind || "all"} onClick={() => setFilter({ ...filter, kind: filter.kind === kind ? "" : kind })}><b>{n}</b> {n > 1 ? many : one}</button>;
  const fact = card?.question?.key ? (data.facts || []).find((one) => one.key === FACT_OF[card.question.key] && one.sourceLabel) : null;

  return <section className="feas-panel feas-points" data-feasibility-panel="points" data-overall-status={data.analysis?.overall?.status}>
    <input ref={fileInput} type="file" hidden multiple data-issue-file onChange={(event) => { upload([...event.target.files]); event.target.value = ""; }} />
    <h2>Ce qu’il reste à sécuriser</h2>
    <div className="pt-counts" role="group" aria-label="Filtrer par nature" data-points-summary>{counter("", open.length, ["point à traiter", "points à traiter"])}{Object.entries(KIND).map(([kind, names]) => <span key={kind}>{counter(kind, count(kind), names)}</span>)}</div>
    {fail && <div className="err" role="alert" data-points-error>{fail}</div>}
    {answered && !card && <p className="points-answered" role="status" data-points-answered>Réponse enregistrée dans le cadrage : {answered}. Les points, l’estimation et la notice sont à jour.</p>}
    {(data.consistency || []).length > 0 && <section className="feas-consistency" data-consistency-section><h3>Incohérences à lever</h3>
      <ul>{data.consistency.map((item) => <li key={item.id} className={`feas-consistency-item st-${item.status}`} data-consistency={item.ruleKey} data-consistency-status={item.status}><b>{item.typeLabel}</b><p>{item.message}</p>
        {editable && <span className="feas-issue-actions">{item.actions.map((action) => <button key={action.id} type="button" data-consistency-action={action.id} onClick={() => (action.id === "fix_framing" ? goTab("cadrage") : run(() => actOnFeasibilityConsistency(id, item.id, { action: action.id })))}>{action.label}</button>)}</span>}</li>)}</ul></section>}
    <FeasibilityRulesBanner id={id} editable={editable} onChanged={() => window.location.reload()} />
    <div className="pt-filters"><label className="pt-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Rechercher un point" placeholder="Rechercher un point" value={filter.q} data-points-search onChange={(event) => setFilter({ ...filter, q: event.target.value })} /></label>
      {pick("priority", "Priorité", RANK.map((code) => [code, PRIORITY[code][0]]))}{pick("category", "Catégorie", CATEGORIES.map(([key, label]) => [key, label]))}{pick("state", "Statut", STATES, "Tous")}
      {filtering && <button type="button" className="link-button" data-points-reset onClick={() => setFilter({ q: "", priority: "", category: "", kind: "", state: "" })}>Effacer les filtres</button>}</div>
    <div className="pt-bar">{editable && <><button type="button" className="secondary" data-points-add onClick={addPoint}>+ Ajouter un point</button><button type="button" className="secondary" data-points-library-open onClick={() => setPicking(true)}>Reprendre un point de mon agence</button></>}
      <label className="inline-check"><input type="checkbox" data-points-show-closed checked={showClosed} onChange={(event) => setShowClosed(event.target.checked)} /> Afficher les points traités</label>
      <CategoryTools onAll={() => setOpened(sections.flatMap((section) => [section.key, ...section.rows.filter((one) => one.group).map((one) => one.group)]))} onNone={() => setOpened([])} /></div>
    {picking && <PointPicker existing={cards.map((one) => one.title)} onAdd={addFromLibrary} onClose={() => setPicking(false)} />}
    {!order.length && <p className="feas-note" data-points-clear>{filtering ? "Aucun point ne correspond à ces filtres." : "Aucun point à traiter à ce stade."}</p>}
    <div className="pt-sections">{sections.filter((section) => section.list.length).map((section) => <CategorySection key={section.key} id={section.key} title={section.label} icon={section.icon} data-points-category={section.key}
      tone={section.left.some((one) => one.priority === "CRITICAL") ? "error" : section.left.length ? "warn" : "ok"} count={<span data-points-count>{section.left.length ? `${section.left.length} point${section.left.length > 1 ? "s" : ""}` : "Tout est traité"}</span>}
      open={filtering || openIds.includes(section.key)} onToggle={toggle}>
      <ul className="pt-list">{section.rows.map((one) => (one.group ? <li key={one.group} className="pt-group" data-category={one.group} data-point-group={one.group}>
        <button type="button" className="pt-group-head" data-category-toggle={one.group} aria-expanded={filtering || openIds.includes(one.group)} onClick={() => toggle(one.group)}><span><b>{one.title}</b><small>{one.cards.length} {one.group.endsWith("-scope") ? "réponses à donner" : "informations à sécuriser"}</small></span><Badge code={one.cards[0].priority} /><ChevronDown size={18} aria-hidden="true" /></button>
        <ul className="pt-list" hidden={!filtering && !openIds.includes(one.group)}>{one.cards.map(row)}</ul></li> : row(one.card)))}</ul>
    </CategorySection>)}</div>

    {card && <div hidden={Boolean(rulePoint)}><LibDrawer title={edit && !ruleOf(card.inv) ? "Décrire le point" : card.title} dirty={pending} onClose={() => { forget(card.key); show(null); }} data-point-panel={card.id} data-point-panel-state={card.stateKey}>
      <div className="pt-panel">
        <p className="pt-tags"><Badge code={card.closed ? null : card.priority} /><span className={`pt-state is-${card.view}`} data-point-panel-label>{card.stateLabel}</span><span className="pt-where">{CATEGORY_NAME[card.category]} · {KIND[card.kind][0]}</span>{ruleOf(card.inv) && <InlinePersonalizationTrigger onOpen={() => openRule(card.inv)} />}</p>
        {answered && <p className="points-answered" role="status" data-points-answered>Réponse enregistrée dans le cadrage : {answered}. Les points, l’estimation et la notice sont à jour.</p>}
        {edit ? <div className="lib-form" data-point-edit>
          {!ruleOf(card.inv) && <label>Intitulé<input type="text" maxLength={200} value={edit.title} placeholder="Ex. Vérifier la capacité du branchement électrique" data-point-edit-title onChange={(event) => setEdit({ ...edit, title: event.target.value })} /></label>}
          <label>Description<textarea rows={4} value={edit.description} data-point-edit-text onChange={(event) => setEdit({ ...edit, description: event.target.value })} /></label>
          {!ruleOf(card.inv) && <label>Catégorie<select value={edit.category} data-point-edit-category onChange={(event) => setEdit({ ...edit, category: event.target.value })}>{CATEGORIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>}
          <label>Priorité<select value={edit.priority} data-point-edit-priority onChange={(event) => setEdit({ ...edit, priority: event.target.value })}><option value="">{ruleOf(card.inv) ? "Celle proposée par Calepin" : "Aucune"}</option>{RANK.map((code) => <option key={code} value={code}>{PRIORITY[code][0]} : {PRIORITY[code][1].toLowerCase()}</option>)}</select></label>
          <span className="lib-actions"><button type="button" className="lib-main" data-point-edit-save onClick={saveEdit}>Enregistrer</button><button type="button" onClick={() => setEdit(null)}>Annuler</button></span>
        </div> : <>
          {adds(card.reason, card.title) && <p data-point-reason>{card.reason}</p>}
          {card.priority && !card.closed && adds(card.effect, card.title) && <p className="pt-effect" data-point-impact><b>{PRIORITY[card.priority][0]}.</b> {card.effect}</p>}
          {card.impact && card.impact !== card.effect && adds(card.impact, card.title) && <p data-point-impact-more><b>Conséquence :</b> {card.impact}</p>}
        </>}
        {card.view === "planned" && <p className="lib-hint" role="status" data-point-planned>Action prévue, conclusion en attente. Le point reste ouvert jusqu’à sa résolution.</p>}
        {card.inv.result_summary && card.closed && <p data-point-result><b>Conclusion :</b> {card.inv.result_summary}</p>}
        {card.question && !edit && <PointAnswer key={`${card.id}:${JSON.stringify(card.question.value ?? "")}`} projectId={id} question={card.question} editable={editable} update={update} settle={settle} refresh={refresh} onAnswered={setAnswered} onDirty={setDraft} />}
        {fact && <p className="lib-hint" data-point-source-of>Réponse actuelle : {fact.sourceLabel}{fact.sourcePage ? `, page ${fact.sourcePage}` : ""}.{fact.sourceId && DOC_LABEL.test(fact.sourceLabel) && <> <button type="button" className="link-button" data-point-see-source onClick={() => setSource(fact)}>Voir la source</button></>}</p>}
        {editable && concl[card.key] !== undefined && <div className="feas-conclusion" data-point-conclusion={card.key}>
          <label>{card.kind === "DOCUMENT" ? "Ce que dit le document obtenu" : "Conclusion de l’investigation"}<textarea rows={3} data-point-conclusion-text value={concl[card.key]} placeholder="Ex. Diagnostic amiante reçu le 12/01 : absence d’amiante dans les cloisons à démolir." onChange={(event) => setConcl({ ...concl, [card.key]: event.target.value })} /></label>
          <small className="lib-hint">Le point n’est marqué « Traité » qu’avec une conclusion : elle est conservée dans le projet et consultable ensuite.</small>
          <span className="lib-actions"><button type="button" className="lib-main" data-point-conclusion-save disabled={concl[card.key].trim().length < 10} onClick={() => { setCanon(card.index, { status: "AVAILABLE", result_summary: concl[card.key].trim() }); forget(card.key); }}>Enregistrer la conclusion</button><button type="button" onClick={() => forget(card.key)}>Annuler</button></span></div>}
        {later !== null && <div className="lib-form" data-point-later-form><label>Me le remontrer le<input type="date" min={today()} value={later} data-point-later-date onChange={(event) => setLater(event.target.value)} /></label>
          <span className="lib-actions"><button type="button" className="lib-main" data-point-later-save disabled={!(later > today())} onClick={() => { change(card.index, { postponed_until: later }); setLater(null); }}>Reporter</button><button type="button" onClick={() => setLater(null)}>Annuler</button></span></div>}
        {editable && !edit && <div className="lib-actions pt-actions">
          {(card.inv.legacy_actions || []).filter((action) => ["fill", "fix_framing", "choose_value", "add_hypothesis", "review_estimate"].includes(action.id) && !(card.question && ["fill", "fix_framing"].includes(action.id))).map((action) => <button key={action.id} type="button" data-issue-action={action.id} onClick={() => handleLegacy(action.id)}>{action.label}</button>)}
          {!card.closed && concl[card.key] === undefined && (!card.question || (card.question.follow && card.kind !== "CONFIRM")) && <button type="button" data-point-action="resolve" onClick={() => (scopeOf(card.inv) ? openRule(card.inv) : card.kind === "CONFIRM" ? setCanon(card.index, { status: "AVAILABLE" }) : setConcl({ ...concl, [card.key]: card.inv.result_summary || "" }))}>{card.kind === "CONFIRM" ? "Confirmer" : "Renseigner la conclusion"}</button>}
          {!card.closed && card.kind !== "CONFIRM" && <button type="button" data-point-action="document" onClick={() => { uploadFor.current = card; fileInput.current?.click(); }}>Ajouter le document reçu</button>}
          {!card.closed && card.stateKey !== "planned" && (!card.question || card.question.follow) && <button type="button" data-point-action="plan" title="Indique que cette action est prévue, mais qu’elle n’a pas encore été réalisée. Le point restera ouvert jusqu’à sa résolution." onClick={() => setCanon(card.index, { status: "ORDERED", postponed_until: null })}>Marquer comme prévu</button>}
          {card.stateKey === "planned" && <button type="button" data-point-action="unplan" onClick={() => setCanon(card.index, { status: "TO_DO" })}>Remettre à faire</button>}
          {card.view === "todo" && later === null && <button type="button" data-point-action="later" onClick={() => setLater("")}>Reporter</button>}
          {card.view === "postponed" && <button type="button" data-point-action="now" onClick={() => change(card.index, { postponed_until: null })}>Reprendre maintenant</button>}
          {!card.closed && <button type="button" data-point-action="na" onClick={() => (scopeOf(card.inv) ? openRule(card.inv) : setCanon(card.index, { status: "NOT_REQUIRED" }))}>Non applicable</button>}
          {card.closed && <button type="button" data-point-action="reopen" onClick={() => (scopeOf(card.inv) ? update((s) => setAt(s, `project.cadrage_drivers.interventions.${scopeOf(card.inv)}`, "UNKNOWN")) : setCanon(card.index, { status: "TO_DO" }))}>Rouvrir</button>}
          <button type="button" data-point-action="edit" onClick={() => setEdit({ title: card.title, description: card.inv.user_description || card.inv.purpose || "", category: card.category, priority: card.inv.user_priority || "" })}>Modifier la description</button></div>}
        {ruleOf(card.inv) ? <WhyPoint key={card.id} id={id} ruleId={ruleOf(card.inv)} /> : <small className="lib-hint" data-point-by-hand>Point ajouté à la main sur ce projet.{editable && card.title !== "Nouveau point à traiter" && (kept[card.key] ? <> <span role="status" data-point-kept>{kept[card.key]}</span></> : <> <button type="button" className="link-button" data-point-keep onClick={() => keep(card)}>Garder pour mes prochaines études</button></>)}</small>}
        <div className="lib-form"><label>Responsable<select data-point-responsible disabled={!editable} value={card.inv.owner || ""} onChange={(event) => change(card.index, { owner: event.target.value || null })}><option value="">Non désigné</option>{RESPONSIBLES.map((name) => <option key={name}>{name}</option>)}</select></label>
          {(editable || card.inv.user_note) && <label>Note du maître d’œuvre<textarea rows={2} disabled={!editable} data-issue-note value={note[card.key] ?? (card.inv.user_note || "")} onChange={(event) => setNote({ ...note, [card.key]: event.target.value })} /></label>}
          {note[card.key] !== undefined && note[card.key].trim() !== (card.inv.user_note || "") && <button type="button" data-issue-note-save onClick={() => { change(card.index, { user_note: note[card.key].trim() || null }); forget(card.key); }}>Enregistrer la note</button>}</div>
        <PointComments key={card.key} projectId={id} summary={threadSummaryData} entityId={String(card.id ?? card.key)} label={card.title} />
      </div>
      <footer className="pt-foot"><button type="button" onClick={() => { if (!pending || window.confirm("Votre saisie n’est pas enregistrée.\nFermer sans enregistrer ?")) { forget(card.key); show(null); } }}>Retour à la liste</button>{nextCard && <button type="button" className="lib-main" data-point-next onClick={goNext}>Point suivant</button>}</footer>
    </LibDrawer></div>}
    {source && <SourceViewer cctpId={id} source={{ attachmentId: source.sourceId, page: source.sourcePage || null, quote: "", filename: source.sourceLabel }} onClose={() => setSource(null)} />}
    {rulePoint && <PointRuleDrawer key={rulePoint.id} id={id} point={rulePoint} editable={editable} update={update} settle={settle} refresh={refresh} goTab={goTab} onClose={() => setRuleFor(null)} />}
  </section>;
}
