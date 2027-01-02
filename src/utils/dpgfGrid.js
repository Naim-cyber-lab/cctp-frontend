// Tableur DPGF : calculs purs (aucun affichage, aucun enregistrement). Les données restent celles de useDevis : une ligne de la grille n'est qu'une vue d'un poste.
export const FREE = "LIBRE";
export const ENGINE_LOT = "06";
export const UNITS = ["u", "m²", "m² développé", "ml", "m³", "forfait", "h", "ens."];
const ALIAS = { m2: "m²", m3: "m³", m: "ml", ens: "ens.", ft: "forfait", fft: "forfait", ff: "forfait", pce: "u", "unité": "u" };
const FAMILY = { "m²": "surface", "m² développé": "surface", ml: "length", "m³": "volume", u: "count", "ens.": "count", forfait: "count", h: "time" };
export const familyOf = (unit) => FAMILY[unit] || unit;
const missing = (value) => value === null || value === undefined || value === "";
export const many = (n, one, more = `${one}s`) => `${n} ${n > 1 ? more : one}`;
const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 6, useGrouping: false });
/** Valeur telle qu'on la saisit et qu'on la colle dans Excel : virgule décimale, sans séparateur de milliers. */
export const asText = (value) => (missing(value) ? "" : nf.format(Number(value)));
/** Vide = valeur absente, jamais zéro. */
export function parseNumber(text) {
  const clean = String(text ?? "").replace(/[\s\u00a0\u202f€]/g, "");
  if (!clean) return { ok: true, value: null };
  const plain = clean.includes(",") && /^\d{1,3}(\.\d{3})+,\d*$/.test(clean) ? clean.replace(/\./g, "") : clean;
  if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(plain)) return { ok: false, value: null };
  const value = Number(plain.replace(",", "."));
  return value < 1e12 ? { ok: true, value } : { ok: false, value: null };
}
export function parseUnit(text, extra = []) {
  const wanted = String(text ?? "").trim().toLowerCase(), all = [...extra, ...UNITS].filter(Boolean);
  return all.find((unit) => unit.toLowerCase() === wanted || unit.toLowerCase() === `${wanted}.`) || ALIAS[wanted.replace(/\.$/, "")] || null;
}

