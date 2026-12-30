// Comparaison de deux CCTP : découpage en blocs, rapprochement des blocs qui se ressemblent, différences mot à mot, nettoyage du texte repris.
// Aucune IA : uniquement des règles. Un bloc sans équivalent réel reste « absent » : il n'est jamais rapproché d'un autre à cause de sa position.

import { isNumberedTitle } from "./chapterNumbering";

const BLOCK_TAGS = new Set(["P", "DIV", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "TABLE", "FIGURE", "BLOCKQUOTE", "SECTION", "ARTICLE", "PRE", "HR"]);
const WRAPPERS = new Set(["DIV", "SECTION", "ARTICLE", "BLOCKQUOTE"]);
const SEPARATORS = "p,div,li,td,th,h1,h2,h3,h4,h5,h6,figcaption";

/** Texte d'un élément, avec une espace entre cellules, puces et lignes (textContent les collerait). */
export function textOf(element) {
  if (!element) return "";
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let text = "", last = null;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === 1) { if (node.tagName === "BR") text += " "; continue; }
    const owner = node.parentElement?.closest(SEPARATORS);
    if (last && owner !== last) text += " ";
    last = owner; text += node.data;
  }
  return text.replace(/\s+/g, " ").trim();
}

// « 2.50 m de hauteur » : le nombre est une cote, il compte dans la comparaison ; « 1.2 Cloisons » : c'est un numéro d'article, ignoré
const isQuantity = (value) => /^\s*\d+[A-Za-z]?(?:\.\d+)+\s/.test(value) && !isNumberedTitle(value);
export const normalize = (value) =>
  String(value || "")
    .toLocaleLowerCase("fr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’‘]/g, "'")
    .replace(/^\s*(?:\d+[A-Za-z]?(?:\.\d+)+[\s.\-–—:]*|\d+[.)]\s+|[-–—•]\s+)/, (mark) => (isQuantity(value) ? mark : ""))
    .replace(/\s+/g, " ")
    .trim();

const NUMBERED = /^((?:\d+[A-Za-z]?(?:\.\d+)+|\d+))[.)]?[\s\-–—:]+[A-ZÀ-ÖØ-Þ]/;
const isBold = (element) => {
  const strong = element.querySelector("strong,b");
  return Boolean(strong) && textOf(strong) === textOf(element);
};
const STREET = /^\d+[ ,]+(?:bis |ter )?(?:rue|avenue|boulevard|chemin|impasse|all[ée]e|quai|route|place|cours|square|zac|bp)\s/i;   // « 6 Impasse du Champ » : une adresse
/** Niveau du titre (1 = le plus haut), 0 si le bloc n'est pas un titre. */
export function headingLevel(element, text = textOf(element)) {
  if (!text || text.length > 140 || ["UL", "OL", "TABLE", "FIGURE"].includes(element.tagName)) return 0;
  const number = text.match(NUMBERED);
  // « 1167 Moe », « 4000 Hz », « 2.50 M » : pas des numéros d'article
  const article = number && number[1].split(".").every((part) => parseInt(part, 10) < 100) && (!number[1].includes(".") || isNumberedTitle(text)) && !STREET.test(text);
  if (article && !(number[1].includes(".") ? /[.;]$/ : /[.;:]$/).test(text)) return number[1].split(".").length;
  if (/^H[1-6]$/.test(element.tagName)) return Number(element.tagName[1]);
  if (/[.;:,]$/.test(text)) return 0;
  if (/^[A-ZÀ-ÖØ-Þ0-9][A-ZÀ-ÖØ-Þ0-9 '’\-–/&,()]{4,90}$/.test(text) && /[A-ZÀ-Þ]{3}/.test(text)) return 2;
  return isBold(element) ? 3 : 0;
}

/** « 1 GENERALITES » : grand titre d'un document, dont le numéro ne compte pas dans la comparaison (à ne pas confondre avec « 2 couches »). */
export const isChapterTitle = (element, text = textOf(element)) => /^\d{1,2}[.)]?[\s\-–—:]+\p{Lu}/u.test(text) && headingLevel(element, text) === 1 && (/^H[1-6]$/.test(element.tagName) || isBold(element) || text === text.toLocaleUpperCase("fr"));

/** Blocs d'une page, dans l'ordre : les conteneurs qui n'ont que des blocs sont ouverts, les blocs vides sont ignorés. */
export function readBlocks(root) {
  const out = [];
  const visit = (parent) => {
    for (const element of parent.children) {
      if (WRAPPERS.has(element.tagName) && [...element.children].some((child) => BLOCK_TAGS.has(child.tagName))) { visit(element); continue; }
      const text = textOf(element);
      if (!text && !element.querySelector("img") && element.tagName !== "IMG") continue;
      const level = headingLevel(element, text);
      out.push({ element, text, norm: normalize(level === 1 && isChapterTitle(element, text) ? text.replace(/^\d{1,2}[.)]?[\s\-–—:]+/, "") : text), level, kind: level ? "heading" : ["TABLE", "UL", "OL", "FIGURE"].includes(element.tagName) ? element.tagName.replace("OL", "UL") : "text" });
    }
  };
  if (root) visit(root);
  return out;
}

