import { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { apiFetch } from "../api/client";
import { openLibraryAt } from "./InlinePersonalization";
import { StatusBadge, useFieldConsequences } from "./FeasibilityImpactPanel";

/** 1083 / 1085 — « Personnaliser ce point à traiter » : d'où vient le point, quelle réponse l'a déclenché, ce qu'il entraîne, comment le faire disparaître, pour ce projet ou pour l'agence.
 *  Propre à l'écran « Points à traiter » : elle se ferme au clic en dehors (le même clic garde son effet), avec la croix, avec Échap, et dès que l'écran change. */
const ANSWERS = [["TRUE", "Oui"], ["FALSE", "Non"], ["UNKNOWN", "Non connu à ce stade"]];
const EFFECT = {
  SCOPE: { TRUE: "Le périmètre est confirmé : le point est traité et les impacts sont recalculés.", FALSE: "Le périmètre est exclu : le point est traité et les impacts sont recalculés.", UNKNOWN: "Le point reste à traiter (ou se rouvre)." },
  CHECK: { TRUE: "Le sujet est confirmé : le point reste à traiter, avec des actions à cadrer.", FALSE: "Le sujet est écarté : le point est traité et les impacts sont recalculés.", UNKNOWN: "Le point reste à traiter (ou se rouvre)." },
};
const messageOf = (e) => e?.detail?.message || e?.message || "Action impossible.";
const box = { border: "1px solid #dde5df", borderRadius: 10, padding: "8px 12px", display: "grid", gap: 4 };
export const setAt = (state, path, value) => { const keys = path.split("."), last = keys.pop(); let node = state; for (const key of keys) node = node[key] ??= {}; node[last] = value; };

function Consequences({ projectId, field }) {
  const result = useFieldConsequences(projectId, field);
  if (result.error) return <p className="muted" data-point-consequences-error>{result.error}</p>;
  if (!result.data) return <p className="muted">Chargement des conséquences…</p>;
  const rows = result.data.modules.filter((m) => m.status !== "NO_DIRECT" && m.module !== "project_context");
  if (!rows.length) return <p className="muted" style={{ margin: 0 }}>Cette information n’a pas d’autre conséquence que ce point et sa reprise dans la Notice.</p>;
  return <ul data-point-consequences style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 6 }}>{rows.map((m) => <li key={m.module} data-point-consequence={m.module}><span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><b>{m.title}</b><StatusBadge status={m.status} /></span><small className="muted">{m.text || m.declaredEffect}</small></li>)}</ul>;
}

