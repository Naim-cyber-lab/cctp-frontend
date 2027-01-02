import { Fragment } from "react";
import { Plus, Trash2 } from "lucide-react";
import { complete, freshCondition, isGroup, isPresence, kindOf, operatorsOf, sentence, valuesOf, withOperator } from "../utils/ruleConditions";
import "../condition-editor.css";

function Answers({ condition, field, disabled, onChange }) {
  const kind = kindOf(field), values = valuesOf(condition), set = (value) => onChange({ ...condition, value });
  if (isPresence(condition.operator)) return null;
  if (condition.operator === "BETWEEN") return <span className="ce-between"><input type="number" aria-label="Minimum" data-condition-min value={values[0] ?? ""} disabled={disabled} onChange={(event) => set([event.target.value, values[1] ?? ""])} /> et <input type="number" aria-label="Maximum" data-condition-max value={values[1] ?? ""} disabled={disabled} onChange={(event) => set([values[0] ?? "", event.target.value])} /></span>;
  if (kind === "number" || kind === "text") return <input type={kind === "number" ? "number" : "text"} aria-label="Valeur attendue" data-condition-value maxLength={100} placeholder={kind === "number" ? "Nombre" : "Texte recherché"} value={values[0] ?? ""} disabled={disabled} onChange={(event) => set(event.target.value === "" ? [] : [event.target.value])} />;
  if (["EQ", "NEQ"].includes(condition.operator)) return <select aria-label="Réponse attendue" data-condition-value value={values[0] ?? ""} disabled={disabled} onChange={(event) => set(event.target.value ? [event.target.value] : [])}><option value="">Choisir une réponse</option>{field.values.map((one) => <option key={one.code} value={one.code}>{one.label}</option>)}</select>;
  return <div className="ce-answers" role="group" aria-label="Réponses attendues">{field.values.map((one) => <label key={one.code}><input type="checkbox" data-condition-answer={one.code} disabled={disabled} checked={values.includes(one.code)} onChange={(event) => set(event.target.checked ? [...values, one.code] : values.filter((value) => value !== one.code))} /> {one.label}</label>)}</div>;
}

function Condition({ condition, list, fields, disabled, onChange, onRemove }) {
  const field = fields[condition.field], standard = list.filter((one) => !one.custom), own = list.filter((one) => one.custom);
  const option = (one) => <option key={one.key} value={one.key}>{one.label}</option>;
  return <div className="ce-condition" data-feasibility-condition>
    <header><span>Question du cadrage</span>{!disabled && <button type="button" className="ce-icon" aria-label="Retirer cette condition" data-condition-remove onClick={onRemove}><Trash2 size={16} aria-hidden="true" /></button>}</header>
    <select aria-label="Question du cadrage" data-condition-field value={field ? condition.field : ""} disabled={disabled} onChange={(event) => onChange(freshCondition(fields[event.target.value]))}>
      {!field && <option value="">Question retirée</option>}
      {own.length ? <><optgroup label="Standard Calepin">{standard.map(option)}</optgroup><optgroup label="Questions de votre agence">{own.map(option)}</optgroup></> : standard.map(option)}</select>
    {field && <div className="ce-compare"><select aria-label="Comparaison" data-condition-operator value={condition.operator} disabled={disabled} onChange={(event) => onChange(withOperator(condition, event.target.value))}>{operatorsOf(field).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select>
      <Answers condition={condition} field={field} disabled={disabled} onChange={onChange} /></div>}
    {field && isPresence(condition.operator) && kindOf(field) === "enum" && <small>« Non connu à ce stade » compte comme non renseigné.</small>}
  </div>;
}

function Group({ group, list, fields, disabled, level, onChange, onRemove }) {
  const children = group.children || [], word = group.operator === "OR" ? "OU" : "ET", set = (next) => onChange({ ...group, operator: group.operator || "AND", children: next });
  const replace = (index, child) => set(children.map((one, at) => (at === index ? child : one))), remove = (index) => set(children.filter((_, at) => at !== index));
  return <div className={level ? "ce-group" : "ce-root"} data-condition-group={level}>
    <div className="ce-top"><div className="ce-switch" role="group" aria-label={level ? "Liaison dans ce groupe" : "Liaison entre les conditions"}>{[["AND", "Toutes les conditions (ET)"], ["OR", "Au moins une (OU)"]].map(([code, label]) => <button key={code} type="button" aria-pressed={(group.operator || "AND") === code} data-condition-link={code} disabled={disabled} onClick={() => onChange({ ...group, operator: code })}>{label}</button>)}</div>
      {level > 0 && !disabled && <button type="button" className="ce-icon" aria-label="Retirer ce groupe" data-condition-group-remove onClick={onRemove}><Trash2 size={16} aria-hidden="true" /></button>}</div>
    {children.map((child, index) => <Fragment key={index}>{index > 0 && <p className="ce-word">{word}</p>}
      {isGroup(child) ? <Group group={child} list={list} fields={fields} disabled={disabled} level={level + 1} onChange={(next) => replace(index, next)} onRemove={() => remove(index)} />
        : <Condition condition={child} list={list} fields={fields} disabled={disabled} onChange={(next) => replace(index, next)} onRemove={() => remove(index)} />}</Fragment>)}
    {!disabled && <div className="ce-add"><button type="button" data-feasibility-add-condition={level || ""} onClick={() => set([...children, freshCondition(list[0])])}><Plus size={16} aria-hidden="true" /> Ajouter une condition</button></div>}
    {!disabled && level < 2 && <details className="ce-more"><summary>Paramètres avancés</summary><p>Un groupe a sa propre liaison. Exemple : site occupé ET (plomb OU amiante).</p><button type="button" data-condition-add-group={level} onClick={() => set([...children, { operator: group.operator === "OR" ? "AND" : "OR", children: [freshCondition(list[0])] }])}><Plus size={16} aria-hidden="true" /> Ajouter un groupe</button></details>}
  </div>;
}

/** Éditeur visuel des conditions d'une règle de faisabilité : partagé par les points de vigilance et les règles métier. */
export function ConditionEditor({ value, list, fields, disabled = false, onChange }) {
  const all = (function collect(node) { return (node.children || []).flatMap((child) => (isGroup(child) ? collect(child) : [child])); })(value), missing = all.filter((one) => !complete(one, fields)).length;
  return <section className="ce" data-condition-editor>
    <Group group={value} list={list} fields={fields} disabled={disabled} level={0} onChange={onChange} />
    <p className="ce-summary" data-condition-summary aria-live="polite"><b>Résumé de la règle</b>{!all.length ? "Ajoutez une première condition." : missing ? `${missing} condition${missing > 1 ? "s" : ""} à compléter.` : sentence(value, fields)}</p>
  </section>;
}
