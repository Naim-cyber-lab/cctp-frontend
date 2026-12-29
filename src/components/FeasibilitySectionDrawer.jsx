import { Children, cloneElement, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { usePanelGuard } from "../hooks/usePanelGuard";
import { apiFetch } from "../api/client";
import { InlinePersonalizationTrigger } from "./InlinePersonalization";

/** FEAS-CADRAGE-010 (étape 1) : « Personnaliser cette section » — masquer, réordonner et marquer « à compléter » les champs d'une section du cadrage,
 *  pour ce projet seulement ou pour l'agence. Affichage seulement : les valeurs saisies et les règles ne changent pas ; « à renseigner » ne bloque jamais rien. */
let cache = null, cacheProject = null;
const reload = (projectId) => apiFetch(`/feasibility-fields/sections${projectId ? `?cctp_id=${projectId}` : ""}`).then((data) => { cache = data; cacheProject = projectId || null; window.dispatchEvent(new CustomEvent("calepin:feas-sections")); return data; });

export function useSectionLayouts(projectId) {
  const [data, setData] = useState(cacheProject === (projectId || null) ? cache : null);
  useEffect(() => {
    let alive = true; const sync = () => alive && cacheProject === (projectId || null) && setData(cache);
    window.addEventListener("calepin:feas-sections", sync);
    if (!cache || cacheProject !== (projectId || null)) reload(projectId).catch(() => {});
    return () => { alive = false; window.removeEventListener("calepin:feas-sections", sync); };
  }, [projectId]);
  return data;
}

// FEAS-SECTIONS-DND-001 : glisser-déposer des champs principaux. Poignée « ⋮⋮ » : déposer sur un autre champ de la même section = réordonner ; déposer sur une autre section = déplacer le champ.
export const NATIVE_SECTION = { project_nature: "project", occupied_site: "project", building_type: "project", target_date: "schedule", programme_summary: "project", levels: "existing", existing_lift: "existing", soil_knowledge: "existing", structural_knowledge: "existing", asbestos_status: "existing" };
const DRAG_TYPE = "text/calepin-field";
const hasField = (event) => Array.from(event.dataTransfer?.types || []).includes(DRAG_TYPE);
export const reloadSectionLayouts = reload;
const writeError = (reason) => reason?.detail?.message || reason?.message || "Action impossible.";

/** Réordonne les champs d'une section (même mécanisme que « Personnaliser cette section »). */
async function reorderInSection({ dragged, target, sectionId, nativeOrder, layout, dnd }) {
  const without = nativeOrder.filter((key) => key !== dragged), at = without.indexOf(target);
  without.splice(at < 0 ? without.length : at, 0, dragged);
  const full = [...without, ...(layout?.hidden || []).filter((key) => !without.includes(key))];
  const scope = dnd.getScope();
  await apiFetch(`/feasibility-fields/sections/${sectionId}${scope === "project" && dnd.projectId ? `?cctp_id=${dnd.projectId}` : ""}`, { method: "PUT", body: JSON.stringify({ hidden: layout?.hidden || [], order: full, required: layout?.required || [] }) });
  await reload(dnd.projectId);
}

/** Affiche le champ dans une autre section (ou le remet dans sa section d'origine) en conservant tout le reste de sa personnalisation. */
export async function moveFieldToSection({ key, targetSection, projectId, overrides, getScope, reloadOverrides }) {
  if (!(overrides?.movable || []).includes(key)) throw new Error("Ce champ reste dans sa section.");
  const base = overrides?.overrides?.[key] || {}, scope = getScope();
  await apiFetch(`/feasibility-fields/${key}${scope === "project" && projectId ? `?cctp_id=${projectId}` : ""}`, { method: "PUT", body: JSON.stringify({ label: base.label || "", help: base.help || "", required: base.required ?? null, hidden: base.hidden || [], order: base.order || [], answers: base.answers || {}, custom: scope === "agency" ? (base.custom || []) : [], display: base.display || null, section: targetSection === NATIVE_SECTION[key] ? null : targetSection }) });
  await reloadOverrides(projectId);
}
export const dragFieldKey = (event) => event.dataTransfer?.getData(DRAG_TYPE) || "";
export const canDropField = hasField;

function FieldDndSlot({ fieldKey, sectionId, nativeOrder, layout, dnd, children }) {
  const [over, setOver] = useState(false), [error, setError] = useState("");
  return <div className="canon-field-dnd" data-field-dnd={fieldKey} style={{ position: "relative", borderRadius: 8, outline: over ? "2px dashed #3d6b50" : "none", outlineOffset: 2 }}
    onDragOver={(event) => { if (hasField(event)) { event.preventDefault(); setOver(true); } }} onDragLeave={() => setOver(false)}
    onDrop={async (event) => {
      if (!hasField(event)) return;
      event.preventDefault(); event.stopPropagation(); setOver(false); setError("");
      const dragged = dragFieldKey(event);
      if (!dragged || dragged === fieldKey) return;
      try {
        if (NATIVE_SECTION[dragged] === sectionId && nativeOrder.includes(dragged)) await reorderInSection({ dragged, target: fieldKey, sectionId, nativeOrder, layout, dnd });
        else await moveFieldToSection({ key: dragged, targetSection: sectionId, projectId: dnd.projectId, overrides: dnd.overrides, getScope: dnd.getScope, reloadOverrides: dnd.reloadOverrides });
      } catch (reason) { setError(writeError(reason)); }
    }}>
    {/* 1078 : poignée « ⋮⋮ » retirée du Cadrage. Déplacer : crayon du champ › Section. Réordonner : crayon de la section › Monter / Descendre. */}
    {children}
    {error && <small className="err" role="alert" style={{ display: "block" }}>{error}</small>}
  </div>;
}

// FEAS-SECTIONS-MOVE-001 : un champ affiché dans une autre section est rendu par son composant d'origine (état, saisie, règles inchangés) mais placé, par un portail React,
// dans l'emplacement « champs déplacés » de la section cible. Les emplacements s'enregistrent ici dès qu'ils sont montés.
const movedSlots = {};
export const slotOf = (name) => movedSlots[name] || null;
export function MovedFieldsSlot({ sectionId }) {
  return <div className="canon-row" data-moved-fields={sectionId} ref={(element) => { if (element) movedSlots[sectionId] = element; else delete movedSlots[sectionId]; window.dispatchEvent(new CustomEvent("calepin:moved-slots")); }} />;
}
/** Se met à jour quand les emplacements de champs déplacés sont montés ou démontés. */
export function useMovedSlots() {
  const [, setTick] = useState(0);
  useEffect(() => { const bump = () => setTick((n) => n + 1); window.addEventListener("calepin:moved-slots", bump); return () => window.removeEventListener("calepin:moved-slots", bump); }, []);
}

/** Champs de la section dans l'ordre choisi, sans les champs masqués ; un champ « à renseigner » reçoit un astérisque. entries : [[clé, élément]].
 *  moves : { clé de champ: section cible } ; un champ déplacé vers une autre section (dont l'emplacement existe) est rendu dans cette section. */
export function placeFields(data, sectionId, entries, moves = {}, dnd = null) {
  const layout = data?.layouts?.[sectionId];
  const nativeOrder = (() => {
    const keys = entries.map(([key]) => key).filter((key) => !(moves[key] && moves[key] !== sectionId && movedSlots[moves[key]])), known = (layout?.order || []).filter((key) => keys.includes(key));
    return [...known, ...keys.filter((key) => !known.includes(key))].filter((key) => !(layout?.hidden || []).includes(key));
  })();
  const dndWrap = (key, element, section) => (dnd?.enabled ? <FieldDndSlot key={key} fieldKey={key} sectionId={section} nativeOrder={nativeOrder} layout={layout} dnd={dnd}>{element}</FieldDndSlot> : element);
  const decorate = (key, node) => {
    const required = (layout?.required || []).includes(key);
    if (!required) return cloneElementKeyed(key, node);
    const kids = Children.toArray(node.props.children);
    return cloneElement(node, { key, "data-field-key": key, "data-feas-required": "true" }, kids[0], <abbr key="req" title="À compléter" aria-label="à compléter" style={{ color: "#b45309", textDecoration: "none" }}> *</abbr>, ...kids.slice(1));
  };
  const place = (key, node) => {
    const target = moves[key];
    return target && target !== sectionId && movedSlots[target] ? createPortal(dndWrap(key, decorate(key, node), target), movedSlots[target], key) : dndWrap(key, decorate(key, node), sectionId);
  };
  if (!layout) return entries.map(([key, node]) => place(key, node));
  const keys = entries.map(([key]) => key), known = (layout.order || []).filter((key) => keys.includes(key)), order = [...known, ...keys.filter((key) => !known.includes(key))];
  return order.filter((key) => !(layout.hidden || []).includes(key)).map((key) => place(key, entries.find(([k]) => k === key)[1]));
}
const cloneElementKeyed = (key, node) => cloneElement(node, { key, "data-field-key": key });

export function SectionPencil({ sectionId, projectId }) {
  return <span data-feas-section-pencil={sectionId}><InlinePersonalizationTrigger label="Personnaliser cette section" onOpen={() => window.dispatchEvent(new CustomEvent("calepin:feas-section", { detail: { sectionId, projectId } }))} /></span>;
}

function SectionDrawer({ sectionId, projectId, onClose }) {
  const data = useSectionLayouts(projectId), [scope, setScope] = useState(projectId ? "project" : "agency");
  const [draft, setDraft] = useState(null), [busy, setBusy] = useState(false), [note, setNote] = useState(""), [error, setError] = useState("");
  useEffect(() => { document.body.classList.add("inline-drawer-open"); return () => document.body.classList.remove("inline-drawer-open"); }, []);
  const section = data?.catalog?.[sectionId], query = scope === "project" && projectId ? `?cctp_id=${projectId}` : "", origin = data?.scopes?.[sectionId] || null;
  const base = scope === "agency" ? data?.agencyLayouts?.[sectionId] : data?.layouts?.[sectionId];
  const node = useRef(null), saveRef = useRef(null), { requestClose, dialog } = usePanelGuard({ node, dirty: Boolean(draft), onClose, onSave: () => saveRef.current() });
  if (!section) return null;
  const keys = section.fields.map((f) => f.key), label = (key) => section.fields.find((f) => f.key === key).label;
  const hidden = draft?.hidden ?? (base?.hidden || []), required = draft?.required ?? (base?.required || []);
  const known = (draft?.order ?? (base?.order || [])).filter((k) => keys.includes(k)), order = [...known, ...keys.filter((k) => !known.includes(k))];
  const patch = (part) => setDraft({ hidden, required, order, ...(draft || {}), ...part });
  const move = (key, delta) => { const next = [...order], at = next.indexOf(key); [next[at], next[at + delta]] = [next[at + delta], next[at]]; patch({ order: next }); };
  const run = async (action) => { setBusy(true); setError(""); setNote(""); try { await action(); await reload(projectId); setDraft(null); return true; } catch (reason) { setError(reason?.detail?.message || reason?.message || "Action impossible."); return false; } finally { setBusy(false); } };
  const save = () => run(async () => { const result = await apiFetch(`/feasibility-fields/sections/${sectionId}${query}`, { method: "PUT", body: JSON.stringify({ hidden, order, required }) }); setNote(result.note); });
  saveRef.current = save;
  const restore = () => run(async () => { await apiFetch(`/feasibility-fields/sections/${sectionId}${query}`, { method: "DELETE" }); setNote("Présentation Standard rétablie."); });
  const switchScope = (next) => { setScope(next); setDraft(null); setNote(""); };
  return <aside ref={node} className="inline-drawer" role="dialog" aria-label="Personnaliser la section" data-feas-section-drawer={sectionId} style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(460px, 100vw)", background: "var(--paper, #fff)", boxShadow: "-4px 0 24px rgba(0,0,0,.18)", padding: 16, zIndex: 60, display: "grid", gap: 10, gridTemplateRows: "auto auto 1fr auto", alignContent: "start" }}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 8 }}><div><small className="eyebrow">Personnaliser cette section</small><h3 style={{ margin: "2px 0" }}>{section.title}</h3></div>
      <button type="button" className="secondary" aria-label="Fermer" data-feas-section-close onClick={requestClose}><X size={14} /></button></header>{dialog}
    <div style={{ display: "grid", gap: 6 }}>
      <span className="canon-badge" style={{ fontSize: 11, justifySelf: "start" }} data-feas-section-origin>{origin === "project" ? "Personnalisé pour ce projet" : origin === "agency" ? "Personnalisé par votre agence" : "Standard Calepin"}</span>
      {projectId && <fieldset data-feas-section-scope style={{ border: 0, borderBottom: "1px solid #eef0ec", margin: 0, padding: "0 0 6px", display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center" }}><legend style={{ fontSize: 12, float: "left", padding: 0, marginRight: 8 }}>Appliquer la modification à :</legend>
        <label className="inline-check"><input type="radio" name="feas-section-scope" data-feas-section-scope-option="project" checked={scope === "project"} onChange={() => switchScope("project")} /> Ce projet</label>
        <label className="inline-check"><input type="radio" name="feas-section-scope" data-feas-section-scope-option="agency" checked={scope === "agency"} onChange={() => switchScope("agency")} /> Mon agence</label><small className="muted" style={{ flexBasis: "100%" }}>{scope === "project" ? "Ce projet : ne modifie pas les autres projets." : "Mon agence : devient le comportement par défaut des futurs projets."}</small></fieldset>}
      <small className="muted">Un champ masqué garde sa valeur et ses règles ; il n’est simplement plus affiché. « À compléter » est un simple repère : rien n’est jamais obligatoire pour continuer.</small></div>
    <div data-feas-section-fields style={{ display: "grid", gap: 6, alignContent: "start", overflowY: "auto" }}>
      {order.map((key, index) => <div key={key} data-feas-section-field={key} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <label className="inline-check" style={{ flex: 1, minWidth: 160 }}><input type="checkbox" data-feas-section-show checked={!hidden.includes(key)} onChange={(e) => patch({ hidden: e.target.checked ? hidden.filter((k) => k !== key) : [...hidden, key], required: e.target.checked ? required : required.filter((k) => k !== key) })} /> {label(key)}</label>
        <label className="inline-check"><input type="checkbox" data-feas-section-required disabled={hidden.includes(key)} checked={required.includes(key)} onChange={(e) => patch({ required: e.target.checked ? [...required, key] : required.filter((k) => k !== key) })} /> À compléter</label>
        <button type="button" className="secondary" aria-label="Monter" data-feas-section-up disabled={index === 0} onClick={() => move(key, -1)} style={{ padding: "2px 7px" }}>↑</button>
        <button type="button" className="secondary" aria-label="Descendre" data-feas-section-down disabled={index === order.length - 1} onClick={() => move(key, 1)} style={{ padding: "2px 7px" }}>↓</button></div>)}
      {error && <div className="err" role="alert" data-feas-section-error>{error}</div>}</div>
    <footer style={{ display: "flex", gap: 8, justifyContent: "flex-end", alignItems: "center", flexWrap: "wrap", borderTop: "1px solid #eef0ec", paddingTop: 8 }}>
      {note && <small data-feas-section-note style={{ marginRight: "auto" }}>{note}</small>}
      {origin === scope && <button type="button" className="secondary" data-feas-section-restore disabled={busy} onClick={restore}>Revenir au Standard</button>}
      {draft && <button type="button" className="primary" data-feas-section-save disabled={busy} onClick={save}>{scope === "project" ? "Enregistrer pour ce projet" : "Enregistrer pour l’agence"}</button>}
      <button type="button" className="link-button" data-feas-section-cancel onClick={requestClose}>Fermer</button></footer>
  </aside>;
}

/** Hôte unique du drawer de section (monté une fois dans le cadrage). */
export function FeasSectionHost() {
  const [target, setTarget] = useState(null);
  useEffect(() => { const handler = (event) => setTarget(event.detail || null); window.addEventListener("calepin:feas-section", handler); return () => window.removeEventListener("calepin:feas-section", handler); }, []);
  return target ? <SectionDrawer key={target.sectionId} sectionId={target.sectionId} projectId={target.projectId} onClose={() => setTarget(null)} /> : null;
}
