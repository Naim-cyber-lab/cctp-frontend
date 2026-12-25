/** NOTICE-DOC-006/007 : régénérer un chapitre n'écrase jamais silencieusement un texte modifié à la main.
 *  Fusion à trois : BASE = la version générée la dernière fois, COURANT = le document tel que le MOE l'a modifié, NOUVEAU = la génération qui vient d'être produite à partir des réponses actuelles.
 *  Un bloc = une feuille HTML (titre, paragraphe, puce). Pour chaque bloc que le MOE a modifié :
 *   - le bloc de BASE se retrouve à l'identique dans NOUVEAU (les données utilisées n'ont pas changé) → le texte du MOE est conservé ;
 *   - sinon (les données ont changé) → le texte du MOE est conservé ET un conflit est signalé, avec la nouvelle proposition, pour que le MOE décide (« Mettre à jour » / « Conserver mon texte »).
 *  Les paragraphes AJOUTÉS à la main sont replacés après le bloc qui les précède ; ceux qui ne peuvent pas l'être sont signalés. Aucune dépendance au DOM : le module est testable seul. */

const LEAF = /<(h[1-6]|p|li|div)\b[^>]*>((?:(?!<\/?(?:h[1-6]|p|li|div|ul|ol|table|tr|td)\b)[\s\S])*?)<\/\1>/gi;

export const plain = (html) => String(html || "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, "\"").replace(/\s+/g, " ").trim();

/** Découpe un HTML en segments : { raw } (balises de structure) ou { html, text } (bloc feuille non vide). */
export function segments(html) {
  const out = []; let last = 0; const source = String(html || "");
  for (const match of source.matchAll(LEAF)) {
    const text = plain(match[2]);
    if (!text) continue;
    if (match.index > last) out.push({ raw: source.slice(last, match.index) });
    out.push({ html: match[0], text });
    last = match.index + match[0].length;
  }
  if (last < source.length) out.push({ raw: source.slice(last) });
  return out;
}

const blocksOf = (segs) => segs.filter((s) => s.text !== undefined);

/** Alignement par plus longue sous-suite commune sur le texte des blocs : renvoie, pour chaque indice de `a`, l'indice apparié dans `b` (ou -1). */
function align(a, b) {
  const n = a.length, m = b.length;
  const table = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const map = new Array(n).fill(-1); let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { map[i] = j; i += 1; j += 1; } else if (table[i + 1][j] >= table[i][j + 1]) i += 1; else j += 1;
  }
  return map;
}

/** Entre deux blocs appariés consécutifs, les « trous » de BASE et de l'autre version : 1 pour 1 = bloc modifié ; le reste = ajouts / suppressions. */
function gaps(baseTexts, otherTexts, map) {
  const result = []; let prevBase = -1, prevOther = -1;
  const anchors = [...map.map((o, i) => [i, o]).filter(([, o]) => o >= 0), [baseTexts.length, otherTexts.length]];
  for (const [bi, oj] of anchors) {
    const baseGap = []; for (let k = prevBase + 1; k < bi; k += 1) baseGap.push(k);
    const otherGap = []; for (let k = prevOther + 1; k < oj; k += 1) otherGap.push(k);
    if (baseGap.length || otherGap.length) result.push({ base: baseGap, other: otherGap, after: prevBase });
    prevBase = bi; prevOther = oj;
  }
  return result;
}

const replaceText = (blockHtml, replacementHtml) => replacementHtml;

/** Texte brut d'un document : un bloc par paragraphe. */
export const toText = (html) => segments(html).filter((s) => s.text !== undefined).map((s) => s.text).join("\n\n");

