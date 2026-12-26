// Ce qui, dans un passage repris, semble venir de l'ancien chantier : nom, maître d'ouvrage, lieu, date, contact, cote, quantité.
// Aucune IA. Les points à vérifier sont notés sur le passage lui-même (data-reuse-check) : ils suivent le CCTP, pour toute l'équipe.
export const CHECK = "data-reuse-check";
export const KINDS = { name: "nom de l’ancien projet", client: "maître d’ouvrage de l’ancien projet", place: "lieu de l’ancien projet", date: "date", contact: "contact", size: "cote", count: "quantité" };
const ORDER = Object.keys(KINDS);

const foldChar = (char) => char.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’‘]/, "'").replace(/\s/, " ")[0] || " ";
/** Repli caractère par caractère : les positions restent celles du texte d'origine. */
const fold = (text) => Array.from({ length: text.length }, (_, i) => foldChar(text[i])).join("");
const isWord = (char) => Boolean(char) && /[\p{L}\p{N}]/u.test(char);
/** Positions d'un terme, mot entier, accents et majuscules ignorés. */
export function positions(text, term) {
  const flat = fold(text), needle = fold(term), out = [];
  if (!needle.trim()) return out;
  for (let at = flat.indexOf(needle); at >= 0; at = flat.indexOf(needle, at + needle.length)) {
    if (!(isWord(needle[0]) && isWord(flat[at - 1])) && !(isWord(needle.at(-1)) && isWord(flat[at + needle.length]))) out.push([at, at + needle.length]);
  }
  return out;
}

// mots qu'on trouve dans beaucoup de noms de projet et qui ne désignent aucun chantier en particulier
const COMMON = new Set(("acces agence agrandissement alle allee amenagement ancien ancienne appartement appartements atelier ateliers avenue bat batiment batiments bloc boulevard bureau bureaux cage cctp centre chambre chambres chantier chemin cloison cloisons " +
  "collectif collectifs college commerce commerces commun communal communale commune complexe construction copie copropriete cours creation creche demolition departement departemental dossier dce ecole elementaire ehpad entreprise equipement espace etude exemple existant extension facade foyer france " +
  "garage groupe gymnase habitat hall halle hopital hotel immeuble individuel interieur interieure isolation local locaux logement logements lot lots lycee mairie maison maisons maternelle mediatheque mise municipal municipale neuf neuve nouveau nouveaux nouvelle office parking phase piscine place plafond plafonds plan platrerie pole police primaire privee programme " +
  "projet public publique publics quai reference refection rehabilitation renovation residence residences restructuration route salle salles scolaire sante service services social sociaux societe sport sports surelevation technique techniques test theatre transformation travaux tranche usine version ville villa villas zone").split(" "));
const wordsOf = (value) => String(value || "").match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || [];
const proper = (word) => word.length >= 4 && /^\p{Lu}/u.test(word) && !/\d/.test(word) && !COMMON.has(fold(word));

/** Termes à chercher pour un champ : la valeur entière, ses morceaux, puis ses noms propres. */
function termsOf(value) {
  const whole = String(value || "").replace(/\s+/g, " ").trim(), out = [];
  if (!whole) return out;
  const parts = whole.split(/\s*[,;()/\n–—|]\s*|\s+-\s+/).map((part) => part.trim());
  for (const part of [whole, ...parts]) if (part.length >= 4 && wordsOf(part).some(proper)) out.push(part);
  for (const word of wordsOf(whole)) if (proper(word)) out.push(word);
  return out;
}

