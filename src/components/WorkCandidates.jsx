import { Check, FolderPlus, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

// 1022 — Ouvrages proposés par l'ingestion documentaire, avant tout questionnaire. Calepin propose, l'utilisateur confirme : jamais de création silencieuse,
// jamais de doublon automatique (un ouvrage existant compatible est proposé d'abord). Aucun code interne à l'écran.
const FAMILIES = [["cloison", "Cloison"], ["doublage", "Doublage"], ["plafond", "Faux plafond"], ["gaine", "Gaine"], ["habillage", "Habillage"], ["protection_feu", "Protection feu"], ["acoustique", "Acoustique"], ["installation_provisoire", "Installation provisoire"], ["demolition_depose", "Démolition / dépose"]];
const errorText = (error) => error?.detail?.message || (typeof error?.detail === "string" ? error.detail : "") || error?.message || "Une erreur est survenue";

/** 1022 : ouvrage déjà présent, même famille et nom équivalent (sans accents ni casse) — mêmes règles que le serveur. */
const normName = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
function similarWork(form, works = []) {
  const target = normName(form?.name);
  if (!target || !form?.family) return null;
  return (works || []).find((w) => w.family === form.family && (() => { const other = normName(w.label); return other && (other === target || other.includes(target) || target.includes(other)); })()) || null;
}

export function WorkCandidates({ base, data, names, onChanged, onOpenQuestionnaire, onOpenWork }) {
  const [wc, setWc] = useState({ candidates: [], lotId: null, works: [] });
  const [form, setForm] = useState(null);     // { candidateId?, factIds, name, family, location }
  const [hidden, setHidden] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState(null);
  useEffect(() => { window.dispatchEvent(new CustomEvent("calepin:work-candidates", { detail: { count: wc?.candidates?.length || 0 } })); }, [wc]);   // compteur « ouvrages proposés »
  useEffect(() => { let live = true; apiFetch(`${base}/work-candidates`).then((r) => { if (live && r) setWc(r); }).catch(() => {}); return () => { live = false; }; }, [base, data]);
  const visible = wc.candidates.filter((c) => !hidden.includes(c.candidate_id));
  useEffect(() => {
    const open = (event) => {
      const factId = event.detail?.factId;
      const candidate = wc.candidates.find((c) => c.factIds.includes(factId));
      setCreated(null);
      setForm(candidate ? { candidateId: candidate.candidate_id, factIds: candidate.factIds, name: candidate.name, family: candidate.family || "", location: candidate.location || "" } : { factIds: [factId], name: "", family: "", location: "" });
      setTimeout(() => document.querySelector("[data-work-form]")?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
    };
    window.addEventListener("calepin:create-work", open);
    return () => window.removeEventListener("calepin:create-work", open);
  }, [wc]);
  const create = async (confirmDuplicate = false) => {
    setBusy(true); setError("");
    try {
      const r = await apiFetch(`${base}/work-candidates/create`, { method: "POST", body: JSON.stringify({ fact_ids: form.factIds, name: form.name, family: form.family, location: form.location || null, lot_id: wc.lotId, confirm_duplicate: confirmDuplicate }) });
      setCreated(r); setWc((prev) => ({ ...prev, candidates: prev.candidates.filter((c) => !c.factIds.some((id) => form.factIds.includes(id))) })); setForm(null);
      window.dispatchEvent(new CustomEvent("calepin:feasibility-changed"));
      await onChanged?.();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  const attachAll = async (candidate, match) => {
    setBusy(true); setError("");
    try {
      for (const factId of candidate.factIds) await apiFetch(`${base}/${factId}/attach`, { method: "POST", body: JSON.stringify({ lot_id: match.lotId, work_id: match.workId }) });
      setCreated({ label: match.label, facts: candidate.factIds.length, applied: candidate.factIds.length, attachedOnly: true });
      setWc((prev) => ({ ...prev, candidates: prev.candidates.filter((c) => c.candidate_id !== candidate.candidate_id) }));
      await onChanged?.();
    } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
  };
  if (!visible.length && !form && !created) return null;
  const nameOf = (c) => names[String(c.source?.documentId)] || "Document";
  return <section className="dr-group ef-wic-group" data-work-candidates>
    {created && <div className="ef-wic-done" data-work-created role="status"><Check size={16} /><div><b>{created.attachedOnly ? "Informations rattachées" : "Ouvrage créé"}</b><p>{created.label}</p><p>{created.facts} information{created.facts > 1 ? "s" : ""} {created.attachedOnly ? "rattachée" : "appliquée"}{created.facts > 1 ? "s" : ""}{!created.attachedOnly && created.referenceOnly ? ` dont ${created.referenceOnly} conservée${created.referenceOnly > 1 ? "s" : ""} comme référence` : ""}.</p></div>
      <button type="button" className="ef-btn ef-btn-primary ef-btn-sm" data-work-continue data-first-missing={created.firstMissing?.id || ""} onClick={() => (created.workId && created.firstMissing && onOpenWork ? onOpenWork(created.lotId, { workId: created.workId, questionId: created.firstMissing.id }) : onOpenQuestionnaire?.())}>{created.firstMissing ? `Continuer : ${created.firstMissing.label}` : "Continuer dans le questionnaire"}</button></div>}
    {visible.length > 0 && <><h3>{visible.length} ouvrage{visible.length > 1 ? "s" : ""} proposé{visible.length > 1 ? "s" : ""} <span className="dr-count">{visible.length}</span></h3>
      <p className="ef-hint">Calepin a regroupé les informations qui semblent appartenir au même ouvrage. Rien n’est créé sans votre accord.</p>
      <ul className="dr-list">{visible.map((c) => <li key={c.candidate_id} className="ef-card ef-wic" data-work-candidate={c.candidate_id}>
        <div className="dr-head"><b>{c.name}</b><span className="ef-conf ef-MEDIUM">{c.status === "PROVISIONAL" ? "Ouvrage provisoire" : "Nouvel ouvrage identifié"}</span></div>
        <p className="ef-hint">{c.status === "PROVISIONAL" ? <>Famille d’ouvrage identifiée : <b>{c.familyLabel || c.name}</b>. Les informations disponibles ne permettent pas encore d’identifier précisément l’ouvrage.</> : <>{c.items.length} information{c.items.length > 1 ? "s" : ""} détectée{c.items.length > 1 ? "s" : ""}</>}</p>
        <ul className="ef-wic-items">{c.items.map((i) => <li key={i.factId}><Check size={13} /> {i.label} : <b>{i.valueLabel}</b></li>)}</ul>
        {c.source?.documentId && <small className="ef-scope">Source : {nameOf(c)}{c.source.page ? ` · page ${c.source.page}` : ""}</small>}
        {c.matches?.length > 0 && <div className="ef-wic-match" data-work-match><b>Ouvrage probablement correspondant</b>{c.matches.map((m) => <div key={m.workId} className="ef-actions"><span>{m.label}</span><button type="button" className="ef-btn ef-btn-secondary ef-btn-sm" disabled={busy} data-work-attach-existing onClick={() => attachAll(c, m)}>Rattacher à cet ouvrage</button></div>)}</div>}
        <div className="ef-actions">
          <button type="button" className="ef-btn ef-btn-primary ef-btn-sm" disabled={busy} data-work-create onClick={() => { setCreated(null); setForm({ candidateId: c.candidate_id, factIds: c.factIds, name: c.name, family: c.family || "", location: c.location || "" }); }}><FolderPlus size={15} />{c.status === "PROVISIONAL" ? "Créer un ouvrage provisoire" : c.matches?.length ? "Créer un nouvel ouvrage" : "Créer cet ouvrage"}</button>
          <button type="button" className="ef-btn ef-btn-secondary ef-btn-sm" data-work-ignore onClick={() => setHidden([...hidden, c.candidate_id])}>{c.status === "PROVISIONAL" ? "Attendre d’autres informations" : "Ignorer"}</button>
        </div></li>)}</ul></>}
    {form && <div className="ef-card ef-wic-form" data-work-form>
      <h4>Créer un ouvrage</h4>
      <label>Nom proposé<input className="ef-field" value={form.name} data-work-name onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>Famille<select className="ef-field" value={form.family} data-work-family onChange={(e) => setForm({ ...form, family: e.target.value })}><option value="">Choisir la famille d’ouvrage</option>{FAMILIES.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      <label>Localisation<input className="ef-field" value={form.location} placeholder="Non connue" data-work-location onChange={(e) => setForm({ ...form, location: e.target.value })} /></label>
      <p className="ef-hint">{form.factIds.length} information{form.factIds.length > 1 ? "s" : ""} seront appliquée{form.factIds.length > 1 ? "s" : ""} à cet ouvrage. Le questionnaire ne s’ouvre pas : vous le complèterez ensuite.</p>
      {(() => { const twin = similarWork(form, wc?.works); return twin ? <div className="ef-wic-match" role="alert" data-work-duplicate><b>Un ouvrage proche existe déjà : « {twin.label} »</b><span>Rattachez-y plutôt ces informations, ou créez un second ouvrage si c’en est bien un autre.</span>
        <div className="ef-actions"><button type="button" className="ef-btn ef-btn-secondary ef-btn-sm" data-work-duplicate-attach disabled={busy} onClick={() => { const c = wc.candidates.find((x) => x.candidate_id === form.candidateId); setForm(null); if (c) attachAll(c, { workId: twin.workId, lotId: twin.lotId, label: twin.label }); }}>Rattacher à « {twin.label} »</button>
          <button type="button" className="ef-btn ef-btn-secondary ef-btn-sm" data-work-duplicate-create disabled={busy} onClick={() => create(true)}>Créer quand même</button></div></div> : null; })()}
      {error && <p className="ef-error" role="alert">{error}</p>}
      <div className="ef-actions"><button type="button" className="ef-btn ef-btn-secondary ef-btn-sm" onClick={() => { setForm(null); setError(""); }}>Annuler</button>
        <button type="button" className="ef-btn ef-btn-primary ef-btn-sm" data-work-confirm disabled={busy || !form.name.trim() || !form.family || Boolean(similarWork(form, wc?.works))} onClick={() => create(false)}>{busy ? <Loader2 size={15} className="spin" /> : null}Créer et appliquer</button></div>
    </div>}
    {error && !form && <p className="ef-error" role="alert">{error}</p>}
  </section>;
}
