import { useEffect, useState } from "react";
import { fixConsistencyIssue, getConsistencyFix } from "../api/client";
import { openDeliverable, openTarget } from "../utils/openDeliverable";
import { LibDrawer } from "./LibDrawer";

const FAMILIES = [["cloison", "Cloison"], ["doublage", "Doublage"], ["plafond", "Plafond / faux-plafond"], ["gaine", "Gaine / coffre"], ["habillage", "Habillage"], ["protection_feu", "Protection feu"], ["acoustique", "Traitement acoustique"], ["combles", "Combles / rampants"], ["enduit", "Enduit / reprise"], ["installation_provisoire", "Installation provisoire"], ["demolition_depose", "Démolition / dépose"]];
const REQUIREMENT = { fire_rating: ["Q-FEU01", "Q-FEU02"], acoustic_performance: ["Q-ACO01", "Q-ACO03"], thermal_performance: ["Q-TH01", "Q-TH02"] };
export const ACTION = { edit: "Corriger", merge: "Fusionner", split: "Séparer en deux ouvrages", move: "Attribuer à un autre ouvrage", create: "Créer l’ouvrage", delete: "Supprimer l’ouvrage", justify: "Justifier l’écart", sources: "Sources" };
const keyOf = (field) => `${field.lotId}|${field.workId || ""}|${field.questionId}`;
const place = (work) => `${work.name}${work.location ? `, ${work.location}` : ", sans localisation"}`;

function Field({ field, value, onChange }) {
  const id = `cf-${keyOf(field).replace(/[^\w-]/g, "_")}`, common = { id, "data-fix-field": field.questionId };
  const options = field.kind === "single" && value && !field.options.includes(value) ? [...field.options, value] : field.options;
  const picked = field.kind === "multi" ? value.split(" ; ").map((one) => one.trim()).filter(Boolean) : [];
  const toggle = (option) => onChange((picked.includes(option) ? picked.filter((one) => one !== option) : [...picked, option]).join(" ; "));
  return <div className="cf-field">
    <label htmlFor={field.kind === "multi" ? undefined : id}>{field.label}</label>
    {field.kind === "single" ? <select {...common} value={value} onChange={(event) => onChange(event.target.value)}><option value="">Non renseigné</option>{options.map((option) => <option key={option}>{option}</option>)}</select>
      : field.kind === "multi" ? <div className="cf-multi" role="group" aria-label={field.label} data-fix-field={field.questionId}>{[...new Set([...field.options, ...picked])].map((option) => <label key={option}><input type="checkbox" checked={picked.includes(option)} onChange={() => toggle(option)} />{option}</label>)}</div>
        : field.kind === "textarea" ? <textarea {...common} rows={4} value={value} onChange={(event) => onChange(event.target.value)} />
          : <><input {...common} type="text" value={value} list={field.options.length ? `${id}-list` : undefined} onChange={(event) => onChange(event.target.value)} />{field.options.length > 0 && <datalist id={`${id}-list`}>{field.options.map((option) => <option key={option} value={option} />)}</datalist>}</>}
    <small>{field.origin.label}{field.origin.document ? ` : ${field.origin.document}${field.origin.page ? `, page ${field.origin.page}` : ""}` : ""}</small>
  </div>;
}

function Sources({ context, onLeave, onOpenDocuments, onOpenLot }) {
  const go = (link) => { if (link) { onLeave(); link.go(); } };
  return <div className="cf-sources" data-fix-sources>
    <p><b>Règle vérifiée :</b> {context.rule}</p>
    <ul>{context.sources.map((row, index) => { const target = row.target || {};
      return <li key={index}>
        <b>{[row.lotTitle, row.work, row.location].filter(Boolean).join(" › ")}</b>
        {row.source && <span data-fix-source={row.source.code}>{row.source.label}{row.source.document ? ` : ${row.source.document}${row.source.page ? `, page ${row.source.page}` : ""}` : ""}</span>}
        {row.origin === "TEXT" ? <blockquote>{row.excerpt}</blockquote> : row.value && <span>Réponse : {row.value}{row.metric ? ` (${row.metric})` : ""}</span>}
        {row.source?.excerpt && <blockquote>{row.source.excerpt}</blockquote>}
        <span className="cf-links">
          {target.type === "QUESTION" && <button type="button" data-quality-open="QUESTION" onClick={() => go(openDeliverable("question", target))}>Voir la question</button>}
          {row.origin === "TEXT" && <button type="button" data-quality-open="TEXT" onClick={() => go(openDeliverable("cctp", { lotId: row.lotId, text: String(row.excerpt || "").replace(/^…|…$/g, "").trim() }))}>Voir le passage du CCTP</button>}
          {(target.type === "DOCUMENT_CONFLICT" || row.source?.code === "DOCUMENT") && <button type="button" data-quality-open="DOCUMENT_CONFLICT" onClick={() => { onLeave(); onOpenDocuments?.(target.type === "DOCUMENT_CONFLICT"); }}>Voir les documents</button>}
          {target.workId && <button type="button" onClick={() => go(openDeliverable("dpgf", { lotId: target.lotId, key: `${target.workId}::` }))}>Voir le poste DPGF</button>}
          {target.type === "LOT" && <button type="button" onClick={() => { onLeave(); onOpenLot?.(row.lotId); }}>Ouvrir le lot</button>}
        </span>
      </li>; })}</ul>
  </div>;
}