const MONTH = "janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre";
const PATTERNS = [
  ["contact", /[\w.+-]+@[\w-]+\.[\w.-]*\w/g],
  ["contact", /(?<!\d)(?:\+33\s?|0)[1-9](?:[ .-]?\d{2}){4}(?!\d)/g],
  ["place", /(?<![\d,.])\d{1,4}(?:\s?(?:bis|ter))?,?\s+(?:[Rr]ue|[Aa]venue|[Bb]oulevard|[Cc]hemin|[Ii]mpasse|[Aa]ll[ée]e|[Qq]uai|[Rr]oute|[Pp]lace|[Cc]ours)\s+(?:(?:de|du|des|la|le|les|l['’]|d['’])\s*)*\p{Lu}[\p{L}'’-]+(?:\s+\p{Lu}[\p{L}'’-]+)*/gu],
  ["place", /(?<!\d)(?:0[1-9]|[1-8]\d|9[0-8])\d{3}\s+\p{Lu}[\p{L}'’-]+(?:[ -]\p{Lu}[\p{L}'’-]+)*/gu],
  ["date", new RegExp(`(?<![\\p{L}\\d])(?:(?:1er|\\d{1,2})\\s+)?(?:${MONTH})\\s+(?:19|20)\\d{2}(?!\\d)`, "giu")],
  ["date", /(?<![\d/.])\d{1,2}[/.]\d{1,2}[/.](?:19|20)\d{2}(?!\d)/g],
  ["count", /(?<![\d,.])\d{1,4}\s+(?:logements|appartements|chambres|classes|salles|lits|bureaux|niveaux|étages|bâtiments|villas|maisons|places)(?!\p{L})/giu],
  ["count", /(?<![\p{L}\d])R\s?\+\s?\d{1,2}(?!\d)/gu],
  ["size", /(?<![\p{L}\d,.])\d+(?:[ \u00a0\u202f]\d{3})*(?:[.,]\d+)?\s?(?:m²|m2|m³|m3|ml|m\s?NGF|NGF|m)(?![\p{L}\d²³/]|\s?[.·]\s?K)/gu],
];
// une date de norme ou de décret, un entraxe ou une tolérance valent pour tous les chantiers
const RULES = /\b(?:NF|DTU|EN|ISO|CPT|DTA|ATec|arr[êe]t[ée]|d[ée]cret|norme|loi|directive|r[èe]glement|code|avis technique|cahier|[ée]dition|version|RE|RT)\b/i;
const GENERIC_SIZE = /(?:entraxe|entre.?axe|r[èe]gle|tol[ée]rance|tous les|espac|recouvre|planéité|planimétrie|aplomb|flèche|écart|joints?)[^.;]{0,45}$/i;

/** Points à vérifier dans `text`, repris du projet `from` vers le projet `to` ({ name, client, place }). `mine` : texte déjà écrit chez moi. */
export function findLeftovers(text, from = {}, to = {}, mine = "") {
  const found = [], taken = [], ours = [to.name, to.client, to.place, mine].filter(Boolean).join(" \n ");
  const keep = (kind, start, end, whole = false) => {
    const term = text.slice(start, end).trim();
    if (taken.some(([a, b]) => start < b && end > a)) return;
    taken.push([start, end]);
    if (!positions(ours, term).length && !found.some((item) => fold(item[1]) === fold(term))) found.push(whole ? [kind, term, 1] : [kind, term]);   // 1 : la valeur entière du champ, remplaçable telle quelle par la mienne
  };
  const terms = [["name", from.name], ["client", from.client], ["place", from.place]].flatMap(([kind, value]) => termsOf(value).map((term) => [kind, term, fold(term) === fold(String(value).replace(/\s+/g, " ").trim())])).sort((a, b) => b[1].length - a[1].length);
  for (const [kind, term, whole] of terms) for (const [start, end] of positions(text, term)) if (/\p{Lu}/u.test(text.slice(start, end))) keep(kind, start, end, whole);
  for (const [kind, pattern] of PATTERNS) for (const match of text.matchAll(pattern)) {
    const before = text.slice(Math.max(0, match.index - 70), match.index);
    if (kind === "date" && RULES.test(before.split(/[.;]\s/).at(-1))) continue;
    if (kind === "size" && GENERIC_SIZE.test(before)) continue;
    keep(kind, match.index, match.index + match[0].length);
  }
  return found.sort((a, b) => ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
}

/** Texte d'un élément et position de chaque nœud, pour retrouver un terme même coupé par du gras. */
function textMap(element) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT), nodes = [];
  let text = "", owner = null;
  while (walker.nextNode()) {
    const node = walker.currentNode, block = node.parentElement.closest("p,div,li,td,th,h1,h2,h3,h4,h5,h6,figcaption");
    if (owner && block !== owner) text += "\n";   // cellules et puces voisines ne forment pas une même phrase
    owner = block; nodes.push({ node, start: text.length }); text += node.data;
  }
  return { text, nodes };
}
function spans(element, list) {
  const { nodes } = textMap(element);
  const point = (at, end) => { const item = [...nodes].reverse().find(({ start }) => (end ? start < at : start <= at)); return [item.node, Math.min(at - item.start, item.node.length)]; };
  return list.map(([start, end]) => { const range = document.createRange(); range.setStart(...point(start)); range.setEnd(...point(end, true)); return range; });
}
export const rangesOf = (element, term) => spans(element, positions(textMap(element).text, term));

