/** FEAS-UX-05 : état d'une section du cadrage. Seules les informations principales comptent ; une question sans objet pour ce projet n'est jamais « manquante ». */
export const isBlank = (value) => value === null || value === undefined || value === "" || value === "UNKNOWN" || (Array.isArray(value) && !value.length);
export const COMPLEMENT_SECTION = { buildings: "project", capacity: "project", zones: "project", basement: "existing", lead: "existing", pollution: "existing", existing_plans: "existing", existing_condition: "existing", parcel_area_m2: "sites", access: "sites", servitudes: "sites",
  heritage: "regulatory", flood: "regulatory", activity: "regulatory", delivery: "regulatory", work_hours: "regulatory", footprint: "regulatory", phasing: "schedule", start_date: "schedule", duration: "schedule" };
export const INFO_SECTION = { moe_notes: "project", existing_structure: "existing", plans_reliable: "existing", asbestos_notes: "existing", lead_status: "existing", lead_notes: "existing", diagnostics_available: "existing", elements_kept: "existing", parcel: "sites", land_area: "sites",
  constraints: "regulatory", activity_maintained: "regulatory", accessible_zones: "regulatory", budget_nature: "framework", calendar_constraints: "schedule", phasing: "schedule", capacity: "project" };
/** Anciennes informations qui posaient la même question qu'un complément : une seule reste affichée. */
export const TWIN = { capacity: "capacity", land_area: "parcel_area_m2", phasing: "phasing", activity_maintained: "activity", lead_status: "lead" };
const FACT_SECTION = { ...INFO_SECTION, nature: "project", destination: "project", need: "project", area_m2: "existing", existing_area: "existing", levels: "existing", asbestos_status: "existing", budget_amount: "framework", delivery: "schedule", address: "sites" };
export const STATUS = { EMPTY: ["Non renseigné", "ref"], PARTIAL: ["À compléter", "warn"], DONE: ["Renseigné", "ok"], CHECK: ["À vérifier", "error"], NA: ["Non applicable", "ref"] };

/** `off(clé)` : question retirée par l'agence. Retourne { clé de section : { code, done, total, check } }. */
export function cadrageStatus(state, facts = [], off = () => false) {
  const p = state.project || {}, d = p.cadrage_drivers || {}, a = d.areas || {}, c = d.complements || {}, r = state.site_and_regulatory || {}, f = state.financial_framework || {}, sites = state.sites || [];
  const built = p.project_nature === "NEW_BUILD", fact = (key) => { const one = facts.find((item) => item.key === key); return one && ["CONFIRMED", "HYPOTHESIS"].includes(one.status) ? one.value : null; };
  const main = {
    project: [["project_nature", p.project_nature], !built && ["occupied_site", p.occupied_site], ["building_type", d.building_type], ["programme_summary", p.programme_summary]],
    existing: built ? [["area_new_build_floor_area_m2", a.new_build_floor_area_m2], ["soil_knowledge", d.soil_knowledge]]
      : [["area_existing_floor_area_m2", a.existing_floor_area_m2], ["area_affected_floor_area_m2", a.affected_floor_area_m2], ["levels", d.levels], ["structural_knowledge", d.structural_knowledge], ["asbestos_status", d.asbestos_status]],
    sites: [["site_address", sites.find((site) => !isBlank(site.address))?.address], ["site_land_control", sites.find((site) => !isBlank(site.land_control))?.land_control]],
    regulatory: [["planning_constraints", r.planning_constraints], ["heritage_constraints", isBlank(r.heritage_constraints) ? c.heritage : r.heritage_constraints], p.occupied_site === "TRUE" && ["operational_constraints", isBlank(r.operational_constraints) ? c.activity : r.operational_constraints]],
    framework: [["budget_ceiling_eur", f.budget_ceiling_eur], ["info_budget_nature", fact("budget_nature")]],
    schedule: [["target_date", p.target_date]],
  };
  const other = { project: [], existing: [d.existing_lift, ...Object.values(a), ...Object.values(d.interventions || {}), built ? null : d.soil_knowledge], sites: [...sites], regulatory: ["environmental_constraints", "operational_constraints"].map((key) => r[key]), framework: [f.notes, f.funding_constraints, f.budget_ceiling_source_refs], schedule: [] };
  for (const [key, section] of Object.entries(COMPLEMENT_SECTION)) other[section].push(c[key]);
  for (const [key, section] of Object.entries(INFO_SECTION)) other[section].push(fact(key));
  return Object.fromEntries(Object.entries(main).map(([section, rows]) => {
    const asked = rows.filter((row) => row && (!off(row[0]) || !isBlank(row[1]))), done = asked.filter((row) => !isBlank(row[1])).length;
    const check = facts.filter((one) => ["PROPOSED", "CONFLICT"].includes(one.status) && FACT_SECTION[one.key] === section).length;
    const code = check ? "CHECK" : !asked.length ? "NA" : done === asked.length ? "DONE" : done || other[section].some((value) => !isBlank(value)) ? "PARTIAL" : "EMPTY";
    return [section, { code, done, total: asked.length, check }];
  }));
}
