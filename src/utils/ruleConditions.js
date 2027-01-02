import { apiFetch } from "../api/client";

/** Conditions d'une règle de faisabilité : { operator: AND | OR, children: [condition | groupe] } ou { always: true }. Un seul vocabulaire pour les points de vigilance et les règles métier. */
export const PRESENCE = [["IS_EMPTY", "non renseigné"], ["IS_FILLED", "renseigné"]];
const CHOICE = [["EQ", "est égal à"], ["NEQ", "est différent de"], ["IN", "est l’une de ces réponses"], ["NOT_IN", "n’est aucune de ces réponses"]];
const MULTI = [["IN", "contient l’une de ces réponses"], ["NOT_IN", "ne contient aucune de ces réponses"]];
const NUMBER = [["GT", "est supérieur à"], ["GTE", "est supérieur ou égal à"], ["LT", "est inférieur à"], ["LTE", "est inférieur ou égal à"], ["BETWEEN", "est compris entre"], ["NUM_EQ", "est égal à"], ["NUM_NEQ", "est différent de"]];
const TEXT = [["CONTAINS", "contient"], ["NOT_CONTAINS", "ne contient pas"]];
const BY_KIND = { enum: CHOICE, multi: MULTI, number: NUMBER, text: TEXT, date: [] };

export const isGroup = (node) => Array.isArray(node?.children) && !node.field;
export const isAlways = (conditions) => Boolean(conditions?.always);
export const leavesOf = (conditions) => (conditions?.children || []).flatMap((child) => (isGroup(child) ? leavesOf(child) : [child]));
export const kindOf = (field) => field?.kind || "enum";
export const operatorsOf = (field) => [...(BY_KIND[kindOf(field)] || CHOICE), ...PRESENCE];
export const isPresence = (operator) => operator === "IS_EMPTY" || operator === "IS_FILLED";
export const valuesOf = (condition) => [].concat(condition.value ?? []);
const fits = (operator, field) => operatorsOf(field).some(([code]) => code === operator);

/** Condition neuve sur une question : comparaison la plus courante, aucune réponse choisie d'avance. */
export const freshCondition = (field) => { const operator = operatorsOf(field)[0][0]; return { field: field.key, operator, ...(isPresence(operator) ? {} : { value: operator === "BETWEEN" ? ["", ""] : [] }) }; };
/** Changer de comparaison garde les réponses encore utilisables. */
export const withOperator = (condition, operator) => {
  if (isPresence(operator)) return { field: condition.field, operator };
  const values = valuesOf(condition).filter((value) => value !== "");
  return { ...condition, operator, value: operator === "BETWEEN" ? [values[0] ?? "", values[1] ?? ""] : ["IN", "NOT_IN"].includes(operator) ? values : values.slice(0, 1) };
};

export function complete(condition, fields) {
  const field = fields[condition.field];
  if (!field || !fits(condition.operator, field)) return false;
  if (isPresence(condition.operator)) return true;
  const values = valuesOf(condition).map((value) => String(value).trim());
  if (kindOf(field) === "number") return condition.operator === "BETWEEN" ? values.length === 2 && values.every((value) => value !== "" && Number.isFinite(Number(value))) && Number(values[0]) <= Number(values[1]) : values.length > 0 && values[0] !== "" && Number.isFinite(Number(values[0]));
  return kindOf(field) === "text" ? (values[0] || "").length > 1 : values.length > 0;
}
/** Toutes les conditions sont remplies et aucun groupe n'est vide. */
export const ready = (conditions, fields) => isAlways(conditions) || ((conditions?.children || []).length > 0 && conditions.children.every((child) => (isGroup(child) ? ready(child, fields) : complete(child, fields))));

export function conditionText(condition, fields) {
  const field = fields[condition.field], operator = operatorsOf(field).find(([code]) => code === condition.operator)?.[1] || "";
  const label = field?.label || "Question retirée";
  if (isPresence(condition.operator)) return `${label} ${operator}`;
  const values = valuesOf(condition).map((value) => field?.values?.find((one) => one.code === value)?.label || value);
  if (condition.operator === "BETWEEN") return `${label} est compris entre ${values[0]} et ${values[1]}`;
  if (["EQ", "IN"].includes(condition.operator) && kindOf(field) === "enum") return `${label} = ${values.join(" ou ")}`;
  if (["NEQ", "NOT_IN"].includes(condition.operator) && kindOf(field) === "enum") return `${label} ≠ ${values.join(" ni ")}`;
  return `${label} ${operator} ${kindOf(field) === "text" ? `« ${values[0]} »` : values.join(" ou ")}`;
}
export const sentence = (conditions, fields) => (isAlways(conditions) ? "Toujours inclus, dès que le cadrage est commencé" : (conditions?.children || []).map((child) => (isGroup(child) ? `(${sentence(child, fields)})` : conditionText(child, fields))).join(conditions?.operator === "OR" ? " OU " : " ET "));

/** Publier une règle. L'adaptation d'un point réglementaire ou de sécurité demande une validation explicite ; `null` si elle est refusée. */
export async function publishRule(ruleKey, { sensitive = false, confirmed = false, propose = false } = {}) {
  if (sensitive && !confirmed && !window.confirm("Ce point du Standard Calepin touche à la réglementation ou à la sécurité.\nConfirmez-vous que votre agence l’adapte en connaissance de cause ?")) return null;
  return apiFetch(`/feasibility-rules/${ruleKey}/publish`, { method: "POST", body: JSON.stringify({ propose_existing: propose, confirm_sensitive: sensitive }) });
}
