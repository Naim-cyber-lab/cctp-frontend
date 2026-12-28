import { publishCadrage } from "../utils/cadrageLive";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Eye, Info } from "lucide-react";
import { apiFetch, downloadCanonicalNotice } from "../api/client";
import { PointsToTreat } from "./FeasibilityPoints";
import { ProjectAnswerReview } from "./ProjectAnswerReview";
import { InlinePersonalizationTrigger } from "./InlinePersonalization";
import { FeasSectionHost, MovedFieldsSlot, SectionPencil, canDropField, dragFieldKey, moveFieldToSection, placeFields, useMovedSlots, useSectionLayouts } from "./FeasibilitySectionDrawer";
import { AdoptionNotice, CustomQuestions } from "./FeasibilityCustomQuestions";
import { SectionMenu, SectionsToolbar, getSectionScope, useSectionConfig } from "./FeasibilitySections";
import { FeasFieldHost, FeasFieldPencil, answerText, fieldLabel, reloadOverrides, useFeasOverrides, visibleCodes } from "./FeasibilityFieldDrawer";

const getCanonical = (id) => apiFetch(`/cctps/${id}/feasibility/canonical`);
const saveCanonical = (id, state) => apiFetch(`/cctps/${id}/feasibility/canonical`, { method: "PUT", body: JSON.stringify({ state }) });
const canonicalNotice = (id, mode, state) => apiFetch(`/cctps/${id}/feasibility/canonical/notice`, { method: "POST", body: JSON.stringify({ mode, state }) });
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
      setData((current) => ({ ...current, issues: result.issues, summary: result.summary, pointQuestions: result.pointQuestions, persisted: true, ...(dirty.current === mark ? { state: result.state } : {}) }));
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
    if (JSON.stringify(payload.state) === JSON.stringify(latest.current)) { setData((current) => ({ ...current, issues: payload.issues, summary: payload.summary, pointQuestions: payload.pointQuestions })); return; }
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
    const go = (event) => { const { view: target, selector } = event.detail || {}; if (!target) return; goTab?.(target); let tries = 0; const seek = () => { const el = selector && document.querySelector(selector); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.setAttribute("data-feas-goto-target", "true"); setTimeout(() => el.removeAttribute("data-feas-goto-target"), 2500); } else if (tries++ < 20) setTimeout(seek, 150); }; setTimeout(seek, 150); };
    window.addEventListener("calepin:feas-goto", go); return () => window.removeEventListener("calepin:feas-goto", go);
  }, [goTab]);
  if (error && !data) return <div className="err" role="alert" data-canon-error>{error}</div>;
  if (!data) return <div className="muted" data-canon-loading>Chargement…</div>;
  const { state, issues, enums, labels } = data;
  const common = { state, update, editable, enums, labels, issues, goTab, id, replace, settle, refresh };
  const pr = state.project || {}, dr = pr.cadrage_drivers || {};
  const cadrageSummary = { project: [pr.project_nature && pr.project_nature !== "UNKNOWN" ? (labels?.[pr.project_nature] || pr.project_nature) : "Nature non renseignée", pr.occupied_site === "TRUE" ? "site occupé" : null].filter(Boolean).join(" · "),
    existing: [`Structure ${(KNOWLEDGE_LABEL[dr.structural_knowledge] || "inconnue").toLowerCase()}`, `Amiante ${(ASBESTOS_LABEL[dr.asbestos_status] || "inconnu").toLowerCase()}`].join(" · "),
    sites: `${(state.sites || []).length} site${(state.sites || []).length > 1 ? "s" : ""}`, regulatory: "Urbanisme, patrimoine, environnement, exploitation",
    framework: state.financial_framework?.budget_ceiling_eur ? `Budget plafond ${Math.round(state.financial_framework.budget_ceiling_eur).toLocaleString("fr-FR")} €` : "Budget non renseigné" };
  // FEAS-SECTIONS-DND-001 : morceaux de résumé de quelques champs ; ils suivent le champ quand il est affiché dans une autre section
  const fragments = { project_nature: pr.project_nature && pr.project_nature !== "UNKNOWN" ? (labels?.[pr.project_nature] || pr.project_nature) : "Nature non renseignée", occupied_site: pr.occupied_site === "TRUE" ? "site occupé" : null,
    structural_knowledge: `Structure ${(KNOWLEDGE_LABEL[dr.structural_knowledge] || "inconnue").toLowerCase()}`, asbestos_status: `Amiante ${(ASBESTOS_LABEL[dr.asbestos_status] || "inconnu").toLowerCase()}` };
  return <div className="canon" data-canon={view} data-canon-status={data.summary?.status}>
    <header className="canon-head"><span data-canon-saving>{saving ? "Enregistrement…" : "Enregistré"}</span>
      <span className="canon-summary" data-canon-summary>{data.summary?.blockers ? `${data.summary.blockers} point(s) bloquant(s) pour l’export validé · ` : ""}{data.summary?.investigations_to_obtain || 0} investigation(s) à obtenir{data.summary?.retained_scenario ? ` · retenu : ${data.summary.retained_scenario.label}` : ""}</span></header>
    {error && <div className="err" role="alert" data-canon-error>{error}</div>}
    <Issues issues={issues} step={view} goTab={goTab} labels={labels} />
    {view === "cadrage" && <><FeasFieldHost /><FeasSectionHost /><RequiredBanner state={state} id={id} /><AdoptionNotice projectId={id} editable={editable} /><SectionsToolbar projectId={id} editable={editable} /><CadrageSections projectId={id} editable={editable} fragments={fragments} standard={{ project: [cadrageSummary.project, <CanonProject {...common} />], existing: [cadrageSummary.existing, <CanonDrivers {...common} />], sites: [cadrageSummary.sites, <CanonSites {...common} />], regulatory: [cadrageSummary.regulatory, <CanonRegulatory {...common} />], framework: [cadrageSummary.framework, <CanonFramework {...common} />] }} />{legacy?.renderExtras?.({ nature: state.project.project_nature, occupied: state.project.occupied_site, asbestos: state.project.cadrage_drivers?.asbestos_status })}</>}
    {view === "estimation" && <CanonEstimation {...common} extra={<details className="canon-card" data-canon-scenarios-details><summary>Scénarios et options</summary><CanonScenarios {...common} /></details>} />}
    {view === "points" && legacy && <PointsToTreat legacy={legacy} questions={data.pointQuestions} state={state} update={update} settle={settle} refresh={refresh} />}
    {view === "notice" && <NoticeScreen {...common} legacy={legacy} />}
  </div>;
}

/** FEAS-SECTIONS-001 : sections du cadrage dans l'ordre configuré (Standard, agence, projet), sections masquées retirées, sections ajoutées avec leurs questions. */
const SUMMARY_FIELDS = { project: ["project_nature", "occupied_site"], existing: ["structural_knowledge", "asbestos_status"] };
function CadrageSections({ projectId, editable, standard, fragments = {} }) {
  const config = useSectionConfig(projectId), ov = useFeasOverrides(projectId), moves = movesOf(ov);
  // Résumé d'une section : ses propres champs de résumé (sans ceux affichés ailleurs) + ceux qui y ont été déplacés
  const summaryFor = (key, base) => {
    const own = (SUMMARY_FIELDS[key] || []).filter((field) => !(moves[field] && moves[field] !== key));
    const incoming = Object.keys(fragments).filter((field) => moves[field] === key && !(SUMMARY_FIELDS[key] || []).includes(field));
    const parts = [...own, ...incoming].map((field) => fragments[field]).filter(Boolean);
    return SUMMARY_FIELDS[key] ? parts.join(" · ") : [base, ...parts].filter(Boolean).join(" · ");
  };
  const sections = config?.sections || ["project", "existing", "sites", "regulatory", "framework"].map((key, i) => ({ key, title: { project: "Projet et programme", existing: "Existant et surfaces", sites: "Sites, foncier et servitudes", regulatory: "Contraintes", framework: "Cadre financier" }[key], description: "", hidden: false, custom: false, origin: "standard", standardTitle: "", position: i }));
  const visible = sections.filter((s) => !s.hidden), keys = sections.map((s) => s.key);
  return <>{visible.map((section) => {
    const index = keys.indexOf(section.key), menu = <SectionMenu section={section} index={index} total={keys.length} keys={keys} projectId={projectId} editable={editable} />;
    const [summary, body] = standard[section.key] || [section.description || "Questions ajoutées", null];
    return <CadrageSection key={section.key} id={section.key} projectId={projectId} editable={editable} title={section.title} summary={section.description || summaryFor(section.key, summary)} menu={menu} showPencil={section.key === "project" || section.key === "existing"}>{body}</CadrageSection>;
  })}</>;
}

