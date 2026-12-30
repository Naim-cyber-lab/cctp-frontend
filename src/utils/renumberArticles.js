// Après une reprise, les numéros se suivent : l'article ajouté prend le numéro de sa place, les suivants sont décalés.
import { isNumberedTitle } from "./chapterNumbering";
import { isChapterTitle, readBlocks } from "./cctpCompare";

const NUMBER = /^(\s*)((?:\d+[A-Za-z]?(?:\.\d+)+|\d+))(?=[.)]?[\s\u00a0\-–—:])/;
const firstText = (element) => { const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT); while (walker.nextNode()) if (walker.currentNode.data.trim()) return walker.currentNode; return null; };
const startsWith = (path, prefix) => prefix.length <= path.length && prefix.every((value, i) => value === path[i]);
const same = (a, b) => a.length === b.length && startsWith(a, b);

/** Titres numérotés de la page, dans l'ordre : { element, node, path: [1, 2] }. */
const headingsOf = (page) => readBlocks(page).filter((block) => block.level).flatMap((block) => {
  const node = firstText(block.element), number = node?.data.match(NUMBER);
  if (!number || (number[2].includes(".") && !isNumberedTitle(block.text))) return [];   // « 2.50 m » : une cote
  const path = number[2].split(".").map((part) => (/^\d+$/.test(part) ? Number(part) : part));   // « 12a » reste tel quel
  if (path.some((part) => parseInt(part, 10) > 99) || !/^[.)]?[\s\u00a0\-–—:]+\p{L}/u.test(block.text.slice(number[2].length))) return [];   // « 14 000 – Caen »
  return [{ element: block.element, node, path, original: path }];
});
const setPath = (heading, path) => { heading.path = path; heading.node.data = heading.node.data.replace(NUMBER, (_, space) => space + path.join(".")); };

/**
 * `nodes` : ce qui vient d'arriver dans la page. `keep` : le premier article garde son numéro (il en remplace un).
 * Une numérotation qui repart à 1, ou un trou laissé volontairement, est respectée. Renvoie le nombre de titres décalés.
 */
export function renumberArticles(page, nodes, { keep = false } = {}) {
  const fresh = new Set(nodes), own = headingsOf(page).filter((head) => !fresh.has(head.element)), changes = [];
  // mon lot est numéroté 1.1, 1.2… : le grand titre « 1 GENERALITES » d'un autre document y ferait repartir la suite à 1.1, il perd son numéro
  if (own.length && own.every((head) => head.path.length > 1)) nodes.forEach((node) => { if (node.nodeType === 1 && isChapterTitle(node)) { const text = firstText(node); text.data = text.data.replace(/^\s*\d{1,2}[.)]?[\s\-–—:]*/, ""); } });
  const heads = headingsOf(page);
  let shifted = 0;
  const move = (index, path) => {
    const old = heads[index].path, mine = !fresh.has(heads[index].element);
    if (same(old, path)) return;
    setPath(heads[index], path);
    if (mine) { shifted += 1; changes.push([old, path]); }
    // les sous-articles suivent leur article
    for (let i = index + 1; i < heads.length && heads[i].path.length > old.length; i += 1) {
      if (!startsWith(heads[i].path, old)) continue;
      const before = heads[i].path, after = [...path, ...before.slice(path.length)];
      setPath(heads[i], after);
      if (!fresh.has(heads[i].element)) { shifted += 1; changes.push([before, after]); }
    }
  };
  let parent = null;   // article ajouté dont on parcourt les sous-articles : déjà numérotés avec lui
  heads.forEach((head, index) => {
    if (!fresh.has(head.element)) { parent = null; return; }
    if (parent && head.path.length > parent.path.length) return;
    parent = head;
    const depth = head.path.length;
    if (keep && head.element === nodes[0]) {   // remplacement : le titre a déjà le numéro de l'ancien, ses sous-articles s'y raccordent
      for (let i = index + 1; i < heads.length && fresh.has(heads[i].element) && heads[i].path.length > depth; i += 1) setPath(heads[i], [...head.path, ...heads[i].path.slice(depth)]);
      return;
    }
    let before = index - 1;
    while (before >= 0 && heads[before].path.length > depth) before -= 1;
    let after = index + 1;
    while (after < heads.length && heads[after].path.length > depth) after += 1;
    const previous = heads[before]?.path, next = heads[after]?.path.length === depth && !fresh.has(heads[after].element) ? heads[after].path : null;
    let path = null;
    if (previous?.length === depth) path = [...previous.slice(0, -1), previous.at(-1) + 1];
    else if (previous?.length === depth - 1) path = [...previous, 1];
    else if (!previous && next) path = next;
    if (!path) return;
    move(index, path);
    // décaler la suite tant que les numéros se heurtent
    let last = path, seen = heads.slice(0, index).reverse().find((item) => item.path.length <= depth && !fresh.has(item.element))?.original;   // dernier numéro écrit par l'utilisateur avant l'ajout
    for (let i = after; i < heads.length && heads[i].path.length >= depth; i += 1) {
      const current = heads[i].path, original = heads[i].original;
      if (current.length > depth || fresh.has(heads[i].element)) { if (fresh.has(heads[i].element)) break; continue; }
      if (!same(current.slice(0, -1), last.slice(0, -1)) || current.at(-1) > last.at(-1) || (seen?.length === depth && original.at(-1) <= seen.at(-1))) break;
      seen = original; last = [...last.slice(0, -1), last.at(-1) + 1];
      move(i, last);
    }
  });
  if (changes.length) followReferences(page, fresh, changes);
  return shifted;
}

/** « voir article 1.3 » dans mon texte suit l'article 1.3 devenu 1.4 ; « article 1.3 du DTU » n'est pas à moi. */
function followReferences(page, fresh, changes) {
  const table = new Map(changes.map(([from, to]) => [from.join("."), to.join(".")]));
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if ([...fresh].some((element) => element.contains(node))) continue;
    const next = node.data.replace(/((?:\barticles?|\bart\.|\bparagraphes?|\bchapitres?|§)[\s\u00a0]*)(\d+[A-Za-z]?(?:\.\d+)+)(?![\d.]*\d)(?!\s+(?:du|de|des)\b|\s+d['’])/gi, (all, word, number) => (table.has(number) ? word + table.get(number) : all));
    if (next !== node.data) node.data = next;
  }
}