export function PointRuleDrawer({ id, point, editable, update, settle, refresh, goTab, onClose }) {
  const [info, setInfo] = useState(null), [error, setError] = useState(""), [scope, setScope] = useState("project"), [tab, setTab] = useState("metier");
  const [answer, setAnswer] = useState(null), [off, setOff] = useState(null), [busy, setBusy] = useState(false), [note, setNote] = useState("");
  const [agency, setAgency] = useState(null), [choice, setChoice] = useState(""), [preview, setPreview] = useState(null), [agencySaved, setAgencySaved] = useState(null);
  const [leaving, setLeaving] = useState(null);   // clic retenu tant que l'utilisateur n'a pas choisi : continuer, ou quitter sans enregistrer
  const node = useRef(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const load = useCallback(async () => {
    try { const next = await apiFetch(`/cctps/${id}/feasibility/canonical/points/${encodeURIComponent(point.id)}/rule`); if (alive.current) { setInfo(next); setAnswer(null); setOff(null); } }
    catch (e) { if (alive.current) setError(messageOf(e)); }
  }, [id, point.id]);
  useEffect(() => { load(); }, [load]);
  const rules = info?.rules || [], main = rules[0], standard = rules.find((r) => r.origin === "STANDARD"), source = info?.source;
  useEffect(() => { if (scope !== "agency" || !standard || agency) return; apiFetch("/personalization/resolve", { method: "POST", body: JSON.stringify({ entityType: "feas_issue", entityId: standard.ref, projectId: id }) }).then((r) => alive.current && setAgency(r)).catch((e) => alive.current && setError(messageOf(e))); }, [scope, standard?.ref]); // eslint-disable-line react-hooks/exhaustive-deps

  const known = source?.value === null || source?.value === undefined || source?.value === "" ? "UNKNOWN" : source.value;
  const isOff = rules.length > 0 && rules.every((r) => r.projectOff);
  const answerChanged = answer !== null && answer !== known, offChanged = off !== null && off !== isOff;
  const dirty = answerChanged || offChanged || Boolean(choice && !agencySaved);
  const dirtyRef = useRef(false); dirtyRef.current = dirty;
  const close = useRef(onClose); close.current = onClose;
  const requestClose = useCallback(() => { if (dirtyRef.current) setLeaving({ target: null }); else close.current(); }, []);
  useEffect(() => {
    // phase de capture : la modale se ferme, puis le clic poursuit sa route jusqu'au bouton visé (onglet, module…)
    const onClick = (event) => {
      if (!event.target.isConnected || node.current?.contains(event.target)) return;
      if (!dirtyRef.current) { close.current(); return; }
      event.preventDefault(); event.stopPropagation(); setLeaving({ target: event.target });
    };
    const onKey = (event) => { if (event.key === "Escape") { event.stopPropagation(); requestClose(); } };
    document.addEventListener("click", onClick, true); document.addEventListener("keydown", onKey, true);
    return () => { document.removeEventListener("click", onClick, true); document.removeEventListener("keydown", onKey, true); };
  }, [requestClose]);
  useEffect(() => { document.body.classList.add("inline-drawer-open"); return () => document.body.classList.remove("inline-drawer-open"); }, []);
  const quit = () => { const target = leaving?.target; close.current(); if (target?.isConnected) setTimeout(() => target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window })), 0); };

  const run = async (fn) => { setBusy(true); setError(""); try { await fn(); } catch (e) { if (alive.current) setError(messageOf(e)); } finally { if (alive.current) setBusy(false); } };
  const saveProject = () => run(async () => {
    if (answerChanged) { update((s) => setAt(s, source.path, answer)); }
    await settle();
    if (offChanged) {
      for (const rule of rules) {
        if (off && !rule.projectOff) await apiFetch(`/cctps/${id}/feasibility/canonical/rules/override`, { method: "POST", body: JSON.stringify({ rule_ref: rule.ref, reason: "Écartée depuis le point à traiter" }) });
        if (!off && rule.projectOff) await apiFetch(`/cctps/${id}/feasibility/canonical/rules/override/${encodeURIComponent(rule.ref)}`, { method: "DELETE" }).catch((e) => { if (e?.status !== 404) throw e; });
      }
    }
    await refresh();
    await load();
    if (alive.current) setNote("Enregistré pour ce projet.");
  });
  const change = { projectId: id, entityId: standard?.ref, choice };
  const engine = String(main?.ref || "").startsWith("FIC-SCOPE-") ? "SCOPE" : "CHECK";
  const tabs = (items, value, set, attr) => <div role="tablist" className="inline-tabs" style={{ display: "flex", gap: 3 }}>{items.map(([key, text]) => <button key={key} type="button" role="tab" aria-selected={value === key} className={value === key ? "primary" : "secondary"} {...{ [attr]: key }} onClick={() => set(key)}>{text}</button>)}</div>;

  return <aside ref={node} className="inline-drawer" role="dialog" aria-label="Personnaliser ce point à traiter" data-inline-drawer data-point-drawer={point.id} style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(460px, 100vw)", background: "var(--paper, #fff)", boxShadow: "-4px 0 24px rgba(0,0,0,.18)", padding: 16, overflowY: "auto", zIndex: 60, display: "grid", gap: 10, alignContent: "start" }}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "start", gap: 8 }}>
      <div><small className="eyebrow">Personnaliser ce point à traiter</small><h3 style={{ margin: "2px 0" }} data-inline-title>{point.label}</h3>
        {main && <small className="muted" data-point-rule-origin>{[main.origin === "AGENCY" ? "Règle de votre agence" : "Standard Calepin", main.category].filter(Boolean).join(" · ")}</small>}</div>
      <button type="button" className="secondary" aria-label="Fermer" data-inline-close onClick={requestClose}><X size={14} /></button></header>
    {leaving && <div role="alertdialog" data-point-unsaved style={{ padding: "10px 12px", background: "#fff7e0", border: "1px solid #ecd9a0", borderRadius: 10 }}><b>Vous avez des modifications non enregistrées.</b>
      <div className="consult-buttons"><button type="button" data-point-unsaved-continue onClick={() => setLeaving(null)}>Continuer l’édition</button><button type="button" data-point-unsaved-quit onClick={quit}>Quitter sans enregistrer</button></div></div>}
    {error && <div className="err" role="alert" data-inline-error>{error}</div>}
    {!info && !error && <p className="muted">Chargement…</p>}
    {info && !rules.length && <p data-point-manual>Ce point a été ajouté à la main sur ce projet : aucune règle ne le crée ni ne le ferme.</p>}
    {rules.length > 0 && <>
      {tabs([["project", "Ce projet"], ["agency", "Mon agence"]], scope, setScope, "data-point-scope")}
      {tabs([["metier", "Impact métier"], ["rule", "Règle"], ["reach", "Portée"]], tab, setTab, "data-point-tab")}
      {tab === "metier" && <>
        <section data-inline-why><b>Pourquoi ce point apparaît-il ?</b>{rules.map((r) => <p key={r.ref} style={{ margin: "4px 0" }}>Parce que {r.because}.</p>)}<small className="muted" data-point-disappears>Il disparaît quand {main.disappears}.</small></section>
        {source && <section style={box} data-point-source={source.key}><small className="muted">Information source</small><b>{source.label}</b>
          <span>Réponse actuelle : <b data-point-source-value>{source.valueText}</b></span>
          {source.answerable && editable && scope === "project" ? <>
            <div role="radiogroup" aria-label="Réponse dans le cadrage" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>{ANSWERS.map(([code, text]) => <label key={code} className="inline-check"><input type="radio" name="point-answer" data-point-answer={code} checked={(answer ?? known) === code} onChange={() => { setAnswer(code); setNote(""); }} /> {text}</label>)}</div>
            <small className="muted" data-point-answer-effect>{EFFECT[engine][answer ?? known]}</small></>
            : <div><button type="button" className="link-button" data-point-open-cadrage onClick={() => { close.current(); goTab("cadrage"); }}>Voir ou modifier dans le cadrage</button></div>}</section>}
        <section style={box}><b>Conséquences métier</b>{source ? <Consequences projectId={id} field={source.key} /> : <p className="muted" style={{ margin: 0 }}>Le point est repris dans « Points restant à sécuriser » de la Notice tant qu’il n’est pas résolu. Il ne modifie aucun autre livrable.</p>}</section></>}
      {tab === "rule" && rules.map((r) => <section key={r.ref} style={box} data-point-rule-card={r.ref}><b>{r.name}</b><small className="muted">{r.origin === "AGENCY" ? "Règle de votre agence" : "Règle Standard Calepin"}</small>
        <span><b>SI</b> {r.because}</span><span><b>ALORS</b> le point est ajouté aux points à traiter</span><span><b>DISPARAÎT QUAND</b> {r.disappears}</span>
        {r.agencyRule && r.origin !== "AGENCY" && <span data-inline-agency>Votre agence : {r.agencyRule.name} · {r.agencyRule.status === "PUBLISHED" ? "publiée" : "brouillon"}</span>}
        <div><button type="button" className="link-button" data-inline-library onClick={() => openLibraryAt(id, { category: "feasibility", section: "rules", focus: r.agencyRule?.ruleKey || r.ref, label: "Bibliothèque › Faisabilité › Règles" })}>Voir dans la Bibliothèque</button></div></section>)}
      {tab === "reach" && scope === "project" && <section style={box} data-point-project-reach><b>Sur ce projet, que doit faire Calepin ?</b>
        {[[false, "Garder ce point", "Il suit la réponse donnée dans le cadrage."], [true, "Ne plus demander ce point sur ce projet", "La règle est écartée pour ce projet seulement. La réponse du cadrage ne change pas."]].map(([value, title, text]) => <label key={title} className="inline-check" style={{ display: "block" }}><input type="radio" name="point-off" data-point-project-option={value ? "OFF" : "KEEP"} disabled={!editable} checked={(off ?? isOff) === value} onChange={() => { setOff(value); setNote(""); }} /> <b>{title}</b><small className="muted" style={{ display: "block", marginLeft: 22 }}>{text}</small></label>)}</section>}
      {tab === "reach" && scope === "agency" && (!standard ? <p className="muted">Cette règle appartient déjà à votre agence : elle se modifie dans la Bibliothèque.</p> : !agency ? <p className="muted">Chargement…</p> : <section style={box} data-point-agency-reach><b>{agency.choiceLabel}</b>
        {agency.permissions?.canEdit ? <>{agency.options.map((o) => <label key={o.value} className="inline-check" style={{ display: "block" }}><input type="radio" name="point-agency" data-inline-option={o.value} checked={choice === o.value} onChange={() => { setChoice(o.value); setPreview(null); setAgencySaved(null); }} /> <b>{o.label}</b>{o.current ? " (actuel)" : ""}</label>)}
          {preview && <div data-inline-impact><p style={{ margin: "4px 0" }}><b>AVANT</b> : {preview.before.join(" · ") || "—"}</p><p style={{ margin: "4px 0" }}><b>APRÈS</b> : {preview.after.join(" · ") || "—"}</p><small className="muted">{preview.note}</small></div>}
          {agencySaved && <p className="ok" role="status" data-inline-saved>{agencySaved.note}</p>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="button" className="secondary" data-inline-preview disabled={busy || !choice} onClick={() => run(async () => setPreview(await apiFetch(agency.actions.preview, { method: "POST", body: JSON.stringify(change) })))}>Tester sur ce projet</button>
            <button type="button" className="primary" data-inline-draft disabled={busy || choice !== "DISABLE"} onClick={() => run(async () => setAgencySaved(await apiFetch(agency.actions.draft, { method: "POST", body: JSON.stringify(change) })))}>Enregistrer en brouillon</button></div></> : <p className="muted">Vous n’avez pas le droit de modifier les règles de l’agence.</p>}
        <small className="muted" data-inline-scope>{agency.scopeNote}</small></section>)}
      {editable && scope === "project" && <footer style={{ display: "flex", gap: 8, alignItems: "center", position: "sticky", bottom: 0, background: "var(--paper, #fff)", padding: "8px 0" }}>
        <button type="button" className="primary" data-point-save disabled={busy || !(answerChanged || offChanged)} onClick={saveProject}>Enregistrer</button>{note && <small role="status" data-point-saved>{note}</small>}</footer>}
    </>}
  </aside>;
}
