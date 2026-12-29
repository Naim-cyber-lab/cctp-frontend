import { newScenario } from "./estimate";

/** PROJ-UX-01 — informations générales du projet : une seule donnée, celle du cadrage de faisabilité. Ce fichier dit où chaque information est rangée ; aucun écran n'en garde de copie. */
export const NATURE = { NEW_BUILD: "Construction neuve", RENOVATION: "Rénovation", EXTENSION: "Extension", RESTRUCTURING: "Restructuration", MIXED: "Opération mixte" };
export const USAGE = { HOUSING_INDIVIDUAL: "Maison individuelle", HOUSING_COLLECTIVE: "Logement collectif", OFFICE: "Bureaux", EDUCATION: "Enseignement", HEALTHCARE: "Santé", CULTURAL: "Culture", SPORTS: "Sport", OTHER: "Autre" };
export const OCCUPIED = { TRUE: "Site occupé", FALSE: "Site non occupé" };
export const TRI = { TRUE: "Oui", FALSE: "Non" };

const known = (value) => (value === undefined || value === null || value === "" || value === "UNKNOWN" ? null : value);
const drivers = (state) => state?.project?.cadrage_drivers || {};
const intoDrivers = (state, patch) => { state.project.cadrage_drivers = { ...(state.project.cadrage_drivers || {}), ...patch }; };
const phasing = (state) => (state?.scenarios || [])[0]?.phasing || {};
// Le phasage est rangé dans le premier scénario ; un projet neuf n'en a pas encore : on crée le même que l'estimation (identifiant fixe, jamais deux « Scénario 1 »).
const intoPhasing = (state, patch) => { state.scenarios ||= []; if (!state.scenarios.length) state.scenarios.push(newScenario(state, "SC-REF")); state.scenarios[0].phasing = { phases: [], constraints: [], ...(state.scenarios[0].phasing || {}), ...patch }; };
const clean = (list) => (list || []).map((line) => line.trim()).filter(Boolean);

/** key : nom du champ ; fieldKey : champ du cadrage à ouvrir ; concepts : informations lues dans les documents ; essential : utile à la rédaction de tous les lots. */
export const FIELDS = [
  { key: "nature", label: "Nature de l’opération", fieldKey: "project_nature", concepts: ["project.operation.type"], essential: true, options: NATURE, read: (s) => known(s?.project?.project_nature), write: (s, v) => { s.project.project_nature = v || "UNKNOWN"; } },
  { key: "usage", label: "Destination du bâtiment", fieldKey: "building_type", concepts: ["building.usage.primary"], essential: true, options: USAGE, read: (s) => known(drivers(s).building_type), write: (s, v) => intoDrivers(s, { building_type: v || "UNKNOWN" }) },
  { key: "occupied", label: "Occupation du site", question: "Site occupé pendant les travaux", fieldKey: "occupied_site", concepts: ["project.work_in_occupied_building"], essential: true, options: TRI, shown: OCCUPIED, read: (s) => known(s?.project?.occupied_site), write: (s, v) => { s.project.occupied_site = v || "UNKNOWN"; } },
  { key: "phasing", label: "Phasage particulier", concepts: ["project.phasing.required"], options: TRI, read: (s) => known(phasing(s).required), write: (s, v) => intoPhasing(s, { required: v || "UNKNOWN" }) },
  { key: "surface", label: "Surface du projet", fieldKey: "area_affected_floor_area_m2", concepts: ["project.area.affected"], none: "Non renseignée", text: (v) => `${Number(v).toLocaleString("fr-FR")} m²`, read: (s) => known(drivers(s).areas?.affected_floor_area_m2), write: (s, v) => intoDrivers(s, { areas: { ...(drivers(s).areas || {}), affected_floor_area_m2: v } }) },
  { key: "levels", label: "Nombre de niveaux", fieldKey: "levels", concepts: ["building.level_count"], read: (s) => known(drivers(s).levels), write: (s, v) => intoDrivers(s, { levels: v }) },
  { key: "city", label: "Commune", concepts: ["project.city"], none: "Non renseignée", read: (s) => known(s?.project?.location?.city), write: (s, v) => { s.project.location = { ...(s.project.location || {}), city: String(v || "").trim() || null }; } },
  { key: "description", label: "Description de l’opération", fieldKey: "programme_summary", concepts: ["project.description"], none: "Non renseignée", read: (s) => known(s?.project?.programme_summary), write: (s, v) => { s.project.programme_summary = String(v || "").trim() || null; } },
  { key: "phases", label: "Phases principales", concepts: [], list: true, read: (s) => clean(phasing(s).phases), write: (s, v) => intoPhasing(s, { phases: clean(v) }) },
  { key: "constraints", label: "Contraintes particulières", fieldKey: "operational_constraints", concepts: ["project.site_constraints", "project.access.constraints", "project.working_hours.constraints"], list: true, read: (s) => clean(s?.site_and_regulatory?.operational_constraints), write: (s, v) => { s.site_and_regulatory = { ...(s.site_and_regulatory || {}), operational_constraints: clean(v) }; } },
];
export const FIELD = Object.fromEntries(FIELDS.map((field) => [field.key, field]));
export const textOf = (field, value) => (value == null ? "" : field.shown?.[value] || field.options?.[value] || field.text?.(value) || String(value));
export const sameValue = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** D'où vient la valeur : { kind: DOCUMENT | CHANGED | PENDING | MANUAL, fact, source, filename, lost }. `null` : rien à dire. */
export function originOf(field, value, facts, documents) {
  if (!facts) return null;
  const mine = facts.filter((fact) => field.concepts.includes(fact.concept_id)), code = (fact) => fact.review?.application?.code;
  const applied = mine.find((fact) => code(fact) === "APPLIED") || mine.find((fact) => code(fact) === "CHANGED");
  const waiting = mine.find((fact) => ["PROPOSED", "EXTRACTED", "CONFLICTING"].includes(fact.status) && fact.value_label);
  const filled = field.list ? value.length > 0 : value != null;
  const describe = (fact, kind) => {
    const source = (fact.sources || []).find((one) => one.document_id) || null, doc = source && documents?.find((one) => String(one.id) === String(source.document_id));
    return { kind, fact, source, filename: doc?.filename || source?.filename || "Document du projet", lost: !source || (Array.isArray(documents) && !doc) };
  };
  if (applied && filled) return describe(applied, code(applied) === "CHANGED" ? "CHANGED" : "DOCUMENT");
  if (waiting && !filled) return describe(waiting, "PENDING");
  return filled ? { kind: "MANUAL" } : null;
}

/** Statut de la fiche. Une information facultative absente ne compte jamais. */
export function statusOf(state, conflicts = []) {
  const essential = FIELDS.filter((field) => field.essential), missing = essential.filter((field) => field.read(state) == null), many = (n) => (n > 1 ? "s" : "");
  if (missing.length === essential.length) return { code: "START", missing, text: `${missing.length} informations nécessaires à compléter` };
  const count = missing.length || (conflicts.length ? 1 : 0);
  if (count) return { code: "CONFIRM", missing, text: `${count} information${many(count)} à confirmer` };
  return { code: "OK", missing, text: "Informations essentielles renseignées" };
}
