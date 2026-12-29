/** Une prestation, ses prix et leur origine : mêmes mots et mêmes règles dans l'estimation, la DPGF et la bibliothèque. */
const euros = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
const UNIT = { "m²_affecté": "m²", "m²_emprise": "m² d’emprise", "m²_façade": "m² de façade", "m²_SDP": "m² SDP", "m²_baie": "m² de baies", "m²_toiture": "m² de toiture", "m²_ext": "m² extérieur", "m²_habitable": "m² habitable" };
export const UNITS = ["m²", "ml", "m³", "u", "ens", "forfait", "kg", "h"];
export const unitText = (unit) => UNIT[unit] || String(unit || "u").replace(/_.+$/, "");
export const price = (value) => euros.format(value);
export const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const sameUnit = (a, b) => fold(a).replace("m2", "m²").replace(/[\s_.]/g, "") === fold(b).replace("m2", "m²").replace(/[\s_.]/g, "");
export const num = (value) => (value === "" || value === null || value === undefined ? null : Number(String(value).replace(",", ".")));
export const ORIGIN = { AGENCY: "Référence agence", HISTORY: "Prix historique", STANDARD: "Standard Calepin" };
export const USAGE = { ESTIMATION: "Estimation", DPGF: "DPGF" };
export const LEVEL_TEXT = { MACRO: "Ratio global", PROVISION: "Provision", AGGREGATED: "Poste d’étude", DETAILED: "Prestation détaillée" };

/** Une fourchette reste une fourchette : jamais remplacée par une moyenne. */
export const amountText = (option, unit) => !option ? "À chiffrer" : `${option.min != null && option.max != null && option.max > option.min && option.price == null ? `${price(option.min)} – ${price(option.max)}` : price(option.price)}/${unitText(unit)}`;
export const originText = (item) => item.options.length ? item.options[0].id === "median" ? "Médiane historique" : item.options[0].id === "ratio" ? "Ratio historique" : ORIGIN[item.options[0].level] : item.waiting.length ? "Prix à vérifier" : "";
export const when = (date) => { if (!date) return ""; const [year, month, day] = String(date).split("-"); return day ? `${day}/${month}/${year}` : month ? `${month}/${year}` : year; };
/** Date, lieu, dossier et document d'un prix, en une ligne. */
export const optionFacts = (option) => [when(option.date) || (option.level === "HISTORY" && option.id !== "median" ? "Date inconnue" : ""), option.place, option.project, option.document, option.min != null && option.max != null && option.price != null && option.max > option.min ? `de ${price(option.min)} à ${price(option.max)}` : "", option.note].filter(Boolean).join(" · ");
export const provenanceOf = (option) => (option ? { level: option.level, label: option.label, source: optionFacts(option), document: option.document, project: option.project, place: option.place, date: option.date, min: option.min, max: option.max, referenceId: option.sourceId, rowId: option.id } : null);

const RANK = { AGENCY: 0, HISTORY: 1, STANDARD: 2 };
const wordsOf = (text) => fold(text).split(/\s+/).filter(Boolean);
/** Recherche : tous les mots doivent être trouvés ; le nom compte plus que la famille ou les autres appellations. Puis agence, historique, Standard Calepin. */
export function findPrestations(items, { query = "", family = "", lot = "", priced = false, usage = "" } = {}) {
  const words = wordsOf(query), out = [];
  for (const item of items) {
    if (family && item.family !== family) continue;
    if (lot && item.lot !== lot) continue;
    if (priced && !item.options.length) continue;
    const name = fold(item.label), rest = fold([item.family, item.lotLabel, ...(item.aliases || []), ...item.options.map((one) => one.scope), ...item.options.map((one) => one.project)].join(" "));
    if (!words.every((word) => name.includes(word) || rest.includes(word))) continue;
    const relevance = words.length ? (name.startsWith(words[0]) ? 0 : words.every((word) => name.includes(word)) ? 1 : 2) : 0;
    const level = usage === "ESTIMATION" ? { AGGREGATED: 0, MACRO: 1, PROVISION: 1, DETAILED: 2 }[item.level] : 0;
    out.push({ item, key: [relevance, level, RANK[item.origin] ?? 3, name] });
  }
  return out.sort((a, b) => { for (let i = 0; i < 4; i += 1) if (a.key[i] !== b.key[i]) return a.key[i] < b.key[i] ? -1 : 1; return 0; }).map((one) => one.item);
}
