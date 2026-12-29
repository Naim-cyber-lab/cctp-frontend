import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { apiFetch } from "../api/client";
import { answerText, fieldLabel, useFeasOverrides, visibleCodes } from "./FeasibilityFieldDrawer";
import { CustomAnswerInput, reloadCustomQuestions, useCustomQuestions } from "./FeasibilityCustomQuestions";
import "../point-answer.css";

/** 1103 : la question du cadrage à l'origine d'un point, posée dans la carte. La réponse est écrite au même endroit que dans le cadrage : il n'existe qu'une réponse, et le même moteur en tire les conséquences. */
const empty = (value) => value === null || value === undefined || value === "" || value === "UNKNOWN";
const HINT = {
  SCOPE: { TRUE: "Le périmètre est confirmé : le point sera résolu et l’estimation mise à jour.", FALSE: "Ces travaux sont exclus : le point sera résolu.", UNKNOWN: "Le périmètre reste à déterminer. Le point restera ouvert." },
  CHECK: { TRUE: "Le sujet est confirmé : le point restera ouvert pour cadrer les actions.", FALSE: "Le sujet est écarté : le point sera résolu.", UNKNOWN: "Le point restera ouvert." },
};
const selectorOf = (key) => (key.startsWith("intervention_") ? `[data-canon-intervention="${key.slice(13)}"]` : key.startsWith("complement_") ? `[data-canon-complement="${key.slice(11)}"]` : key.startsWith("area_") ? `[data-canon-area="${key.slice(5)}"]`
  : key === "programme_summary" ? "[data-canon-programme]" : key === "budget_ceiling_eur" ? '[data-canon-field="financial_framework.budget_ceiling_eur"]' : key === "site_address" ? "[data-canon-sites]" : key === "target_date" ? "[data-canon-project]"
  : ["project_nature", "occupied_site"].includes(key) ? `[data-canon-field="project.${key}"]` : `[data-canon-driver="${key}"]`);
const setValue = (state, question, value) => {
  if (question.key === "site_address") {
    if (state.sites?.length) state.sites[0].address = value;
    else (state.sites ||= []).push({ id: "SITE-1", label: "Site principal", address: value, constraints: [], servitudes: [], land_control: "UNKNOWN", source_refs: [] });
    return;
  }
  const keys = question.path.split("."), last = keys.pop();
  let node = state;
  for (const key of keys) node = node[key] ??= {};
  node[last] = value;
};
const openCadrage = (selector) => window.dispatchEvent(new CustomEvent("calepin:feas-goto", { detail: { view: "cadrage", selector } }));

