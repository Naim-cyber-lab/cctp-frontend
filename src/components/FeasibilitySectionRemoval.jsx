import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";
import { LibDrawer } from "./LibDrawer";

const BASE = "/feasibility-fields/section-config";
const errorText = (reason) => reason?.detail?.message || reason?.message || "Action impossible.";
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

/** FEAS-UX-07 : confirmation avant de supprimer une section ajoutée. Les questions sont déplacées ou retirées, au choix, et ce qui en dépend est annoncé. */
export function SectionRemoval({ section, scope: initial, projectId, chooseScope = false, onClose, onDone }) {
  const [scope, setScope] = useState(initial), [found, setFound] = useState(null), [choice, setChoice] = useState("move"), [target, setTarget] = useState(""), [also, setAlso] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const project = scope === "project" ? `&cctp_id=${projectId}` : "";
  useEffect(() => {
    let live = true; setFound(null); setError("");
    apiFetch(`${BASE}/${section.key}/removal?scope=${scope}${project}`).then((data) => { if (!live) return; setFound(data); setTarget(data.targets[0]?.key || ""); setChoice("move"); }, (reason) => live && setError(errorText(reason)));
    return () => { live = false; };
  }, [section.key, scope]); // eslint-disable-line react-hooks/exhaustive-deps
  const retire = found?.action === "retire", questions = found?.questions || [], rules = questions.flatMap((row) => row.rules.map((rule) => ({ ...rule, of: row.label }))), drop = choice === "drop";
  const remove = async () => {
    setBusy(true); setError("");
    const how = !questions.length ? "" : drop ? "&drop_questions=true" : `&move_to=${target}`;
    try { await apiFetch(`${BASE}/${section.key}?scope=${scope}${projectId && (scope === "project" || also) ? `&cctp_id=${projectId}` : ""}${scope === "agency" && projectId && also ? "&also_project=true" : ""}${how}`, { method: "DELETE" }); await onDone(scope === "agency" && !also ? "Section supprimée de la bibliothèque de votre agence." : retire ? "Section retirée de ce projet. Vous pouvez la rétablir." : "Section supprimée. Vous pouvez la rétablir.", scope === "agency" && !also); }
    catch (reason) { setError(errorText(reason)); setBusy(false); }
  };
  return <LibDrawer title={retire ? "Retirer la section" : "Supprimer la section"} onClose={onClose} data-section-removal={section.key}>
    <h3>{section.title}</h3>
    {chooseScope && projectId && section.fromAgency && <fieldset className="sr-choice"><legend>Où ?</legend>
      <label><input type="radio" name="removal-scope" data-removal-scope="project" checked={scope === "project"} onChange={() => setScope("project")} /> Ce projet seulement</label>
      <label><input type="radio" name="removal-scope" data-removal-scope="agency" checked={scope === "agency"} onChange={() => setScope("agency")} /> La bibliothèque de mon agence</label></fieldset>}
    {error && <p className="lib-error" role="alert">{error}</p>}
    {found && <>
      <p>{retire ? "Elle disparaît de ce projet. Elle reste dans la bibliothèque de votre agence et dans vos autres projets." : scope === "agency" ? "Elle ne sera plus proposée dans vos prochains projets. Ceux qui l’utilisent déjà la gardent." : "Elle disparaît de ce projet."}</p>
      {scope === "agency" && projectId && <label className="lib-check"><input type="checkbox" data-removal-also checked={also} onChange={(event) => setAlso(event.target.checked)} /> La retirer aussi de ce projet</label>}
      {questions.length > 0 && <>
        <section data-removal-questions><h4>{plural(questions.length, "question", "questions")} dans cette section</h4>
          <ul className="lib-list">{questions.map((row) => <li key={row.id}><div><b>{row.label}</b>{(row.answered || row.rules.length > 0) && <p>{[row.answered && "a une réponse dans ce projet", row.rules.length > 0 && `utilisée par ${plural(row.rules.length, "règle", "règles")}`].filter(Boolean).join(", ")}</p>}</div></li>)}</ul></section>
        <fieldset className="sr-choice"><legend>Que faire de ces questions ?</legend>
          <label><input type="radio" name="removal-choice" data-removal-choice="move" checked={!drop} onChange={() => setChoice("move")} /> Les déplacer dans une autre section</label>
          {!drop && <select aria-label="Section d’arrivée" data-removal-target value={target} onChange={(event) => setTarget(event.target.value)}>{found.targets.map((one) => <option key={one.key} value={one.key}>{one.title}</option>)}</select>}
          <label><input type="radio" name="removal-choice" data-removal-choice="drop" disabled={!found.canDeleteQuestions} checked={drop} onChange={() => setChoice("drop")} /> Les {retire ? "retirer" : "supprimer"} avec la section</label>
          {!found.canDeleteQuestions && <small>Impossible : des règles de votre agence les utilisent.</small>}</fieldset>
        <section data-removal-effects className={drop ? "sr-warn" : undefined}><h4>Conséquences</h4>
          {!drop ? <p>Les questions, leurs réponses et leurs règles restent en place. Seul leur rangement change.</p> : <ul>
            <li>{found.answered ? `${plural(found.answered, "réponse ne sera plus affichée", "réponses ne seront plus affichées")} dans le projet ni dans la notice. Elles reviennent si vous rétablissez la section.` : "Aucune réponse n’est perdue."}</li>
            {rules.length > 0 && <li>{plural(rules.length, "règle ne se déclenchera plus", "règles ne se déclencheront plus")} dans ce projet : {[...new Set(rules.map((rule) => rule.name))].join(", ")}.{rules.some((rule) => rule.points) && " Les points à traiter qu’elles ajoutent seront réévalués."}{rules.some((rule) => rule.estimate) && " L’estimation aussi."}{rules.some((rule) => rule.notice) && " Leur texte quitte la notice."}</li>}</ul>}</section></>}
      <div className="lib-actions"><button type="button" className="lib-main" data-removal-confirm disabled={busy || (questions.length > 0 && !drop && !target)} onClick={remove}>{busy ? "Suppression…" : retire ? "Retirer de ce projet" : "Supprimer la section"}</button><button type="button" data-removal-cancel onClick={onClose}>Annuler</button></div></>}
    {!found && !error && <p>Recherche de ce qui en dépend…</p>}
  </LibDrawer>;
}

/** Sections supprimées, à rétablir au besoin. */
export function DeletedSections({ rows, scope, projectId, onDone, onError }) {
  const [busy, setBusy] = useState(false);
  if (!rows?.length) return null;
  const restore = async (row) => { setBusy(true); try { const done = await apiFetch(`${BASE}/${row.key}/restore`, { method: "POST", body: JSON.stringify({ scope, cctpId: scope === "project" ? projectId : null }) }); await onDone(`Section « ${row.title} » rétablie${done.questions ? ` avec ${plural(done.questions, "question", "questions")}` : ""}.`); } catch (reason) { onError(errorText(reason)); } setBusy(false); };
  return <details data-sections-deleted={scope}><summary className="muted">{plural(rows.length, "section supprimée", "sections supprimées")}{scope === "agency" ? " de la bibliothèque" : ""}</summary>
    <ul className="sr-deleted">{rows.map((row) => <li key={row.key}>{row.title}{row.at && <small> · {new Date(row.at).toLocaleDateString("fr-FR")}</small>} <button type="button" className="link-button" data-section-undelete={row.key} disabled={busy} onClick={() => restore(row)}>Rétablir</button></li>)}</ul></details>;
}
