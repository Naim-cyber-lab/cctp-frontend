import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, FileText, Plus, Trash2, X } from "lucide-react";
import { apiFetch, listAttachments } from "../api/client";
import { usePanelGuard } from "../hooks/usePanelGuard";
import { FIELD, FIELDS, originOf, sameValue, textOf } from "../utils/generalInfo";
import { openTarget } from "../utils/openDeliverable";
import { NumberInput } from "./NumberInput";
import { SourceViewer } from "./SourceViewer";
import "../general-info.css";

const GROUPS = [["Projet", ["nature", "usage", "city", "description"]], ["Caractéristiques", ["surface", "levels"]], ["Conditions d’intervention", ["occupied", "phasing", "phases", "constraints"]]];

/** Faits lus dans les documents et noms des documents : servent seulement à dire d'où vient une valeur. */
export function useDocumentFacts(projectId, tick = 0) {
  const [found, setFound] = useState({ facts: null, documents: null });
  useEffect(() => {
    let live = true;
    const load = () => Promise.all([apiFetch(`/cctps/${projectId}/facts`).catch(() => null), listAttachments(projectId).catch(() => null)]).then(([data, docs]) => {
      if (live) setFound({ facts: data?.facts || null, documents: Array.isArray(docs) ? docs : docs?.attachments || docs?.items || null });
    });
    load(); window.addEventListener("calepin:feasibility-changed", load);
    return () => { live = false; window.removeEventListener("calepin:feasibility-changed", load); };
  }, [projectId, tick]);
  return found;
}

function AutoText({ value, onChange, ...rest }) {
  const box = useRef(null);
  useLayoutEffect(() => { const node = box.current; if (node) { node.style.height = "auto"; node.style.height = `${node.scrollHeight + 2}px`; } }, [value]);
  return <textarea ref={box} rows={2} value={value} onChange={(event) => onChange(event.target.value)} {...rest} />;
}

/** Liste modifiable ligne par ligne (phases, contraintes). */
function Lines({ name, value, onChange, add, ordered = false, readOnly }) {
  const box = useRef(null), last = useRef(false);
  useEffect(() => { if (last.current) { last.current = false; [...box.current.querySelectorAll("input")].at(-1)?.focus(); } }, [value.length]);
  const change = (index, text) => onChange(value.map((line, i) => (i === index ? text : line)));
  const move = (index, by) => { const next = [...value]; [next[index], next[index + by]] = [next[index + by], next[index]]; onChange(next); };
  const more = () => { last.current = true; onChange([...value, ""]); };
  return <div className="gi-lines" ref={box} data-gi-list={name}>
    {value.map((line, index) => <div key={index} className="gi-line" data-gi-line>
      {ordered && <span aria-hidden="true">{index + 1}</span>}
      <input value={line} disabled={readOnly} aria-label={`${add.replace("Ajouter une ", "")} ${index + 1}`} onChange={(event) => change(index, event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); if (line.trim()) more(); } }} />
      {!readOnly && ordered && value.length > 1 && <><button type="button" aria-label="Monter" disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} /></button><button type="button" aria-label="Descendre" disabled={index === value.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} /></button></>}
      {!readOnly && <button type="button" aria-label={`Supprimer : ${line || "ligne vide"}`} data-gi-remove onClick={() => onChange(value.filter((_, i) => i !== index))}><Trash2 size={16} /></button>}
    </div>)}
    {!readOnly && <button type="button" className="gi-add" data-gi-add={name} onClick={more}><Plus size={16} /> {add}</button>}
  </div>;
}

/** Origine de la valeur, et accès au passage du document. Un document retiré est annoncé, jamais ouvert sur une page vide. */
function Origin({ field, origin, onSource, onUse }) {
  if (!origin) return null;
  if (origin.kind === "MANUAL") return <p className="gi-origin" data-gi-origin="MANUAL">Saisie manuellement</p>;
  const { kind, fact, source, filename, lost } = origin, page = source?.page ? `, page ${source.page}` : "";
  return <div className={`gi-origin is-doc${kind === "PENDING" ? " is-pending" : ""}`} data-gi-origin={kind}>
    <FileText size={15} aria-hidden="true" />
    <div>{kind === "PENDING" ? <span>Lu dans un document, à confirmer : <b>{fact.value_label}</b></span> : kind === "CHANGED" ? <span>Modifiée depuis. Le document indiquait : <b>{fact.value_label}</b></span> : <span>Issue d’un document, validée</span>}
      {lost ? <small data-gi-source-lost>Le document d’origine n’est plus dans le projet : le passage ne peut plus être affiché.</small> : <small>{filename}{page}</small>}
      {(!lost || kind === "PENDING") && <span className="gi-origin-links">{!lost && <button type="button" data-gi-source={field.key} onClick={() => onSource(field, origin)}>Voir la source</button>}
        {kind === "PENDING" && <button type="button" data-gi-check={field.key} onClick={onUse}>Vérifier dans Documents</button>}</span>}</div>
  </div>;
}

