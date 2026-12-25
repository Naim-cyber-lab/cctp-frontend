import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

/** FEAS-SECTIONS-001 : gérer les sections du cadrage (créer, renommer, décrire, masquer, réordonner, supprimer une section ajoutée).
 *  Les changements s'appliquent à « Ce projet » ou à « Mon agence » ; le Standard Calepin n'est jamais modifié. */
let cache = null, cacheProject = null, scopePref = "project";
const BASE = "/feasibility-fields/section-config";
const reload = (projectId) => apiFetch(`${BASE}${projectId ? `?cctp_id=${projectId}` : ""}`).then((data) => { cache = data; cacheProject = projectId || null; window.dispatchEvent(new CustomEvent("calepin:section-config")); return data; });
export const reloadSectionConfig = reload;
/** Portée choisie dans la barre des sections (« Ce projet » ou « Mon agence ») : le glisser-déposer des champs s'y applique aussi. */
export const getSectionScope = () => scopePref;
export function useSectionConfig(projectId) {
  const [data, setData] = useState(cacheProject === (projectId || null) ? cache : null);
  useEffect(() => {
    let alive = true;
    const sync = () => alive && cacheProject === (projectId || null) && setData(cache);
    window.addEventListener("calepin:section-config", sync);
    if (!cache || cacheProject !== (projectId || null)) reload(projectId).catch(() => {}); else setData(cache);
    return () => { alive = false; window.removeEventListener("calepin:section-config", sync); };
  }, [projectId]);
  return data;
}
const errorText = (reason) => reason?.detail?.message || reason?.message || "Action impossible.";
const body = (projectId, extra = {}) => JSON.stringify({ scope: scopePref, cctpId: scopePref === "project" ? projectId : null, ...extra });