/** Fin (exclue) de l'article qui commence au titre `index` : prochain titre de même niveau ou plus haut. */
export function articleEnd(blocks, index) {
  const level = blocks[index]?.level;
  if (!level) return index + 1;
  let end = index + 1;
  while (end < blocks.length && !(blocks[end].level && blocks[end].level <= level)) end += 1;
  return end;
}
/** Titre de l'article auquel appartient un bloc (-1 si aucun). */
export function articleStart(blocks, index) {
  for (let i = index; i >= 0; i -= 1) if (blocks[i].level) return i;
  return -1;
}

const wordsOf = (norm) => new Set(norm.match(/[\p{L}\p{N}]+/gu) || []);
const similarity = (a, b) => {
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const word of a) if (b.has(word)) common += 1;
  return (2 * common) / (a.size + b.size);
};

/** Rapproche chaque bloc de l'ancien CCTP d'un bloc du mien. Résultat, par bloc source : { status: "same" | "changed" | "new", local: index ou -1 }. */
export function alignBlocks(source, local) {
  const result = source.map(() => ({ status: "new", local: -1 }));
  const used = new Set(), exact = new Map();
  local.forEach((block, index) => { const list = exact.get(block.norm); list ? list.push(index) : exact.set(block.norm, [index]); });
  // 1) textes identiques : à égalité, celui qui suit le dernier rapproché
  let expected = 0;
  source.forEach((block, index) => {
    const free = block.norm ? (exact.get(block.norm) || []).filter((i) => !used.has(i)) : [];
    if (!free.length) return;
    const pick = free.find((i) => i >= expected) ?? free[0];
    used.add(pick); expected = pick + 1; result[index] = { status: "same", local: pick };
  });
  // 2) textes proches : même nature de bloc, vocabulaire commun suffisant ; un article déjà rapproché facilite le rapprochement de ses paragraphes
  const sourceWords = source.map((block) => wordsOf(block.norm)), localWords = local.map((block) => wordsOf(block.norm));
  const localArticle = local.map((_, index) => articleStart(local, index));
  const pass = (headings) => {
    const candidates = [];
    source.forEach((block, index) => {
      if (result[index].local >= 0 || (block.kind === "heading") !== headings) return;
      const start = headings ? -1 : articleStart(source, index), home = start >= 0 ? result[start].local : -1;
      local.forEach((other, i) => {
        if (used.has(i) || other.kind !== block.kind) return;
        const score = similarity(sourceWords[index], localWords[i]), sameArticle = home >= 0 && localArticle[i] === home;
        if (score >= (headings ? 0.66 : sameArticle ? 0.34 : 0.55)) candidates.push({ index, i, score: score + (sameArticle ? 0.25 : 0) });
      });
    });
    candidates.sort((a, b) => b.score - a.score || a.index - b.index);
    for (const { index, i } of candidates) {
      if (result[index].local >= 0 || used.has(i)) continue;
      used.add(i); result[index] = { status: "changed", local: i };
    }
  };
  pass(true); pass(false);
  return result;
}

