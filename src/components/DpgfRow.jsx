import { memo, useEffect, useRef, useState } from "react";
import { CalendarClock, GripVertical, Library, MoreHorizontal, PenLine, Sparkles } from "lucide-react";
import { ThreadButton } from "./ProjectThreads";
import { UNITS, asText, parseNumber } from "../utils/dpgfGrid";

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
/** D'où vient le prix, en un point de couleur ; le clic ouvre la rubrique Prix. */
function priceOrigin(row) {
  const line = row.line;
  if (row.manual) return row.price === null ? null : line.priceProvenance?.label ? ["agency", line.priceProvenance.label] : ["mine", "Prix de ce projet"];
  const source = line.priceResolution?.source || "NONE", from = line.priceProvenance?.sourceType;
  if (row.price === null) return row.status.code === "OFFER" || row.issues.some((one) => one.code === "OFFER") ? ["offer", "Un prix est proposé"] : ["none", "Aucun prix"];
  if (line.priceSource !== "CUSTOM") return ["agency", source === "STANDARD_NORMANDIE" ? "Standard Calepin" : "Référence agence"];
  return !from || from === "MANUAL" ? ["mine", "Prix de ce projet"] : ["agency", from === "AWARDED_OFFER" ? "Prix d’un marché attribué" : "Référence agence"];
}