/** FEAS-CADRAGE-008 : sections repliables avec un résumé d'une ligne ; ouvertes par défaut, l'état est mémorisé par navigateur. */
function CadrageSection({ id, title, summary, children, projectId, editable, menu, showPencil }) {
  const key = `calepin.cadrage.${id}`;
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) !== "closed"; } catch { return true; } });
  const ov = useFeasOverrides(projectId), [dropError, setDropError] = useState("");
  // FEAS-SECTIONS-DND-001 : déposer un champ sur une section l'y affiche (la poignée « ⋮⋮ » d'un champ le fait glisser)
  const onDragOver = editable ? (event) => { if (canDropField(event)) event.preventDefault(); } : undefined;
  const onDrop = editable ? async (event) => {
    if (!canDropField(event)) return;
    event.preventDefault(); setDropError("");
    try { await moveFieldToSection({ key: dragFieldKey(event), targetSection: id, projectId, overrides: ov, getScope: getSectionScope, reloadOverrides }); } catch (reason) { setDropError(reason?.detail?.message || reason?.message || "Déplacement impossible."); }
  } : undefined;
  return <details className="canon-collapse" data-cadrage-section={id} onDragOver={onDragOver} onDrop={onDrop} open={open} onToggle={(event) => { setOpen(event.currentTarget.open); try { localStorage.setItem(key, event.currentTarget.open ? "open" : "closed"); } catch { /* stockage indisponible */ } }}>
    <summary data-cadrage-section-title><b>{title}</b> <small className="muted" data-cadrage-section-summary>{summary}</small></summary>{menu}{showPencil && <div style={{ display: "flex", justifyContent: "flex-end" }}><SectionPencil sectionId={id} projectId={projectId} /></div>}{children}<MovedFieldsSlot sectionId={id} />{dropError && <small className="err" role="alert" data-field-drop-error>{dropError}</small>}<CustomQuestions sectionId={id} projectId={projectId} editable={editable} /></details>;
}
function CanonProject({ state, update, editable, enums, labels, id, settle, refresh }) {
  const p = state.project, ov = useFeasOverrides(id), sl = useSectionLayouts(id), moves = movesOf(ov), dnd = editable ? { enabled: true, projectId: id, overrides: ov, getScope: getSectionScope, reloadOverrides } : null; useMovedSlots();
  const building = p.cadrage_drivers?.building_type || "UNKNOWN", natures = visibleCodes(ov, "project_nature", enums.projectNature, p.project_nature).map((v) => [v, v === "UNKNOWN" ? NOT_KNOWN : answerText(ov, "project_nature", v, labels[v])]), own = (key) => asked(ov, key, requiredGetters(state)[key]) && !(sl?.layouts?.project?.hidden || []).includes(key) && (!moves[key] || moves[key] === "project");
  const answers = [   // FEAS-UX : questions de cette section, réponse actuelle et champ de saisie
    { path: "project.location.city", label: "Commune", value: p.location?.city, input: (value, onChange, attrs) => <input value={value || ""} onChange={(e) => onChange(e.target.value)} {...attrs} />, write: (s, v) => { (s.project.location ||= {}).city = v || null; } },
    { path: "project.project_nature", key: "project_nature", label: fieldLabel(ov, "project_nature", "Nature du projet"), value: p.project_nature, text: natures.find(([code]) => code === p.project_nature)?.[1], selector: '[data-canon-field="project.project_nature"]', input: (value, onChange, attrs) => <AnswerChoice ov={ov} fieldKey="project_nature" value={value || "UNKNOWN"} options={natures} attrs={attrs} onChange={onChange} />, write: (s, v) => { s.project.project_nature = v; } },
    { path: "project.occupied_site", key: "occupied_site", label: fieldLabel(ov, "occupied_site", "Site occupé"), value: p.occupied_site, text: answerText(ov, "occupied_site", p.occupied_site, { TRUE: "Oui", FALSE: "Non" }[p.occupied_site]), selector: '[data-canon-field="project.occupied_site"]', input: (value, onChange, attrs) => <TriState overrides={ov} fieldKey="occupied_site" value={value} onChange={onChange} {...attrs} />, write: (s, v) => { s.project.occupied_site = v; } },
    { path: "project.cadrage_drivers.building_type", key: "building_type", label: fieldLabel(ov, "building_type", "Destination du bâtiment"), value: building, text: BUILDING_LABEL[building], selector: '[data-canon-driver="building_type"]', input: (value, onChange, attrs) => <select value={value || "UNKNOWN"} onChange={(e) => onChange(e.target.value)} {...attrs}>{Object.entries(BUILDING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>, write: (s, v) => { (s.project.cadrage_drivers ||= newDrivers()).building_type = v; } },
    { path: "project.target_date", key: "target_date", optional: true, label: fieldLabel(ov, "target_date", "Échéance souhaitée de livraison"), value: p.target_date, text: p.target_date && new Date(`${p.target_date}T12:00`).toLocaleDateString("fr-FR"), selector: '[data-canon-field="project.target_date"]', input: (value, onChange, attrs) => <input type="date" value={value || ""} onChange={(e) => onChange(e.target.value)} {...attrs} />, write: (s, v) => { s.project.target_date = v || null; } },
    { path: "project.programme_summary", key: "programme_summary", label: fieldLabel(ov, "programme_summary", "Programme / besoin principal"), value: p.programme_summary, selector: "[data-canon-programme]", input: (value, onChange, attrs) => <textarea rows={3} value={value || ""} onChange={(e) => onChange(e.target.value)} {...attrs} />, write: (s, v) => { s.project.programme_summary = v || null; } },
  ].filter((field) => !field.key || own(field.key)).map((field) => ({ ...field, save: (value) => update((s) => field.write(s, value)) }));
  return <section className="canon-card" data-canon-project><h3>Projet et programme</h3>
    <ProjectAnswerReview projectId={id} fields={answers} editable={editable} settle={settle} refresh={refresh} />
    {placeFields(sl, "project", [
      ["project_nature", <label>{fieldLabel(ov, "project_nature", "Nature du projet")}<FeasFieldPencil fieldKey="project_nature" code={p.project_nature} label={fieldLabel(ov, "project_nature", "Nature du projet")} options={enums.projectNature.map((v) => ({ code: v, label: v === "UNKNOWN" ? NOT_KNOWN : labels[v] }))} projectId={id} /><AnswerChoice ov={ov} fieldKey="project_nature" value={p.project_nature} disabled={!editable} attrs={{ "data-canon-field": "project.project_nature" }} onChange={(v) => update((s) => { s.project.project_nature = v; })} options={visibleCodes(ov, "project_nature", enums.projectNature, p.project_nature).map((v) => [v, v === "UNKNOWN" ? NOT_KNOWN : answerText(ov, "project_nature", v, labels[v])])} /></label>],
      ["occupied_site", <label>{fieldLabel(ov, "occupied_site", "Site occupé")}<FeasFieldPencil fieldKey="occupied_site" code={p.occupied_site} label={fieldLabel(ov, "occupied_site", "Site occupé")} options={[{ code: "TRUE", label: "Oui" }, { code: "FALSE", label: "Non" }, { code: "UNKNOWN", label: NOT_KNOWN }]} projectId={id} /><TriState overrides={ov} fieldKey="occupied_site" value={p.occupied_site} disabled={!editable} label={fieldLabel(ov, "occupied_site", "Site occupé")} data-canon-field="project.occupied_site" onChange={(v) => update((s) => { s.project.occupied_site = v; })} /></label>],
      ["building_type", <label><FieldTitle ov={ov} fieldKey="building_type" standard="Destination du bâtiment" id={id} /><select data-canon-driver="building_type" disabled={!editable} value={p.cadrage_drivers?.building_type || "UNKNOWN"} onChange={(e) => update((s) => { (s.project.cadrage_drivers ||= newDrivers()).building_type = e.target.value; })}>{Object.entries(BUILDING_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>],
      ["target_date", <label><FieldTitle ov={ov} fieldKey="target_date" standard="Échéance souhaitée de livraison" id={id} type="date" /> (facultative)<input type="date" data-canon-field="project.target_date" disabled={!editable} value={p.target_date || ""} onChange={(e) => update((s) => { s.project.target_date = e.target.value || null; })} /></label>],
      ["programme_summary", <label><FieldTitle ov={ov} fieldKey="programme_summary" standard="Programme / besoin principal" id={id} /><textarea data-canon-programme rows={3} disabled={!editable} value={p.programme_summary || ""} onChange={(e) => update((s) => { s.project.programme_summary = e.target.value || null; })} /></label>],
    ].filter(([key]) => asked(ov, key, requiredGetters(state)[key])), moves, dnd)}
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
const COMPLEMENT_GROUPS = [
  ["Projet et exploitation", [["buildings", "Nombre de bâtiments", "number"], ["capacity", "Capacité / effectif cible", "text"], ["basement", "Sous-sol présent", "tri"], ["activity", "Maintien de l’activité pendant les travaux", "tri"], ["zones", "Zones / secteurs du projet", "text"], ["phasing", "Phasage / interventions par étapes", "textarea"]]],
  ["Site et terrain", [["parcel_area_m2", "Surface de la parcelle (m²)", "number"], ["access", "Accès au site / contraintes d’accès", "text"], ["delivery", "Livraisons / approvisionnement", "text"], ["work_hours", "Horaires / plages d’intervention", "text"], ["footprint", "Emprise disponible pour le chantier", "text"], ["servitudes", "Servitudes / contraintes du site", "text"]]],
  ["Existant et diagnostics", [["lead", "Plomb", "tri"], ["pollution", "Pollution / sols pollués", "tri"], ["existing_plans", "Plans de l’existant disponibles", "tri"], ["existing_condition", "État général de l’existant", "text"]]],
  ["Réglementaire et calendrier", [["heritage", "Contrainte patrimoniale / ABF", "tri"], ["flood", "Risque inondation / PPRI", "tri"], ["start_date", "Date de démarrage cible", "date"], ["duration", "Durée cible / contractuelle", "text"]]],
];

function CanonComplements({ d, update, editable, id, ov }) {
  const c = d.complements || {};
  const set = (key, value) => update((s) => { const drivers = (s.project.cadrage_drivers ||= newDrivers()); (drivers.complements ||= {})[key] = value === "" ? null : value; });
  return <fieldset data-canon-complements><legend>Compléments du cadrage <small>(laissez vide si inconnu)</small></legend>
    {COMPLEMENT_GROUPS.map(([title, all]) => [title, all.filter(([key]) => asked(ov, `complement_${key}`, c[key]))]).filter(([, fields]) => fields.length).map(([title, fields]) => <div key={title} data-canon-complement-group={title}><b className="canon-sub">{title}</b><div className="canon-row">
      {fields.map(([key, label, type]) => <label key={key} className={type === "textarea" ? "wide" : ""}><FieldTitle ov={ov} fieldKey={`complement_${key}`} standard={label} id={id} type={type === "number" ? "number" : undefined} />
        {type === "tri" ? <TriState value={c[key] || "UNKNOWN"} disabled={!editable} label={label} data-canon-complement={key} onChange={(v) => set(key, v)} />
          : type === "textarea" ? <textarea rows={2} disabled={!editable} data-canon-complement={key} value={c[key] || ""} onChange={(e) => set(key, e.target.value)} />
          : type === "number" ? <input type="number" min="0" disabled={!editable} data-canon-complement={key} value={asInput(c[key])} onChange={(e) => set(key, toNum(e.target.value))} />
          : <input type={type === "date" ? "date" : "text"} disabled={!editable} data-canon-complement={key} value={c[key] || ""} onChange={(e) => set(key, e.target.value)} />}
      </label>)}</div></div>)}
  </fieldset>;
}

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
    <CanonComplements d={d} update={update} editable={editable} id={id} ov={ov} />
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
function FieldTitle({ ov, fieldKey, standard, id, type = "text" }) {
  const text = fieldLabel(ov, fieldKey, standard);
  return <>{text}<FeasFieldPencil fieldKey={fieldKey} label={text} type={type} options={[]} projectId={id} /></>;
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
  </section>;
}

const REGULATORY = [["planning_constraints", "Urbanisme"], ["heritage_constraints", "Patrimoine"], ["environmental_constraints", "Environnement"], ["operational_constraints", "Exploitation"]];
function CanonRegulatory({ state, update, editable, id }) {
  const ov = useFeasOverrides(id);
  return <section className="canon-card" data-canon-regulatory><h3>Contraintes réglementaires et d’exploitation</h3>
    <p className="muted">Quatre catégories distinctes ; rien n’est déduit de la nature du projet.</p>
    {REGULATORY.filter(([key]) => asked(ov, key, state.site_and_regulatory[key])).map(([key, label]) => <label key={key}><FieldTitle ov={ov} fieldKey={key} standard={label} id={id} /> <small>(une par ligne)</small><textarea rows={2} disabled={!editable} data-canon-regulatory-field={key} value={(state.site_and_regulatory[key] || []).join("\n")} onChange={(e) => update((s) => { s.site_and_regulatory[key] = lines(e.target.value); })} /></label>)}
  </section>;
}

function CanonFramework({ state, update, editable, id }) {
  const f = state.financial_framework, ov = useFeasOverrides(id);
  return <section className="canon-card canon-budget" data-canon-framework><h3>Cadre financier</h3>
    <div className="canon-ceiling" data-canon-ceiling><b>Budget travaux annoncé</b> <small>Repère de comparaison : il ne crée aucun coût et n’est pas une estimation.</small>
      {asked(ov, "budget_ceiling_eur", f.budget_ceiling_eur) && <label><FieldTitle ov={ov} fieldKey="budget_ceiling_eur" standard="Montant du budget travaux (€ HT)" id={id} type="number" /> — facultatif<input type="number" min="0" disabled={!editable} data-canon-field="financial_framework.budget_ceiling_eur" value={asInput(f.budget_ceiling_eur)} onChange={(e) => update((s) => { s.financial_framework.budget_ceiling_eur = toNum(e.target.value); })} /></label>}
      {asked(ov, "budget_source", f.budget_ceiling_source_refs) && <label><FieldTitle ov={ov} fieldKey="budget_source" standard="Source du montant" id={id} /><input disabled={!editable} value={(f.budget_ceiling_source_refs || []).join(", ")} onChange={(e) => update((s) => { s.financial_framework.budget_ceiling_source_refs = e.target.value.split(",").map((x) => x.trim()).filter(Boolean); })} /></label>}</div>
    {asked(ov, "funding_constraints", f.funding_constraints) && <label><FieldTitle ov={ov} fieldKey="funding_constraints" standard="Contraintes de financement" id={id} /> <small>(une par ligne)</small><textarea rows={2} disabled={!editable} value={(f.funding_constraints || []).join("\n")} onChange={(e) => update((s) => { s.financial_framework.funding_constraints = lines(e.target.value); })} /></label>}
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
const APPLICABILITY_LABEL = { AUTO_INCLUDED: "Inclus automatiquement", SUGGESTED: "Suggéré", USER_ADDED: "Ajouté par le MOE", USER_EXCLUDED: "Exclu par le MOE", TO_RECONSIDER: "À reconsidérer" };
const PROVENANCE_CLASS = { NONE: "none", USER: "user", CLIENT_HISTORY: "history", AGENCY_CURATED: "agency", STANDARD_REGIONAL: "standard", REFERENCE_EXTERNAL: "external" };
const eur = (v) => (v === null || v === undefined ? null : `${Math.round(v).toLocaleString("fr-FR")} €`);
const range = (c) => (c.amount_eur !== null && c.amount_eur !== undefined ? eur(c.amount_eur) : c.min_eur !== null && c.max_eur !== null && c.min_eur !== undefined ? `${eur(c.min_eur)} – ${eur(c.max_eur)}` : "à chiffrer");
const unitEur = (v) => (v === null || v === undefined ? null : Number.isInteger(v) ? eur(v) : `${v.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €`);
const UNIT_LABEL = { "m²_affecté": "m²", "m²_emprise": "m² d’emprise", "m²_façade": "m² de façade", "m²_SDP": "m² SDP", "m²_baie": "m² de baies", "m²_toiture": "m² de toiture", "m²_ext": "m² extérieur", "m²_habitable": "m² habitables" };
/** Les unités internes ne sont jamais montrées au MOE (« m²_affecté » → « m² »). */
const unitLabel = (unit) => UNIT_LABEL[unit] || String(unit || "u").replace(/_.+$/, "");
const unitRange = (p) => (p.unit_price_eur === null || p.unit_price_eur === undefined ? "—" : p.min_unit_price_eur !== null && p.max_unit_price_eur !== null && p.min_unit_price_eur !== undefined ? `${eur(p.min_unit_price_eur)} – ${eur(p.max_unit_price_eur)} (central ${eur(p.unit_price_eur)})` : eur(p.unit_price_eur));

/** Estimation V2.4 : UNE seule liste de postes (automatiques et manuels ensemble). Un poste généré du cadrage n'a pas de section à part : sa provenance est une phrase (« Pourquoi ce poste ? »).
 *  Un poste existe même sans prix ; le prix standard Normandie n'est appliqué que sur demande, dans son périmètre, et reste « indicatif ». */
const emptyPricing = () => ({ source_type: "NONE", unit_price_eur: null, min_unit_price_eur: null, max_unit_price_eur: null, standard_price_id: null, region: null, department: null, economic_base_month: null, confidence: "NONE", provenance_label: "À chiffrer", source_refs: [], disclaimer: null });
function recompute(c) {
  const q = c.quantity, pu = c.pricing?.unit_price_eur;
  if (q !== null && q !== undefined && pu !== null && pu !== undefined) {
    c.amount_eur = Math.round(q * pu * 100) / 100;
    if (c.pricing.source_type === "USER") { c.min_eur = null; c.max_eur = null; } else { c.min_eur = c.pricing.min_unit_price_eur != null ? Math.round(q * c.pricing.min_unit_price_eur * 100) / 100 : null; c.max_eur = c.pricing.max_unit_price_eur != null ? Math.round(q * c.pricing.max_unit_price_eur * 100) / 100 : null; }
    c.origin = "DERIVED"; c.formula = `montant = quantité (${q}) × prix unitaire (${pu})`;
  }
}

/** FEAS-01 : prix proposé par la bibliothèque (référence conservée sur le poste : une mise à jour future de la bibliothèque ne modifie jamais l'estimation existante). Le prix reste modifiable : il devient alors « prix projet ». */
const libPricing = (lib) => ({ ...emptyPricing(), source_type: "STANDARD_REGIONAL", unit_price_eur: lib.unit_price_eur, standard_price_id: lib.price_reference_id, region: "Normandie", economic_base_month: "2026-01", confidence: "MEDIUM", provenance_label: "Prix standard Normandie — référence 2026", disclaimer: "Prix budgétaire destiné aux études de faisabilité. À confirmer lors de la consultation des entreprises." });
function ServiceLibraryModal({ id, onPick, onFree, onClose }) {
  const [q, setQ] = useState(""), [family, setFamily] = useState(""), [data, setData] = useState({ families: [], items: [] });
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => apiFetch(`/cctps/${id}/feasibility/canonical/service-library?q=${encodeURIComponent(q)}${family ? `&family=${family}` : ""}`).then((r) => live && setData(r)).catch(() => {}), 150);
    return () => { live = false; clearTimeout(t); };
  }, [id, q, family]);
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 140, background: "rgba(13,30,24,.52)", display: "grid", placeItems: "center", padding: 18 }} data-service-library role="dialog" aria-label="Ajouter un poste" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div style={{ background: "var(--surface, #fff)", color: "inherit", borderRadius: 12, padding: 18, maxWidth: 640, width: "92vw", maxHeight: "85vh", overflow: "auto" }}>
        <h3>Rechercher une prestation</h3>
        <input autoFocus data-service-search value={q} onChange={(e) => setQ(e.target.value)} placeholder="Porte sectionnelle, flocage, résine…" style={{ width: "100%" }} />
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "8px 0" }}>
          <button type="button" className={!family ? "" : "secondary"} data-service-family="" onClick={() => setFamily("")}>Tous</button>
          {data.families.map((f) => <button key={f.id} type="button" className={family === f.id ? "" : "secondary"} data-service-family={f.id} onClick={() => setFamily(f.id)}>{f.label}</button>)}
        </div>
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {data.items.map((it) => { const ref = it.price_references[0]; return (
            <li key={it.variant_id}>
              <button type="button" className="secondary" data-service-item={it.variant_id} style={{ width: "100%", textAlign: "left", marginBottom: 6 }} onClick={() => onPick({ ...it, price_reference_id: ref.price_reference_id, unit_price_eur: ref.unit_price_eur })}>
                <strong>{it.label}</strong><br /><small>{it.family_label} · {eur(ref.unit_price_eur)} HT / {it.unit} · Référence Normandie {ref.reference_year}</small>
              </button>
            </li>); })}
          {!data.items.length && <li><small>Aucune prestation ne correspond. Vous pouvez créer un poste libre.</small></li>}
        </ul>
        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 10 }}>
          <button type="button" className="secondary" data-service-free onClick={onFree}>+ Créer un poste libre</button>
          <button type="button" className="secondary" data-service-close onClick={onClose}>Fermer</button>
        </div>
      </div>
    </div>);
}

