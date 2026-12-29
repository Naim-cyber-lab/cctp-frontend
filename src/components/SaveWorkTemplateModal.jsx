import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { getWorkTemplate, saveWorkAsTemplate, setWorkTemplateText, updateWorkTemplate } from "../api/client";
import "../consultations.css";

const FAMILY_LABELS = { cloison: "Cloison distributive", doublage: "Doublage", plafond: "Faux plafond", gaine: "Gaine / coffre", habillage: "Habillage", protection_feu: "Protection feu", acoustique: "Traitement acoustique", combles: "Combles / rampants", enduit: "Enduit / reprise", installation_provisoire: "Installation provisoire", demolition_depose: "Démolition / dépose" };
const show = (value) => (Array.isArray(value) ? value.join(", ") : typeof value === "object" && value !== null ? JSON.stringify(value) : String(value));

/** « Enregistrer comme modèle d'ouvrage » depuis un ouvrage d'un CCTP : le modèle est construit à partir de l'état du questionnaire de l'ouvrage (pas du texte final) ;
 *  les informations propres au projet (repère, quantité, hauteur, zone…) sont exclues par défaut et listées dans « Voir le détail ». */
export function SaveWorkTemplateModal({ projectId, work, origin = null, texts = {}, onClose }) {
  const [form, setForm] = useState({ name: work.answers?.["Q-W01"] || work.label || "", workFamily: FAMILY_LABELS[work.family] || "", description: "" });
  const [preview, setPreview] = useState(null);
  const [detail, setDetail] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);
  // ouvrage venu d'un modèle : on peut mettre à jour ce modèle (nouvelle version) ou en créer un autre ; rien n'est choisi d'avance à sa place
  const [source, setSource] = useState(null), [target, setTarget] = useState("new");
  useEffect(() => { if (origin?.templateId) getWorkTemplate(origin.templateId).then((item) => { if (item.status === "ACTIVE") setSource(item); }).catch(() => {}); }, [origin?.templateId]);

  const [keep, setKeep] = useState(null), [initial] = useState(() => ({ name: form.name, workFamily: form.workFamily, description: "" })), [confirmQuit, setConfirmQuit] = useState(false);
  useEffect(() => {
    saveWorkAsTemplate({ cctpId: projectId, workId: work.id, name: form.name, workFamily: form.workFamily, save: false }).then((result) => { setPreview(result); setKeep(new Set(result.reusable.map((row) => row.questionId))); }).catch((reason) => setError(reason.message));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const defaultKeep = preview ? new Set(preview.reusable.map((row) => row.questionId)) : new Set();
  const dirty = !saved && (form.name !== initial.name || form.workFamily !== initial.workFamily || form.description !== initial.description || (keep && (keep.size !== defaultKeep.size || [...keep].some((id) => !defaultKeep.has(id)))));
  const requestClose = () => { if (dirty) setConfirmQuit(true); else onClose(); };
  useEffect(() => { const onKey = (event) => { if (event.key === "Escape") { event.stopPropagation(); requestClose(); } }; document.addEventListener("keydown", onKey, true); return () => document.removeEventListener("keydown", onKey, true); });
  const toggle = (id) => setKeep((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const save = async () => {
    if (!form.name.trim() || !form.workFamily.trim()) { setError("Indiquez le nom du modèle et sa famille d’ouvrage."); return; }
    setBusy(true); setError("");
    if (target === "update") {
      try {
        const template = await updateWorkTemplate(source.id, { answers: preview.reusable.filter((row) => keep?.has(row.questionId)).map((row) => ({ questionId: row.questionId, value: row.value })), changeNote: "Mis à jour depuis un CCTP" });
        for (const [block, own] of Object.entries(texts)) template.versionNumber = (await setWorkTemplateText(source.id, block, own)).versionNumber;
        setSaved({ template, reusableCount: template.answers.length });
      } catch (reason) { setError(reason.message); } finally { setBusy(false); }
      return;
    }
    try { setSaved(await saveWorkAsTemplate({ cctpId: projectId, workId: work.id, name: form.name, workFamily: form.workFamily, description: form.description, keepQuestionIds: [...(keep || [])], save: true })); }
    catch (reason) { setError(reason.message); } finally { setBusy(false); }
  };

  return <div className="consult-modal-backdrop" data-save-template-modal onMouseDown={(event) => event.target === event.currentTarget && requestClose()}>
    <div className="consult-modal template-editor" role="dialog" aria-modal="true" aria-label="Enregistrer comme modèle d’ouvrage">
      <header className="template-editor-head"><div><small>Plâtrerie</small><h3>Créer un modèle d’ouvrage</h3></div><button type="button" className="icon close" aria-label="Fermer" onClick={requestClose}><X size={18} /></button></header>
      {confirmQuit && <div role="alertdialog" data-save-template-unsaved style={{ margin: "8px 0", padding: "10px 12px", background: "#fff7e0", border: "1px solid #ecd9a0", borderRadius: 10 }}><b>Vous avez des modifications non enregistrées.</b>
        <div className="consult-buttons"><button type="button" data-save-template-continue onClick={() => setConfirmQuit(false)}>Continuer l’édition</button><button type="button" data-save-template-quit onClick={onClose}>Quitter sans enregistrer</button></div></div>}
      {error && <div className="login-error" role="alert" data-save-template-error>{error}</div>}
      {saved ? <div data-save-template-done>
        <p><b>Modèle « {saved.template.name} » {target === "update" ? "mis à jour" : "enregistré"}</b> (version {saved.template.versionNumber || 1}, {saved.reusableCount} information{saved.reusableCount > 1 ? "s" : ""} réutilisable{saved.reusableCount > 1 ? "s" : ""}).</p>
        <p className="consult-hint">Il est enregistré dans la Bibliothèque de l’agence, CCTP, Mes ouvrages. Il sera proposé dans vos prochains CCTP ; ce projet ne change pas.</p>
        <div className="consult-buttons"><button type="button" data-save-template-see onClick={() => { onClose(); window.dispatchEvent(new CustomEvent("calepin:open-library", { detail: { projectId, target: { section: "types", focus: saved.template.id } } })); }}>Voir l’ouvrage enregistré</button><button type="button" className="primary" onClick={onClose}>Fermer</button></div>
      </div> : <>
        {source && <fieldset className="template-preview" data-save-template-target style={{ margin: "0 0 12px" }}><legend>Où enregistrer ?</legend>
          <label style={{ display: "flex", gap: 8 }}><input type="radio" name="template-target" checked={target === "new"} onChange={() => setTarget("new")} /> Nouveau modèle, l’original ne change pas</label>
          <label style={{ display: "flex", gap: 8 }}><input type="radio" name="template-target" data-save-template-update checked={target === "update"} onChange={() => setTarget("update")} /> Mettre à jour « {source.name} » pour toute l’agence (version {(source.versions?.[0]?.versionNumber || source.versionNumber || 1) + 1})</label></fieldset>}
        <div className="template-editor-step" hidden={target === "update"}>
          <label>Nom<input data-save-template-name maxLength={160} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
          <label>Lot<input value="Plâtrerie – Isolation" disabled /></label>
          <label>Famille d’ouvrage<input data-save-template-family maxLength={80} value={form.workFamily} onChange={(event) => setForm({ ...form, workFamily: event.target.value })} placeholder="Ex. Cloison distributive" /></label>
          <label>Description<textarea rows={2} maxLength={2000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        </div>
        {preview ? <div className="template-preview" data-save-template-summary>
          <p>Informations réutilisables détectées : <b data-reusable-count>{preview.reusableCount}</b></p>
          <p>Informations propres au projet exclues : <b data-excluded-count>{preview.excludedCount}</b></p>
          <p className="consult-hint">Réponses à conserver dans le modèle. Décochez ce que vous ne souhaitez pas réutiliser. Les données propres au projet (localisation, quantités…) ne se standardisent pas. Ce modèle ne change pas cet ouvrage : il sert de point de départ pour les futurs projets.</p>
          <ul className="template-keep-list" data-save-template-keep style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 4 }}>
            {[...preview.reusable, ...preview.excluded].map((row) => <li key={row.questionId} className={defaultKeep.has(row.questionId) ? "" : "excluded"}><label style={{ display: "flex", gap: 8, alignItems: "baseline" }}><input type="checkbox" data-save-template-keep-answer={row.questionId} disabled={!defaultKeep.has(row.questionId)} checked={Boolean(keep?.has(row.questionId))} onChange={() => toggle(row.questionId)} /><span><b>{row.label}</b> <span className="muted">{show(row.value)}</span>{!defaultKeep.has(row.questionId) && <small className="muted"> · propre au projet, non réutilisable</small>}</span></label></li>)}
            {preview.reusable.length + preview.excluded.length === 0 && <li>Aucune réponse renseignée pour cet ouvrage.</li>}</ul>
        </div> : !error && <p className="panel-empty">Analyse de l’ouvrage…</p>}
        <div className="consult-buttons template-editor-actions"><button type="button" onClick={requestClose}>Annuler</button><button type="button" className="primary" data-save-template-submit disabled={busy || !preview} onClick={save}><Check size={14} /> {busy ? "Enregistrement…" : "Enregistrer"}</button></div>
      </>}
    </div>
  </div>;
}