export const quantityOf = (line) => line.quantity?.value ?? null;
/** Ce qui reste à faire sur un poste, du plus important au moins important. `tab` : rubrique du panneau où le résoudre. */
export function issuesOf(line, manual) {
  const list = [], noQuantity = missing(quantityOf(line)), noPrice = missing(line.unitPrice);
  if (line.status === "TECHNIQUE_MODIFIE") list.push({ code: "CHANGED", label: "Prix à vérifier", tone: "bad", text: "La prescription technique a changé depuis le dernier prix. Vérifiez ou recalculez le prix." });
  if (!manual && line.priceProposal?.unitMigrationNote) list.push({ code: "UNIT", label: "Unité à vérifier", tone: "bad", text: line.priceProposal.unitMigrationNote });
  if (noQuantity) list.push({ code: "QUANTITY", label: "Qté manquante", tone: "todo", text: "La quantité n’est pas renseignée." });
  if (noPrice) {
    const offered = !manual && (line.priceProposal?.kind === "PROPOSAL" || ["AGENCY_CURATED", "STANDARD_NORMANDIE"].includes(line.priceResolution?.source));
    list.push(offered ? { code: "OFFER", label: "Prix proposé", tone: "offer", text: "Un prix est proposé. Il n’est pas utilisé tant que vous ne l’avez pas choisi." } : { code: "PRICE", label: "Prix manquant", tone: "todo", text: "Le prix unitaire n’est pas renseigné." });
  }
  return list;
}
export function statusOf(issues, line) {
  const codes = issues.map((one) => one.code);
  if (codes.includes("CHANGED") || codes.includes("UNIT")) return issues[0];
  if (codes.includes("QUANTITY") && codes.includes("PRICE")) return { code: "TODO", label: "À chiffrer", tone: "todo" };
  if (codes.includes("OFFER")) return issues.find((one) => one.code === "OFFER");
  return issues[0] || (line.status === "OPTION" ? { code: "OPTION", label: "Option chiffrée", tone: "ok" } : { code: "DONE", label: "Chiffré", tone: "ok" });
}
const TYPE = { MAIN: "Ouvrage", ACCESSORY: "Accessoire", PLUS_VALUE: "Plus-value", DEPOSE: "Dépose", REPRISE: "Reprise", OPTION: "Option" };
function rowOf(line, manual, number) {
  const issues = issuesOf(line, manual);
  return { key: String(line.stableKey ?? line.id), manual, number, line, issues, status: statusOf(issues, line), type: manual ? "Poste ajouté" : TYPE[line.lineType] || "Ouvrage", designation: line.designation || "", description: line.shortDescription || line.description || "",
    unit: line.unit || "", quantity: quantityOf(line), price: missing(line.unitPrice) ? null : Number(line.unitPrice), amount: missing(line.amount) ? null : line.amount };
}
export const manualOf = (data, lotId) => (data.manualLines || []).filter((row) => (lotId === FREE ? !row.lotId || row.lotId === FREE : row.lotId === lotId));
const idOf = (line) => String(line.stableKey ?? line.id);
/** Ordre choisi. Un élément inconnu de cet ordre reste derrière son voisin ; un poste ajouté va à la fin. Même calcul dans app/dpgf_layout.py. */
function sorted(items, order, key, last) {
  if (!order?.length) return items;
  const rank = new Map(order.map((one, index) => [one, index])), place = new Map(); let near = -1;
  for (const item of items) { const name = key(item); if (rank.has(name)) { near = rank.get(name); place.set(name, near); } else if (last(item)) place.set(name, 1e9); else { near += 0.0001; place.set(name, near); } }
  return [...items].sort((a, b) => place.get(key(a)) - place.get(key(b)));
}
/** Chapitres d'un lot : un par ouvrage du CCTP, puis les postes ajoutés, dans l'ordre choisi (data.layout). Même numérotation dans la grille, l'aperçu et Excel. */
export function chaptersOf(data, lotId) {
  const layout = data.layout || {}, found = new Map();
  const put = (key, title, line, manual) => { if (!found.has(key)) found.set(key, { key, title, lines: [] }); found.get(key).lines.push({ line, manual }); };
  for (const line of lotId === ENGINE_LOT ? data.lines : []) put(line.workId || "PROJECT", line.workLabel || "Projet", line, false);
  const named = found.size > 0;
  for (const line of manualOf(data, lotId)) put("MANUAL", named ? "Postes ajoutés" : "", line, true);
  const natural = [...found.values()].flatMap((chapter) => chapter.lines.map((one) => [chapter.key, one]));
  for (const chapter of found.values()) chapter.lines = [];
  for (const [home, one] of natural) (found.get(layout.under?.[idOf(one.line)]) || found.get(home)).lines.push(one);
  for (const chapter of found.values()) chapter.lines = sorted(chapter.lines, layout.rows?.[`${lotId}:${chapter.key}`], (one) => idOf(one.line), (one) => one.manual);
  return sorted([...found.values()], layout.chapters?.[lotId], (one) => one.key, (one) => one.key === "MANUAL").filter((one) => one.lines.length)
    .map((chapter, index) => { const rows = chapter.lines.map(({ line, manual }, at) => ({ ...rowOf(line, manual, chapter.title ? `${index + 1}.${at + 1}` : `${at + 1}`), chapter: chapter.key })); return { ...chapter, number: chapter.title ? String(index + 1) : "", rows, total: sum(rows) }; });
}
const homeOf = (row) => (row.manual ? "MANUAL" : row.line.workId || "PROJECT");
/** Rangement à enregistrer pour placer des postes dans un chapitre, à côté de `at.key` (sinon à la fin). Seul l'affichage change : identifiants, ouvrages du CCTP et planning restent les mêmes. */
export function placeRows(chapters, lotId, rows, at) {
  const moving = new Set(rows.map((row) => row.key)), before = (chapters.find((one) => one.key === at.chapter)?.rows || []).map((row) => row.key);
  let index = at.key ? before.indexOf(at.key) + (at.side === "after" ? 1 : 0) : before.length;
  index -= before.slice(0, index).filter((key) => moving.has(key)).length;
  const order = before.filter((key) => !moving.has(key)); order.splice(index, 0, ...rows.map((row) => row.key));
  return { rows: { [`${lotId}:${at.chapter}`]: order }, under: Object.fromEntries(rows.filter((row) => row.chapter !== at.chapter).map((row) => [row.key, homeOf(row) === at.chapter ? null : at.chapter])) };
}
export function placeChapter(chapters, lotId, key, at) {
  const order = chapters.map((one) => one.key).filter((one) => one !== key), index = order.indexOf(at.key);
  if (index < 0) return null;
  order.splice(index + (at.side === "after" ? 1 : 0), 0, key);
  return { chapters: { [lotId]: order } };
}
/** Rangement de postes nouveaux : [{ id, next }] ; chacun juste à côté de `next`, dans le même chapitre. */
export function placeNew(chapters, lotId, added, side = "after") {
  const patch = { rows: {}, under: {} };
  for (const chapter of chapters) {
    const mine = added.filter((one) => chapter.rows.some((row) => row.key === one.next));
    if (!mine.length) continue;
    patch.rows[`${lotId}:${chapter.key}`] = chapter.rows.flatMap((row) => { const near = mine.filter((one) => one.next === row.key).map((one) => one.id); return side === "after" ? [row.key, ...near] : [...near, row.key]; });
    if (chapter.key !== "MANUAL") for (const one of mine) patch.under[one.id] = chapter.key;
  }
  return patch;
}
/** Parties du rangement touchées par un changement, telles qu'elles sont maintenant. */
export const layoutNow = (layout, patch) => Object.fromEntries(Object.entries(patch).map(([name, part]) => [name, Object.fromEntries(Object.keys(part).map((key) => [key, layout?.[name]?.[key] ?? null]))]));
export function layoutWith(layout, patch) {
  const next = { ...layout };
  for (const [name, part] of Object.entries(patch)) { next[name] = { ...next[name] }; for (const [key, value] of Object.entries(part)) if (value) next[name][key] = value; else delete next[name][key]; }
  return next;
}
export const sum = (rows) => Math.round(rows.reduce((total, row) => total + (row.amount || 0), 0) * 100) / 100;
export const isTodo = (row) => row.issues.some((one) => ["QUANTITY", "PRICE", "OFFER"].includes(one.code));
export const isCheck = (row) => row.issues.some((one) => ["CHANGED", "UNIT"].includes(one.code));