/** Panneau latéral « Modifier les informations générales » : écrit dans le cadrage de faisabilité, seule source. Seuls les champs modifiés sont enregistrés. */
export function GeneralInfoPanel({ projectId, focus = null, readOnly = false, conflicts = [], onClose, onSaved }) {
  const [base, setBase] = useState(null), [draft, setDraft] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false), [source, setSource] = useState(null), [oldPhases, setOldPhases] = useState(focus === "phases");
  const { facts, documents } = useDocumentFacts(projectId), node = useRef(null), url = `/cctps/${projectId}/feasibility/canonical`;
  const valuesOf = (state) => Object.fromEntries(FIELDS.map((field) => [field.key, field.read(state)]));
  useEffect(() => {
    let alive = true;
    // Projet sans étude de faisabilité : on commence directement par le CCTP. L'étude vide est créée au premier enregistrement seulement.
    apiFetch(url).then((data) => data?.state, (reason) => { if (reason?.status && reason.status !== 404) throw reason; return { project: {} }; })
      .then((state) => { if (alive) { setBase(valuesOf(state)); setDraft(valuesOf(state)); } }).catch(() => { if (alive) setError("Impossible de charger les informations générales."); });
    return () => { alive = false; };
  }, [url]);
  const cleaned = (key, value) => (FIELD[key].list ? value.map((line) => line.trim()).filter(Boolean) : typeof value === "string" ? value.trim() || null : value);
  const changed = draft ? FIELDS.map((field) => field.key).filter((key) => !sameValue(cleaned(key, draft[key]), base[key])) : [];
  const save = async () => {
    if (!changed.length) { onClose(); return true; }
    if (draft.surface === 0 || draft.levels === 0) { setError("La surface et le nombre de niveaux doivent être supérieurs à 0."); return false; }
    setBusy(true); setError("");
    try {
      const data = await apiFetch(url).catch(async (reason) => { if (reason?.status && reason.status !== 404) throw reason; await apiFetch(`/cctps/${projectId}/feasibility`, { method: "POST" }); return apiFetch(url); });
      const state = structuredClone(data.state), now = valuesOf(state), moved = changed.filter((key) => !sameValue(now[key], base[key]) && !sameValue(now[key], cleaned(key, draft[key])));
      if (moved.length) { setBase((current) => ({ ...current, ...Object.fromEntries(moved.map((key) => [key, now[key]])) })); setError(`${moved.map((key) => `« ${FIELD[key].label} »`).join(", ")} : la valeur a changé ailleurs pendant votre saisie (${moved.map((key) => (FIELD[key].list ? now[key].join(", ") : textOf(FIELD[key], now[key])) || "vide").join(" ; ")}). Vérifiez, puis enregistrez de nouveau pour garder la vôtre.`); return false; }
      state.project ||= {};
      changed.forEach((key) => FIELD[key].write(state, cleaned(key, draft[key])));
      await apiFetch(url, { method: "PUT", body: JSON.stringify({ state }) });
      window.dispatchEvent(new CustomEvent("calepin:feasibility-changed"));
      onSaved?.(changed); onClose(); return true;
    } catch (reason) { setError(String(reason?.message || "Enregistrement impossible.")); return false; } finally { setBusy(false); }
  };
  const { requestClose, dialog } = usePanelGuard({ node, dirty: () => !readOnly && changed.length > 0, onClose, onSave: save, outside: false });
  const ready = Boolean(draft);
  useEffect(() => {
    const before = document.activeElement, flow = document.body.style.overflow; document.body.style.overflow = "hidden"; node.current?.focus();
    return () => { document.body.style.overflow = flow; before?.focus?.(); };
  }, []);
  useEffect(() => {
    if (!ready || !focus) return;
    const box = node.current.querySelector(`[data-gi-row="${focus}"]`); if (!box) return;
    box.scrollIntoView({ block: "center" }); (box.querySelector("select, input, textarea") || box.querySelector("button"))?.focus({ preventScroll: true });
  }, [ready, focus]);
  const trap = (event) => {
    if (event.key !== "Tab") return;
    const all = [...node.current.querySelectorAll("button,input,select,textarea")].filter((one) => !one.disabled && one.offsetParent), first = all[0], last = all.at(-1);
    if (event.shiftKey && (document.activeElement === first || document.activeElement === node.current)) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };
  const leaveTo = (go) => { if (changed.length && !readOnly) { setError("Enregistrez ou annulez vos modifications avant de quitter ce panneau."); return; } onClose(); setTimeout(go, 30); };
  const set = (key) => (value) => setDraft((current) => ({ ...current, [key]: value }));
  const showPhases = draft && (draft.phasing === "TRUE" || oldPhases);

  const control = (field) => {
    const value = draft[field.key], attrs = { "data-gi-field": field.key, id: `gi-${field.key}`, disabled: readOnly };
    if (field.options) return <select {...attrs} className={value == null ? "is-unknown" : ""} value={value ?? "UNKNOWN"} onChange={(event) => set(field.key)(event.target.value === "UNKNOWN" ? null : event.target.value)}><option value="UNKNOWN">À confirmer</option>{Object.entries(field.options).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select>;
    if (field.key === "surface") return <NumberInput {...attrs} suffix="m²" placeholder="Ex. 800" value={value} error={value === 0 ? "La surface doit être supérieure à 0." : ""} onChange={set("surface")} />;
    if (field.key === "levels") return <NumberInput {...attrs} integer placeholder="Ex. 3" value={value} onChange={set("levels")} />;
    if (field.key === "city") return <input {...attrs} className="gi-input" value={value ?? ""} onChange={(event) => set("city")(event.target.value)} />;
    if (field.key === "description") return <AutoText {...attrs} value={value ?? ""} onChange={set("description")} />;
    return <Lines name={field.key} value={value} readOnly={readOnly} ordered={field.key === "phases"} add={field.key === "phases" ? "Ajouter une phase" : "Ajouter une contrainte"} onChange={set(field.key)} />;
  };
  const row = (key) => {
    const field = FIELD[key];
    if (key === "phases" && !showPhases) return draft.phases.length ? <p key={key} className="gi-kept" data-gi-kept-phases>{draft.phases.length} phase{draft.phases.length > 1 ? "s" : ""} déjà saisie{draft.phases.length > 1 ? "s" : ""}, toujours reprise{draft.phases.length > 1 ? "s" : ""} dans les lots. <button type="button" onClick={() => setOldPhases(true)}>Afficher</button></p> : null;
    const untouched = sameValue(cleaned(key, draft[key]), base[key]), Tag = field.list ? "div" : "label";
    return <div key={key} className="gi-row" data-gi-row={key}>
      <div className="gi-row-head"><Tag {...(field.list ? {} : { htmlFor: `gi-${key}` })}>{field.question || field.label}{!field.essential && <small>Facultatif</small>}</Tag>
        {field.fieldKey && <button type="button" data-gi-framing={key} aria-label={`Ouvrir dans le cadrage : ${field.label}`} onClick={() => leaveTo(() => openTarget({ module: "field", fieldKey: field.fieldKey }))}>Ouvrir dans le cadrage</button>}</div>
      {control(field)}
      {key === "nature" && conflicts.length > 0 && untouched && <p className="gi-clash" data-gi-clash>{conflicts[0].text}</p>}
      {untouched ? <Origin field={field} origin={originOf(field, base[key], facts, documents)} onSource={(one, origin) => setSource({ field: one, origin })} onUse={() => leaveTo(() => window.dispatchEvent(new CustomEvent("calepin:open-fact", { detail: { factId: originOf(field, base[key], facts, documents)?.fact.fact_id } })))} /> : <p className="gi-origin" data-gi-origin="EDITED">Modification non enregistrée</p>}
    </div>;
  };
  return createPortal(<><div className="gi-veil" onMouseDown={(event) => event.target === event.currentTarget && requestClose()}>
    <aside ref={node} tabIndex={-1} className="gi-panel" role="dialog" aria-modal="true" aria-label="Informations générales du projet" data-general-info-editor onKeyDown={trap} inert={source ? "" : undefined}>
      <header><div><h2>Informations générales</h2><p>Une modification est reprise dans tous les lots et dans la faisabilité.</p></div><button type="button" className="gi-x" aria-label="Fermer" data-gi-close onClick={requestClose}><X size={18} /></button></header>
      <div className="gi-panel-body">{!draft ? !error && <p>Chargement…</p> : GROUPS.map(([title, keys]) => <section key={title} data-gi-group={title}><h3>{title}</h3>{keys.map(row)}</section>)}</div>
      <footer>{error && <p className="gi-error" role="alert" data-gi-error>{error}</p>}
        {readOnly ? <button type="button" className="gi-btn secondary" onClick={onClose}>Fermer</button> : <><button type="button" className="gi-btn secondary" data-gi-cancel onClick={onClose}>Annuler</button><button type="button" className="gi-btn primary" data-gi-save disabled={busy || !draft} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer"}</button></>}</footer>
    </aside></div>
    {source && <SourceViewer cctpId={projectId} source={{ attachmentId: source.origin.source.document_id, page: source.origin.source.page || null, quote: source.origin.source.excerpt || "", filename: source.origin.filename }}
      info={{ label: source.field.label, value: String(source.origin.fact.value_label ?? ""), reading: { DOCUMENT: "Validée et utilisée dans le projet", CHANGED: `Valeur utilisée aujourd’hui : ${textOf(source.field, base[source.field.key])}`, PENDING: "Pas encore validée" }[source.origin.kind], destination: `Informations générales → ${source.field.label}` }} onClose={() => setSource(null)} />}
    {dialog}</>, document.body);
}
