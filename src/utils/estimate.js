import { fold, provenanceOf } from "./prestations";

/** Règles de calcul de l'estimation : les mêmes que la notice (feasibility_canonical.py). Un montant inconnu n'est jamais un zéro ; une fourchette reste une fourchette. */
export const uid = (prefix) => `${prefix}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
export const CATEGORY_LABEL = { PRELIMINARIES: "Installations et sujétions", DECONSTRUCTION: "Déposes", SITEWORKS: "Terrassements", STRUCTURE: "Structure", ENVELOPE: "Enveloppe", INTERIOR: "Aménagements intérieurs", MEP: "Équipements techniques", ACCESSIBILITY: "Accessibilité", EXTERNAL: "Aménagements extérieurs", ALLOWANCE: "Provisions" };
export const emptyPricing = () => ({ source_type: "NONE", unit_price_eur: null, min_unit_price_eur: null, max_unit_price_eur: null, standard_price_id: null, region: null, department: null, economic_base_month: null, confidence: "NONE", provenance_label: "À chiffrer", source_refs: [], disclaimer: null });
const round = (value) => Math.round(value * 100) / 100;
export function recompute(c) {
  const q = c.quantity, p = c.pricing || {}, pu = p.unit_price_eur, known = q !== null && q !== undefined;
  if (pu == null && p.min_unit_price_eur == null) return;   // montant saisi directement : rien à recalculer
  const times = (value) => (known && value != null ? round(q * value) : null);
  c.amount_eur = times(pu); c.min_eur = times(p.min_unit_price_eur); c.max_eur = times(p.max_unit_price_eur);
  c.origin = known ? "DERIVED" : "UNKNOWN"; c.formula = known ? `montant = quantité (${q}) × ${pu != null ? `prix unitaire (${pu})` : `fourchette (${p.min_unit_price_eur} à ${p.max_unit_price_eur})`}` : null;
}
export const familyOf = (c) => c.family || CATEGORY_LABEL[c.category] || "Autres postes";
export const keyOf = (c) => c.catalog_component_id || c.prestation?.key || c.service_library?.variant_id || "";
export const isMacro = (c) => keyOf(c).startsWith("FEAS.PACKAGE.");
export const isProvision = (c) => c.value_type === "ALLOWANCE" || c.prestation?.level === "PROVISION" || (c.category === "ALLOWANCE" && !isMacro(c));
export const hasAmount = (c) => c.amount_eur != null || c.min_eur != null;
export const isExcluded = (c) => c.applicability_status === "USER_EXCLUDED";
export const isCounted = (c) => !isExcluded(c) && c.applicability_status !== "TO_RECONSIDER" && c.option !== "EXCLUDED";
export const surfaceText = (value) => Number(value).toLocaleString("fr-FR");

export function totalsOf(scenario) {
  const all = scenario?.cost_components || [], shown = all.filter((c) => !isExcluded(c)), counted = shown.filter(isCounted), valued = counted.filter(hasAmount);
  const macro = valued.filter(isMacro), summed = macro.length && macro.length < valued.length ? valued.filter((c) => !isMacro(c)) : valued;   // ratio global et détail : deux vues du même périmètre
  const low = summed.reduce((sum, c) => sum + (c.min_eur ?? c.amount_eur), 0), high = summed.reduce((sum, c) => sum + (c.max_eur ?? c.amount_eur ?? c.min_eur), 0), exact = summed.every((c) => c.amount_eur != null);
  return { all, shown, counted, valued, summed, doubled: summed.length < valued.length, central: summed.length && exact ? summed.reduce((sum, c) => sum + c.amount_eur, 0) : null, low, high, missing: counted.length - valued.length, partial: counted.length > valued.length, provisions: summed.filter(isProvision) };
}
/** Le scénario présenté : celui qui est retenu, sinon le premier qui n'est pas écarté. */
export const mainScenario = (state) => { const list = state.scenarios || []; return list.find((s) => s.status === "RETAINED") || list.find((s) => state.decision?.scenario_id && s.id === state.decision.scenario_id) || list.find((s) => s.status !== "DISCARDED") || list[0]; };

const SOURCE = { AGENCY: "AGENCY_CURATED", HISTORY: "CLIENT_HISTORY", STANDARD: "STANDARD_REGIONAL" };
export function pricingFrom({ option, price, min = null, max = null, unitKnown = true }) {
  if (option && unitKnown) {
    const facts = provenanceOf(option), standard = option.level === "STANDARD" && !option.sourceId;
    return { ...emptyPricing(), source_type: standard ? "REFERENCE_EXTERNAL" : SOURCE[option.level], unit_price_eur: option.price, min_unit_price_eur: option.min ?? null, max_unit_price_eur: option.max ?? null, standard_price_id: option.level === "STANDARD" ? option.sourceId || null : null, region: option.place || null,
      economic_base_month: option.date ? String(option.date).slice(0, 7) : null, confidence: "MEDIUM", provenance_label: option.label, source_refs: [option.document, option.project].filter(Boolean), disclaimer: facts.source || null };
  }
  if (price == null && (min == null || max == null)) return emptyPricing();
  return { ...emptyPricing(), source_type: "USER", unit_price_eur: price ?? null, min_unit_price_eur: min, max_unit_price_eur: max, provenance_label: "Prix saisi" };
}

const blank = () => ({ id: uid("CC"), label: "", value_type: "WORKS", amount_eur: null, min_eur: null, max_eur: null, origin: "UNKNOWN", source_refs: [], formula: null, catalog_component_id: null, applicability_status: "USER_ADDED", generation_origin: "USER", generation_rule_ids: [], trigger_refs: [], quantity: null, unit: "u", quantity_origin: "UNKNOWN", pricing: emptyPricing(), assumptions: [] });
/** Une ligne choisie dans la fenêtre d'ajout devient un poste du scénario. La référence choisie est copiée : la bibliothèque peut changer sans modifier l'étude. */
export function postFrom(row, others) {
  const post = blank(), item = row.item, key = row.itemKey || item?.itemKey || "", study = item?.category && !others.some((c) => c.catalog_component_id === key);
  Object.assign(post, { label: row.label, unit: row.unit, family: row.family || null, quantity: row.quantity, quantity_origin: row.quantity === null ? "UNKNOWN" : "USER", pricing: pricingFrom(row), ...(study ? { catalog_component_id: key } : {}), ...(item?.category ? { category: item.category } : {}), value_type: item?.level === "PROVISION" ? "ALLOWANCE" : item?.level === "MACRO" ? "REFERENCE_VALUE" : "WORKS" });
  if (item || key) post.prestation = { key, label: item?.label || row.label, level: item?.level || "DETAILED", group: item?.group || null };
  if (key.startsWith("SVC.")) { const standard = item?.options.find((one) => one.level === "STANDARD"); post.service_library = { prestation_id: item?.group, variant_id: key, price_reference_id: standard?.sourceId || null, reference_price: standard?.price ?? null }; }
  recompute(post);
  return post;
}

const LIVE = ["existing_floor_area_m2", "parcel_area_m2", "capacity"];   // bases suivies par le serveur quand le cadrage change
export function applyEdit(c, form, surfaces) {
  const before = { quantity: c.quantity, basis: c.cadrage_basis || "" };
  Object.assign(c, { label: form.label, description: form.description || null, family: form.family || null, unit: form.unit, value_type: form.type, zone: form.zone || "", calc_method: form.method, assumptions: form.assumptions.split("\n").map((one) => one.trim()).filter(Boolean), source_refs: form.source.split(",").map((one) => one.trim()).filter(Boolean),
    option: form.optional ? c.option || "INCLUDED" : null, option_group: form.optional ? form.group.trim() || null : null });
  if (form.basis !== before.basis || form.quantity !== before.quantity) {
    const base = surfaces.find((one) => one.key === form.basis), live = base && LIVE.includes(base.key);
    c.cadrage_basis = live ? base.key : ""; c.quantity = form.quantity;
    c.quantity_origin = form.quantity === null ? "UNKNOWN" : live ? "DERIVED" : "USER"; c.quantity_inputs = live ? { [base.key]: base.value } : {};
    c.quantity_formula = live ? `quantity = project.cadrage_drivers.${base.key === "existing_floor_area_m2" ? "areas" : "complements"}.${base.key}` : null;
  }
  if (form.itemKey && !c.catalog_component_id) c.prestation = { ...(c.prestation || { label: form.label, level: "DETAILED", group: null }), key: form.itemKey };
  if (form.priceChanged) {
    const initial = c.pricing?.unit_price_eur != null && c.pricing.source_type !== "USER" ? { label: c.pricing.provenance_label, unit_price_eur: c.pricing.unit_price_eur } : c.pricing?.initial;
    c.pricing = pricingFrom(form); if (c.pricing.source_type === "USER" && initial) c.pricing.initial = initial;
    if (c.pricing.source_type === "NONE") Object.assign(c, { amount_eur: null, min_eur: null, max_eur: null, origin: "UNKNOWN", formula: null });
  }
  recompute(c);
}
/** Dans un groupe de variantes, inclure une option écarte les autres : deux options incompatibles ne s'additionnent jamais. */
export function includeOption(scenario, id, on) {
  const one = scenario.cost_components.find((c) => c.id === id);
  if (!one) return;
  one.option = on ? "INCLUDED" : "EXCLUDED";
  if (on && one.option_group) scenario.cost_components.forEach((c) => { if (c.id !== id && c.option && c.option_group && fold(c.option_group) === fold(one.option_group)) c.option = "EXCLUDED"; });
}
export function newScenario(state, id, label) {
  const kinds = ["NEW_BUILD", "RENOVATION", "EXTENSION", "RESTRUCTURING", "MIXED"], used = new Set(state.scenarios.map((s) => s.label));
  let n = state.scenarios.length + 1; while (used.has(`Scénario ${n}`)) n += 1;
  return { id, label: label || `Scénario ${n}`, kind: kinds.includes(state.project.project_nature) ? state.project.project_nature : "OTHER", status: "DRAFT", site_id: null, scope_summary: null, cost_components: [], performance_targets: [], phasing: null, dependency_investigation_ids: [], economic_horizon: null, deconstruction_strategy: null, source_refs: [] };
}