// --- cellules -----------------------------------------------------------------------------------------------------------------------------------------------------
export const FIELD = { name: "designation", desc: "description", unit: "unit", qty: "quantity", price: "unitPrice" };
export const NAMES = { designation: "Désignation", description: "Description", unit: "Unité", quantity: "Quantité", unitPrice: "PU HT", lotId: "Lot" };
/** Raison pour laquelle une cellule ne se modifie pas ici, ou rien. */
export function lockOf(row, col) {
  if (col === "total") return "Le total est calculé";
  if (!FIELD[col]) return "Cette colonne est calculée";
  return !row.manual && (col === "name" || col === "desc") ? "Ce texte vient du CCTP" : "";
}
export const cellText = (row, col) => ({ name: row.designation, desc: row.description, unit: row.unit, qty: asText(row.quantity), price: asText(row.price), total: asText(row.amount), status: row.status.label, num: row.number })[col] ?? "";
/** Valeur saisie d'un champ (et d'où vient le prix) : ce qu'il faut pour revenir en arrière sans transformer un prix proposé en prix saisi. */
export function valueOf(line, field, manual) {
  if (field === "quantity") return { value: quantityOf(line) };
  if (field === "unitPrice") return manual || line.priceSource === "CUSTOM" ? { value: missing(line.unitPrice) ? null : Number(line.unitPrice), from: line.priceProvenance || null } : { value: null, from: null };
  if (field === "unit") return { value: manual || line.unitSource === "MANUAL" ? line.unit : null };   // null : l'unité de la règle
  if (field === "description") return { value: line.shortDescription || line.description || "" };
  return { value: line[field] ?? "" };
}
/** Texte copié depuis Excel : tabulations, retours à la ligne et cellules entre guillemets. */
export function parseTable(text) {
  const rows = [[]]; let cell = "", quoted = false;
  const source = String(text || "").replace(/\r\n?/g, "\n").replace(/\n$/, "");
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (quoted) { if (char !== '"') cell += char; else if (source[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false; }
    else if (char === '"' && !cell) quoted = true;
    else if (char === "\t") { rows.at(-1).push(cell); cell = ""; }
    else if (char === "\n") { rows.at(-1).push(cell); cell = ""; rows.push([]); }
    else cell += char;
  }
  rows.at(-1).push(cell);
  return rows;
}
export const toTable = (matrix) => matrix.map((cells) => cells.map((cell) => (/[\t\n"]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join("\t")).join("\n");

function readCell(row, col, text) {
  const field = FIELD[col];
  if (field === "quantity" || field === "unitPrice") { const number = parseNumber(text); return number.ok ? number : { ok: false, why: `« ${String(text).trim().slice(0, 40)} » n’est pas un nombre` }; }
  if (field === "unit") { const unit = parseUnit(text, [row.unit, row.line.ruleUnit]); return unit ? { ok: true, value: unit } : { ok: false, why: `Unité inconnue : « ${String(text).trim().slice(0, 20)} »` }; }
  return { ok: true, value: String(text).trim().slice(0, field === "designation" ? 300 : 500) };
}
/** Collage : ce qui changera, et ce qui ne peut pas l'être. Rien n'est appliqué ici. */
export function planPaste({ rows, cols, startRow, startCol, matrix, fillRows = 1, fillCols = 1 }) {
  const cells = [], refused = [], one = matrix.length === 1 && matrix[0].length === 1;
  const height = one ? fillRows : matrix.length, width = one ? fillCols : Math.max(...matrix.map((line) => line.length));
  for (let i = 0; i < height; i += 1) {
    const row = rows[startRow + i];
    if (!row) { refused.push({ where: "Après la dernière ligne", why: `${many(height - i, "ligne")} en trop dans la sélection copiée` }); break; }
    for (let j = 0; j < width; j += 1) {
      const text = one ? matrix[0][0] : matrix[i][j], col = cols[startCol + j];
      if (text === undefined) continue;
      if (!col) { if (String(text).trim()) refused.push({ where: row.number, name: row.designation, why: "Colonne en trop" }); continue; }
      if (String(text).trim() === cellText(row, col).trim()) continue;
      const lock = lockOf(row, col);
      if (lock) { if (String(text).trim()) refused.push({ where: row.number, name: row.designation, why: lock }); continue; }
      const read = readCell(row, col, text);
      if (!read.ok) { refused.push({ where: row.number, name: row.designation, why: read.why }); continue; }
      cells.push({ key: row.key, field: FIELD[col], value: read.value });
    }
  }
  return { cells, refused };
}

/** Modification groupée : les postes concernés, ceux qui ne sont pas compatibles et pourquoi. */
export function planBulk(rows, kind, value, unit = "") {
  const changes = [], refused = [], refuse = (row, why) => refused.push({ where: row.number, name: row.designation, why });
  for (const row of rows) {
    if (kind === "unit") {
      if (row.unit === value) continue;
      if (row.price !== null && familyOf(row.unit) !== familyOf(value)) refuse(row, `Son prix est au ${row.unit}`); else changes.push({ row, field: "unit", before: row.unit, value });
    } else if (kind === "quantity" || kind === "price") {
      const field = kind === "price" ? "unitPrice" : "quantity", before = kind === "price" ? row.price : row.quantity;
      if (row.unit !== unit) refuse(row, `Unité différente : ${row.unit}`); else if (before !== value) changes.push({ row, field, before, value });
    } else if (kind === "percent") {
      if (row.price === null) refuse(row, "Pas de prix"); else { const next = Math.max(0, Math.round(row.price * (1 + value / 100) * 100) / 100); if (next !== row.price) changes.push({ row, field: "unitPrice", before: row.price, value: next }); }
    } else if (kind === "move") {
      if (!row.manual) refuse(row, "Ce poste suit le lot de son CCTP"); else if ((row.line.lotId || FREE) !== value) changes.push({ row, field: "lotId", before: row.line.lotId || FREE, value });
    }
  }
  return { changes, refused };
}
/** Total de la sélection après l'opération. */
export function totalAfter(rows, changes) {
  const next = new Map(rows.map((row) => [row.key, { quantity: row.quantity, unitPrice: row.price }]));
  for (const change of changes) if (change.field in next.get(change.row.key)) next.get(change.row.key)[change.field] = change.value;
  return Math.round([...next.values()].reduce((total, one) => total + (missing(one.quantity) || missing(one.unitPrice) ? 0 : Math.round(one.quantity * one.unitPrice * 100) / 100), 0) * 100) / 100;
}