// « l'École » → « le Collège », « de l'École » → « du Collège », « d'Arcis » → « de Lyon »
const HE = "atelier bâtiment bureau centre cinéma collège commerce conseil cabinet complexe département foyer groupe groupement gymnase lycée magasin ministère musée palais parc pôle projet restaurant siège stade syndicat théâtre".split(" ").map(fold);
const SHE = "banque bibliothèque caserne chapelle clinique commune communauté construction copropriété crèche cuisine fondation gare gendarmerie halle maison mairie médiathèque métropole mutuelle piscine préfecture région réhabilitation rénovation résidence salle sci sarl sas sa société tour villa ville".split(" ").map(fold);
const LINK = /(?<![\p{L}\p{N}])(de l['’]|à l['’]|de la\s+|à la\s+|l['’]|d['’]|du\s+|au\s+|le\s+|la\s+|de\s+)$/iu;
/** Petit mot à mettre devant `value` à la place de `link` ; null si rien ne change ou si le genre est inconnu. */
export function linkFor(link, value) {
  const first = fold(wordsOf(value)[0] || ""), vowel = /^[aeiouy]/.test(first) || /^(?:hopital|hotel|habitat|hospice)/.test(first), old = link.replace(/’/g, "'").replace(/\s+$/, "").toLowerCase();
  const gender = HE.includes(first) ? 0 : SHE.includes(first) ? 1 : -1;
  let next = null;
  if (old === "de" || old === "d'") next = vowel ? "d’" : "de ";
  else if (vowel) next = { "du": "de l’", "de la": "de l’", "de l'": "de l’", "au": "à l’", "à la": "à l’", "à l'": "à l’" }[old] || "l’";
  else if (gender >= 0) next = ({ "du": ["du ", "de la "], "de la": ["du ", "de la "], "de l'": ["du ", "de la "], "au": ["au ", "à la "], "à la": ["au ", "à la "], "à l'": ["au ", "à la "] }[old] || ["le ", "la "])[gender];
  if (next === null) return null;
  return /^\p{Lu}/u.test(link) ? next[0].toUpperCase() + next.slice(1) : next;
}
/** Remplace partout `term` par `value` dans l'élément, avec le bon petit mot devant. */
export function replaceTerm(element, term, value) {
  const { text } = textMap(element);
  for (const [start, end] of positions(text, term).reverse()) {
    const link = text.slice(0, start).match(LINK)?.[0], next = link ? linkFor(link, value) : null;
    const [target] = spans(element, [[start, end]]); target.deleteContents(); target.insertNode(document.createTextNode(value));
    if (next !== null && next !== link) { const [small] = spans(element, [[start - link.length, start]]); small.deleteContents(); small.insertNode(document.createTextNode(next)); }
  }
  element.normalize();
}

export const readChecks = (element) => { try { const list = JSON.parse(element.getAttribute(CHECK) || "[]"); return Array.isArray(list) ? list.filter((item) => Array.isArray(item) && KINDS[item[0]] && typeof item[1] === "string") : []; } catch { return []; } };
export const writeChecks = (element, list) => (list.length ? element.setAttribute(CHECK, JSON.stringify(list)) : element.removeAttribute(CHECK));

/** Note sur chaque passage qui vient d'arriver dans la page ce qu'il faudra vérifier. */
export function markLeftovers(page, nodes, from, to) {
  const added = nodes.filter((node) => node.nodeType === 1 && node.isConnected);
  const mine = [];
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) { const node = walker.currentNode; if (!node.parentElement.closest(`[${CHECK}]`) && !added.some((item) => item.contains(node))) mine.push(node.data); }
  const own = mine.join(" ");
  added.forEach((node) => writeChecks(node, findLeftovers(textMap(node).text, from, to, own)));
}