/** Où insérer le bloc source `index` pour qu'il soit « à sa place » : { index: bloc du mien, where: "after" | "before" } ou null (à la fin). */
export function naturalPlace(source, local, alignment, index) {
  const heading = source[index]?.level;
  // on part du passage lui-même : s'il a déjà son équivalent chez moi, l'ajout se place juste après cet équivalent, pas avant
  for (let i = index; i >= 0; i -= 1) {
    const match = alignment[i].local;
    if (match < 0) continue;
    if (!heading) return { index: match, where: "after" };
    // un article s'insère après l'article entier qui le précède, jamais au milieu
    let end = match + 1;
    while (end < local.length && !(local[end].level && local[end].level <= heading)) end += 1;
    return { index: end - 1, where: "after" };
  }
  for (let i = index + 1; i < source.length; i += 1) if (alignment[i].local >= 0) return { index: alignment[i].local, where: "before" };
  return null;
}

// --- différences mot à mot -------------------------------------------------------------------------------------------------------------
function tokensOf(element) {
  const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT), out = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    for (const match of node.data.matchAll(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu)) out.push({ word: match[0].replace(/[’‘]/, "'"), node, start: match.index, end: match.index + match[0].length });
  }
  return out;
}
/** Positions des mots propres à chaque côté. */
export function wordDiff(a, b) {
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const x = a.slice(head, a.length - tail), y = b.slice(head, b.length - tail), onlyA = new Set(), onlyB = new Set();
  if (x.length * y.length > 400000) { x.forEach((_, i) => onlyA.add(head + i)); y.forEach((_, i) => onlyB.add(head + i)); return { onlyA, onlyB }; }
  const width = y.length + 1, table = new Uint16Array((x.length + 1) * width);
  for (let i = x.length - 1; i >= 0; i -= 1) for (let j = y.length - 1; j >= 0; j -= 1) table[i * width + j] = x[i] === y[j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
  let i = 0, j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i += 1; j += 1; }
    else if (j >= y.length || (i < x.length && table[(i + 1) * width + j] >= table[i * width + j + 1])) { onlyA.add(head + i); i += 1; }
    else { onlyB.add(head + j); j += 1; }
  }
  return { onlyA, onlyB };
}
const toRanges = (tokens, picked) => {
  const ranges = [];
  let current = null, previous = -2;
  [...picked].sort((a, b) => a - b).forEach((index) => {
    const token = tokens[index];
    if (current && index === previous + 1 && current.endContainer === token.node) current.setEnd(token.node, token.end);
    else { current = token.node.ownerDocument.createRange(); current.setStart(token.node, token.start); current.setEnd(token.node, token.end); ranges.push(current); }
    previous = index;
  });
  return ranges;
};
export function diffRanges(localElement, sourceElement) {
  const a = tokensOf(localElement), b = tokensOf(sourceElement);
  const { onlyA, onlyB } = wordDiff(a.map((t) => t.word), b.map((t) => t.word));
  return { local: toRanges(a, onlyA), source: toRanges(b, onlyB) };
}

// --- nettoyage : le texte repris garde sa structure (titres, listes, tableaux, gras, images) mais jamais police, couleur ni code ---------
const KEEP = new Set([...BLOCK_TAGS, "LI", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "CAPTION", "FIGCAPTION", "STRONG", "B", "EM", "I", "U", "S", "SUB", "SUP", "BR", "IMG"]);
const DROP = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "TEMPLATE", "NOSCRIPT", "SVG", "MATH", "FORM", "INPUT", "TEXTAREA", "SELECT", "BUTTON", "VIDEO", "AUDIO", "TITLE"]);
const CLASSES = /^(?:checklist|checklist-checked|imported-document-image|imported-table)$/;
const safeImage = (src) => /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i.test(src) || /^\/(?!\/)/.test(src);

