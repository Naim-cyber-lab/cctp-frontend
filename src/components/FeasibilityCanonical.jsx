import { publishCadrage } from "../utils/cadrageLive";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Building2, CalendarDays, ClipboardList, FileSearch, MapPin, ShieldAlert, Wallet } from "lucide-react";
import { CategorySection, CategoryTools, revealField } from "./CategorySection";
import { COMPLEMENT_SECTION, STATUS, cadrageStatus } from "../utils/cadrageStatus";
import "../cadrage-sections.css";
import { apiFetch } from "../api/client";
import { FeasibilityEstimation } from "./FeasibilityEstimation";
import { NoticeScreen } from "./NoticeWorkspace";
import { PointsToTreat } from "./FeasibilityPoints";
import { ProjectAnswerReview } from "./ProjectAnswerReview";
import { FeasSectionHost, MovedFieldsSlot, SectionPencil, canDropField, dragFieldKey, moveFieldToSection, placeFields, slotOf, NATIVE_SECTION, useMovedSlots, useSectionLayouts } from "./FeasibilitySectionDrawer";
import { AdoptionNotice, CustomQuestions } from "./FeasibilityCustomQuestions";
import { SectionMenu, SectionNote, SectionsToolbar, getSectionScope, useSectionConfig } from "./FeasibilitySections";
import { FeasFieldHost, FeasFieldPencil, answerText, fieldLabel, reloadOverrides, useFeasOverrides, visibleCodes } from "./FeasibilityFieldDrawer";

const getCanonical = (id) => apiFetch(`/cctps/${id}/feasibility/canonical`);
const saveCanonical = (id, state) => apiFetch(`/cctps/${id}/feasibility/canonical`, { method: "PUT", body: JSON.stringify({ state }) });
const api231 = (id, path, method = "POST", body) => apiFetch(`/cctps/${id}/feasibility/canonical/${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
const errorText = (e) => e?.detail?.message || e?.message || "Une erreur est survenue";
const getCanonicalState = (id) => apiFetch(`/cctps/${id}/feasibility/canonical`);
const uid = (prefix) => `${prefix}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
const lines = (text) => String(text || "").split("\n").map((s) => s.trim()).filter(Boolean);
const toNum = (v) => (v === "" || v === null || v === undefined ? null : Number(String(v).replace(",", ".")));
const asInput = (v) => (v === null || v === undefined ? "" : v);

/** État canonique V2.3 de la faisabilité : source de vérité UNIQUE des sites, scénarios, coûts, performances, investigations et de la décision MOE. Les écrans lisent et écrivent ce même objet (auto-save) :
 *  aucune entité parallèle. UNKNOWN reste visible comme tel ; une règle en échec n'empêche jamais la navigation. */
function useCanonical(id, onSaved) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = useRef(0);
  const timer = useRef(null);
  const latest = useRef(null);
  const scheduled = useRef(false);
  const saved = useRef(onSaved);
  saved.current = onSaved;
  useEffect(() => { setData(null); getCanonical(id).then((d) => { latest.current = d.state; publishCadrage(id, { state: d.state }); setData(d); }).catch((e) => setError(errorText(e))); return () => clearTimeout(timer.current); }, [id]);
  const flush = useCallback(async () => {
    const mark = dirty.current;
    scheduled.current = false;
    setSaving(true);
    try {
      const result = await saveCanonical(id, latest.current);
      setData((current) => ({ ...current, issues: result.issues, summary: result.summary, pointQuestions: result.pointQuestions, pointMeta: result.pointMeta, persisted: true, ...(dirty.current === mark ? { state: result.state } : {}) }));
      if (dirty.current === mark) latest.current = result.state;
      publishCadrage(id, { state: latest.current, failed: false }, true);
      setError("");
      saved.current?.();
      return true;
    } catch (e) {
      publishCadrage(id, { failed: true });
      setError(e?.detail?.errors ? `${errorText(e)} ${e.detail.errors.map((x) => `${x.field_path} : ${x.message}`).join(" ; ")}` : errorText(e));
      return false;
    } finally { setSaving(false); }
  }, [id]);
  const update = useCallback((mutate) => {
    const next = structuredClone(latest.current);
    mutate(next);
    latest.current = next;
    dirty.current += 1;
    setData((current) => ({ ...current, state: next }));
    publishCadrage(id, { state: next });
    clearTimeout(timer.current);
    scheduled.current = true;
    timer.current = setTimeout(flush, 700);
  }, [flush]);
  // une information confirmée ailleurs (documents extraits) met le cadrage à jour, sans jamais écraser une saisie en cours
  const refresh = useCallback(async () => {
    const mark = dirty.current;
    const payload = await getCanonical(id);
    if (dirty.current !== mark || scheduled.current) return;
    if (JSON.stringify(payload.state) === JSON.stringify(latest.current)) { setData((current) => ({ ...current, issues: payload.issues, summary: payload.summary, pointQuestions: payload.pointQuestions, pointMeta: payload.pointMeta })); return; }
    latest.current = payload.state;
    setData((current) => ({ ...current, ...payload, state: payload.state }));
  }, [id]);
  const replace = useCallback((payload) => { clearTimeout(timer.current); latest.current = payload.state; setData((current) => ({ ...current, ...payload, state: payload.state })); }, []);
  const settle = useCallback(async () => { clearTimeout(timer.current); return dirty.current ? flush() : true; }, [flush]);
  return { data, error, saving, update, flushNow: flush, replace, settle, refresh };
}