/** Cellule saisissable. Chaque valeur lisible est écrite au fil de la frappe ; une valeur illisible reste à l'écran, signalée, et n'est jamais enregistrée. Échap remet la valeur d'avant. */
function Cell({ row, col, field, numeric, editable, api, label, ...rest }) {
  const value = { designation: row.designation, description: row.description, quantity: row.quantity, unitPrice: row.price }[field];
  const [draft, setDraft] = useState(null), start = useRef(null), read = (text) => (numeric ? parseNumber(text) : { ok: true, value: text });
  const bad = draft !== null && !read(draft).ok;
  useEffect(() => { setDraft((text) => { if (text === null) return null; const now = read(text); return now.ok && (now.value ?? "") !== (value ?? "") ? null : text; }); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = () => { setDraft(null); if (start.current) api.current.live(row.key, field, start.current.value, start.current.from); };
  return <input type="text" inputMode={numeric ? "decimal" : undefined} autoComplete="off" spellCheck={!numeric && undefined} data-c={col} aria-label={`${label}, poste ${row.number}`} aria-invalid={bad || undefined} title={bad ? "Ce n’est pas un nombre : cette valeur n’est pas enregistrée" : numeric ? undefined : value || undefined}
    className={bad ? "is-bad" : undefined} readOnly={!editable} value={draft ?? (numeric ? asText(value) : value)} {...rest}
    onFocus={() => { start.current = api.current.read(row.key, field); }}
    onChange={(event) => { const text = event.target.value; setDraft(text); const now = read(text); if (now.ok) api.current.live(row.key, field, now.value); }}
    onBlur={() => { if (!bad) setDraft(null); const from = start.current; start.current = null; if (from) api.current.typed(row.key, field, from); }}
    onKeyDown={(event) => { if (event.key === "Escape" && (draft !== null)) { event.stopPropagation(); back(); requestAnimationFrame(() => event.target === document.activeElement && event.target.select?.()); } else if (draft !== null && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") { event.preventDefault(); event.stopPropagation(); back(); } }} />;
}

function Row({ row, cols, editable, checked, active, range, api, projectId, threads, planning }) {
  const { line, manual, key } = row, origin = priceOrigin(row), act = (name, ...args) => () => api.current[name](row, ...args), more = row.issues.length - 1;
  const inRange = (col) => (range && range.includes(col) ? " in-range" : ""), ids = manual ? { "data-devis-manual-line": "", "data-devis-line-id": key } : { "data-devis-line": key, "data-devis-work": line.workId };
  const Source = !manual ? Sparkles : line.itemKey || line.origin === "LIBRARY" || line.sourceOrigin === "LIBRARY" ? Library : PenLine;
  const from = !manual ? "Créé depuis le CCTP" : Source === Library ? "Ajouté depuis la bibliothèque" : "Ajouté à la main";
  const cells = {
    num: <td key="num" className="dg-num"><span data-c="num" tabIndex={-1}>{row.number}</span></td>,
    name: <td key="name" className={`dg-name${inRange("name")}`}><div><button type="button" tabIndex={-1} className="dg-origin" data-devis-why data-devis-origin={!manual ? "ENGINE" : Source === Library ? "LIBRARY_ADDED" : "MANUAL"} title={`${from}. Voir l’origine`} aria-label={`Origine du poste ${row.number} : ${from}`} onClick={act("open", "origin")}><Source size={13} /></button>
      {manual ? <Cell {...{ row, editable, api }} col="name" field="designation" label="Désignation" placeholder="Désignation" data-devis-manual-designation="" /> : <span data-c="name" tabIndex={0} title={`${row.designation} · ${row.type} ${line.templateCode || ""}`}>{row.designation}</span>}
      {planning?.state === "UNMAPPED" && <button type="button" tabIndex={-1} className="dg-planless" data-dpgf-planning="UNMAPPED" data-dpgf-associate-planning={key} disabled={!editable} title="Ce poste n’est lié à aucune activité du planning. Associer" onClick={act("plan")}><CalendarClock size={13} /> Planning</button>}</div></td>,
    desc: <td key="desc" className={`dg-desc${inRange("desc")}`}>{manual ? <Cell {...{ row, editable, api }} col="desc" field="description" label="Description" /> : <span data-c="desc" tabIndex={-1} title={row.description || undefined}>{row.description}</span>}</td>,
    unit: <td key="unit" className={`dg-unit${inRange("unit")}`}><select data-c="unit" aria-label={`Unité, poste ${row.number}`} title={manual ? undefined : line.unitSource === "MANUAL" ? `Choisie par vous. Règle : ${line.ruleUnit}` : "Unité de la règle DPGF"} value={row.unit} disabled={!editable} {...(manual ? { "data-devis-manual-unit": "" } : { "data-devis-unit": "", "data-devis-unit-origin": line.unitSource || "RULE" })} onChange={(event) => api.current.set("Unité", [{ key, field: "unit", value: event.target.value }])}>{[...new Set([row.unit, line.ruleUnit, ...UNITS])].filter(Boolean).map((unit) => <option key={unit}>{unit}</option>)}</select></td>,
    qty: <td key="qty" className={`dg-qty${inRange("qty")}${row.quantity === null ? " is-missing" : ""}`}><Cell {...{ row, editable, api }} numeric col="qty" field="quantity" label="Quantité" placeholder="—" {...{ [manual ? "data-devis-manual-qty" : "data-devis-qty"]: "" }} /></td>,
    price: <td key="price" className={`dg-price${inRange("price")}${row.price === null ? " is-missing" : ""}`}><div>{origin && <button type="button" tabIndex={-1} className={`dg-dot is-${origin[0]}`} data-devis-price-detail-toggle data-price-origin={origin[0]} title={`${origin[1]}. Voir le prix`} aria-label={`Prix du poste ${row.number} : ${origin[1]}`} onClick={act("open", "price")} />}
      <Cell {...{ row, editable, api }} numeric col="price" field="unitPrice" label="PU HT" placeholder="—" {...{ [manual ? "data-devis-manual-price" : "data-devis-price"]: "" }} /></div></td>,
    total: <td key="total" className={`dg-total${inRange("total")}`}><span data-c="total" tabIndex={-1} {...{ [manual ? "data-devis-manual-amount" : "data-devis-amount"]: "" }}>{row.amount === null ? "—" : euro.format(row.amount)}</span></td>,
    status: <td key="status" className="dg-status"><button type="button" data-c="status" tabIndex={-1} className={`is-${row.status.tone}`} data-dpgf-status={row.status.code} title={row.issues.length ? row.issues.map((one) => one.label).join(" · ") : "Rien à compléter"} onClick={act("open", row.issues.length ? "issues" : "price")}>{row.status.label}{more > 0 && row.status.code !== "TODO" && <b>+{more}</b>}</button></td>,
  };
  return <tr {...ids} data-row={key} data-devis-status={line.status} className={`dg-row${checked ? " is-checked" : ""}${active ? " is-active" : ""}`} aria-selected={checked} onContextMenu={(event) => { event.preventDefault(); const box = event.target.getBoundingClientRect(); api.current.menu(row, event.clientX || box.left + 20, event.clientY || box.bottom, event.target); }}>
    <td className="dg-check">{editable && <button type="button" tabIndex={-1} className="dg-grip" data-drag-row={key} title="Glisser pour déplacer (ou Alt + flèches)" aria-label={`Déplacer le poste ${row.number}`} onPointerDown={(event) => api.current.drag(row, event)}><GripVertical size={14} /></button>}<input type="checkbox" tabIndex={-1} data-row-check aria-label={`Sélectionner le poste ${row.number}`} checked={checked} onChange={() => {}} onClick={(event) => api.current.check(row, event.shiftKey)} /></td>
    {cols.map((col) => cells[col])}
    <td className="dg-act"><div>{projectId && <ThreadButton projectId={projectId} summary={threads} module="DPGF" entityType="DPGF_LINE" entityId={key} label={row.designation} />}
      <button type="button" className="dg-more" data-row-menu aria-haspopup="menu" title="Actions du poste" aria-label={`Actions du poste ${row.number}`} onClick={(event) => { const box = event.currentTarget.getBoundingClientRect(); api.current.menu(row, box.right, box.bottom + 4, event.currentTarget); }}><MoreHorizontal size={16} /></button></div></td></tr>;
}
const SAME = ["cols", "editable", "checked", "active", "range", "projectId", "threads", "planning"];
export const DpgfRow = memo(Row, (a, b) => a.row.line === b.row.line && a.row.number === b.row.number && a.row.chapter === b.row.chapter && SAME.every((key) => a[key] === b[key]));
