import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Ellipsis } from "lucide-react";
import { apiFetch } from "../api/client";
import { DeletedSections, SectionRemoval } from "./FeasibilitySectionRemoval";
import { LibDrawer } from "./LibDrawer";

/** FEAS-SECTIONS-001 : gérer les sections du cadrage (créer, renommer, décrire, masquer, réordonner, supprimer une section ajoutée).
 *  Les changements s'appliquent à « Ce projet » ou à « Mon agence » ; le Standard Calepin n'est jamais modifié. */
let cache = null, cacheProject = null, scopePref = "project";
const BASE = "/feasibility-fields/section-config";
const reload = (projectId) => apiFetch(`${BASE}${projectId ? `?cctp_id=${projectId}` : ""}`).then((data) => { cache = data; cacheProject = projectId || null; window.dispatchEvent(new CustomEvent("calepin:section-config")); return data; });
export const reloadSectionConfig = reload;
const refreshQuestions = (projectId) => { window.dispatchEvent(new CustomEvent("calepin:custom-questions-changed", { detail: projectId })); };   // déplacées ou retirées avec leur section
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
    <DeletedSections rows={data.deleted?.project} scope="project" projectId={projectId} onDone={async (text) => { await reload(projectId); refreshQuestions(projectId); setNote(text); }} onError={setError} />
    {error && <div className="err" role="alert" data-sections-error>{error}</div>}
    {note && <small className="muted" role="status" data-sections-note>{note}</small>}
  </div>;
}

/** Après une suppression : ce qui s'est passé, et le retour en arrière immédiat. */
export function SectionNote({ projectId }) {
  const [done, setDone] = useState(null), [error, setError] = useState("");
  useEffect(() => { const show = (event) => { setError(""); setDone(event.detail); }; window.addEventListener("calepin:section-note", show); return () => window.removeEventListener("calepin:section-note", show); }, []);
  if (!done) return null;
  const undo = async () => { try { await apiFetch(`${BASE}/${done.key}/restore`, { method: "POST", body: JSON.stringify({ scope: "project", cctpId: projectId }) }); await reload(projectId); refreshQuestions(projectId); setDone(null); } catch (reason) { setError(errorText(reason)); } };
  return <p className="cadrage-note" role="status" data-section-note>{error || done.note} {done.scope !== "agency" && <button type="button" className="link-button" data-section-undo onClick={undo}>Rétablir</button>} <button type="button" className="link-button" onClick={() => setDone(null)}>Fermer</button></p>;
}

/** Menu « … » dans la ligne de titre d'une section, même fermée : renommer, décrire, masquer, déplacer, supprimer (section ajoutée) ou revenir au Standard. */
export function SectionMenu({ section, index, total, keys, projectId, editable }) {
  const [panel, setPanel] = useState(""), [title, setTitle] = useState(section.title), [description, setDescription] = useState(section.description), [error, setError] = useState(""), [busy, setBusy] = useState(false), menu = useRef(null);
  useEffect(() => {
    const close = (event) => { if (menu.current?.open && (event.key === "Escape" || (event.type === "mousedown" && !menu.current.contains(event.target)))) menu.current.open = false; };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, []);
  if (!editable) return null;
  const scope = section.custom && !section.fromAgency ? "project" : scopePref;   // une section créée dans ce projet n'existe pas ailleurs
  const send = (more) => JSON.stringify({ scope, cctpId: scope === "project" ? projectId : null, ...more });
  const run = async (fn) => { if (menu.current) menu.current.open = false; setBusy(true); setError(""); try { await fn(); await reload(projectId); return true; } catch (reason) { setError(errorText(reason)); return false; } finally { setBusy(false); } };
  const save = (extra = {}) => run(() => apiFetch(`${BASE}/${section.key}`, { method: "PUT", body: send({ title: title === section.standardTitle ? "" : title, description, hidden: extra.hidden ?? false }) }));
  const move = (delta) => { const next = [...keys]; [next[index], next[index + delta]] = [next[index + delta], next[index]]; return run(() => apiFetch(`${BASE}/order`, { method: "PUT", body: body(projectId, { order: next }) })); };
  const restore = () => run(() => apiFetch(`${BASE}/${section.key}?scope=${scopePref}${scopePref === "project" ? `&cctp_id=${projectId}` : ""}`, { method: "DELETE" }));
  const open = (name) => { menu.current.open = false; setTitle(section.title); setDescription(section.description); setError(""); setPanel(name); };
  const dirty = title !== section.title || description !== section.description;
  return <div data-section-menu={section.key}>
    <details className="row-menu" ref={menu}><summary aria-label={`Actions sur la section ${section.title}`} title="Actions sur la section" data-section-menu-toggle><Ellipsis size={18} aria-hidden="true" /></summary>
      <div className="row-menu-list" role="menu">
        <button type="button" role="menuitem" data-section-rename onClick={() => open("edit")}>Renommer / décrire</button>
        <button type="button" role="menuitem" data-section-hide disabled={busy} onClick={() => save({ hidden: true })}>Masquer cette section</button>
        <button type="button" role="menuitem" data-section-up disabled={busy || index === 0} onClick={() => move(-1)}>Monter</button>
        <button type="button" role="menuitem" data-section-down disabled={busy || index >= total - 1} onClick={() => move(1)}>Descendre</button>
        {section.custom ? <button type="button" role="menuitem" className="is-danger" data-section-delete disabled={busy} onClick={() => open("remove")}>{section.fromAgency ? "Retirer la section" : "Supprimer la section"}</button> : section.origin !== "standard" && <button type="button" role="menuitem" data-section-restore disabled={busy} onClick={restore}>Revenir au Standard</button>}</div></details>
    {panel === "edit" && createPortal(<LibDrawer title="Renommer la section" dirty={dirty} onClose={() => setPanel("")} data-section-edit-form>
      {error && <p className="lib-error" role="alert">{error}</p>}
      <form className="lib-form" onSubmit={async (event) => { event.preventDefault(); if (await save()) setPanel(""); }}>
        <label>Titre<input data-section-edit-title maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>Description<input data-section-edit-description maxLength={400} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <p className="lib-hint">{scope === "project" ? "Le changement concerne ce projet seulement." : "Le changement s’applique à votre agence, donc à vos prochains projets."}</p>
        <div className="lib-actions"><button type="submit" className="lib-main" data-section-edit-save disabled={busy || !title.trim() || !dirty}>Enregistrer</button><button type="button" onClick={() => setPanel("")}>Annuler</button></div></form></LibDrawer>, document.body)}
    {panel === "remove" && createPortal(<SectionRemoval section={section} scope="project" chooseScope projectId={projectId} onClose={() => setPanel("")} onDone={async (note, libraryOnly) => { setPanel(""); await Promise.all([reload(projectId), refreshQuestions(projectId)]); window.dispatchEvent(new CustomEvent("calepin:section-note", { detail: { note, key: section.key, scope: libraryOnly ? "agency" : "project" } })); }} />, document.body)}
    {error && !panel && <div className="err" role="alert">{error}</div>}
  </div>;
}
