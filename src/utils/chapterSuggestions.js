// Articles que l'agence écrit d'habitude dans ce lot et qui manquent ici. Aucune IA : on compte les titres des derniers CCTP.
import { isNumberedTitle } from "./chapterNumbering";
import { normalize } from "./cctpCompare";

const RECENT = 10, SMALL = new Set("a au aux avec d de des du en et l la le les ou par pour s sur un une".split(" "));
const NUMBER = /^\s*(\d+(?:\.\d+)*)[.)]?[\s\-–—:]+(?=[A-ZÀ-ÖØ-Þ])/;
const TOC = /\.{4,}\s*\d{1,4}\s*$/;

export const bareTitle = (line) => line.replace(NUMBER, "").replace(/\s+/g, " ").trim();
/** Mots utiles d'un titre : « Cloisons des locaux humides » et « Cloison en locaux humides » sont le même article. */
export const titleKey = (line) => (normalize(bareTitle(line)).match(/[\p{L}\p{N}]+/gu) || []).filter((word) => !SMALL.has(word)).map((word) => (word.length > 3 ? word.replace(/[sx]$/, "") : word)).join(" ");
const near = (a, b) => {
  const x = new Set(a.split(" ")), y = new Set(b.split(" "));
  let common = 0;
  for (const word of x) if (y.has(word)) common += 1;
  return (2 * common) / (x.size + y.size) >= 0.75;
};

/** Articles numérotés d'un lot, d'après son texte : { key, title, parent, lines }. `lines` : le texte placé directement sous le titre. */
export function articlesOf(text) {
  const out = new Map(), path = [];
  let current = null;
  for (const raw of String(text || "").split(/\n+/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line || TOC.test(line)) continue;
    const number = line.length < 140 && !/[.;:]$/.test(line) && line.match(NUMBER)?.[1];
    if (!number || (number.includes(".") && !isNumberedTitle(line))) { current?.lines.push(line); continue; }
    const level = number.split(".").length, key = titleKey(line);
    path.length = Math.min(path.length, level - 1);
    current = { key, title: bareTitle(line), parents: path.filter(Boolean), lines: [], numbered: level > 1 };
    path[level - 1] = key;
    // un sommaire sans pointillés répète les titres : seul celui qui porte du texte compte
    if (key && !out.get(key)?.lines.length) out.set(key, current);
  }
  return [...out.values()].filter((item) => item.numbered && item.lines.join(" ").length >= 40);
}

/** Articles présents dans au moins 2 des 10 derniers CCTP ayant ce lot, et au moins 4 sur 10 d'entre eux. */
export function usualArticles(sources) {
  const seen = new Set(), recent = [];
  for (const source of [...sources].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))) {
    if (recent.length === RECENT) break;
    if (source.type === "reference" && !source.matchedLot) continue;   // simple extrait, pas un lot reconnu
    const print = normalize(source.content);
    if (seen.has(print)) continue;   // copie d'un même CCTP : ne compte qu'une fois
    seen.add(print);
    const articles = articlesOf(source.content);
    if (articles.length) recent.push({ source, articles });
  }
  const groups = [];
  for (const { source, articles } of recent) for (const article of articles) {
    let group = groups.find((item) => item.key === article.key) || groups.find((item) => near(item.key, article.key) && !item.versions.some((version) => version.source === source));
    if (!group) { group = { key: article.key, title: article.title, versions: [] }; groups.push(group); }
    if (!group.versions.some((version) => version.source === source)) group.versions.push({ source, ...article });
  }
  const least = Math.max(2, Math.ceil(recent.length * 0.4));
  return { total: recent.length, articles: groups.filter((group) => group.versions.length >= least).map((group) => ({ ...group, count: group.versions.length })).sort((a, b) => b.count - a.count) };
}

/** Parmi ces articles, ceux qui manquent dans ma page (`local` : blocs lus par readBlocks). Un sous-article n'est pas proposé si son article l'est déjà. */
export function missingArticles(articles, local) {
  const titles = local.filter((block) => block.level).map((block) => titleKey(block.text)).filter(Boolean), exact = new Set(titles), mine = new Set(local.map((block) => block.norm));
  const written = (version) => { const long = version.lines.map(normalize).filter((line) => line.length >= 25); return long.length > 0 && long.filter((line) => mine.has(line)).length * 2 >= long.length; };
  const missing = articles.filter((item) => !exact.has(item.key) && !titles.some((title) => near(title, item.key)) && !item.versions.some(written));
  const keys = new Set(missing.map((item) => item.key));
  return missing.filter((item) => !item.versions[0].parents.some((parent) => keys.has(parent)));
}