/** DCE-QA-01/02 : corrige l'anomalie dans la donnée d'origine, sans quitter le contrôle qualité. */
export function ConsistencyFix({ projectId, issue, start, lotName, onClose, onDone, onJustify, onOpenDocuments, onOpenLot }) {
  const [context, setContext] = useState(null), [mode, setMode] = useState(start), [draft, setDraft] = useState({}), [form, setForm] = useState({}), [busy, setBusy] = useState(false), [error, setError] = useState(""), [result, setResult] = useState(null);
  useEffect(() => { let alive = true; getConsistencyFix(projectId, issue.id).then((found) => alive && setContext(found), (reason) => alive && setError(reason.message || "Le détail n’a pas pu être chargé.")); return () => { alive = false; }; }, [projectId, issue.id]);
  const set = (key, value) => setForm((now) => ({ ...now, [key]: value }));
  const switchTo = (next) => { setMode(next); setForm({}); setDraft({}); setError(""); };
  const proof = (issue.evidence || []).find((row) => row.target?.workId) || issue.evidence?.[0] || {}, target = proof.target || {}, lotId = proof.lotId;
  const works = (context?.works || []).filter((work) => work.lotId === lotId), current = works.find((work) => work.id === target.workId);
  const paired = (issue.evidence || []).map((row) => row.target?.workId).filter(Boolean), other = works.find((work) => work.id === (form.other || [...new Set(paired)].find((id) => id !== target.workId)));
  const keep = other && form.keep === other.id ? other : current, drop = keep === current ? other : current;
  const differs = mode === "merge" && keep && drop ? Object.keys({ ...keep.answers, ...drop.answers }).filter((id) => keep.answers[id] && drop.answers[id] && keep.answers[id] !== drop.answers[id]) : [];
  const valueFields = (context?.fields || []).filter((field) => field.workId === target.workId && !["Q-W01", "Q-W02"].includes(field.questionId));
  const name = form.name ?? (mode === "create" ? proof.work || "" : current?.name || ""), family = form.family ?? proof.family ?? "", location = form.location ?? "";
  const found = Object.fromEntries((proof.requirements || []).filter((row, index, all) => all.findIndex((one) => one.kind === row.kind) === index).flatMap((row) => [[REQUIREMENT[row.kind][0], "Oui"], [REQUIREMENT[row.kind][1], row.display.replace(/^R (?=\d+,|\d+ m²)/, "")]]));
  const touched = mode === "edit" ? Object.keys(draft).length > 0 : mode === "justify" ? Boolean(form.note) : Object.keys(form).some((key) => key !== "confirm" && form[key]);
  const lost = (id) => (context?.deliverables.quantified || []).filter((key) => key.startsWith(`${id}::`)).length;
  const removed = mode === "merge" ? drop : mode === "delete" ? current : null;

  const send = async () => {
    setBusy(true); setError("");
    try {
      if (mode === "justify") { await onJustify(form.note.trim()); return; }
      const base = { op: mode, confirm: Boolean(form.confirm), lotId, workId: current?.id || "" };
      const body = mode === "edit" ? { op: "edit", changes: context.fields.filter((field) => keyOf(field) in draft).map((field) => ({ lotId: field.lotId, workId: field.workId, questionId: field.questionId, value: draft[keyOf(field)], expected: field.value })) }
        : mode === "create" ? { ...base, name, family, location, answers: found }
          : mode === "split" ? { ...base, name, location, answers: Object.fromEntries(valueFields.filter((field) => keyOf(field) in draft).map((field) => [field.questionId, draft[keyOf(field)]])) }
            : mode === "merge" ? { ...base, workId: keep.id, otherId: drop.id, answers: Object.fromEntries(differs.map((id) => [id, form[`pick:${id}`] ?? keep.answers[id]])) }
              : mode === "move" ? { ...base, otherId: form.other, questionId: target.questionId } : base;
      const done = await fixConsistencyIssue(projectId, issue.id, body);
      setDraft({}); setForm({}); setResult(done); await onDone();
    } catch (reason) { setError(reason.message || "La correction n’a pas été enregistrée."); } finally { setBusy(false); }
  };
  const ready = mode === "edit" ? Object.keys(draft).length > 0 : mode === "justify" ? Boolean(form.note?.trim()) : Boolean(form.confirm) && (mode === "create" ? name.trim() && family : mode === "split" ? name.trim() && (location.trim() || name.trim() !== current?.name) : mode === "move" ? form.other : true);
  const confirmText = { create: `Créer « ${name || "…"} » dans le lot ${lotName(lotId)}`, split: `Créer un second ouvrage à partir de « ${current?.name} »`, merge: drop ? `Garder « ${place(keep)} » et supprimer l’autre ouvrage` : "", move: "Attribuer cette exigence à l’ouvrage choisi", delete: `Supprimer « ${current?.name} » du questionnaire` }[mode];
  const tabs = (issue.actions || []).filter((action) => ["edit", "create", "merge", "split", "move", "delete", "justify"].includes(action)), frozen = context?.deliverables.dpgfFrozen;

  return <LibDrawer title={issue.title} onClose={onClose} dirty={!result && touched} data-consistency-fix={issue.checkType}>
    <div className="cf">
      <p>{issue.message}</p>
      {!context && !error && <p role="status">Chargement…</p>}
      {result ? <div className={`cf-result ${result.resolved ? "ok" : ""}`} role="status" data-fix-result={result.resolved ? "resolved" : "open"}>
        <b>{result.resolved ? "Anomalie corrigée" : "Correction enregistrée, mais l’anomalie reste à traiter"}</b>
        <p>{result.detail}</p>
        {result.textLots.length > 0 && <p>Le texte déjà rédigé n’a pas été modifié. Rédigez de nouveau le lot pour qu’il suive la correction.</p>}
        <p>{result.dpgfFrozen ? "La DPGF est figée : elle garde ses lignes actuelles." : "La DPGF suit la correction."}{result.planning ? result.planning === "FROZEN" ? " Le planning est figé : il ne change pas." : " Le planning est recalculé." : ""}</p>
        <div className="cf-actions">{result.textLots.length > 0 && <button type="button" onClick={() => { onClose(); onOpenLot?.(result.textLots[0]); }}>Ouvrir le lot {lotName(result.textLots[0])}</button>}<button type="button" className="lib-main" data-fix-close onClick={onClose}>Terminer</button></div>
      </div> : context && <>
        <div className="cf-tabs" role="group" aria-label="Que voulez-vous faire ?">{[...tabs, "sources"].map((action) => <button key={action} type="button" aria-pressed={mode === action} data-fix-mode={action} onClick={() => switchTo(action)}>{ACTION[action]}</button>)}</div>
        {mode === "sources" && <Sources context={context} onLeave={onClose} onOpenDocuments={onOpenDocuments} onOpenLot={onOpenLot} />}
        {mode === "edit" && (context.fields.length ? Object.values(context.fields.reduce((all, field) => { const key = `${field.lotId}|${field.workId}`; (all[key] ||= []).push(field); return all; }, {})).map((rows, index) => <fieldset key={index} disabled={!context.editable}><legend>{rows[0].work}<small>{lotName(rows[0].lotId)}</small></legend>
          {rows.map((field) => (field.shared !== null && field.shared !== undefined ? <div key={keyOf(field)} className="cf-field"><span>{field.label}</span><button type="button" onClick={() => { onClose(); openTarget({ module: "question", lotId: field.lotId, questionId: field.questionId }); }}>Modifier dans le cadrage</button></div>
            : <Field key={keyOf(field)} field={field} value={draft[keyOf(field)] ?? field.value} onChange={(value) => setDraft(({ [keyOf(field)]: _, ...rest }) => (value === field.value ? rest : { ...rest, [keyOf(field)]: value }))} />))}
        </fieldset>) : <p>Cette information n’est plus dans le questionnaire. Relancez le contrôle.</p>)}
        {(mode === "create" || mode === "split") && <fieldset><legend>{mode === "create" ? "Nouvel ouvrage" : "Second ouvrage"}<small>{mode === "split" ? `Il reprend toutes les réponses de « ${current?.name} », sauf celles que vous changez ici.` : lotName(lotId)}</small></legend>
          <div className="cf-field"><label htmlFor="cf-name">Nom de l’ouvrage</label><input id="cf-name" data-fix-name value={name} onChange={(event) => set("name", event.target.value)} /></div>
          {mode === "create" && <div className="cf-field"><label htmlFor="cf-family">Famille</label><select id="cf-family" data-fix-family value={family} onChange={(event) => set("family", event.target.value)}><option value="">Choisir</option>{FAMILIES.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></div>}
          <div className="cf-field"><label htmlFor="cf-location">Localisation</label><input id="cf-location" data-fix-location value={location} onChange={(event) => set("location", event.target.value)} placeholder={current?.location ? `Le premier est : ${current.location}` : ""} /></div>
          {mode === "split" && valueFields.map((field) => <Field key={keyOf(field)} field={field} value={draft[keyOf(field)] ?? field.value} onChange={(value) => { setDraft((now) => ({ ...now, [keyOf(field)]: value })); }} />)}
          {mode === "create" && Object.keys(found).length > 0 && <p>Exigences reprises du texte : {proof.requirements.map((row) => row.display).join(", ")}.</p>}
        </fieldset>}
        {mode === "merge" && (keep && drop ? <fieldset><legend>Ouvrage à garder</legend>
          {[current, other].map((work) => <label key={work.id} className="cf-choice"><input type="radio" name="cf-keep" checked={keep.id === work.id} onChange={() => set("keep", work.id)} />{place(work)}<small>{Object.keys(work.answers).length} réponses</small></label>)}
          {differs.length > 0 && <><p>Réponses différentes : choisissez celle à garder.</p>{differs.map((id) => <div key={id} className="cf-field"><span>{context.labels[id]}</span>{[keep, drop].map((work) => <label key={work.id} className="cf-choice"><input type="radio" name={`cf-${id}`} checked={(form[`pick:${id}`] ?? keep.answers[id]) === work.answers[id]} onChange={() => set(`pick:${id}`, work.answers[id])} />{work.answers[id]}</label>)}</div>)}</>}
        </fieldset> : <p>Un des deux ouvrages n’existe plus. Relancez le contrôle.</p>)}
        {mode === "move" && <fieldset><legend>Ouvrage concerné par cette exigence</legend>{works.filter((work) => work.id !== target.workId).map((work) => <label key={work.id} className="cf-choice"><input type="radio" name="cf-move" checked={form.other === work.id} onChange={() => set("other", work.id)} />{place(work)}</label>)}</fieldset>}
        {mode === "delete" && <p>L’ouvrage « {current?.name} » et ses {Object.keys(current?.answers || {}).length} réponses seront retirés du projet.</p>}
        {mode === "justify" && <div className="cf-field"><label htmlFor="cf-note">Pourquoi cet écart est-il normal ?</label><textarea id="cf-note" data-fix-note rows={4} maxLength={1000} value={form.note || ""} onChange={(event) => set("note", event.target.value)} /><small>Votre explication est gardée. Si les données changent, l’anomalie sera examinée de nouveau.</small></div>}
        {removed && lost(removed.id) > 0 && <p className="cf-warn">« {place(removed)} » a {lost(removed.id)} ligne{lost(removed.id) > 1 ? "s" : ""} de DPGF avec une quantité ou un prix. Ces saisies ne seront pas reportées.</p>}
        {!["sources", "justify"].includes(mode) && frozen && <p className="cf-warn">La DPGF de ce projet est figée : elle ne changera pas.</p>}
        {confirmText && <label className="cf-choice cf-confirm"><input type="checkbox" data-fix-confirm checked={Boolean(form.confirm)} onChange={(event) => set("confirm", event.target.checked)} />{confirmText}</label>}
        {mode !== "sources" && context.editable && <div className="cf-actions"><button type="button" className="lib-main" data-fix-save disabled={!ready || busy} onClick={send}>{busy ? "Enregistrement…" : mode === "edit" ? "Enregistrer la correction" : mode === "justify" ? "Enregistrer la justification" : ACTION[mode]}</button></div>}
        {!context.editable && <p>Vous pouvez consulter ce projet, mais pas le modifier.</p>}
      </>}
      {error && <p className="lib-error" role="alert">{error}</p>}
    </div>
  </LibDrawer>;
}