/** 1104 : saisie d'un prix dans la cellule, avec sa portée. Quitter la saisie enregistre pour ce projet seulement ; l'agence n'est jamais modifiée sans choix explicite. */
function PriceEditor({ component, unitText, start, canSave, onSave, onCancel }) {
  const [text, setText] = useState(asInput(start)), [agency, setAgency] = useState(false), done = useRef(false);
  const value = toNum(text), valid = text === "" || value > 0;
  const finish = (save, forAgency = agency) => { if (done.current) return; done.current = true; if (save && valid) onSave(text === "" ? null : value, forAgency && value !== null); else onCancel(); };
  return <div className="est-price-editor" tabIndex={-1} data-feas-price-editor onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) finish(true); }}
    onKeyDown={(event) => { if (event.key === "Escape") finish(false); else if (event.key === "Enter" && event.target.tagName === "INPUT") { event.preventDefault(); finish(true); } }}>
    <label><input type="number" min="0" step="any" autoFocus aria-label="Prix unitaire" data-feas-unit-price value={text} placeholder="Renseigner un prix" onFocus={(event) => event.target.select()} onChange={(event) => setText(event.target.value)} /> €/{unitText}</label>
    {component.quantity != null && value > 0 && <small data-feas-price-preview>Total : {eur(Math.round(component.quantity * value * 100) / 100)}</small>}
    {canSave && component.catalog_component_id && <span role="radiogroup" aria-label="Portée du prix">
      <label><input type="radio" name={`scope-${component.id}`} data-feas-scope="project" checked={!agency} onChange={() => setAgency(false)} /> Uniquement pour ce projet</label>
      <label><input type="radio" name={`scope-${component.id}`} data-feas-scope="agency" checked={agency} onChange={() => setAgency(true)} /> Aussi dans ma bibliothèque agence</label></span>}
    {!valid && <small className="warn" role="alert">Le prix doit être supérieur à 0.</small>}
    <span><button type="button" className="est-save" data-feas-price-save disabled={!valid} onClick={() => finish(true)}>Enregistrer</button> <button type="button" className="link-button" onClick={() => finish(false)}>Annuler</button></span>
  </div>;
}

