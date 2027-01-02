/** Différences mot à mot (plus longue sous-suite commune) : les mots retirés sont barrés, les mots ajoutés surlignés. */
function diffWords(before, after) {
  const a = String(before || "").match(/\S+\s*/g) || [], b = String(after || "").match(/\S+\s*/g) || [];   // chaque mot garde son espace final : les barrés et les ajouts restent lisibles
  const t = Array.from({ length: a.length + 1 }, () => new Int32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) t[i][j] = a[i] === b[j] ? t[i + 1][j + 1] + 1 : Math.max(t[i + 1][j], t[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { out.push({ same: a[i] }); i += 1; j += 1; } else if (t[i + 1][j] >= t[i][j + 1]) { out.push({ del: a[i] }); i += 1; } else { out.push({ add: b[j] }); j += 1; } }
  while (i < a.length) { out.push({ del: a[i] }); i += 1; }
  while (j < b.length) { out.push({ add: b[j] }); j += 1; }
  return out;
}

export function Diff({ before, after }) {
  return diffWords(before, after).map((part, index) => (part.del !== undefined ? <del key={index} className="rl-del">{part.del}</del> : part.add !== undefined ? <ins key={index} className="rl-ins">{part.add}</ins> : <span key={index}>{part.same}</span>));
}