/** Barre de gestion des sections, au-dessus du cadrage. */
export function SectionsToolbar({ projectId, editable }) {
  const data = useSectionConfig(projectId);
  const [scope, setScope] = useState(scopePref), [also, setAlso] = useState(true), [adding, setAdding] = useState(false), [title, setTitle] = useState(""), [description, setDescription] = useState(""), [note, setNote] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  if (!editable || !data) return null;
  const hidden = data.sections.filter((s) => s.hidden);
  const choose = (value) => { scopePref = value; setScope(value); };
  const run = async (fn, done) => { setBusy(true); setError(""); setNote(""); try { await fn(); await reload(projectId); if (done) setNote(done); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  return <div data-sections-toolbar style={{ display: "grid", gap: 6, margin: "0 0 8px" }}>
    <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
      <fieldset data-sections-scope style={{ border: 0, padding: 0, margin: 0, display: "flex", gap: 10, alignItems: "center" }} title="Ce projet : ne modifie pas les autres projets. Mon agence : devient le comportement par défaut de vos projets.">
        <legend style={{ float: "left", fontSize: 12, marginRight: 6 }}>Modifier les sections pour :</legend>
        <label className="inline-check"><input type="radio" name="sections-scope" checked={scope === "project"} onChange={() => choose("project")} /> Ce projet</label>
        <label className="inline-check"><input type="radio" name="sections-scope" checked={scope === "agency"} onChange={() => choose("agency")} /> Mon agence</label></fieldset>
      <button type="button" className="secondary" data-section-add onClick={() => { setAdding(!adding); setNote(""); }}>+ Ajouter une section</button></div>
    {adding && <div className="canon-card" data-section-add-form style={{ display: "grid", gap: 6, border: "1px dashed #b9cfc2", borderRadius: 10, padding: 10 }}>
      <label>Titre de la section<input data-section-add-title maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Occupation et exploitation" /></label>
      <label>Description <small className="muted">(facultative)</small><input data-section-add-description maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <small className="muted">{scope === "project" ? "Cette modification ne concernera que ce projet." : "Cette modification deviendra votre standard et sera utilisée sur les prochains projets."}</small>
      {scope === "agency" && projectId && <label className="inline-check" data-section-also><input type="checkbox" checked={also} onChange={(e) => setAlso(e.target.checked)} /> Appliquer aussi à ce projet</label>}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><button type="button" className="link-button" onClick={() => setAdding(false)}>Annuler</button><button type="button" className="primary" data-section-add-save disabled={busy || !title.trim()} onClick={() => run(async () => { const result = await apiFetch(BASE, { method: "POST", body: body(projectId, { title, description, alsoThisProject: scope === "agency" && also }) }); setAdding(false); setTitle(""); setDescription(""); setNote(result.note); })}>Ajouter la section</button></div></div>}
    {hidden.length > 0 && <details data-sections-hidden><summary className="muted">{hidden.length} section{hidden.length > 1 ? "s" : ""} masquée{hidden.length > 1 ? "s" : ""}</summary>
      <ul style={{ margin: "4px 0", paddingLeft: 18 }}>{hidden.map((s) => <li key={s.key}>{s.title} <button type="button" className="link-button" data-section-show={s.key} disabled={busy} onClick={() => run(() => apiFetch(`${BASE}/${s.key}`, { method: "PUT", body: body(projectId, { title: s.title === s.standardTitle ? "" : s.title, description: s.description, hidden: false }) }), "Section de nouveau affichée.")}>Afficher</button></li>)}</ul></details>}
    {error && <div className="err" role="alert" data-sections-error>{error}</div>}
    {note && <small className="muted" role="status" data-sections-note>{note}</small>}
  </div>;
}

/** Menu « … » d'une section : renommer, décrire, masquer, déplacer, supprimer (section ajoutée) ou revenir au Standard. */
export function SectionMenu({ section, index, total, keys, projectId, editable }) {
  const [form, setForm] = useState(false), [title, setTitle] = useState(section.title), [description, setDescription] = useState(section.description), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  if (!editable) return null;
  const run = async (fn) => { setBusy(true); setError(""); try { await fn(); await reload(projectId); } catch (reason) { setError(errorText(reason)); } finally { setBusy(false); } };
  const save = (extra = {}) => run(() => apiFetch(`${BASE}/${section.key}`, { method: "PUT", body: body(projectId, { title: (extra.title ?? title) === section.standardTitle ? "" : (extra.title ?? title), description: extra.description ?? description, hidden: extra.hidden ?? false }) }));
  const move = (delta) => { const next = [...keys]; [next[index], next[index + delta]] = [next[index + delta], next[index]]; return run(() => apiFetch(`${BASE}/order`, { method: "PUT", body: body(projectId, { order: next }) })); };
  const remove = () => { if (!window.confirm(`Supprimer la section « ${section.title} » ?`)) return; run(() => apiFetch(`${BASE}/${section.key}?scope=${scopePref}${scopePref === "project" ? `&cctp_id=${projectId}` : ""}`, { method: "DELETE" })); };
  const restore = () => run(() => apiFetch(`${BASE}/${section.key}?scope=${scopePref}${scopePref === "project" ? `&cctp_id=${projectId}` : ""}`, { method: "DELETE" }));
  return <div data-section-menu={section.key} style={{ display: "flex", justifyContent: "flex-end", gap: 6, alignItems: "flex-start", flexWrap: "wrap" }}>
    <details className="row-menu"><summary aria-label={`Actions sur la section ${section.title}`} title="Actions sur la section" data-section-menu-toggle>…</summary>
      <div className="row-menu-list" role="menu">
        <button type="button" role="menuitem" data-section-rename onClick={() => setForm(true)}>Renommer / décrire</button>
        <button type="button" role="menuitem" data-section-hide disabled={busy} onClick={() => save({ hidden: true })}>Masquer cette section</button>
        <button type="button" role="menuitem" data-section-up disabled={busy || index === 0} onClick={() => move(-1)}>Monter</button>
        <button type="button" role="menuitem" data-section-down disabled={busy || index >= total - 1} onClick={() => move(1)}>Descendre</button>
        {section.custom ? <button type="button" role="menuitem" data-section-delete disabled={busy} onClick={remove}>Supprimer la section</button> : section.origin !== "standard" && <button type="button" role="menuitem" data-section-restore disabled={busy} onClick={restore}>Revenir au Standard</button>}</div></details>
    {form && <div data-section-edit-form className="canon-card" style={{ display: "grid", gap: 6, flexBasis: "100%", border: "1px solid #dde5df", borderRadius: 10, padding: 10 }}>
      <label>Titre<input data-section-edit-title maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label>Description<input data-section-edit-description maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
      <small className="muted">Appliqué à : {scopePref === "project" ? "ce projet" : "mon agence"} (choix en haut de l’écran).</small>
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}><button type="button" className="link-button" onClick={() => setForm(false)}>Annuler</button><button type="button" className="primary" data-section-edit-save disabled={busy || !title.trim()} onClick={async () => { await save(); setForm(false); }}>Enregistrer</button></div></div>}
    {error && <div className="err" role="alert" style={{ flexBasis: "100%" }}>{error}</div>}
  </div>;
}