/** @returns {{ html: string, protectedCount: number, conflicts: Array<{ id: string, before: string, mine: string, proposal: string|null }>, unplaced: string[], changed: boolean }} */
export function mergeRegeneration({ baseHtml, currentHtml, nextHtml }) {
  const baseSegs = segments(baseHtml), curSegs = segments(currentHtml), nextSegs = segments(nextHtml);
  const base = blocksOf(baseSegs), cur = blocksOf(curSegs), next = blocksOf(nextSegs);
  const baseT = base.map((b) => b.text), curT = cur.map((b) => b.text), nextT = next.map((b) => b.text);
  const toCur = align(baseT, curT), toNext = align(baseT, nextT);
  const manual = gaps(baseT, curT, toCur);
  if (!manual.length) return { html: nextHtml, protectedCount: 0, conflicts: [], unplaced: [], changed: false };
  const nextGaps = gaps(baseT, nextT, toNext);
  const replacement = new Map();   // indice du bloc de NOUVEAU -> html du MOE
  const conflicts = [], unplaced = [], inserts = [];   // inserts : { afterNext, html }
  let protectedCount = 0;
  const nextIndexOfBase = (bi) => {   // bloc de NOUVEAU qui correspond au bloc de BASE : identique, sinon son remplaçant 1 pour 1 (le bloc a changé avec les données)
    if (bi < 0) return -1;
    if (toNext[bi] >= 0) return toNext[bi];
    const ng = nextGaps.find((g) => g.base.includes(bi));
    if (!ng || !ng.other.length) return -1;
    return ng.other[Math.min(ng.base.indexOf(bi), ng.other.length - 1)];
  };
  manual.forEach((gap) => {
    const pairs = Math.min(gap.base.length, gap.other.length);
    for (let k = 0; k < pairs; k += 1) {
      const bi = gap.base[k], ci = gap.other[k];
      const ni = toNext[bi];
      if (ni >= 0) { replacement.set(ni, cur[ci].html); protectedCount += 1; continue; }   // le bloc généré n'a pas changé : le texte du MOE reste
      // les données du bloc ont changé : on garde le texte du MOE et on signale la nouvelle proposition
      const ng = nextGaps.find((g) => g.base.includes(bi));
      const proposalIndex = ng ? ng.other[Math.min(ng.base.indexOf(bi), ng.other.length - 1)] : undefined;
      const ni2 = proposalIndex !== undefined && proposalIndex >= 0 ? proposalIndex : -1;
      if (ni2 >= 0) { replacement.set(ni2, cur[ci].html); conflicts.push({ id: `c${conflicts.length}`, before: base[bi].text, mine: cur[ci].text, proposal: next[ni2].text, proposalHtml: next[ni2].html, proposalIndex: ni2 }); }
      else unplaced.push(cur[ci].text);
    }
    // blocs ajoutés à la main (au-delà des paires) : replacés après leur voisin précédent s'il existe dans NOUVEAU
    for (let k = pairs; k < gap.other.length; k += 1) {
      const anchorBase = gap.after, anchorNext = nextIndexOfBase(anchorBase);
      if (gap.base.length && k >= gap.base.length && false) continue;
      if (anchorBase >= 0 && anchorNext >= 0) inserts.push({ afterNext: anchorNext, html: cur[gap.other[k]].html }); else unplaced.push(cur[gap.other[k]].text);
    }
  });
  // reconstruction du document NOUVEAU
  let blockIndex = -1; const out = [];
  const pendingInserts = new Map();
  inserts.forEach((item) => pendingInserts.set(item.afterNext, [...(pendingInserts.get(item.afterNext) || []), item.html]));
  for (const seg of nextSegs) {
    if (seg.text === undefined) { out.push(seg.raw); continue; }
    blockIndex += 1;
    out.push(replacement.has(blockIndex) ? replaceText(seg.html, replacement.get(blockIndex)) : seg.html);
    (pendingInserts.get(blockIndex) || []).forEach((html) => out.push(html));
  }
  return { html: out.join(""), protectedCount, conflicts, unplaced, changed: protectedCount + conflicts.length + inserts.length > 0 };
}