function EstimateTable({ id, state, scenario, index, update, editable, replace, settle, enums, labels }) {
  const [drawer, setDrawer] = useState(null), [refs, setRefs] = useState([]), [department, setDepartment] = useState(""), [pick, setPick] = useState({ id: "", value: "CENTRAL" }), [msg, setMsg] = useState(""), [fail, setFail] = useState(""), [openRow, setOpenRow] = useState("");
  const comps = scenario.cost_components || [];
  const [suggest, setSuggest] = useState(null), [canSaveAgency, setCanSaveAgency] = useState(false), [editPrice, setEditPrice] = useState(""), [editQty, setEditQty] = useState(""), [selRow, setSelRow] = useState("");
  // meilleur prix compatible de chaque poste : demandé au serveur dès l'ouverture (agence > historique > standard publié > benchmark), jamais appliqué sans acceptation
  const suggestKey = comps.map((c) => `${c.id}:${c.unit}:${c.pricing?.unit_price_eur ?? ""}:${c.applicability_status}`).join("|");
  useEffect(() => {
    let live = true;
    apiFetch(`/cctps/${id}/feasibility/canonical/price-suggestions${department ? `?department=${department}` : ""}`).then((result) => { if (!live) return; setSuggest(result.suggestions || {}); setCanSaveAgency(Boolean(result.canSaveAgency)); if (!department && result.department) setDepartment(result.department); }).catch(() => { if (live) setSuggest({}); });
    return () => { live = false; };
  }, [id, department, suggestKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = comps.filter((c) => c.applicability_status !== "USER_EXCLUDED");
  const priced = active.filter((c) => c.amount_eur !== null && c.amount_eur !== undefined || (c.min_eur != null && c.max_eur != null));
  const macro = active.filter((c) => c.category === "ALLOWANCE" && c.amount_eur != null), detail = active.filter((c) => c.category !== "ALLOWANCE" && c.amount_eur != null);
  const total = !macro.length || !detail.length ? active.reduce((sum, c) => sum + (c.amount_eur || 0), 0) : null;
  const complete = active.length > 0 && priced.length === active.length && active.every((c) => c.amount_eur != null);
  const act = async (fn) => { setFail(""); setMsg(""); try { await settle(); await fn(); } catch (e) { setFail(errorText(e)); } };
  const setStatus = (c, status, reason = null) => act(async () => { await api231(id, "components/applicability", "POST", { scenario_id: scenario.id, cost_component_id: c.id, status, reason }); replace(await getCanonicalState(id)); });
  const openPrice = (c) => act(async () => {
    setDrawer(c.id); setPick({ id: "", value: "CENTRAL" });
    const q = new URLSearchParams({ component_id: c.catalog_component_id, ...(department ? { department } : {}), unit: c.unit || "" });
    setRefs((await apiFetch(`/cctps/${id}/feasibility/canonical/price-references?${q}`)).references);
  });
  const applyPrice = (c) => act(async () => { await api231(id, "price-references/apply", "POST", { scenario_id: scenario.id, cost_component_id: c.id, standard_price_id: pick.id, selected_value: pick.value, department: department || null }); replace(await getCanonicalState(id)); setDrawer(null); setMsg("Prix appliqué : fourchette de faisabilité indicative, à confirmer par un chiffrage."); });
  const useSuggestion = (c) => act(async () => { await api231(id, "price-suggestions/accept", "POST", { scenario_id: scenario.id, cost_component_id: c.id, department: department || null }); replace(await getCanonicalState(id)); setMsg("Prix retenu : fourchette de faisabilité indicative, à confirmer par un chiffrage."); });
  // un seul prix agence par poste : s'il existe déjà, il est mis à jour et son historique est conservé
  const saveForAgency = (c, price = c.pricing?.unit_price_eur) => act(async () => {
    const same = price === c.pricing?.unit_price_eur ? c.pricing : {};
    const body = { unit_price_eur: price, min_unit_price_eur: same.min_unit_price_eur ?? null, max_unit_price_eur: same.max_unit_price_eur ?? null, economic_date: new Date().toISOString().slice(0, 7), note: `Enregistré depuis la faisabilité « ${scenario.label} »` };
    const found = (await apiFetch(`/economics/agency-references?${new URLSearchParams({ granularity: "FEASIBILITY", item_key: c.catalog_component_id })}`)).references.find((ref) => ref.source_type === "CURATED" && !ref.scope_signature);
    if (found) await apiFetch(`/economics/agency-references/${found.agency_price_reference_id}`, { method: "PATCH", body: JSON.stringify(body) });
    else await apiFetch("/economics/agency-references", { method: "POST", body: JSON.stringify({ item_key: c.catalog_component_id, granularity: "FEASIBILITY", unit: c.unit, ...body }) });
    setMsg(`Prix enregistré dans votre bibliothèque agence${found ? ` (il remplace ${unitEur(found.unit_price_eur)}, conservé dans l’historique)` : ""}. Il sera proposé en premier sur vos prochains projets.`);
  });
  const edit = (j, mutate) => update((s) => { const c = s.scenarios[index].cost_components[j]; mutate(c); });
  const setQty = (j, v) => edit(j, (c) => { c.cadrage_basis = ""; c.quantity = toNum(v); c.quantity_origin = c.quantity === null ? "UNKNOWN" : "USER"; c.quantity_formula = null; c.quantity_inputs = {}; recompute(c); });
  // d'où l'on est parti quand le prix est personnalisé : le prix retenu ou proposé juste avant
  const initialOf = (c) => { const p = c.pricing || {}, s = suggest?.[c.id]; return p.initial || (p.unit_price_eur != null && p.source_type !== "USER" ? { label: SOURCE_TEXT[p.source_type] || p.provenance_label, unit_price_eur: p.unit_price_eur } : p.unit_price_eur == null && s ? { label: SUGGEST_TEXT[s.level], unit_price_eur: s.unit_price_eur } : null); };
  const savePrice = (c, j, value, forAgency) => { setEditPrice(""); if (value !== (c.pricing?.unit_price_eur ?? null)) setPU(j, value); if (forAgency) saveForAgency(c, value); else if (value !== null && value !== c.pricing?.unit_price_eur) setMsg("Prix enregistré pour ce projet uniquement. Les totaux sont à jour."); };
  const setPU = (j, v) => edit(j, (c) => { const pu = toNum(v); c.pricing = { ...emptyPricing(), source_type: pu === null ? "NONE" : "USER", unit_price_eur: pu, provenance_label: pu === null ? "À chiffrer" : "Prix saisi", ...(pu !== null && initialOf(c) ? { initial: initialOf(c) } : {}) }; if (pu === null) { c.amount_eur = null; c.min_eur = null; c.max_eur = null; } recompute(c); });
  const setTotal = (j, v) => edit(j, (c) => { c.amount_eur = toNum(v); if (c.amount_eur !== null) { c.origin = "USER"; c.formula = null; } });
  const justAdded = useRef(null);   // poste qui vient d'être ajouté : son libellé prend le focus, texte sélectionné, pour saisir la prestation sans rien effacer
  const addPost = (lib = null) => update((s) => { const postId = uid("CC"); justAdded.current = postId; s.scenarios[index].cost_components.push(newPost(postId, lib)); });
  const [libOpen, setLibOpen] = useState(false);
  // bordereau économique : lecture Poste → Quantité → Prix → Total → État ; provenance associée au prix, valeurs présentées comme du texte (édition au clic), actions regroupées sous ⋯
  const SOURCE_TEXT = { USER: "Saisi par vous", AGENCY_CURATED: "Standard agence", CLIENT_HISTORY: "Historique", STANDARD_REGIONAL: "Standard Calepin", REFERENCE_EXTERNAL: "Benchmark" };
  const SUGGEST_TEXT = { AGENCY_CURATED: "Standard agence", CLIENT_HISTORY: "Historique", STANDARD_NORMANDIE: "Standard Calepin", REFERENCE_EXTERNAL: "Benchmark" };
  const proposedCount = active.filter((c) => c.pricing?.unit_price_eur == null && suggest?.[c.id]).length;
  const excludedCount = comps.length - active.length;
  const toComplete = active.filter((c) => c.amount_eur == null && !(c.min_eur != null && c.max_eur != null)).length;
  const stateOf = (c, sug) => (c.applicability_status === "USER_EXCLUDED" ? ["EXCLUDED", "Exclu"] : c.amount_eur != null || (c.min_eur != null && c.max_eur != null) ? ["PRICED", c.pricing?.source_type === "USER" ? "Prix personnalisé" : "Prix retenu"] : sug ? ["PROPOSED", sug.level === "AGENCY_CURATED" ? "Standard agence proposé" : "Prix indicatif"] : ["TO_PRICE", c.pricing?.unit_price_eur != null ? "Quantité manquante" : "À chiffrer"]);
  const sumRetained = active.reduce((sum, c) => sum + (c.amount_eur || 0), 0), anyRetained = active.some((c) => c.amount_eur != null);
  const lows = active.filter((c) => c.amount_eur != null), rangeLow = lows.reduce((sum, c) => sum + (c.min_eur ?? c.amount_eur), 0), rangeHigh = lows.reduce((sum, c) => sum + (c.max_eur ?? c.amount_eur), 0);
  const k = (v) => `${Math.round(v / 1000).toLocaleString("fr-FR")} k€`;
  return <div data-feas-generated data-canon-components data-scenario={scenario.id}>
    <div className="est-header" data-feas-kpis><h4>Première estimation</h4>
      <p className="canon-kpis"><span data-kpi="applicable"><b>{active.length}</b> poste{active.length > 1 ? "s" : ""}</span> · <span data-kpi="priced"><b>{priced.length}</b> chiffré{priced.length > 1 ? "s" : ""}</span> · <span data-kpi="proposed"><b>{proposedCount}</b> prix proposé{proposedCount > 1 ? "s" : ""}</span> · <span data-kpi="unpriced"><b>{toComplete}</b> à compléter</span>
        {excludedCount > 0 && <> · <span data-kpi="excluded"><b>{excludedCount}</b> exclu{excludedCount > 1 ? "s" : ""}</span></>}{" · "}<span data-kpi="confirm"><b>{active.filter((c) => ["SUGGESTED", "TO_RECONSIDER"].includes(c.applicability_status)).length}</b> à confirmer</span></p>
      {anyRetained && <p className="est-current" data-feas-current>{complete && total !== null ? <b data-feas-total-central>{eur(total)} HT</b> : <><b data-feas-total-partial>{eur(sumRetained)} HT</b> <small>estimation actuelle (partielle : {toComplete} poste{toComplete > 1 ? "s" : ""} à compléter)</small></>}
        {rangeHigh > rangeLow && <small className="est-range"> Fourchette : {k(rangeLow)}–{k(rangeHigh)} HT</small>}</p>}</div>
    <label className="canon-dept">Département (pour les prix standard)<select data-feas-department value={department} onChange={(e) => setDepartment(e.target.value)}><option value="">—</option>{["14", "27", "50", "61", "76"].map((d) => <option key={d} value={d}>{d}</option>)}{department && !["14", "27", "50", "61", "76"].includes(department) && <option value={department}>{department} (hors Normandie)</option>}</select></label>
    {msg && <div className="ok" role="status" data-feas-msg>{msg}</div>}{fail && <div className="err" role="alert" data-feas-fail>{fail}</div>}
    {!comps.length ? <div className="canon-framework-note" data-feas-no-generated>Aucun poste pour l’instant : renseignez le cadrage (travaux envisagés) ou ajoutez un poste.</div>
      : <div className="table-scroll"><table className="canon-table est-table est-clean" data-feas-generated-table><thead><tr><th>Poste</th><th>Quantité</th><th>Prix unitaire</th><th>Total HT</th><th>État</th><th aria-label="Actions" /></tr></thead>
        <tbody>{comps.flatMap((c, j) => { const p = c.pricing || emptyPricing(); const excluded = c.applicability_status === "USER_EXCLUDED"; const auto = Boolean(c.catalog_component_id); const open = openRow === c.id; const selected = selRow === c.id;
          const retained = p.unit_price_eur != null, sug = !retained && !excluded ? suggest?.[c.id] : null, [stateKey, stateLabel] = stateOf(c, sug);
          const unitText = unitLabel(c.unit);
          const proposedTotal = sug && c.quantity != null ? Math.round(c.quantity * sug.unit_price_eur) : null;
          const row = <tr key={c.id} data-feas-component={c.catalog_component_id || "MANUAL"} data-canon-component={c.id} data-value-type={c.value_type} data-applicability={c.applicability_status} data-feas-state={stateKey} data-selected={selected ? "true" : undefined} className={`${excluded ? "excluded" : ""} ${selected ? "selected" : ""}`} onClick={() => setSelRow(selected ? "" : c.id)}>
            <td><b>{c.label}</b>{(c.generation_rule_ids || []).length > 0 && <span onClick={(e) => e.stopPropagation()}><InlinePersonalizationTrigger onOpen={() => window.dispatchEvent(new CustomEvent("calepin:inline-personalize", { detail: { entityType: "feas_issue", entityId: String(c.generation_rule_ids[0]).split("#")[0], projectId: id } }))} /></span>}{!auto && editable && <input className="est-label-edit" aria-label="Libellé" disabled={excluded} value={c.label} placeholder="Nom de la prestation" autoFocus={justAdded.current === c.id} ref={(node) => { if (node && justAdded.current === c.id) { justAdded.current = null; node.focus(); node.select(); } }} onFocus={(e) => { if (e.target.value === "Nouveau poste") e.target.select(); }} onClick={(e) => e.stopPropagation()} onChange={(e) => edit(j, (x) => { x.label = e.target.value; })} />}
              {!auto && <div onClick={e => e.stopPropagation()}>
                <select aria-label="Base de quantité du cadrage" disabled={!editable || excluded || c.quantity_origin === "SOURCE"} value={c.cadrage_basis || ""} onChange={e => edit(j, x => { x.cadrage_basis = e.target.value; x.quantity_origin = "UNKNOWN"; x.quantity = null; x.quantity_inputs = {}; x.quantity_formula = null; x.amount_eur = x.min_eur = x.max_eur = null; })}>
                  <option value="">Quantité manuelle</option>
                  {["m²","m2"].includes(c.unit) && <><option value="existing_floor_area_m2">Surface existante</option><option value="parcel_area_m2">Surface de parcelle</option></>}
                  {["u","pers","personne"].includes(c.unit) && <option value="capacity">Effectif cible</option>}
                </select>
                {state.project.cadrage_drivers?.complements?.zones && <select aria-label="Zone du poste" disabled={!editable || excluded} value={c.zone || ""} onChange={e => edit(j, x => { x.zone = e.target.value; })}><option value="">Sans zone</option>{String(state.project.cadrage_drivers.complements.zones).split(/[;,\n]/).map(z => z.trim()).filter(Boolean).map(z => <option key={z}>{z}</option>)}</select>}
              </div>}
              <small data-feas-why className="est-origin" title={c.trigger_refs?.length ? whyText(c.trigger_refs) : undefined}>{c.trigger_refs?.length ? "Issu du cadrage" : auto ? "" : "Ajouté manuellement"}{["SUGGESTED", "TO_RECONSIDER"].includes(c.applicability_status) && <span className="est-confirm" data-feas-to-confirm> · à confirmer</span>}</small></td>
            <td className="est-qty" onClick={(e) => e.stopPropagation()}>{editQty === c.id ? <span className="est-edit"><input type="number" min="0" step="any" autoFocus aria-label="Quantité" data-feas-qty disabled={!editable || excluded} defaultValue={asInput(c.quantity)} onBlur={(e) => { setQty(j, e.target.value); setEditQty(""); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditQty(""); }} /> <small>{unitText}</small></span>
                : <button type="button" className="est-value" data-feas-qty-text disabled={!editable || excluded} onClick={() => setEditQty(c.id)} title={editable && !excluded ? "Cliquer pour modifier" : undefined}>{c.quantity != null ? <>{c.quantity.toLocaleString("fr-FR")} <small>{unitText}</small></> : <span className="est-missing">À renseigner</span>}</button>}
              {c.quantity_origin === "DERIVED" && <small title={c.quantity_formula} className="est-derived"> calculée</small>}</td>
            <td className="est-price" data-feas-price-cell onClick={(e) => e.stopPropagation()}>
              {editPrice === c.id && editable && !excluded ? <PriceEditor component={c} unitText={unitText} start={p.unit_price_eur} canSave={canSaveAgency} onSave={(value, forAgency) => savePrice(c, j, value, forAgency)} onCancel={() => setEditPrice("")} />
                : retained ? <><button type="button" className="est-value est-main" data-feas-price-text disabled={!editable || excluded} onClick={() => setEditPrice(c.id)} title={editable && !excluded ? "Cliquer pour modifier" : undefined}><b data-feas-price-value>{unitEur(p.unit_price_eur)}/{unitText}</b></button>
                    <small className="est-sub" data-feas-provenance={p.source_type || "NONE"} title={p.disclaimer || p.provenance_label || ""}>{p.source_type === "USER" ? `Saisi par vous${p.initial ? ` · au départ ${unitEur(p.initial.unit_price_eur)}, ${p.initial.label}` : ""}` : `Retenu · ${SOURCE_TEXT[p.source_type] || p.provenance_label}`}</small>
                    {p.min_unit_price_eur != null && p.max_unit_price_eur != null && <small className="est-sub est-range">{unitEur(p.min_unit_price_eur)}–{unitEur(p.max_unit_price_eur)} · indicatif</small>}{p.confidence === "LOW" && <small className="est-sub warn" data-feas-low>confiance faible</small>}
                    {editable && !excluded && <button type="button" className="est-use" data-feas-price-edit onClick={() => setEditPrice(c.id)}>Modifier</button>}</>
                : sug ? <><button type="button" className="est-value est-main" data-feas-price-text disabled={!editable} onClick={() => setEditPrice(c.id)} title="Cliquer pour saisir votre propre prix"><b data-feas-suggestion data-suggestion-level={sug.level}>{unitEur(sug.unit_price_eur)}/{unitText}</b></button> <span className={`est-tag ${sug.level === "AGENCY_CURATED" ? "agency" : ""}`} data-feas-price-tag>{sug.level === "AGENCY_CURATED" ? "Standard agence" : "Prix indicatif"}</span>
                    <small className="est-sub" data-feas-provenance="SUGGESTED" data-feas-badge title={sug.label}>{sug.level === "AGENCY_CURATED" ? "Prix issu de votre bibliothèque agence" : sug.out_of_region ? "Benchmark Normandie · hors région · indicatif" : `${SUGGEST_TEXT[sug.level]} · indicatif`}</small>
                    {sug.min_unit_price_eur != null && sug.max_unit_price_eur != null && <small className="est-sub est-range">Fourchette{sug.level === "AGENCY_CURATED" ? "" : " indicative"} : {unitEur(sug.min_unit_price_eur)}–{unitEur(sug.max_unit_price_eur)}/{unitText}</small>}
                    {["STANDARD_NORMANDIE", "REFERENCE_EXTERNAL"].includes(sug.level) && <small className="est-sub" data-feas-no-agency>Aucun prix agence pour ce poste : à vérifier et à adapter à votre opération.</small>}
                    {sug.standard_alternative && <small className="est-sub est-range" data-feas-standard-alt>Standard Calepin : {unitEur(sug.standard_alternative.unit_price_eur)}/{unitText}</small>}
                    {editable && <span className="est-price-actions"><button type="button" className="est-use" data-feas-use-suggestion onClick={() => useSuggestion(c)} title={`Utiliser ${unitEur(sug.unit_price_eur)}/${unitText}`}>Utiliser</button> <button type="button" className="est-use" data-feas-price-edit onClick={() => setEditPrice(c.id)}>Modifier</button></span>}</>
                : <>{auto && suggest && !excluded && <small className="est-sub" data-feas-no-price>Aucun prix de référence disponible</small>}<button type="button" className="est-value est-tochiffrer" data-feas-provenance="NONE" data-feas-price-text disabled={!editable || excluded} onClick={() => setEditPrice(c.id)}>{editable && !excluded ? "Renseigner un prix" : "À chiffrer"}</button></>}</td>
            <td className="est-total" data-feas-total>{c.quantity != null && retained ? range(c) : proposedTotal != null ? <span title="Calcul basé sur le prix proposé." data-feas-total-proposed>≈ {eur(proposedTotal)}</span> : c.amount_eur != null ? eur(c.amount_eur) : "—"}</td>
            <td><span className={`est-state st-${stateKey}`} data-feas-state-badge>{stateLabel}</span>{c.user_override_reason && <small className="est-sub"> {c.user_override_reason}</small>}</td>
            <td className="est-actions" onClick={(e) => e.stopPropagation()}>{editable && <details className="row-menu" data-feas-menu><summary aria-label="Actions du poste">⋯</summary><div className="row-menu-list" role="menu">
              <button type="button" role="menuitem" data-feas-modify onClick={() => setOpenRow(open ? "" : c.id)}>{open ? "Fermer la modification" : "Modifier"}</button>
              {auto && !excluded && <button type="button" role="menuitem" data-feas-price onClick={() => openPrice(c)}>Voir les références de prix</button>}
              {c.applicability_status === "SUGGESTED" && <button type="button" role="menuitem" data-feas-accept onClick={() => setStatus(c, "USER_ADDED")}>Confirmer le poste</button>}
              {excluded ? <button type="button" role="menuitem" data-feas-reinclude onClick={() => setStatus(c, "USER_ADDED")}>Réintégrer</button> : auto && <button type="button" role="menuitem" data-feas-exclude onClick={() => setStatus(c, "USER_EXCLUDED", "Exclu par le MOE")}>Exclure</button>}
              {auto && retained && !excluded && canSaveAgency && <button type="button" role="menuitem" data-feas-save-agency onClick={() => saveForAgency(c)}>Enregistrer dans ma bibliothèque agence</button>}
              {!auto && <button type="button" role="menuitem" data-canon-remove-component onClick={() => update((s) => { s.scenarios[index].cost_components.splice(j, 1); })}>Supprimer</button>}</div></details>}</td></tr>;
          const detailRow = open ? <tr key={`${c.id}-detail`} data-feas-detail-row><td colSpan={6}><div className="canon-row">
            <label>Montant (€ HT)<input type="number" min="0" aria-label="Montant" data-feas-amount disabled={!editable || excluded} value={asInput(c.amount_eur)} onChange={(e) => setTotal(j, e.target.value)} /></label>
            <label>Type de valeur<select aria-label="Type de valeur" disabled={!editable} value={c.value_type} onChange={(e) => edit(j, (x) => { x.value_type = e.target.value; })}>{enums.valueType.map((v) => <option key={v} value={v}>{labels[v]}</option>)}</select></label>
            <label>Minimum<input type="number" min="0" aria-label="Minimum" disabled={!editable} value={asInput(c.min_eur)} onChange={(e) => edit(j, (x) => { x.min_eur = toNum(e.target.value); })} /></label>
            <label>Maximum<input type="number" min="0" aria-label="Maximum" disabled={!editable} value={asInput(c.max_eur)} onChange={(e) => edit(j, (x) => { x.max_eur = toNum(e.target.value); })} /></label>
            <label>Origine<select aria-label="Origine" disabled={!editable} value={c.origin} onChange={(e) => edit(j, (x) => { x.origin = e.target.value; })}>{enums.origin.map((v) => <option key={v} value={v}>{v === "UNKNOWN" ? NOT_KNOWN : labels[v]}</option>)}</select></label>
            <label>Source<input aria-label="Source" disabled={!editable} value={(c.source_refs || []).join(", ")} onChange={(e) => edit(j, (x) => { x.source_refs = e.target.value.split(",").map((y) => y.trim()).filter(Boolean); })} /></label>
            <label>Formule<input aria-label="Formule" disabled={!editable || c.origin !== "DERIVED"} placeholder={c.origin === "DERIVED" ? "obligatoire" : "—"} value={c.formula || ""} onChange={(e) => edit(j, (x) => { x.formula = e.target.value || null; })} /></label>
            <button type="button" className="link-button" data-canon-duplicate onClick={() => update((s) => { const copy = { ...structuredClone(s.scenarios[index].cost_components[j]), id: uid("CC"), label: `${c.label} (copie)`, catalog_component_id: null, applicability_status: "USER_ADDED", generation_origin: "USER" }; s.scenarios[index].cost_components.splice(j + 1, 0, copy); })}>Dupliquer</button>
          </div></td></tr> : null;
          return [row, detailRow].filter(Boolean); })}</tbody></table></div>}
    {editable && <button type="button" className="secondary" data-canon-add-component onClick={() => setLibOpen(true)}>+ Ajouter un poste</button>}
    {libOpen && <ServiceLibraryModal id={id} onPick={(lib) => { setLibOpen(false); addPost(lib); }} onFree={() => { setLibOpen(false); addPost(); }} onClose={() => setLibOpen(false)} />}
    {drawer && (() => { const c = comps.find((x) => x.id === drawer); return c && <div className="canon-advanced" data-feas-price-drawer={c.catalog_component_id}><b>Références disponibles</b> pour « {c.label} » ({c.unit}) — indicatif
      {!refs.length ? <p className="muted" data-feas-no-ref>Aucune référence compatible (composant, unité, type de bâtiment, département). Aucun prix n’est appliqué hors de son périmètre.</p>
        : <>{refs.map((r) => <fieldset key={r.source_id} data-feas-ref={r.source_id}><label><input type="radio" name="feas-ref" checked={pick.id === r.source_id} onChange={() => setPick({ id: r.source_id, value: "CENTRAL" })} /> {r.label} — {unitRange(r)} {r.unit}</label>
          <small>{r.display_label} · base {r.economic_date} · confiance {r.confidence}</small></fieldset>)}
          <label>Valeur retenue<select data-feas-value value={pick.value} onChange={(e) => setPick({ ...pick, value: e.target.value })}><option value="MIN">Minimum</option><option value="CENTRAL">Central</option><option value="MAX">Maximum</option></select></label>
          <button type="button" className="primary" data-feas-apply disabled={!pick.id} onClick={() => applyPrice(c)}>Appliquer ce prix</button></>}
      <small className="muted">{refs[0]?.disclaimer || "Fourchette de faisabilité non contractuelle."}</small> <button type="button" className="link-button" onClick={() => setDrawer(null)}>Fermer</button></div>; })()}
    {macro.length > 0 && detail.length > 0 && <p className="canon-derived" data-feas-double-count>Une référence macro et des postes détaillés sont chiffrés : ce sont deux vues du même périmètre, ne les additionnez pas.</p>}
  </div>;
}

const newPost = (postId, lib) => ({ id: postId, label: lib ? lib.label : "Nouveau poste", value_type: "WORKS", amount_eur: null, min_eur: null, max_eur: null, origin: "UNKNOWN", source_refs: [], formula: null, catalog_component_id: null, applicability_status: "USER_ADDED", generation_origin: "USER", generation_rule_ids: [], trigger_refs: [], quantity: null, unit: lib ? lib.unit : "u", quantity_origin: "UNKNOWN", pricing: lib ? libPricing(lib) : emptyPricing(), assumptions: [], ...(lib ? { service_library: { prestation_id: lib.prestation_id, variant_id: lib.variant_id, price_reference_id: lib.price_reference_id, reference_price: lib.unit_price_eur } } : {}) });
const SCENARIO_KINDS = ["NEW_BUILD", "RENOVATION", "EXTENSION", "RESTRUCTURING", "MIXED"];
const newScenario = (s, id) => ({ id, label: `Scénario ${s.scenarios.length + 1}`, kind: SCENARIO_KINDS.includes(s.project.project_nature) ? s.project.project_nature : "OTHER", status: "DRAFT", site_id: null, scope_summary: null, cost_components: [], performance_targets: [], phasing: null, dependency_investigation_ids: [], economic_horizon: null, deconstruction_strategy: null, source_refs: [] });

/** Estimation : choisir ou créer le scénario CANONIQUE (même objet que dans Analyse), puis éditer ses composants de coût. WORKS, TOTAL_OPERATION, REFERENCE_VALUE et ALLOWANCE restent distincts ; aucun total n'est calculé. */
function CanonEstimation({ id, state, update, editable, enums, labels, replace, settle, extra }) {
  const [selected, setSelected] = useState("");
  const current = state.scenarios.find((s) => s.id === (selected || state.scenarios[0]?.id));
  const [libOpen, setLibOpen] = useState(false), asked = useRef(false);
  const createShell = () => { const sid = uid("SC"); update((s) => { s.scenarios.push(newScenario(s, sid)); }); setSelected(sid); };
  // 1084 : le serveur crée « Scénario 1 » dès qu'un poste existe ; un ancien projet sans scénario le reçoit à l'ouverture. Identifiant fixe : jamais deux premiers scénarios.
  useEffect(() => { if (asked.current || !editable || state.scenarios.length || !state.project?.cadrage_drivers) return; asked.current = true; update(() => {}); }, [editable, state, update]);
  const firstPost = (lib) => { setLibOpen(false); update((s) => { if (!s.scenarios.length) s.scenarios.push(newScenario(s, "SC-REF")); s.scenarios[0].cost_components.push(newPost(uid("CC"), lib)); }); };
  const index = current ? state.scenarios.findIndex((s) => s.id === current.id) : -1;
  return <section className="canon-card" data-canon-estimation><h3>Les postes de travaux identifiés et leur première estimation</h3>
    <div className="canon-framework-note" data-canon-ceiling-note>{state.financial_framework.budget_ceiling_source_refs?.length > 0 && <div>Source du budget · {state.financial_framework.budget_ceiling_source_refs.join(", ")}</div>}{state.financial_framework.budget_ceiling_eur !== null ? <>Budget plafond (cadre financier, distinct de l’estimation) : <b>{state.financial_framework.budget_ceiling_eur.toLocaleString("fr-FR")} €</b></> : "Aucun budget plafond renseigné."}</div>
    {!state.scenarios.length ? <div data-canon-no-scenario><p className="muted">Aucun poste identifié pour le moment : renseignez les travaux dans le cadrage, ou ajoutez un poste. Le premier scénario se crée tout seul.</p>{editable && <button type="button" className="secondary" data-canon-add-component onClick={() => setLibOpen(true)}>+ Ajouter un poste</button>}
      {libOpen && <ServiceLibraryModal id={id} onPick={firstPost} onFree={() => firstPost(null)} onClose={() => setLibOpen(false)} />}</div>
      : <>
        <div className="canon-row"><select aria-label="Scénario" data-canon-scenario-select value={current.id} onChange={(e) => setSelected(e.target.value)}>{state.scenarios.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>{editable && <button type="button" className="secondary" data-canon-create-shell onClick={createShell}>Nouveau scénario</button>}</div>
        <EstimateTable id={id} state={state} scenario={current} index={index} update={update} editable={editable} replace={replace} settle={settle} enums={enums} labels={labels} />
        {extra}
        <p className="muted">Une fourchette reste une fourchette (jamais moyennée) ; un montant absent reste « à confirmer » ; aucun total d’opération n’est calculé sans règle explicite.</p>
      </>}
  </section>;
}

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

function CanonDecision({ state, update, editable, enums, labels }) {
  const d = state.decision;
  const set = (key) => (e) => update((s) => { s.decision[key] = e.target.value === "" ? null : e.target.value; });
  return <section className="canon-card" id="feas-canon-decision" data-canon-decision><h3>Décision du MOE</h3>
    <p className="muted">Calepin ne propose ni ne prend aucune décision : elle reste celle du MOE (aucun score ne la modifie).</p>
    <div className="canon-row"><label>Statut<select disabled={!editable} data-canon-decision-status value={d.status} onChange={(e) => update((s) => { s.decision.status = e.target.value; if (e.target.value !== "VALIDATED") s.decision.validated_by_moe = false; })}>{enums.decisionStatus.map((v) => <option key={v} value={v}>{({ UNDECIDED: "Non décidée", PROPOSED: "Proposée", VALIDATED: "Validée" })[v]}</option>)}</select></label>
      <label>Décision<select disabled={!editable} data-canon-decision-type value={d.decision_type || ""} onChange={set("decision_type")}><option value="">—</option>{enums.decisionType.map((v) => <option key={v} value={v}>{labels[v]}</option>)}</select></label>
      <label>Scénario<select disabled={!editable} data-canon-decision-scenario value={d.scenario_id || ""} onChange={set("scenario_id")}><option value="">—</option>{state.scenarios.map((sc) => <option key={sc.id} value={sc.id}>{sc.label}</option>)}</select></label></div>
    {d.status === "VALIDATED" && <Check disabled={!editable} checked={d.validated_by_moe === true} data-canon-moe-validation onChange={(on) => update((s) => { s.decision.validated_by_moe = on; })}>Je valide cette décision en tant que MOE</Check>}
    <label>Justification<textarea rows={2} disabled={!editable} value={d.rationale || ""} onChange={set("rationale")} /></label>
    <label>Conditions et réserves <small>(une par ligne)</small><textarea rows={2} disabled={!editable} value={(d.conditions || []).join("\n")} onChange={(e) => update((s) => { s.decision.conditions = lines(e.target.value); })} /></label>
  </section>;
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

function NoticeBlocks({ blocks }) {
  return blocks.map((b, n) => b.type === "heading" ? <h5 key={n}>{b.text}</h5> : b.type === "table" ? <div key={n} className="notice-table-wrap" data-notice-table>{b.title && <b>{b.title}</b>}<table className="notice-table"><thead><tr>{b.columns.map((c, k) => <th key={k}>{c}</th>)}</tr></thead><tbody>{b.rows.map((row, r) => <tr key={r}>{row.map((cell, k) => k === 0 ? <th key={k} scope="row">{cell}</th> : <td key={k}>{cell}</td>)}</tr>)}</tbody></table></div> : b.type === "list" ? <div key={n}>{b.title && <b>{b.title}</b>}<ul>{b.items.map((x, k) => <li key={k}>{x}</li>)}</ul></div> : <p key={n}>{b.text}</p>);
}

/** Écran Notice : un livrable, pas un outil de debug. En-tête (Aperçu / Exporter), UNE carte « Décision du MOE », puis le document lui-même (six sections, annexes repliées) tenu à jour automatiquement. */
function NoticeScreen({ id, state, update, editable, enums, labels, issues, legacy }) {
  const [result, setResult] = useState(null), [blocked, setBlocked] = useState(null), [error, setError] = useState(""), [sources, setSources] = useState(false), [active, setActive] = useState(null), [saveState, setSaveState] = useState("");
  const activeRef = useRef(null); activeRef.current = active;
  const [moaPreview, setMoaPreview] = useState(false);
  const doc = useRef(null);
  const load = async (mode = "DRAFT") => {
    setError(""); setBlocked(null);
    try { setResult(await canonicalNotice(id, mode, null)); } catch (e) { if (e?.detail?.code === "NOTICE_BLOCKED") { setBlocked(e.detail); } else setError(errorText(e)); }
  };
  useEffect(() => { const timer = setTimeout(() => load("DRAFT"), 250); return () => clearTimeout(timer); }, [id, JSON.stringify(state.decision), JSON.stringify(state.scenarios), JSON.stringify(state.investigations), JSON.stringify(state.financial_framework), JSON.stringify(state.project)]); // eslint-disable-line react-hooks/exhaustive-deps
  const notice = result?.notice;
  const download = async (format) => { setError(""); try { await downloadCanonicalNotice(id, format); } catch (e) { setError(errorText(e)); } };
  // Menu d'export : se referme au clic à l'extérieur ou sur Échap ; une notice incomplète demande confirmation ; un seul export à la fois.
  const exportMenu = useRef(null);
  const [exporting, setExporting] = useState(false);
  const closeExport = () => { if (exportMenu.current) exportMenu.current.open = false; };
  const missingCount = (notice?.readiness?.items || []).filter((item) => !item.ok).length;
  const exportAs = async (format) => {
    closeExport();
    if (exporting) return;
    if (notice?.readiness && !notice.readiness.ready && !window.confirm(`La Notice contient encore ${missingCount} élément${missingCount > 1 ? "s" : ""} à vérifier.\nVoulez-vous tout de même l’exporter ?`)) return;
    setExporting(true);
    try { await download(format); } finally { setExporting(false); }
  };
  useEffect(() => {
    const onDown = (event) => { if (exportMenu.current?.open && !exportMenu.current.contains(event.target)) closeExport(); };
    const onKey = (event) => { if (event.key === "Escape") closeExport(); };
    document.addEventListener("mousedown", onDown); document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, []);
  const saveSection = async (sectionId, text) => { try { await apiFetch(`/cctps/${id}/feasibility/canonical/notice/sections/${sectionId}`, { method: "PUT", body: JSON.stringify({ text }) }); await load("DRAFT"); } catch (e) { setError(errorText(e)); } };
  const reviewSection = async (sectionId, action) => { try { await apiFetch(`/cctps/${id}/feasibility/canonical/notice/sections/${sectionId}/review`, { method: "POST", body: JSON.stringify({ action }) }); await load("DRAFT"); } catch (e) { setError(errorText(e)); } };
  const flat = (section) => section.blocks.flatMap((block) => (block.type === "table" ? [...(block.title ? [block.title] : []), ...block.rows.map((row) => `• ${row.join(" — ")}`)] : block.type === "list" ? [...(block.title ? [block.title] : []), ...block.items.map((item) => `• ${item}`)] : [block.text || ""])).join("\n");
  // Édition directe : un clic dans un paragraphe le rend modifiable ; enregistrement automatique après une courte pause et à la sortie du champ.
  const canEdit = editable && !moaPreview;
  const saveTimer = useRef(null);
  const persist = async (sectionId, text) => {
    setSaveState("saving");
    try { await apiFetch(`/cctps/${id}/feasibility/canonical/notice/sections/${sectionId}`, { method: "PUT", body: JSON.stringify({ text }) }); await load("DRAFT"); setSaveState("saved"); setError(""); }
    catch (e) { setSaveState("error"); setError(`${errorText(e)} Votre texte est conservé : modifiez-le à nouveau pour réessayer.`); }
  };
  const startSection = (sectionId, text) => setActive({ id: sectionId, text, base: text });
  const typeSection = (sectionId, text) => {
    setActive((current) => ({ ...current, text }));
    window.clearTimeout(saveTimer.current);
    setSaveState("pending");
    saveTimer.current = window.setTimeout(() => persist(sectionId, text), 1200);
  };
  const leaveSection = async (sectionId) => {
    window.clearTimeout(saveTimer.current);
    const current = activeRef.current;
    if (current && current.id === sectionId && current.text !== current.base) await persist(sectionId, current.text);
    setActive((now) => (now?.id === sectionId ? null : now));
  };
  const Section = ({ section, number }) => <section key={section.id} className="notice-section" data-canon-notice-section={section.id} data-notice-edited={section.edited ? "true" : undefined}>
    <h3>{number}{section.title}{section.edited && <small className="muted"> · texte modifié</small>}{!moaPreview && section.status && <span className={`notice-state state-${section.status}`} data-notice-state={section.status}>{({ TO_REVIEW: "À vérifier", EDITED: "Modifié", VALIDATED: "Validé", SOURCE_CHANGED: "Source modifiée" })[section.status]}</span>}</h3>
    {!moaPreview && section.source_changed && <div className="notice-source-changed" role="alert" data-notice-source-changed><b>⚠ Les données sources de ce paragraphe ont changé.</b>
      {section.proposal && <div className="notice-compare" data-notice-compare><div><small>Version actuelle</small><pre>{section.override ?? "(texte généré précédent)"}</pre></div><div><small>Nouvelle proposition Calepin</small><pre>{section.proposal}</pre></div></div>}
      {editable && <div className="notice-source-actions"><button type="button" className="secondary" data-notice-keep onClick={() => reviewSection(section.id, "keep")}>Conserver mon texte</button><button type="button" className="secondary" data-notice-update onClick={() => saveSection(section.id, "")}>Mettre à jour avec la proposition</button></div>}</div>}
    {active?.id === section.id ? <div className="notice-edit" data-notice-inline-edit><textarea autoFocus className="notice-inline-textarea" rows={Math.max(4, active.text.split("\n").length + 1)} value={active.text} aria-label={`Texte de la section ${section.title}`} onChange={(e) => typeSection(section.id, e.target.value)} onBlur={() => leaveSection(section.id)} /></div>
      : <div className={canEdit ? "notice-live" : undefined} data-notice-live={canEdit ? "true" : undefined} title={canEdit ? "Cliquez pour modifier ce texte" : undefined} onClick={canEdit ? () => startSection(section.id, section.override ?? flat(section)) : undefined}>{section.edited ? <p className="notice-override" data-notice-override>{section.override}</p> : <NoticeBlocks blocks={section.blocks} />}</div>}
    {sources && !moaPreview && (section.sources || []).length > 0 && <aside className="notice-sources" data-notice-section-sources><b>Sources</b><ul>{section.sources.map((s, k) => <li key={k}>{s}</li>)}</ul></aside>}
    {canEdit && !section.source_changed && <button type="button" className="link-button" data-notice-validate onClick={() => reviewSection(section.id, section.status === "VALIDATED" ? "unvalidate" : "validate")}>{section.status === "VALIDATED" ? "Retirer la validation" : "Marquer comme validé"}</button>}
    {canEdit && (section.history || []).length > 0 &&<details className="notice-history" data-notice-history><summary>Versions précédentes ({section.history.length})</summary><ul>{[...section.history].reverse().map((h, k) => <li key={k}><small>{h.by} · {String(h.at).slice(0, 16).replace("T", " ")}</small><pre>{h.text}</pre>{editable && <button type="button" className="link-button" onClick={() => saveSection(section.id, h.text)}>Restaurer cette version</button>}</li>)}</ul></details>}
    {section.edited && canEdit && <button type="button" className="link-button" data-notice-restore data-notice-reset-section onClick={() => persist(section.id, "")}>Restaurer la proposition Calepin</button>}
  </section>;
  return <div className="notice-screen" data-notice-screen>
    <header className="notice-head"><div><h2>Notice de faisabilité</h2><p className="muted">Synthèse de l’étude initiale du projet.</p></div>
      <div className="notice-actions" data-notice-actions>
        <button type="button" className="secondary notice-btn" data-notice-preview aria-pressed={moaPreview} onClick={() => { setMoaPreview(!moaPreview); setActive(null); doc.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }}><Eye size={16} aria-hidden="true" /> {moaPreview ? "Retour à l’édition" : "Aperçu MOA"}</button>
        <details className="row-menu notice-export" data-notice-export-menu ref={exportMenu}><summary className="primary notice-btn" role="button" aria-haspopup="menu"><Download size={16} aria-hidden="true" /> Exporter <span aria-hidden="true">▾</span></summary><div className="row-menu-list" role="menu">
          <button type="button" role="menuitem" data-notice-export="docx" onClick={() => exportAs("docx")}>Exporter Word</button>
          <button type="button" role="menuitem" data-notice-export="pdf" onClick={() => exportAs("pdf")}>Exporter PDF</button>
          {editable && <button type="button" role="menuitem" data-canon-notice-validated onClick={() => { closeExport(); load("VALIDATED"); }}>Contrôler la version validée</button>}</div></details>
        {exporting && <small className="muted" role="status" data-notice-exporting>Génération de la notice…</small>}
        {notice?.readiness && !notice.readiness.ready && !exporting && <small className="muted notice-export-hint" data-notice-export-hint>{missingCount} critère{missingCount > 1 ? "s" : ""} à vérifier avant l’envoi.</small>}</div></header>
    {error && <div className="err" role="alert">{error}</div>}
    <section className="notice-decision-card canon-card" data-notice-decision>
      {legacy?.renderDecision?.()}
      <div className="notice-opinion" data-notice-opinion style={{ display: "grid", gap: 6, margin: "8px 0" }}><b>Avis global de faisabilité</b>
        <select aria-label="Avis global de faisabilité" disabled={!editable} value={state.feasibility_opinion?.value || ""} onChange={(e) => update((s) => { s.feasibility_opinion = { ...(s.feasibility_opinion || {}), value: e.target.value || null }; })}><option value="">Aucun avis pour l’instant</option>{(enums.feasibilityOpinion || []).map((v) => <option key={v} value={v}>{labels[v]}</option>)}</select>
        <textarea rows={2} disabled={!editable} placeholder="Justification (reprise dans la Notice)" aria-label="Justification de l’avis" value={state.feasibility_opinion?.text || ""} onChange={(e) => update((s) => { s.feasibility_opinion = { ...(s.feasibility_opinion || {}), text: e.target.value }; })} /></div>
      <details className="notice-formal" data-canon-decision-details><summary>Validation formelle de la décision</summary><CanonDecision state={state} update={update} editable={editable} enums={enums} labels={labels} /></details>
    </section>
    {blocked && <div className="canon-blocked" role="alert" data-canon-notice-blocked><b>{blocked.message}</b><ul>{blocked.issues.map((i, n) => <li key={n}>{i.message}</li>)}</ul></div>}
    <div ref={doc} className="notice-doc-wrap" data-feasibility-panel="notice" data-notice-status={notice ? "UP_TO_DATE" : "LOADING"}>
      {!notice ? <p className="muted" data-notice-loading>Préparation de la notice…</p> : <article className="canon-notice" data-canon-notice-document data-canon-notice data-mode={notice.mode}>
        {!moaPreview && <div className="notice-toolbar"><span className="notice-uptodate" data-notice-uptodate>✓ Notice à jour</span>
          <span className="notice-tools">{canEdit && <span className="notice-savestate" role="status" data-notice-save-state={saveState || "idle"}>{saveState === "saving" || saveState === "pending" ? "Enregistrement…" : saveState === "saved" ? "✓ Enregistré" : saveState === "error" ? "⚠ Non enregistré" : "Cliquez dans le texte pour le modifier"}</span>}
            <button type="button" className="secondary notice-btn" data-notice-sources-toggle aria-pressed={sources} onClick={() => setSources(!sources)}><Info size={15} aria-hidden="true" /> {sources ? "Masquer les sources" : "Voir les sources"}</button></span></div>}
        <h4>{notice.title}</h4>
        {!moaPreview && notice.draft_notice && <p className="canon-draft" data-canon-draft-banner>{notice.draft_notice}</p>}
        {(notice.key_figures || []).length > 0 && <dl className="feas-keyfigures notice-figures" data-notice-keyfigures>{notice.key_figures.map((f) => <div key={f.label}><dd>{f.value}</dd><dt>{f.label}</dt></div>)}</dl>}
        {!moaPreview && notice.readiness && <details className={`notice-readiness ${notice.readiness.ready ? "ready" : ""}`} data-notice-readiness><summary><b>{notice.readiness.ready ? "✓ Notice prête à être envoyée au MOA" : `Notice à finaliser avant envoi · ${notice.readiness.score} critères remplis`}</b></summary><ul>{notice.readiness.items.map((item, k) => <li key={k} className={item.ok ? "ok" : "todo"}>{item.ok ? "✓" : "○"} {item.label}</li>)}</ul></details>}
        {notice.sections.map((section, index) => Section({ section, number: `${index + 1}. ` }))}
        {!moaPreview && (notice.annexes || []).length > 0 && <details className="canon-annexes" data-canon-notice-annexes open={sources}><summary>Annexes et traçabilité ({notice.annexes.length})</summary>{notice.annexes.map((section, index) => Section({ section, number: `Annexe ${"ABCDEFGHIJ"[index]}. ` }))}</details>}
        {!moaPreview && notice.reserves.length > 0 && <section data-canon-notice-reserves><h5>Réserves</h5><ul>{notice.reserves.map((r, n) => <li key={n}>{r.message}</li>)}</ul></section>}</article>}
    </div>
  </div>;
}