function cleanInto(from, to, doc) {
  for (const node of from.childNodes) {
    if (node.nodeType === 3) { to.append(doc.createTextNode(node.data)); continue; }
    if (node.nodeType !== 1) continue;
    const tag = node.tagName.toUpperCase();
    if (DROP.has(tag)) continue;
    if (!KEEP.has(tag)) {
      // <span style="font-weight:700"> → <strong> : on garde le sens, pas le style
      const style = node.style || {}, wrap = [];
      if (/^(?:bold|bolder|[6-9]00)$/.test(style.fontWeight || "")) wrap.push("strong");
      if (style.fontStyle === "italic") wrap.push("em");
      if (/underline/.test(style.textDecoration || style.textDecorationLine || "")) wrap.push("u");
      let target = to;
      for (const name of wrap) { const child = doc.createElement(name); target.append(child); target = child; }
      cleanInto(node, target, doc); continue;
    }
    if (tag === "IMG" && !safeImage(node.getAttribute("src") || "")) continue;
    const copy = doc.createElement(tag);
    for (const name of ["colspan", "rowspan", "start"]) if (/^\d{1,3}$/.test(node.getAttribute(name) || "")) copy.setAttribute(name, node.getAttribute(name));
    if (tag === "IMG") { copy.setAttribute("src", node.getAttribute("src")); copy.setAttribute("alt", node.getAttribute("alt") || ""); if (/^\d{1,4}$/.test(node.getAttribute("width") || "")) copy.setAttribute("width", node.getAttribute("width")); }
    const classes = [...node.classList].filter((name) => CLASSES.test(name));
    if (tag === "TABLE" && !classes.includes("imported-table")) classes.push("imported-table");   // bordures de tableau visibles, comme les tableaux importés
    if (classes.length) copy.className = classes.join(" ");
    if (/^(?:center|right|justify)$/.test(node.style?.textAlign || "")) copy.style.textAlign = node.style.textAlign;
    to.append(copy); cleanInto(node, copy, doc);
  }
}
/** Copie nettoyée (nouvel élément <div>) d'un HTML ou d'un fragment. Le HTML est lu dans un document inerte : rien ne s'exécute ni ne se charge. */
export function cleanContent(input) {
  const inert = new DOMParser().parseFromString(typeof input === "string" ? input : "", "text/html");
  const out = inert.createElement("div");
  cleanInto(typeof input === "string" ? inert.body : input, out, inert);
  return out;
}

