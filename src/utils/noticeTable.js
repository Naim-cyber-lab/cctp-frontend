// FEAS-NOT-10 : opérations sur un tableau de la notice. Chaque fonction renvoie un nouveau tableau ; le tableau reçu n'est jamais modifié.
const copy = (table) => ({ ...table, columns: table.columns.map((one) => ({ ...one })), rows: table.rows.map((row) => ({ ...row, cells: row.cells.map((cell) => ({ ...cell })) })), merges: (table.merges || []).map((one) => [...one]) });
export const newTable = (rows = 2, columns = 3) => ({ type: "table", title: "", columns: Array.from({ length: columns }, (_, n) => ({ h: `Colonne ${n + 1}` })), rows: Array.from({ length: rows }, () => ({ cells: Array.from({ length: columns }, () => ({ h: "" })) })), merges: [] });
const wide = (merges) => merges.filter(([, , high, across]) => high * across > 1);

export function insertRow(table, at) {
  const out = copy(table);
  out.rows.splice(at, 0, { cells: out.columns.map(() => ({ h: "" })) });
  out.merges = out.merges.map(([r, c, high, across]) => (r >= at ? [r + 1, c, high, across] : r + high > at ? [r, c, high + 1, across] : [r, c, high, across]));
  return out;
}
export function removeRow(table, at) {
  const out = copy(table), below = out.merges.find(([r, , high]) => r === at && high > 1);
  if (below) out.rows[at + 1].cells[below[1]].h = out.rows[at].cells[below[1]].h;   // le texte d'une cellule fusionnée reste avec ce qui en reste
  out.rows.splice(at, 1);
  out.merges = wide(out.merges.map(([r, c, high, across]) => (r > at ? [r - 1, c, high, across] : r + high > at ? [r, c, high - 1, across] : [r, c, high, across])).filter(([, , high]) => high > 0));
  return out;
}
export function moveRow(table, from, step) {
  const to = from + step; if (to < 0 || to >= table.rows.length) return table;
  const out = copy(table); [out.rows[from], out.rows[to]] = [out.rows[to], out.rows[from]];
  out.merges = out.merges.filter(([r, , high]) => high === 1 || r > Math.max(from, to) || r + high <= Math.min(from, to)).map(([r, ...rest]) => [r === from ? to : r === to ? from : r, ...rest]);
  return out;
}
export function insertColumn(table, at) {
  const out = copy(table);
  out.columns.splice(at, 0, { h: "Nouvelle colonne" }); out.rows.forEach((row) => row.cells.splice(at, 0, { h: "" }));
  out.merges = out.merges.map(([r, c, high, across]) => (c >= at ? [r, c + 1, high, across] : c + across > at ? [r, c, high, across + 1] : [r, c, high, across]));
  return out;
}
export function removeColumn(table, at) {
  if (table.columns.length < 2) return table;
  const out = copy(table), right = out.merges.filter(([, c, , across]) => c === at && across > 1);
  right.forEach(([r]) => { out.rows[r].cells[at + 1].h = out.rows[r].cells[at].h; });
  out.columns.splice(at, 1); out.rows.forEach((row) => row.cells.splice(at, 1));
  out.merges = wide(out.merges.map(([r, c, high, across]) => (c > at ? [r, c - 1, high, across] : c + across > at ? [r, c, high, across - 1] : [r, c, high, across])).filter(([, , , across]) => across > 0));
  return out;
}
export function moveColumn(table, from, step) {
  const to = from + step; if (to < 0 || to >= table.columns.length) return table;
  const out = copy(table), swap = (list) => { [list[from], list[to]] = [list[to], list[from]]; };
  swap(out.columns); out.rows.forEach((row) => swap(row.cells));
  out.merges = out.merges.filter(([, c, , across]) => across === 1 || c > Math.max(from, to) || c + across <= Math.min(from, to)).map(([r, c, ...rest]) => [r, c === from ? to : c === to ? from : c, ...rest]);
  return out;
}
/** Zone choisie, agrandie pour contenir entièrement les cellules déjà fusionnées. */
export function area(table, one, two) {
  let [top, left, bottom, right] = [Math.min(one.r, two.r), Math.min(one.c, two.c), Math.max(one.r, two.r), Math.max(one.c, two.c)];
  for (let again = true; again;) { again = false; for (const [r, c, high, across] of table.merges || []) { const [b, e] = [r + high - 1, c + across - 1]; if (r <= bottom && b >= top && c <= right && e >= left && (r < top || b > bottom || c < left || e > right)) { [top, left, bottom, right] = [Math.min(top, r), Math.min(left, c), Math.max(bottom, b), Math.max(right, e)]; again = true; } } }
  return { top, left, bottom, right };
}
export function mergeCells(table, one, two) {
  const { top, left, bottom, right } = area(table, one, two); if (top < 0 || (top === bottom && left === right)) return table;
  const out = copy(table), texts = [];
  for (let r = top; r <= bottom; r += 1) for (let c = left; c <= right; c += 1) { if (out.rows[r].cells[c].h) texts.push(out.rows[r].cells[c].h); out.rows[r].cells[c].h = ""; }
  out.rows[top].cells[left].h = texts.join("<br>");
  out.merges = [...out.merges.filter(([r, c]) => r < top || r > bottom || c < left || c > right), [top, left, bottom - top + 1, right - left + 1]];
  return out;
}
export const splitCell = (table, { r, c }) => ({ ...copy(table), merges: (table.merges || []).filter((one) => one[0] !== r || one[1] !== c) });
export function alignCells(table, one, two, side) {
  const out = copy(table), { top, left, bottom, right } = area(table, one, two);
  for (let r = Math.max(0, top); r <= bottom; r += 1) for (let c = left; c <= right; c += 1) { if (side === "left") delete out.rows[r].cells[c].al; else out.rows[r].cells[c].al = side; }
  return out;
}
export const widths = (table) => { const even = 100 / table.columns.length, all = table.columns.map((one) => one.w || even), sum = all.reduce((a, b) => a + b, 0); return all.map((one) => (one * 100) / sum); };
/** Agrandit une colonne aux dépens de sa voisine. */
export function resizeColumn(table, at, change) {
  const other = at + 1 < table.columns.length ? at + 1 : at - 1; if (other < 0) return table;
  const all = widths(table), delta = Math.max(5 - all[at], Math.min(all[other] - 5, change)); all[at] += delta; all[other] -= delta;
  const out = copy(table); out.columns.forEach((one, n) => { one.w = Math.round(all[n] * 10) / 10; }); return out;
}
/** Colle des lignes de cellules à partir d'une case, en agrandissant le tableau si besoin (24 colonnes au plus). */
export function pasteCells(table, at, grid) {
  let out = copy(table); const start = Math.max(0, at.r);
  while (out.rows.length < start + grid.length && out.rows.length < 400) out = insertRow(out, out.rows.length);
  const across = Math.min(24, at.c + Math.max(...grid.map((row) => row.length)));
  while (out.columns.length < across) out = insertColumn(out, out.columns.length);
  grid.forEach((row, y) => row.forEach((value, x) => { const cell = out.rows[start + y]?.cells[at.c + x]; if (cell) cell.h = value; }));
  return out;
}
export const hiddenCells = (table) => { const out = new Set(); for (const [r, c, high, across] of table.merges || []) for (let y = r; y < r + high; y += 1) for (let x = c; x < c + across; x += 1) if (y !== r || x !== c) out.add(`${y}:${x}`); return out; };