// V2.4 : quatre écrans. Les règles de la décision du MOE vivent dans la Notice, celles du scénario / des composants dans l'Estimation, celles des études et actions dans « Points à traiter ».
const DECISION_RULES = new Set(["F-001", "F-002b", "F-009"]);
const viewOfIssue = (issue) => { if (DECISION_RULES.has(issue.rule_id)) return "notice"; const step = (issue.deep_link.match(/^#feasibility\/(\w+)/) || [])[1]; return step === "obtenir" ? "points" : step === "analyse" ? "estimation" : step; };
function Issues({ issues, step, goTab, labels }) {
  const mine = (issues || []).filter((i) => viewOfIssue(i) === step);
  if (!mine.length) return null;
  return <section className="canon-issues" data-canon-issues={step} aria-label="Points à traiter"><b>Points à traiter ({mine.length})</b>
    <ul>{mine.map((i, n) => <li key={`${i.rule_id}-${n}`} data-canon-issue={i.rule_id} data-severity={i.severity}>
      <span className={`canon-badge ${i.severity === "BLOCKING" ? "bad" : "warn"}`}>{i.severity === "BLOCKING" ? "Bloque l’export validé" : "À vérifier"}</span> {i.message}
      <button type="button" className="link-button" data-canon-issue-link onClick={() => { const scope = i.scope_id; setTimeout(() => document.querySelector(scope ? `[data-canon-scope="${scope}"]` : `[data-canon-field="${i.field_path}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }}>Voir</button></li>)}</ul>
    <small className="canon-hint">Ces points ne bloquent jamais la navigation : ils empêchent seulement l’export d’une notice validée.</small></section>;
}

/** FEAS-CADRAGE-009 : un seul libellé pour une information qui n'est pas connue (plus de « Inconnu » / « Inconnue » selon les champs). */
const NOT_KNOWN = "Non connu à ce stade";

/** UNKNOWN s'affiche toujours comme « Inconnu », jamais comme « Non ». */
function TriState({ value, onChange, disabled, label, overrides, fieldKey, ...rest }) {
  const TEXT = { TRUE: "Oui", FALSE: "Non", UNKNOWN: NOT_KNOWN };
  return <select value={value || "UNKNOWN"} disabled={disabled} onChange={(e) => onChange(e.target.value)} aria-label={label} {...rest}>{visibleCodes(overrides, fieldKey, ["TRUE", "FALSE", "UNKNOWN"], value || "UNKNOWN").map((code) => <option key={code} value={code}>{answerText(overrides, fieldKey, code, TEXT[code])}</option>)}</select>;
}

export function FeasibilityCanonical({ id, editable, view, goTab, legacy, extraEstimation, onSaved }) {
  const { data, error, saving, update, replace, settle, refresh } = useCanonical(id, onSaved);
  const sig = legacy?.factsSig, firstSig = useRef(true);
  useEffect(() => { if (firstSig.current) { firstSig.current = false; return; } refresh().catch(() => {}); }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
  // 1029 : liens du panneau « Impact métier » (Voir dans la Notice / l’Estimation / les points) : change d’étape puis montre l’élément concerné
  useEffect(() => {
    const go = (event) => { const { view: target, selector } = event.detail || {}; if (!target) return; goTab?.(target); let tries = 0; const seek = () => { const el = selector && document.querySelector(selector); if (el) { revealField(el); setTimeout(() => el.scrollIntoView({ behavior: "smooth", block: "center" }), 60); el.setAttribute("data-feas-goto-target", "true"); setTimeout(() => el.removeAttribute("data-feas-goto-target"), 2500); } else if (tries++ < 20) setTimeout(seek, 150); }; setTimeout(seek, 150); };
    window.addEventListener("calepin:feas-goto", go); return () => window.removeEventListener("calepin:feas-goto", go);
  }, [goTab]);
  if (error && !data) return <div className="err" role="alert" data-canon-error>{error}</div>;
  if (!data) return <div className="muted" data-canon-loading>Chargement…</div>;
  const { state, issues, enums, labels } = data;
  const common = { state, update, editable, enums, labels, issues, goTab, id, replace, settle, refresh };
  const pr = state.project || {}, dr = pr.cadrage_drivers || {};
  const cadrageSummary = { project: [pr.project_nature && pr.project_nature !== "UNKNOWN" ? (labels?.[pr.project_nature] || pr.project_nature) : "Nature non renseignée", pr.occupied_site === "TRUE" ? "site occupé" : null].filter(Boolean).join(" · "),
    existing: [`Structure ${(KNOWLEDGE_LABEL[dr.structural_knowledge] || "inconnue").toLowerCase()}`, `Amiante ${(ASBESTOS_LABEL[dr.asbestos_status] || "inconnu").toLowerCase()}`].join(" · "),
    sites: (state.sites || []).length ? (state.sites || []).map((site) => site.address || site.label).join(" · ") : "Aucun site renseigné", regulatory: REGULATORY.filter(([key]) => (state.site_and_regulatory?.[key] || []).length).map(([, label]) => label).join(", ") || "Urbanisme, patrimoine, environnement, exploitation",
    schedule: pr.target_date ? `Livraison souhaitée : ${new Date(`${pr.target_date}T12:00`).toLocaleDateString("fr-FR")}` : "Échéance non renseignée",
    framework: state.financial_framework?.budget_ceiling_eur ? `Budget plafond ${Math.round(state.financial_framework.budget_ceiling_eur).toLocaleString("fr-FR")} €` : "Budget non renseigné" };
  // FEAS-SECTIONS-DND-001 : morceaux de résumé de quelques champs ; ils suivent le champ quand il est affiché dans une autre section
  const fragments = { project_nature: pr.project_nature && pr.project_nature !== "UNKNOWN" ? (labels?.[pr.project_nature] || pr.project_nature) : "Nature non renseignée", occupied_site: pr.occupied_site === "TRUE" ? "site occupé" : null,
    structural_knowledge: `Structure ${(KNOWLEDGE_LABEL[dr.structural_knowledge] || "inconnue").toLowerCase()}`, asbestos_status: `Amiante ${(ASBESTOS_LABEL[dr.asbestos_status] || "inconnu").toLowerCase()}` };
  return <div className="canon" data-canon={view} data-canon-status={data.summary?.status}>
    {view !== "cadrage" && <header className="canon-head"><span data-canon-saving>{saving ? "Enregistrement…" : "Enregistré"}</span>
      {view === "estimation" && <span className="canon-summary" data-canon-summary>{data.summary?.blockers ? `${data.summary.blockers} point(s) bloquant(s) pour l’export validé · ` : ""}{data.summary?.investigations_to_obtain || 0} investigation(s) à obtenir{data.summary?.retained_scenario ? ` · retenu : ${data.summary.retained_scenario.label}` : ""}</span>}</header>}
    {error && <div className="err" role="alert" data-canon-error>{error}</div>}
    <Issues issues={issues} step={view} goTab={goTab} labels={labels} />
    {view === "cadrage" && <><FeasFieldHost /><FeasSectionHost /><RequiredBanner state={state} id={id} /><AdoptionNotice projectId={id} editable={editable} /><CadrageSections projectId={id} editable={editable} fragments={fragments} state={state} facts={legacy?.facts} saving={saving} investigations={data.summary?.investigations_to_obtain || 0} goTab={goTab} standard={{ project: [cadrageSummary.project, <CanonProject {...common} />], existing: [cadrageSummary.existing, <CanonDrivers {...common} />], sites: [cadrageSummary.sites, <CanonSites {...common} />], regulatory: [cadrageSummary.regulatory, <CanonRegulatory {...common} />], framework: [cadrageSummary.framework, <CanonFramework {...common} />], schedule: [cadrageSummary.schedule, <CanonSchedule {...common} />] }} />{legacy?.renderExtras?.({ nature: state.project.project_nature, occupied: state.project.occupied_site, asbestos: state.project.cadrage_drivers?.asbestos_status, complements: state.project.cadrage_drivers?.complements || {} })}</>}
    {view === "estimation" && <FeasibilityEstimation {...common} extra={<details className="fe-more" data-canon-scenarios-more><summary>Détailler les scénarios pour la notice</summary><CanonScenarios {...common} /></details>} />}
    {view === "points" && legacy && <PointsToTreat legacy={legacy} questions={data.pointQuestions} meta={data.pointMeta} state={state} update={update} settle={settle} refresh={refresh} />}
    {view === "notice" && <NoticeScreen {...common} legacy={legacy} goTab={goTab} />}
  </div>;
}

/** FEAS-SECTIONS-001 : sections du cadrage dans l'ordre configuré (Standard, agence, projet), sections masquées retirées, sections ajoutées avec leurs questions. */
const SUMMARY_FIELDS = { project: ["project_nature", "occupied_site"], existing: ["structural_knowledge", "asbestos_status"] };
const SECTION_ICON = { project: ClipboardList, existing: Building2, sites: MapPin, regulatory: ShieldAlert, framework: Wallet, schedule: CalendarDays };
/** Sections ouvertes, par projet : gardées pendant la navigation et la saisie, refermées à la prochaine ouverture de Calepin. */
const openedSections = {};
function CadrageSections({ projectId, editable, standard, fragments = {}, state, facts, saving, investigations, goTab }) {
  const [open, setOpen] = useState(openedSections[projectId] || {}), [custom, setCustom] = useState(false);
  const keep = (next) => { openedSections[projectId] = next; setOpen(next); }, toggle = (key) => keep({ ...openedSections[projectId], [key]: !openedSections[projectId]?.[key] });
  const config = useSectionConfig(projectId), ov = useFeasOverrides(projectId), moves = movesOf(ov);
  // Résumé d'une section : ses propres champs de résumé (sans ceux affichés ailleurs) + ceux qui y ont été déplacés
  const summaryFor = (key, base) => {
    const own = (SUMMARY_FIELDS[key] || []).filter((field) => !(moves[field] && moves[field] !== key));
    const incoming = Object.keys(fragments).filter((field) => moves[field] === key && !(SUMMARY_FIELDS[key] || []).includes(field));
    const parts = [...own, ...incoming].map((field) => fragments[field]).filter(Boolean);
    return SUMMARY_FIELDS[key] ? parts.join(" · ") : [base, ...parts].filter(Boolean).join(" · ");
  };
  const sections = config?.sections || ["project", "existing", "sites", "regulatory", "framework", "schedule"].map((key, i) => ({ key, title: { project: "Projet et programme", existing: "Existant et surfaces", sites: "Sites, foncier et servitudes", regulatory: "Contraintes", framework: "Cadre financier", schedule: "Calendrier" }[key], description: "", hidden: false, custom: false, origin: "standard", standardTitle: "", position: i }));
  const visible = sections.filter((s) => !s.hidden), keys = sections.map((s) => s.key);
  const status = cadrageStatus(state, facts, (key) => ov?.overrides?.[key]?.section === OFF), known = visible.map((section) => status[section.key]).filter(Boolean), done = known.reduce((sum, one) => sum + one.done, 0), total = known.reduce((sum, one) => sum + one.total, 0);
  return <><div className="cadrage-top">
    <span className="cadrage-progress" data-cadrage-progress><i style={{ "--done": `${total ? Math.round((done / total) * 100) : 0}%` }} aria-hidden="true" />{done} information{done > 1 ? "s" : ""} principale{done > 1 ? "s" : ""} sur {total}</span>
    <button type="button" className="cadrage-todo" data-canon-summary onClick={() => goTab("points")}>{investigations ? `${investigations} investigation${investigations > 1 ? "s" : ""} à obtenir` : "Aucune investigation à obtenir"}<ArrowRight size={15} aria-hidden="true" /></button>
    <span className="muted" role="status" data-canon-saving>{saving ? "Enregistrement…" : "Enregistré"}</span>
    {editable && <span className="cadrage-custom"><button type="button" data-cadrage-customize aria-expanded={custom} onClick={() => setCustom(!custom)}>Personnaliser le cadrage</button></span>}
    <CategoryTools onAll={() => keep(Object.fromEntries([...visible.map((section) => [section.key, true]), ["review", true]]))} onNone={() => keep({})} /></div>
    <div className="cadrage-custom-panel" hidden={!custom}><SectionsToolbar projectId={projectId} editable={editable} /><small className="muted">Le menu « … » d’une section permet de la renommer, de la déplacer, de la masquer ou de la supprimer. Ouvrez-la pour choisir ses questions.</small></div>
    <SectionNote projectId={projectId} />
    <div className={`cadrage-list${custom ? " is-custom" : ""}`}>{visible.map((section) => {
    const index = keys.indexOf(section.key), menu = <SectionMenu section={section} index={index} total={keys.length} keys={keys} projectId={projectId} editable={editable} />;
    const [summary, body] = standard[section.key] || [section.description || "Questions ajoutées", null];
    return <CadrageSection key={section.key} id={section.key} projectId={projectId} editable={editable} status={status[section.key]} custom={section.custom} open={Boolean(open[section.key])} onToggle={toggle} title={section.title} summary={section.description || summaryFor(section.key, summary)} menu={menu} showPencil={section.key === "project" || section.key === "existing"}>{body}</CadrageSection>;
  })}<CategorySection id="review" title="Documents et réponses à vérifier" icon={FileSearch} summary={<small>Ce que Calepin a lu, d’où vient chaque réponse, et vos documents</small>} count={(facts || []).filter((one) => ["PROPOSED", "CONFLICT"].includes(one.status)).length || "À jour"} tone={(facts || []).some((one) => ["PROPOSED", "CONFLICT"].includes(one.status)) ? "error" : "ref"} open={Boolean(open.review)} onToggle={toggle}><MovedFieldsSlot sectionId="review" /></CategorySection></div></>;
}

/** FEAS-UX-01 : section fermée au départ ; son titre, son résumé et son état restent visibles. */
function CadrageSection({ id, title, summary, children, projectId, editable, menu, showPencil, status, custom, open, onToggle }) {
  const [label, tone] = STATUS[status?.code] || ["Questions ajoutées", "ref"];
  const ov = useFeasOverrides(projectId), [dropError, setDropError] = useState("");
  // FEAS-SECTIONS-DND-001 : déposer un champ sur une section l'y affiche (la poignée « ⋮⋮ » d'un champ le fait glisser)
  const onDragOver = editable ? (event) => { if (canDropField(event)) event.preventDefault(); } : undefined;
  const onDrop = editable ? async (event) => {
    if (!canDropField(event)) return;
    event.preventDefault(); setDropError("");
    try { await moveFieldToSection({ key: dragFieldKey(event), targetSection: id, projectId, overrides: ov, getScope: getSectionScope, reloadOverrides }); } catch (reason) { setDropError(reason?.detail?.message || reason?.message || "Déplacement impossible."); }
  } : undefined;
  return <CategorySection id={id} data-cadrage-section={id} data-cadrage-status={status?.code} onDragOver={onDragOver} onDrop={onDrop} title={title} icon={SECTION_ICON[id] || ClipboardList} summary={<small data-cadrage-section-summary>{summary}</small>} count={label} tone={tone} actions={editable && menu} data-section-custom={custom || undefined} open={open} onToggle={onToggle}>
    {showPencil && <div className="cadrage-tools"><SectionPencil sectionId={id} projectId={projectId} /></div>}{children}<MovedFieldsSlot sectionId={id} /><MovedFieldsSlot sectionId={`info-${id}`} />{dropError && <small className="err" role="alert" data-field-drop-error>{dropError}</small>}<CustomQuestions sectionId={id} projectId={projectId} editable={editable} /></CategorySection>;
}
/** Compléments d'une section : mêmes identifiants et mêmes réponses qu'avant, rangés avec leur sujet. */
function SectionComplements({ section, state, update, editable, id, ov }) {
  const c = state.project.cadrage_drivers?.complements || {};
  const set = (key, value) => update((s) => { const drivers = (s.project.cadrage_drivers ||= newDrivers()); (drivers.complements ||= {})[key] = value === "" ? null : value; });
  const fields = COMPLEMENT_FIELDS.filter(([key]) => COMPLEMENT_SECTION[key] === section && asked(ov, `complement_${key}`, c[key]));
  if (!fields.length) return null;
  return <div className="cadrage-grid" data-canon-complements={section}>
    {fields.map(([key, label, type]) => <label key={key} className={type === "textarea" ? "wide" : ""}><FieldTitle ov={ov} fieldKey={`complement_${key}`} standard={label} id={id} type={type === "number" ? "number" : undefined} />
      {type === "tri" ? <TriState value={c[key] || "UNKNOWN"} disabled={!editable} label={label} data-canon-complement={key} onChange={(v) => set(key, v)} />
        : type === "textarea" ? <textarea rows={2} disabled={!editable} data-canon-complement={key} value={c[key] || ""} onChange={(e) => set(key, e.target.value)} />
        : type === "number" ? <input type="number" min="0" disabled={!editable} data-canon-complement={key} value={asInput(c[key])} onChange={(e) => set(key, toNum(e.target.value))} />
        : <input type={type === "date" ? "date" : "text"} disabled={!editable} data-canon-complement={key} value={c[key] || ""} onChange={(e) => set(key, e.target.value)} />}
    </label>)}</div>;
}
function CanonSchedule({ state, update, editable, id }) {
  const p = state.project, ov = useFeasOverrides(id), sl = useSectionLayouts(id), moves = movesOf(ov), dnd = editable ? { enabled: true, projectId: id, overrides: ov, getScope: getSectionScope, reloadOverrides } : null; useMovedSlots();
  return <section className="canon-card is-grid" data-canon-schedule><h3>Calendrier</h3>
    {placeFields(sl, "schedule", [["target_date", <label><FieldTitle ov={ov} fieldKey="target_date" standard="Échéance souhaitée de livraison" id={id} type="date" note="Facultatif" /><input type="date" data-canon-field="project.target_date" disabled={!editable} value={p.target_date || ""} onChange={(e) => update((s) => { s.project.target_date = e.target.value || null; })} /></label>]].filter(([key]) => asked(ov, key, p.target_date)), moves, dnd)}
    <SectionComplements section="schedule" state={state} update={update} editable={editable} id={id} ov={ov} /></section>;
}
function CanonProject({ state, update, editable, enums, labels, id, settle, refresh }) {
  const p = state.project, ov = useFeasOverrides(id), sl = useSectionLayouts(id), moves = movesOf(ov), dnd = editable ? { enabled: true, projectId: id, overrides: ov, getScope: getSectionScope, reloadOverrides } : null; useMovedSlots();
  const building = p.cadrage_drivers?.building_type || "UNKNOWN", natures = visibleCodes(ov, "project_nature", enums.projectNature, p.project_nature).map((v) => [v, v === "UNKNOWN" ? NOT_KNOWN : answerText(ov, "project_nature", v, labels[v])]), own = (key) => { const home = NATIVE_SECTION[key] || "project"; return asked(ov, key, requiredGetters(state)[key]) && !(sl?.layouts?.[home]?.hidden || []).includes(key) && (!moves[key] || moves[key] === home); };
  const answers = [   // FEAS-UX : questions de cette section, réponse actuelle et champ de saisie
    { path: "project.location.city", label: "Commune", value: p.location?.city, input: (value, onChange, attrs) => <input value={value || ""} onChange={(e) => onChange(e.target.value)} {...attrs} />, write: (s, v) => { (s.project.location ||= {}).city = v || null; } },
    { path: "project.project_nature", key: "project_nature", label: fieldLabel(ov, "project_nature", "Nature du projet"), value: p.project_nature, text: natures.find(([code]) => code === p.project_nature)?.[1], selector: '[data-canon-field="project.project_nature"]', input: (value, onChange, attrs) => <AnswerChoice ov={ov} fieldKey="project_nature" value={value || "UNKNOWN"} options={natures} attrs={attrs} onChange={onChange} />, write: (s, v) => { s.project.project_nature = v; } },
    { path: "project.occupied_site", key: "occupied_site", label: fieldLabel(ov, "occupied_site", "Site occupé"), value: p.occupied_site, text: answerText(ov, "occupied_site", p.occupied_site, { TRUE: "Oui", FALSE: "Non" }[p.occupied_site]), selector: '[data-canon-field="project.occupied_site"]', input: (value, onChange, attrs) => <TriState overrides={ov} fieldKey="occupied_site" value={value} onChange={onChange} {...attrs} />, write: (s, v) => { s.project.occupied_site = v; } },
    { path: "project.cadrage_drivers.building_type", key: "building_type", label: fieldLabel(ov, "building_type", "Destination du bâtiment"), value: building, text: BUILDING_LABEL[building], selector: '[data-canon-driver="building_type"]', input: (value, onChange, attrs) => <select value={value || "UNKNOWN"} onChange={(e) => onChange(e.target.value)} {...attrs}>{Object.entries(BUILDING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>, write: (s, v) => { (s.project.cadrage_drivers ||= newDrivers()).building_type = v; } },
    { path: "project.target_date", key: "target_date", optional: true, label: fieldLabel(ov, "target_date", "Échéance souhaitée de livraison"), value: p.target_date, text: p.target_date && new Date(`${p.target_date}T12:00`).toLocaleDateString("fr-FR"), selector: '[data-canon-field="project.target_date"]', input: (value, onChange, attrs) => <input type="date" value={value || ""} onChange={(e) => onChange(e.target.value)} {...attrs} />, write: (s, v) => { s.project.target_date = v || null; } },
    { path: "project.programme_summary", key: "programme_summary", label: fieldLabel(ov, "programme_summary", "Programme / besoin principal"), value: p.programme_summary, selector: "[data-canon-programme]", input: (value, onChange, attrs) => <textarea rows={3} value={value || ""} onChange={(e) => onChange(e.target.value)} {...attrs} />, write: (s, v) => { s.project.programme_summary = v || null; } },
  ].filter((field) => !field.key || own(field.key)).map((field) => ({ ...field, save: (value) => update((s) => field.write(s, value)) }));
  return <section className="canon-card is-grid" data-canon-project><h3>Projet et programme</h3>
    {slotOf("review") && createPortal(<ProjectAnswerReview projectId={id} fields={answers} editable={editable} settle={settle} refresh={refresh} />, slotOf("review"))}
    {placeFields(sl, "project", [
      ["project_nature", <label>{fieldLabel(ov, "project_nature", "Nature du projet")}<FeasFieldPencil fieldKey="project_nature" code={p.project_nature} label={fieldLabel(ov, "project_nature", "Nature du projet")} options={enums.projectNature.map((v) => ({ code: v, label: v === "UNKNOWN" ? NOT_KNOWN : labels[v] }))} projectId={id} /><AnswerChoice ov={ov} fieldKey="project_nature" value={p.project_nature} disabled={!editable} attrs={{ "data-canon-field": "project.project_nature" }} onChange={(v) => update((s) => { s.project.project_nature = v; })} options={visibleCodes(ov, "project_nature", enums.projectNature, p.project_nature).map((v) => [v, v === "UNKNOWN" ? NOT_KNOWN : answerText(ov, "project_nature", v, labels[v])])} /></label>],
      ["occupied_site", <label>{fieldLabel(ov, "occupied_site", "Site occupé")}<FeasFieldPencil fieldKey="occupied_site" code={p.occupied_site} label={fieldLabel(ov, "occupied_site", "Site occupé")} options={[{ code: "TRUE", label: "Oui" }, { code: "FALSE", label: "Non" }, { code: "UNKNOWN", label: NOT_KNOWN }]} projectId={id} /><TriState overrides={ov} fieldKey="occupied_site" value={p.occupied_site} disabled={!editable} label={fieldLabel(ov, "occupied_site", "Site occupé")} data-canon-field="project.occupied_site" onChange={(v) => update((s) => { s.project.occupied_site = v; })} /></label>],
      ["building_type", <label><FieldTitle ov={ov} fieldKey="building_type" standard="Destination du bâtiment" id={id} /><select data-canon-driver="building_type" disabled={!editable} value={p.cadrage_drivers?.building_type || "UNKNOWN"} onChange={(e) => update((s) => { (s.project.cadrage_drivers ||= newDrivers()).building_type = e.target.value; })}>{Object.entries(BUILDING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>],
      ["programme_summary", <label><FieldTitle ov={ov} fieldKey="programme_summary" standard="Programme / besoin principal" id={id} /><textarea data-canon-programme rows={3} disabled={!editable} value={p.programme_summary || ""} onChange={(e) => update((s) => { s.project.programme_summary = e.target.value || null; })} /></label>],
    ].filter(([key]) => asked(ov, key, requiredGetters(state)[key])), moves, dnd)}
    <SectionComplements section="project" state={state} update={update} editable={editable} id={id} ov={ov} />
  </section>;
}


const INTERVENTIONS = [["DEMOLITION_STRIPOUT", "Démolition / curage"], ["STRUCTURE", "Structure"], ["FACADE", "Façades"], ["ROOF", "Toiture"], ["EXTERNAL_JOINERY", "Menuiseries extérieures"], ["PARTITIONS_LININGS", "Cloisons / doublages"],
  ["CEILINGS", "Plafonds"], ["FLOOR_FINISHES", "Sols"], ["PAINT_FINISHES", "Peinture"], ["INTERNAL_JOINERY", "Menuiseries intérieures"], ["PLUMBING_SANITARY", "Plomberie / sanitaires"], ["HVAC", "Chauffage / CVC"],
  ["VENTILATION", "Ventilation"], ["ELECTRICAL", "Électricité"], ["FIRE_SAFETY", "Sécurité incendie"], ["ACCESSIBILITY", "Accessibilité"], ["LIFT", "Ascenseur"], ["VRD", "VRD"], ["EXTERNAL_WORKS", "Aménagements extérieurs"],
  ["ENERGY_UPGRADE", "Amélioration énergétique"]];
const AREAS = [["existing_floor_area_m2", "Surface existante (m²)"], ["affected_floor_area_m2", "Surface concernée (m²)"], ["new_build_floor_area_m2", "Surface neuve (m²)"], ["extension_floor_area_m2", "Surface d’extension (m²)"],
  ["roof_area_m2", "Toiture (m²)"], ["facade_area_m2", "Façades (m²)"], ["external_works_area_m2", "Extérieurs (m²)"]];
const BUILDING_LABEL = { HOUSING_INDIVIDUAL: "Maison individuelle", HOUSING_COLLECTIVE: "Logement collectif", OFFICE: "Bureaux", EDUCATION: "Enseignement", HEALTHCARE: "Santé", CULTURAL: "Culture", SPORTS: "Sport", OTHER: "Autre", UNKNOWN: NOT_KNOWN };
const KNOWLEDGE_LABEL = { KNOWN: "Connu", PARTIAL: "Partiel", UNKNOWN: NOT_KNOWN };
const ASBESTOS_LABEL = { NONE: "Aucun", TO_DIAGNOSE: "À diagnostiquer", DIAGNOSED: "Diagnostiqué", PRESENT: "Présent", UNKNOWN: NOT_KNOWN };
const newDrivers = () => ({ building_type: "UNKNOWN", areas: {}, levels: null, existing_lift: "UNKNOWN", interventions: Object.fromEntries(INTERVENTIONS.map(([k]) => [k, "UNKNOWN"])), asbestos_status: "UNKNOWN", structural_knowledge: "UNKNOWN", soil_knowledge: "UNKNOWN" });

/** 1027 : les 20 champs du contrat d'impact qui manquaient au Cadrage. Vide = inconnu (jamais 0, jamais « Non »). */
const COMPLEMENT_FIELDS = [["buildings", "Nombre de bâtiments", "number"], ["capacity", "Capacité / effectif cible", "text"], ["zones", "Zones / secteurs du projet", "text"],
  ["basement", "Sous-sol présent", "tri"], ["lead", "Plomb", "tri"], ["pollution", "Pollution / sols pollués", "tri"], ["existing_plans", "Plans de l’existant disponibles", "tri"], ["existing_condition", "État général de l’existant", "text"],
  ["parcel_area_m2", "Surface de la parcelle (m²)", "number"], ["access", "Accès au site / contraintes d’accès", "text"], ["servitudes", "Servitudes / contraintes du site", "text"],
  ["heritage", "Contrainte patrimoniale / ABF", "tri"], ["flood", "Risque inondation / PPRI", "tri"], ["activity", "Maintien de l’activité pendant les travaux", "tri"], ["delivery", "Livraisons / approvisionnement", "text"], ["work_hours", "Horaires / plages d’intervention", "text"], ["footprint", "Emprise disponible pour le chantier", "text"],
  ["start_date", "Date de démarrage cible", "date"], ["duration", "Durée cible / contractuelle", "text"], ["phasing", "Phasage / interventions par étapes", "textarea"]];

/** Cadrage V2.3.1 : réponses structurantes → composants de coût et études & actions. Le recalcul est idempotent, préserve les exclusions et n'inclut jamais une réponse « Inconnu ». */
function CanonDrivers({ state, update, editable, id }) {
  const ov = useFeasOverrides(id), sl = useSectionLayouts(id), moves = movesOf(ov), dnd = editable ? { enabled: true, projectId: id, overrides: ov, getScope: getSectionScope, reloadOverrides } : null; useMovedSlots();
  const d = state.project.cadrage_drivers || newDrivers();
  const set = (key, value) => update((s) => { (s.project.cadrage_drivers ||= newDrivers())[key] = value; });
  return <section className="canon-card" data-canon-drivers><h3>Existant, surfaces et travaux envisagés</h3>
    <p className="muted">Chaque réponse « Oui » alimente l’estimation et les points à traiter ; « Non connu à ce stade » n’ajoute jamais un poste certain. Aucune surface n’est inventée.</p>
    <div className="canon-row">{placeFields(sl, "existing", [
      ["levels", <label><FieldTitle ov={ov} fieldKey="levels" standard="Niveaux" id={id} type="number" /><input type="number" min="1" disabled={!editable} data-canon-driver="levels" value={asInput(d.levels)} onChange={(e) => set("levels", toNum(e.target.value))} /></label>],
      ["existing_lift", <label>{fieldLabel(ov, "existing_lift", "Ascenseur existant")}<FeasFieldPencil fieldKey="existing_lift" code={d.existing_lift} label={fieldLabel(ov, "existing_lift", "Ascenseur existant")} options={[{ code: "TRUE", label: "Oui" }, { code: "FALSE", label: "Non" }, { code: "UNKNOWN", label: NOT_KNOWN }]} projectId={id} /><TriState overrides={ov} fieldKey="existing_lift" value={d.existing_lift} disabled={!editable} label={fieldLabel(ov, "existing_lift", "Ascenseur existant")} onChange={(v) => set("existing_lift", v)} /></label>],
      ["soil_knowledge", <label>{fieldLabel(ov, "soil_knowledge", "Connaissance du sol")}<FeasFieldPencil fieldKey="soil_knowledge" code={d.soil_knowledge} label={fieldLabel(ov, "soil_knowledge", "Connaissance du sol")} options={Object.entries(KNOWLEDGE_LABEL).map(([code, label]) => ({ code, label }))} projectId={id} /><AnswerChoice ov={ov} fieldKey="soil_knowledge" value={d.soil_knowledge || "UNKNOWN"} disabled={!editable} attrs={{ "data-canon-driver": "soil_knowledge" }} onChange={(v) => set("soil_knowledge", v)} options={visibleCodes(ov, "soil_knowledge", Object.keys(KNOWLEDGE_LABEL), d.soil_knowledge || "UNKNOWN").map((k) => [k, answerText(ov, "soil_knowledge", k, KNOWLEDGE_LABEL[k])])} /></label>],
      ["structural_knowledge", <label>{fieldLabel(ov, "structural_knowledge", "Connaissance de la structure")}<FeasFieldPencil fieldKey="structural_knowledge" code={d.structural_knowledge} label={fieldLabel(ov, "structural_knowledge", "Connaissance de la structure")} options={Object.entries(KNOWLEDGE_LABEL).map(([code, label]) => ({ code, label }))} projectId={id} /><AnswerChoice ov={ov} fieldKey="structural_knowledge" value={d.structural_knowledge || "UNKNOWN"} disabled={!editable} attrs={{ "data-canon-driver": "structural_knowledge" }} onChange={(v) => set("structural_knowledge", v)} options={visibleCodes(ov, "structural_knowledge", Object.keys(KNOWLEDGE_LABEL), d.structural_knowledge || "UNKNOWN").map((k) => [k, answerText(ov, "structural_knowledge", k, KNOWLEDGE_LABEL[k])])} /></label>],
      ["asbestos_status", <label>{fieldLabel(ov, "asbestos_status", "Amiante")}<FeasFieldPencil fieldKey="asbestos_status" code={d.asbestos_status} label={fieldLabel(ov, "asbestos_status", "Amiante")} options={Object.entries(ASBESTOS_LABEL).map(([code, label]) => ({ code, label }))} projectId={id} /><AnswerChoice ov={ov} fieldKey="asbestos_status" value={d.asbestos_status || "UNKNOWN"} disabled={!editable} attrs={{ "data-canon-driver": "asbestos_status" }} onChange={(v) => set("asbestos_status", v)} options={visibleCodes(ov, "asbestos_status", Object.keys(ASBESTOS_LABEL), d.asbestos_status || "UNKNOWN").map((k) => [k, answerText(ov, "asbestos_status", k, ASBESTOS_LABEL[k])])} /></label>],
    ].filter(([key]) => asked(ov, key, d[key])), moves, dnd)}</div>
    <fieldset data-canon-areas><legend>Surfaces <small>(laissez vide si inconnu)</small></legend><div className="canon-row">{AREAS.filter(([k]) => asked(ov, `area_${k}`, (d.areas || {})[k])).map(([k, label]) => <label key={k}><FieldTitle ov={ov} fieldKey={`area_${k}`} standard={label} id={id} type="number" /><input type="number" min="0" disabled={!editable} data-canon-area={k} value={asInput((d.areas || {})[k])} onChange={(e) => update((s) => { (s.project.cadrage_drivers ||= newDrivers()).areas[k] = toNum(e.target.value); })} /></label>)}</div></fieldset>
    <fieldset data-canon-interventions><legend>Interventions prévues</legend><div className="canon-grid">{INTERVENTIONS.filter(([k]) => asked(ov, `intervention_${k}`, (d.interventions || {})[k])).map(([k, label]) => <label key={k}><FieldTitle ov={ov} fieldKey={`intervention_${k}`} standard={label} id={id} /><TriState value={(d.interventions || {})[k]} disabled={!editable} label={label} data-canon-intervention={k} onChange={(v) => update((s) => { (s.project.cadrage_drivers ||= newDrivers()).interventions[k] = v; })} /></label>)}</div></fieldset>
    <SectionComplements section="existing" state={state} update={update} editable={editable} id={id} ov={ov} />
  </section>;
}

/** FEAS-ANSWER-TYPE-001 : réponse à choix unique, en liste déroulante (Standard) ou en boutons si l'agence l'a choisi. Les valeurs enregistrées sont les mêmes dans les deux cas. */
function AnswerChoice({ ov, fieldKey, value, options, onChange, disabled, attrs = {} }) {
  if (ov?.overrides?.[fieldKey]?.display === "radio") {
    return <span role="radiogroup" data-answer-radio={fieldKey} style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>{options.map(([code, label]) => <label key={code} className="inline-check" style={{ display: "inline-flex", gap: 4 }}><input type="radio" name={`answer-${fieldKey}`} {...attrs} data-answer-option={code} disabled={disabled} checked={value === code} onChange={() => onChange(code)} /> {label}</label>)}</span>;
  }
  return <select {...attrs} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)}>{options.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select>;
}

/** FEAS-LIB : une question retirée par l'agence n'est plus posée, sauf si ce projet y a déjà répondu. */
const OFF = "__off__";
const asked = (ov, key, value) => ov?.overrides?.[key]?.section !== OFF || !missingValue(value);

/** FEAS-SECTIONS-MOVE-001 : { clé de champ: section choisie } d'après les personnalisations (agence ou projet). */
const movesOf = (ov) => Object.fromEntries(Object.entries(ov?.overrides || {}).filter(([, value]) => value?.section && value.section !== OFF).map(([key, value]) => [key, value.section]));

/** FEAS-FIELDS-EDITABLE-001 : libellé d'un champ (celui de l'agence ou du projet s'il existe) + crayon qui ouvre le même panneau que les autres champs. */
function FieldTitle({ ov, fieldKey, standard, id, type = "text", note }) {
  const text = fieldLabel(ov, fieldKey, standard);
  return <><span>{text}{note && <span className="cadrage-optional"> {note}</span>}</span><FeasFieldPencil fieldKey={fieldKey} label={text} type={type} options={[]} projectId={id} /></>;
}

/** FEAS-FIELDS-EDITABLE-001 : champs que l'agence a marqués « obligatoires » et qui ne sont pas encore renseignés (« Non connu à ce stade » compte comme à compléter). Rappel seulement : rien n'est bloqué. */
const missingValue = (value) => value === null || value === undefined || value === "" || value === "UNKNOWN" || (Array.isArray(value) && value.length === 0);
function requiredGetters(state) {
  const p = state.project || {}, d = p.cadrage_drivers || {}, f = state.financial_framework || {}, r = state.site_and_regulatory || {};
  return {
    project_nature: p.project_nature, occupied_site: p.occupied_site, target_date: p.target_date, programme_summary: p.programme_summary, building_type: d.building_type, levels: d.levels,
    existing_lift: d.existing_lift, soil_knowledge: d.soil_knowledge, structural_knowledge: d.structural_knowledge, asbestos_status: d.asbestos_status,
    ...Object.fromEntries(AREAS.map(([k]) => [`area_${k}`, (d.areas || {})[k]])), ...Object.fromEntries(INTERVENTIONS.map(([k]) => [`intervention_${k}`, (d.interventions || {})[k]])),
    budget_ceiling_eur: f.budget_ceiling_eur, budget_source: f.budget_ceiling_source_refs, funding_constraints: f.funding_constraints, framework_notes: f.notes,
    ...Object.fromEntries(REGULATORY.map(([k]) => [k, r[k]])),
  };
}
function RequiredBanner({ state, id }) {
  const ov = useFeasOverrides(id);
  const required = Object.entries(ov?.overrides || {}).filter(([, value]) => value?.required === true).map(([key]) => key);
  if (!required.length) return null;
  const values = requiredGetters(state);
  const missing = required.filter((key) => asked(ov, key) && key in values && missingValue(values[key]));
  if (!missing.length) return null;
  return <div data-required-banner role="status" style={{ border: "1px solid #e4d9b8", background: "#fbf6e6", borderRadius: 10, padding: "8px 12px", margin: "0 0 8px" }}>
    <b>{missing.length} champ{missing.length > 1 ? "s" : ""} obligatoire{missing.length > 1 ? "s" : ""} à compléter :</b> {missing.map((key) => fieldLabel(ov, key, ov?.catalog?.[key]?.label || key)).join(", ")}.
    <small className="muted" style={{ display: "block" }}>Rappel de votre agence : rien n’est bloqué. « Non connu à ce stade » compte comme à compléter.</small></div>;
}

function CanonSites({ state, update, editable, enums, labels, id }) {
  const ov = useFeasOverrides(id);
  const referenced = (siteId) => state.scenarios.some((sc) => sc.site_id === siteId);
  return <section className="canon-card" data-canon-sites><h3>Sites, foncier et servitudes</h3>
    <p className="muted" data-canon-site-fields style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "4px 0" }}>Champs d’un site :
      {[["site_address", "Adresse du site"], ["site_land_control", "Maîtrise foncière"], ["site_constraints", "Contraintes du site"], ["site_servitudes", "Servitudes"]].filter(([key]) => asked(ov, key)).map(([key, standard]) => <span key={key}><FieldTitle ov={ov} fieldKey={key} standard={standard} id={id} /></span>)}</p>
    {!state.sites.length && <p className="muted" data-canon-no-site>Aucun site renseigné : ce n’est pas une réponse « non », simplement une information absente.</p>}
    {state.sites.map((site, i) => <div className="canon-site" key={site.id} data-canon-scope={site.id} data-canon-site={site.id}>
      <input aria-label="Libellé du site" disabled={!editable} value={site.label} onChange={(e) => update((s) => { s.sites[i].label = e.target.value; })} />
      {asked(ov, "site_address", site.address) && <input aria-label="Adresse" placeholder="Adresse (facultative)" disabled={!editable} value={site.address || ""} onChange={(e) => update((s) => { s.sites[i].address = e.target.value || null; })} />}
      {asked(ov, "site_land_control", site.land_control) && <select aria-label="Maîtrise foncière" disabled={!editable} value={site.land_control} onChange={(e) => update((s) => { s.sites[i].land_control = e.target.value; })}>{enums.landControl.map((v) => <option key={v} value={v}>{v === "UNKNOWN" ? NOT_KNOWN : labels[v]}</option>)}</select>}
      {asked(ov, "site_constraints", site.constraints) && <textarea aria-label="Contraintes du site (une par ligne)" placeholder="Contraintes (une par ligne)" rows={2} disabled={!editable} value={(site.constraints || []).join("\n")} onChange={(e) => update((s) => { s.sites[i].constraints = lines(e.target.value); })} />}
      {asked(ov, "site_servitudes", site.servitudes) && <textarea aria-label="Servitudes (une par ligne)" placeholder="Servitudes (une par ligne)" rows={2} disabled={!editable} value={(site.servitudes || []).join("\n")} onChange={(e) => update((s) => { s.sites[i].servitudes = lines(e.target.value); })} />}
      {editable && <button type="button" className="link-button" data-canon-remove-site onClick={() => { if (!referenced(site.id) || window.confirm("Ce site est utilisé par un scénario : le retirer créera un point à traiter. Continuer ?")) update((s) => { s.sites.splice(i, 1); }); }}>Retirer ce site</button>}
    </div>)}
    {editable && <button type="button" className="secondary" data-canon-add-site onClick={() => update((s) => { s.sites.push({ id: uid("SITE"), label: `Site ${s.sites.length + 1}`, address: null, constraints: [], servitudes: [], land_control: "UNKNOWN", source_refs: [] }); })}>Ajouter un site</button>}
    <SectionComplements section="sites" state={state} update={update} editable={editable} id={id} ov={ov} />
  </section>;
}

const REGULATORY = [["planning_constraints", "Urbanisme"], ["heritage_constraints", "Patrimoine"], ["environmental_constraints", "Environnement"], ["operational_constraints", "Exploitation"]];
function CanonRegulatory({ state, update, editable, id }) {
  const ov = useFeasOverrides(id);
  return <section className="canon-card" data-canon-regulatory><h3>Contraintes réglementaires et d’exploitation</h3>
    <p className="muted">Quatre catégories distinctes ; rien n’est déduit de la nature du projet.</p>
    {REGULATORY.filter(([key]) => asked(ov, key, state.site_and_regulatory[key])).map(([key, label]) => <label key={key}><FieldTitle ov={ov} fieldKey={key} standard={label} id={id} note="une par ligne" /><textarea rows={2} disabled={!editable} data-canon-regulatory-field={key} value={(state.site_and_regulatory[key] || []).join("\n")} onChange={(e) => update((s) => { s.site_and_regulatory[key] = lines(e.target.value); })} /></label>)}
    <SectionComplements section="regulatory" state={state} update={update} editable={editable} id={id} ov={ov} />
  </section>;
}

function CanonFramework({ state, update, editable, id }) {
  const f = state.financial_framework, ov = useFeasOverrides(id);
  return <section className="canon-card canon-budget" data-canon-framework><h3>Cadre financier</h3>
    <div className="canon-ceiling" data-canon-ceiling><b>Budget travaux annoncé</b> <small>Repère de comparaison : il ne crée aucun coût et n’est pas une estimation.</small>
      {asked(ov, "budget_ceiling_eur", f.budget_ceiling_eur) && <label><FieldTitle ov={ov} fieldKey="budget_ceiling_eur" standard="Montant du budget travaux (€ HT)" id={id} type="number" note="Facultatif" /><input type="number" min="0" disabled={!editable} data-canon-field="financial_framework.budget_ceiling_eur" value={asInput(f.budget_ceiling_eur)} onChange={(e) => update((s) => { s.financial_framework.budget_ceiling_eur = toNum(e.target.value); })} /></label>}
      {asked(ov, "budget_source", f.budget_ceiling_source_refs) && <label><FieldTitle ov={ov} fieldKey="budget_source" standard="Source du montant" id={id} /><input disabled={!editable} value={(f.budget_ceiling_source_refs || []).join(", ")} onChange={(e) => update((s) => { s.financial_framework.budget_ceiling_source_refs = e.target.value.split(",").map((x) => x.trim()).filter(Boolean); })} /></label>}</div>
    {asked(ov, "funding_constraints", f.funding_constraints) && <label><FieldTitle ov={ov} fieldKey="funding_constraints" standard="Contraintes de financement" id={id} note="une par ligne" /><textarea rows={2} disabled={!editable} value={(f.funding_constraints || []).join("\n")} onChange={(e) => update((s) => { s.financial_framework.funding_constraints = lines(e.target.value); })} /></label>}
    {asked(ov, "framework_notes", f.notes) && <label><FieldTitle ov={ov} fieldKey="framework_notes" standard="Notes" id={id} /><textarea rows={2} disabled={!editable} value={f.notes || ""} onChange={(e) => update((s) => { s.financial_framework.notes = e.target.value || null; })} /></label>}
    {f.notes && <label><input type="checkbox" disabled={!editable} checked={!!f.include_notes_in_notice} onChange={e => update(s => { s.financial_framework.include_notes_in_notice = e.target.checked; })} /> Inclure cette note dans la notice</label>}
    {f.notes && <label><input type="checkbox" disabled={!editable} checked={!!f.create_action} onChange={e => update(s => { s.financial_framework.create_action = e.target.checked; })} /> Créer un point à traiter à partir de cette note</label>}
  </section>;
}


const TRIGGER_NAMES = Object.fromEntries(INTERVENTIONS.map(([key, label]) => [`project.cadrage_drivers.interventions.${key}`, label.toLowerCase()]));
Object.assign(TRIGGER_NAMES, { "project.project_nature": "la nature du projet", "project.occupied_site": "le site occupé", "project.cadrage_drivers.soil_knowledge": "la connaissance du sol", "project.cadrage_drivers.structural_knowledge": "la connaissance de la structure",
  "project.cadrage_drivers.asbestos_status": "l’état de l’amiante", "project.cadrage_drivers.levels": "le nombre de niveaux", "project.cadrage_drivers.existing_lift": "l’ascenseur existant", "project.cadrage_drivers.building_type": "le type de bâtiment", "site_and_regulatory.heritage_constraints": "les contraintes patrimoniales" });
/** Déclencheur lisible : jamais une clé technique (`interventions.ROOF`) à l'écran. */
const triggerText = (ref) => TRIGGER_NAMES[ref] || (String(ref).startsWith("project.cadrage_drivers.areas.") ? "les surfaces renseignées" : "le cadrage");
const whyText = (refs) => { const names = [...new Set((refs || []).map(triggerText))]; return names.length ? `Ajouté depuis le cadrage : vous avez indiqué ${names.join(", ")}.` : "Ajouté depuis le cadrage."; };
const eur = (v) => (v === null || v === undefined ? null : `${Math.round(v).toLocaleString("fr-FR")} €`);

function CanonScenarios({ state, update, editable, enums, labels }) {
  return <section className="canon-card" data-canon-scenarios><h3>Scénarios</h3>
    {!state.scenarios.length && <p className="muted" data-canon-no-scenario>Aucun scénario : le premier se crée tout seul dès qu’un poste existe.</p>}
    {state.scenarios.map((sc, i) => <ScenarioCard key={sc.id} sc={sc} i={i} state={state} update={update} editable={editable} enums={enums} labels={labels} />)}
    {editable && <button type="button" className="secondary" data-canon-add-scenario onClick={() => update((s) => { s.scenarios.push({ id: uid("SC"), label: `Scénario ${s.scenarios.length + 1}`, kind: "OTHER", status: "DRAFT", site_id: null, scope_summary: null, cost_components: [], performance_targets: [], phasing: null, dependency_investigation_ids: [], economic_horizon: null, deconstruction_strategy: null, source_refs: [] }); })}>Ajouter un scénario</button>}
  </section>;
}

function Check({ checked, onChange, disabled, children, ...rest }) { return <label className="canon-check"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} {...rest} /> {children}</label>; }

function ScenarioCard({ sc, i, state, update, editable, enums, labels }) {
  const set = (key) => (e) => update((s) => { s.scenarios[i][key] = e.target.value === "" ? null : e.target.value; });
  const setH = (key, parse = (v) => v) => (e) => update((s) => { s.scenarios[i].economic_horizon[key] = e.target.value === "" ? null : parse(e.target.value); });
  const setD = (key, parse = (v) => v) => (e) => update((s) => { s.scenarios[i].deconstruction_strategy[key] = e.target.value === "" ? null : parse(e.target.value); });
  const h = sc.economic_horizon, d = sc.deconstruction_strategy;
  const [draftOpen, setDraftOpen] = useState(false), [draftYears, setDraftYears] = useState("");
  const derived = h && h.calculation_mode === "SIMPLE_UNDISCOUNTED" && h.annual_delta_eur !== null && h.horizon_years !== null;
  const toggleDep = (field, ref, on) => update((s) => { const list = s.scenarios[i][field] || []; s.scenarios[i][field] = on ? [...new Set([...list, ref])] : list.filter((x) => x !== ref); });
  return <article className="canon-scenario" data-canon-scenario={sc.id} data-canon-scope={sc.id}>
    <div className="canon-row"><input aria-label="Libellé du scénario" disabled={!editable} value={sc.label} onChange={set("label")} data-canon-scenario-label />
      <select aria-label="Type de scénario" data-canon-kind disabled={!editable} value={sc.kind} onChange={set("kind")}>{enums.scenarioKind.map((v) => <option key={v} value={v}>{labels[v]}</option>)}</select>
      <select aria-label="Statut" disabled={!editable} value={sc.status} onChange={set("status")}>{enums.scenarioStatus.map((v) => <option key={v} value={v}>{labels[v]}</option>)}</select>
      <select aria-label="Site" data-canon-site-select disabled={!editable} value={sc.site_id || ""} onChange={set("site_id")}><option value="">Aucun site</option>{state.sites.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select>
      {editable && <button type="button" className="link-button" data-canon-remove-scenario onClick={() => { if (window.confirm("Supprimer ce scénario et ses composants de coût ?")) update((s) => { s.scenarios.splice(i, 1); if (s.decision.scenario_id === sc.id) s.decision.scenario_id = null; }); }}>Supprimer</button>}</div>
    <label>Périmètre<textarea rows={2} disabled={!editable} value={sc.scope_summary || ""} onChange={set("scope_summary")} /></label>
    <details className="canon-scenario-notice" data-canon-scenario-notice><summary>Description et avis du MOE (repris dans la Notice)</summary>
      <label>Description<textarea rows={2} disabled={!editable} value={sc.description || ""} onChange={set("description")} data-canon-scenario-description /></label>
      <label>Avantages <small>(un par ligne)</small><textarea rows={2} disabled={!editable} value={(sc.advantages || []).join("\n")} onChange={(e) => update((s) => { s.scenarios[i].advantages = e.target.value.split("\n"); })} /></label>
      <label>Inconvénients <small>(un par ligne)</small><textarea rows={2} disabled={!editable} value={(sc.drawbacks || []).join("\n")} onChange={(e) => update((s) => { s.scenarios[i].drawbacks = e.target.value.split("\n"); })} /></label>
      <label>Avis du MOE<select disabled={!editable} value={sc.moe_opinion || ""} onChange={set("moe_opinion")} data-canon-scenario-opinion><option value="">Aucun avis</option>{(enums.scenarioOpinion || []).map((v) => <option key={v} value={v}>{labels[v]}</option>)}</select></label>
      <label>Justification<textarea rows={2} disabled={!editable} value={sc.opinion_rationale || ""} onChange={set("opinion_rationale")} /></label></details>
    <div data-canon-targets><b>Performances</b> <small>un objectif n’est pas une performance atteinte</small>
      {sc.performance_targets.map((t, j) => <div className={`canon-target ${t.target_status}`} key={j} data-canon-target={t.target_status}>
        <input aria-label="Performance" disabled={!editable} value={t.label} onChange={(e) => update((s) => { s.scenarios[i].performance_targets[j].label = e.target.value; })} />
        <input aria-label="Valeur" disabled={!editable} value={t.target_value ?? ""} onChange={(e) => update((s) => { s.scenarios[i].performance_targets[j].target_value = e.target.value || null; })} />
        <select aria-label="Statut de la performance" disabled={!editable} value={t.target_status} onChange={(e) => update((s) => { s.scenarios[i].performance_targets[j].target_status = e.target.value; })}>{enums.targetStatus.map((v) => <option key={v} value={v}>{v === "UNKNOWN" ? NOT_KNOWN : labels[v]}</option>)}</select>
        {editable && <button type="button" className="link-button" onClick={() => update((s) => { s.scenarios[i].performance_targets.splice(j, 1); })}>Retirer</button>}</div>)}
      {editable && <button type="button" className="link-button" data-canon-add-target onClick={() => update((s) => { s.scenarios[i].performance_targets.push({ label: "Nouvelle performance", target_status: "TARGET", target_value: null, source_refs: [] }); })}>Ajouter une performance</button>}</div>
    <div data-canon-phasing><b>Phasage</b> <TriState value={sc.phasing?.required} disabled={!editable} label="Phasage requis" onChange={(v) => update((s) => { s.scenarios[i].phasing = { ...(s.scenarios[i].phasing || { phases: [], constraints: [] }), required: v }; })} />
      {sc.phasing && sc.phasing.required === "TRUE" && <textarea rows={2} aria-label="Phases (une par ligne)" placeholder="Phases (une par ligne)" disabled={!editable} value={(sc.phasing.phases || []).join("\n")} onChange={(e) => update((s) => { s.scenarios[i].phasing.phases = lines(e.target.value); })} />}
      <small className="muted">Un site occupé ne crée aucune phase automatiquement.</small></div>
    {state.investigations.length > 0 && <fieldset data-canon-dependencies><legend>Dépend de ces investigations</legend>{state.investigations.map((inv) => <Check key={inv.id} disabled={!editable} checked={(sc.dependency_investigation_ids || []).includes(inv.id)} onChange={(on) => toggleDep("dependency_investigation_ids", inv.id, on)}>{inv.label} <small>({labels[inv.status]})</small></Check>)}</fieldset>}
    {/* Projection économique : avancée, masquée par défaut, jamais affichée pour tous les dossiers */}
    {!h ? (editable && (!draftOpen
      ? <button type="button" className="link-button" data-canon-add-horizon onClick={() => setDraftOpen(true)}>Ajouter une projection sur une durée</button>
      : <div className="canon-advanced" data-canon-horizon-draft><b>Projection économique</b> <small>La durée est obligatoire ; rien n’est pré-rempli ni calculé.</small>
          <div className="canon-row"><label>Durée (années)<input type="number" min="1" step="any" data-canon-draft-years value={draftYears} onChange={(e) => setDraftYears(e.target.value)} /></label>
            <button type="button" className="secondary" data-canon-create-horizon disabled={!(Number(draftYears) > 0)} onClick={() => { update((s) => { s.scenarios[i].economic_horizon = { horizon_years: Number(draftYears), annual_delta_eur: null, cumulative_delta_eur: null, calculation_mode: "SOURCE_VALUE", origin: "USER", formula: null, source_refs: [], notes: null }; }); setDraftOpen(false); setDraftYears(""); }}>Créer la projection</button>
            <button type="button" className="link-button" onClick={() => { setDraftOpen(false); setDraftYears(""); }}>Annuler</button></div></div>))
      : <div className="canon-advanced" data-canon-horizon><b>Projection économique sur {h.horizon_years} ans</b> <small>{h.calculation_mode === "SIMPLE_UNDISCOUNTED" ? "simple non actualisée" : h.calculation_mode === "SOURCE_VALUE" ? "valeur issue de la source" : "valeur actualisée issue de la source"}</small>
        <div className="canon-row"><label>Durée (années)<input type="number" min="1" step="any" disabled={!editable} data-canon-horizon-years value={asInput(h.horizon_years)} onChange={setH("horizon_years", Number)} /></label>
          <label>Mode de calcul<select disabled={!editable} data-canon-horizon-mode value={h.calculation_mode} onChange={(e) => update((s) => { const x = s.scenarios[i].economic_horizon; x.calculation_mode = e.target.value; if (e.target.value !== "SIMPLE_UNDISCOUNTED" && x.origin === "DERIVED") { x.origin = "USER"; x.formula = null; } })}><option value="SOURCE_VALUE">Valeur issue de la source</option><option value="SIMPLE_UNDISCOUNTED">Calcul simple non actualisé</option><option value="DISCOUNTED_SOURCE">Valeur actualisée issue de la source</option></select></label>
          <label>Écart annuel (€)<input type="number" disabled={!editable} data-canon-horizon-annual value={asInput(h.annual_delta_eur)} onChange={setH("annual_delta_eur", Number)} /></label>
          <label>Écart cumulé (€)<input type="number" disabled={!editable || derived} data-canon-horizon-cumulative value={asInput(h.cumulative_delta_eur)} onChange={setH("cumulative_delta_eur", Number)} /></label></div>
        {h.origin === "DERIVED" && <p data-canon-horizon-derived className="canon-derived">Valeur calculée : <code>{h.formula}</code> (entrées : {Object.entries(h.inputs || {}).map(([k, v]) => `${k} = ${v}`).join(", ")}). Aucun ROI ni temps de retour n’est calculé.</p>}
        {h.calculation_mode === "SIMPLE_UNDISCOUNTED" && !derived && <p className="muted">Renseignez l’écart annuel et la durée : rien n’est calculé sans ces deux données.</p>}
        {editable && <button type="button" className="link-button" data-canon-remove-horizon onClick={() => { if (window.confirm("Retirer la projection économique de ce scénario ?")) update((s) => { s.scenarios[i].economic_horizon = null; }); }}>Retirer la projection</button>}</div>}
    {/* Déconstruction : modalité du scénario, jamais un type de scénario */}
    {!d ? (editable && <button type="button" className="link-button" data-canon-add-deconstruction onClick={() => update((s) => { s.scenarios[i].deconstruction_strategy = { status: "TO_STUDY", approach: null, scope: [], recovery_intent: "TO_STUDY", prerequisite_investigation_ids: [], source_refs: [], notes: null }; })}>Ajouter une stratégie de déconstruction / conservation / réemploi</button>)
      : <div className="canon-advanced" data-canon-deconstruction><b>Déconstruction / conservation / réemploi</b>
        <div className="canon-row"><label>Statut<select disabled={!editable} data-canon-decon-status value={d.status} onChange={setD("status")}>{enums.deconstructionStatus.map((v) => <option key={v} value={v}>{({ NOT_APPLICABLE: "Non applicable", TO_STUDY: "À étudier", DEFINED: "Définie", UNKNOWN: NOT_KNOWN })[v]}</option>)}</select></label>
          <label>Approche {d.status === "DEFINED" && <em>(obligatoire)</em>}<select disabled={!editable} data-canon-decon-approach value={d.approach || ""} onChange={setD("approach")}><option value="">—</option>{enums.deconstructionApproach.map((v) => <option key={v} value={v}>{labels[v] || v}</option>)}</select></label>
          <label>Récupération<select disabled={!editable} value={d.recovery_intent || "UNKNOWN"} onChange={setD("recovery_intent")}>{enums.recoveryIntent.map((v) => <option key={v} value={v}>{({ NONE: "Aucune", REUSE: "Réemploi", RECYCLE: "Recyclage", MIXED: "Mixte", TO_STUDY: "À étudier", UNKNOWN: NOT_KNOWN })[v]}</option>)}</select></label></div>
        <label>Éléments concernés <small>(un par ligne)</small><textarea rows={2} disabled={!editable} value={(d.scope || []).join("\n")} onChange={(e) => update((s) => { s.scenarios[i].deconstruction_strategy.scope = lines(e.target.value); })} /></label>
        {state.investigations.length > 0 && <fieldset><legend>Investigations prérequises</legend>{state.investigations.map((inv) => <Check key={inv.id} disabled={!editable} checked={(d.prerequisite_investigation_ids || []).includes(inv.id)} onChange={(on) => update((s) => { const list = s.scenarios[i].deconstruction_strategy.prerequisite_investigation_ids || []; s.scenarios[i].deconstruction_strategy.prerequisite_investigation_ids = on ? [...new Set([...list, inv.id])] : list.filter((x) => x !== inv.id); })}>{inv.label}</Check>)}</fieldset>}
        <small className="muted">Aucune stratégie n’est déduite d’une « rénovation » : c’est vous qui la renseignez.</small>
        {editable && <button type="button" className="link-button" data-canon-remove-deconstruction onClick={() => update((s) => { s.scenarios[i].deconstruction_strategy = null; })}>Retirer la stratégie</button>}</div>}
  </article>;
}

const ITEM_TYPE_LABEL = { DOCUMENT: "Document", INVESTIGATION: "Investigation", STUDY: "Étude", VISIT: "Visite", QUOTE: "Devis", VALIDATION: "Validation", ACTION: "Action", OTHER: "Autre" };
function CanonInvestigations({ state, update, editable, enums, labels }) {
  return <section className="canon-card" data-canon-investigations><h3>Études &amp; actions</h3>
    <p className="muted">Ce qu’il faut obtenir, commander, faire ou valider pour fiabiliser l’étude. Les éléments générés depuis le cadrage indiquent leur déclencheur ; vos modifications sont conservées aux recalculs.</p>
    {!state.investigations.length && <p className="muted">Aucune investigation. Une investigation non disponible n’est jamais assimilée à un résultat négatif.</p>}
    {state.investigations.map((inv, i) => <div className="canon-inv" key={inv.id} data-canon-investigation={inv.id} data-status={inv.status}>
      <input aria-label="Libellé" disabled={!editable} value={inv.label} onChange={(e) => update((s) => { s.investigations[i].label = e.target.value; })} />
      <select aria-label="Type" data-canon-inv-type disabled={!editable} value={inv.item_type || "INVESTIGATION"} onChange={(e) => update((s) => { s.investigations[i].item_type = e.target.value; s.investigations[i].user_confirmed = true; })}>{(enums.itemType || Object.keys(ITEM_TYPE_LABEL)).map((v) => <option key={v} value={v}>{ITEM_TYPE_LABEL[v] || v}</option>)}</select>
      <select aria-label="Statut" data-canon-inv-status disabled={!editable} value={inv.status} onChange={(e) => update((s) => { s.investigations[i].status = e.target.value; })}>{enums.investigationStatus.map((v) => <option key={v} value={v}>{labels[v]}</option>)}</select>
      {inv.auto_generated && <small className="canon-origin" data-canon-inv-origin={inv.rule_id}>Généré depuis le cadrage : vous avez indiqué {[...new Set((inv.trigger_refs || []).map(triggerText))].join(", ")}.{inv.purpose ? ` ${inv.purpose}` : ""}</small>}
      {inv.status === "AVAILABLE" && <textarea aria-label="Résumé du résultat" placeholder="Résumé du résultat" rows={2} disabled={!editable} value={inv.result_summary || ""} onChange={(e) => update((s) => { s.investigations[i].result_summary = e.target.value || null; })} />}
      {state.scenarios.length > 0 && <small>Bloque : {state.scenarios.map((sc) => <Check key={sc.id} disabled={!editable} checked={(inv.blocking_for || []).includes(sc.id)} onChange={(on) => update((s) => { const list = s.investigations[i].blocking_for || []; s.investigations[i].blocking_for = on ? [...new Set([...list, sc.id])] : list.filter((x) => x !== sc.id); })}>{sc.label}</Check>)}</small>}
      {editable && <button type="button" className="link-button" data-canon-remove-investigation onClick={() => update((s) => { s.investigations.splice(i, 1); })}>Retirer</button>}</div>)}
    {editable && <button type="button" className="secondary" data-canon-add-investigation onClick={() => update((s) => { s.investigations.push({ id: uid("INV"), label: "Nouvelle étude ou action", status: "TO_ORDER", item_type: "STUDY", origin: "USER", result_summary: null, source_refs: [], blocking_for: [], trigger_refs: [], auto_generated: false, user_confirmed: true }); })}>Ajouter une étude ou action</button>}
  </section>;
}

