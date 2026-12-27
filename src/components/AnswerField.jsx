import { useMemo } from "react";

const optionsOf = (value) => String(value || "").split(";").map((item) => item.trim()).filter(Boolean);
export const EDITABLE = new Set(["single", "multi", "text", "textarea", "number"]);
export const answerText = (value) => (Array.isArray(value) ? value.map(answerText).join(", ") : value && typeof value === "object" ? Object.values(value).map(answerText).filter(Boolean).join(", ") : String(value ?? ""));

/** Champ d'une réponse du questionnaire, hors du questionnaire (fiche d'ouvrage, validation d'un import). Une valeur déjà enregistrée qui n'est pas dans la liste reste proposée. */
export function AnswerField({ question, value, onChange, disabled = false }) {
  const options = useMemo(() => { const list = optionsOf(question.options), now = Array.isArray(value) ? value : value ? [String(value)] : []; return [...list, ...now.filter((one) => !list.includes(one))]; }, [question.options, value]);
  const common = { "data-answer-field": question.id, "aria-label": question.label, disabled };
  if (question.answer_type === "single") return <select {...common} value={value ?? ""} onChange={(event) => onChange(event.target.value)}><option value="">Non renseigné</option>{options.map((option) => <option key={option}>{option}</option>)}</select>;
  if (question.answer_type === "multi") { const picked = Array.isArray(value) ? value : value ? [value] : []; return <span className="lib-multi" role="group" aria-label={question.label}>{options.map((option) => <label key={option}><input type="checkbox" data-answer-field={question.id} disabled={disabled} checked={picked.includes(option)} onChange={(event) => onChange(event.target.checked ? [...picked, option] : picked.filter((one) => one !== option))} /> {option}</label>)}</span>; }
  if (question.answer_type === "textarea" || String(value ?? "").length > 90) return <textarea {...common} rows={Math.min(8, Math.max(3, Math.ceil(answerText(value).length / 70)))} value={answerText(value)} onChange={(event) => onChange(event.target.value)} />;
  return <input {...common} type="text" maxLength={300} value={answerText(value)} onChange={(event) => onChange(event.target.value)} />;
}