const escapeHtml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const isTocLine = (value) => /(?:\.{4,}|(?:\. ){4,}|…{2,}|_{4,})\s*\d{1,4}\s*$/.test(value) && /\p{L}{3}/u.test(value);
/** CCTP importé dont on n'a que le texte : un paragraphe par ligne, titres en gras, sommaire écarté. */
export function textToBlocksHtml(text) {
  return String(text || "").split(/\n+/).map((line) => line.replace(/\s+/g, " ").trim()).filter((line) => line && !isTocLine(line)).map((line) => {
    const heading = line.length < 140 && ((NUMBERED.test(line) && !/[.;:]$/.test(line)) || (/^[A-ZÀ-ÖØ-Þ0-9 '’\-/]{5,90}$/.test(line) && /[A-ZÀ-Þ]{3}/.test(line)));
    return heading ? `<p><strong>${escapeHtml(line)}</strong></p>` : `<p>${escapeHtml(line)}</p>`;
  }).join("");
}

/** Blocs d'un ancien CCTP : sommaire écarté, et numéro seul sur sa ligne (fréquent dans les PDF) recollé à son titre. */
export function sourceBlocks(html, content = "") {
  const read = (input) => {
    const root = cleanContent(input);
    const textNode = (element) => { const walker = element.ownerDocument.createTreeWalker(element, NodeFilter.SHOW_TEXT); let node = walker.nextNode(); while (node && !node.data.trim()) node = walker.nextNode(); return node; };
    readBlocks(root).forEach((block, index, all) => {
      const next = all[index + 1], previous = all[index - 1], own = textNode(block.element);
      if (own && block.text.length < 110) own.data = own.data.replace(/^(\s*\d{1,2}(?:\.\d{1,2})+)(?=\p{Lu}\p{L}{2})/u, "$1 ");   // « 11.1GENERALITES »
      if (isTocLine(block.text)) { block.element.remove(); return; }
      if (!/^\d{1,2}(?:\.\d{1,2})+\.?$/.test(block.text)) return;
      const label = `${block.text.replace(/\.$/, "")} `;
      // le numéro peut aussi suivre son titre
      if (previous?.level && previous.element.parentNode && !/^\d/.test(textOf(previous.element)) && !(next?.level)) { const node = textNode(previous.element); if (node) { node.data = label + node.data.trimStart(); block.element.remove(); } return; }
      if (!next || ["TABLE", "UL", "FIGURE"].includes(next.kind) || next.text.length > 110 || !/^[A-ZÀ-ÖØ-Þ]/.test(next.text) || isTocLine(next.text)) return;
      const node = textNode(next.element);
      if (node) { node.data = label + node.data.trimStart(); block.element.remove(); }
    });
    return readBlocks(root);
  };
  const blocks = read(html || "");
  return blocks.length || !content ? blocks : read(textToBlocksHtml(content));
}

/** Ce qu'un ancien CCTP apporte, d'après son texte seul : titres des articles absents du mien, et nombre de passages que je n'ai pas mot pour mot. */
export function digestOf(text, localNorms) {
  const titles = [], seen = new Set(); let passages = 0;
  for (const raw of String(text || "").split(/\n+/)) {
    const line = raw.replace(/\s+/g, " ").trim(), norm = normalize(line);
    if (!norm || seen.has(norm) || localNorms.has(norm) || isTocLine(line)) continue;
    seen.add(norm);
    if (line.length < 90 && NUMBERED.test(line) && !/[.;:]$/.test(line) && isNumberedTitle(line)) titles.push(line.replace(/^(?:\d+[A-Za-z]?(?:\.\d+)+|\d+)[.)]?[\s\-–—:]+/, ""));
    else if (norm.length >= 25) passages += 1;
  }
  return { titles, passages };
}

/** Part (0 à 100) du texte de l'ancien CCTP déjà présente mot pour mot dans le mien. */
export function commonShare(text, localNorms) {
  let total = 0, common = 0;
  for (const line of String(text || "").split(/\n+/)) { const norm = normalize(line); if (norm.length < 25) continue; total += norm.length; if (localNorms.has(norm)) common += norm.length; }
  return total ? Math.round((common / total) * 100) : 0;
}

/** Premier extrait qui contient la recherche : { before, match, after } ou null. Accents et majuscules ignorés. */
export function excerpt(text, query) {
  const flat = String(text || "").replace(/\s+/g, " ");
  // repli caractère par caractère : garde les mêmes positions que le texte d'origine
  const fold = (value) => [...value].map((c) => c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’‘]/, "'")[0] || " ").join("");
  const chars = [...flat], needle = fold(query.replace(/\s+/g, " ").trim());
  const at = needle ? fold(flat).indexOf(needle) : -1;
  if (at < 0) return null;
  const from = Math.max(0, at - 50), end = at + needle.length;
  return { before: (from ? "…" : "") + chars.slice(from, at).join(""), match: chars.slice(at, end).join(""), after: chars.slice(end, end + 90).join("") + (end + 90 < chars.length ? "…" : "") };
}