export function PointAnswer({ projectId, question, editable, update, settle, refresh, onAnswered, onDirty }) {
  const overrides = useFeasOverrides(projectId);
  const [draft, setDraft] = useState(undefined), [busy, setBusy] = useState(false), [error, setError] = useState("");
  if (question.custom) return <CustomPointAnswer projectId={projectId} ids={question.custom} editable={editable} refresh={refresh} onAnswered={onAnswered} />;
  const { key, kind } = question, choice = kind === "choice";
  const saved = choice ? question.value || "UNKNOWN" : question.value ?? "";
  const value = draft === undefined ? saved : draft;
  const number = kind === "number" && value !== "" ? Number(String(value).replace(",", ".")) : null;
  const invalid = kind === "number" && value !== "" && !(number > 0);
  const label = fieldLabel(overrides, key, question.label);
  const title = key.startsWith("intervention_") && label === question.label ? `Les travaux comprennent-ils : ${label} ?` : label;
  const changed = String(value) !== String(saved);
  useEffect(() => { onDirty?.(changed); return () => onDirty?.(false); }, [changed]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    setBusy(true); setError("");
    const next = choice ? value : kind === "number" ? number : String(value).trim() || null;
    try {
      update((state) => { if (!state.project.cadrage_drivers && question.path.startsWith("project.cadrage_drivers")) state.project.cadrage_drivers = { areas: {}, interventions: {} }; setValue(state, question, next); });
      if ((await settle()) === false) throw new Error("La réponse n’a pas pu être enregistrée. Réessayez dans un instant.");
      await refresh();
      setDraft(undefined); onAnswered(empty(next) ? "" : title);
    } catch (reason) { setError(reason?.detail?.message || reason?.message || "La réponse n’a pas pu être enregistrée."); } finally { setBusy(false); }
  };
  const codes = choice ? visibleCodes(overrides, key, question.options.map((option) => option.code), value) : [];
  const text = (code) => answerText(overrides, key, code, question.options.find((option) => option.code === code)?.label || code);
  const common = { disabled: !editable || busy, "aria-label": title, "data-point-field": key };
  const buttons = choice && (codes.length <= 3 || overrides?.overrides?.[key]?.display === "radio");
  const hint = choice ? HINT[question.engine]?.[value] || (empty(value) ? "Le point restera ouvert tant que la réponse n’est pas connue." : "") : "";
  return (
    <div className="point-answer" data-point-question={key}>
      <b>{title}</b>
      <small>Question du cadrage</small>
      {buttons ? <div role="radiogroup" aria-label={title} className="point-answer-choices">{codes.map((code) => <label key={code}><input type="radio" name={`point-${key}`} data-point-reply={code} disabled={common.disabled} checked={value === code} onChange={() => setDraft(code)} /> {text(code)}</label>)}</div>
        : choice ? <select {...common} value={value} onChange={(event) => setDraft(event.target.value)}>{codes.map((code) => <option key={code} value={code}>{text(code)}</option>)}</select>
        : kind === "long" ? <textarea {...common} rows={3} value={value} onChange={(event) => setDraft(event.target.value)} />
        : <span className="point-answer-input"><input {...common} type={kind === "number" ? "number" : kind === "date" ? "date" : "text"} min={kind === "number" ? "0" : undefined} step="any" value={value} placeholder={kind === "number" ? "À renseigner" : ""} onChange={(event) => setDraft(event.target.value)} />{question.unit && <span>{question.unit}</span>}</span>}
      {hint && <small aria-live="polite" data-point-hint>{hint}</small>}
      {error && <p role="alert" className="point-answer-error">{error}</p>}
      <div className="point-answer-foot">
        <button type="button" className="link-button" data-point-see-cadrage onClick={() => openCadrage(selectorOf(key))}><ArrowUpRight size={14} aria-hidden="true" /> Voir dans le cadrage</button>
        {editable && <button type="button" className="point-answer-save" data-point-reply-save disabled={busy || invalid || String(value) === String(saved)} onClick={save}>{busy ? "Enregistrement…" : "Enregistrer la réponse"}</button>}
      </div>
    </div>
  );
}

/** Question ajoutée par l'agence : même saisie et même enregistrement que dans le cadrage. */
function CustomPointAnswer({ projectId, ids, editable, refresh, onAnswered }) {
  const data = useCustomQuestions(projectId), [error, setError] = useState("");
  const questions = (data?.questions || []).filter((question) => ids.includes(question.id.replaceAll("-", "")));
  const answer = async (question, value) => {
    setError("");
    try {
      await apiFetch(`/feasibility-fields/custom-answers/${question.id}?cctp_id=${projectId}`, { method: "PUT", body: JSON.stringify({ value }) });
      await reloadCustomQuestions(projectId); await refresh();
      onAnswered(empty(value) ? "" : question.label);
    } catch (reason) { setError(reason?.detail?.message || reason?.message || "La réponse n’a pas pu être enregistrée."); }
  };
  if (!questions.length) return null;
  return questions.map((question) => (
    <div key={question.id} className="point-answer" data-point-question={`cq:${question.id}`}>
      <b>{question.label}</b>
      <small>Question de votre agence, enregistrée dès que vous répondez</small>
      <CustomAnswerInput question={question} value={data.answers?.[question.id]} disabled={!editable} onChange={(value) => answer(question, value)} />
      {error && <p role="alert" className="point-answer-error">{error}</p>}
      <div className="point-answer-foot"><button type="button" className="link-button" onClick={() => openCadrage(`[data-custom-question="${question.id}"]`)}><ArrowUpRight size={14} aria-hidden="true" /> Voir dans le cadrage</button></div>
    </div>
  ));
}
