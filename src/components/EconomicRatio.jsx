import { useState } from "react";
import { validateEconomicRatio } from "../api/client";
import "../economic-ratio.css";

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }), number = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
const day = (value) => new Date(value).toLocaleDateString("fr-FR");
const middle = (values) => { const list = [...values].sort((a, b) => a - b), half = list.length >> 1; return list.length % 2 ? list[half] : (list[half - 1] + list[half]) / 2; };
const PARTS = { BASE: "Surface et montant comptés", EXTRA: "Montant compté, sans ajouter de surface" };

/** Même calcul que le serveur, qui le refait à la validation : montants gardés ÷ surface des ouvrages principaux. */
function calculate(dossier, lines) {
  const kept = dossier.lines.filter((line) => lines.includes(line.id)), surface = kept.filter((line) => line.part === "BASE").reduce((sum, line) => sum + line.quantity, 0), money = kept.reduce((sum, line) => sum + line.amount, 0);
  return { surface, money, ratio: surface > 0 ? money / surface : null };
}

/** ECO-04 : ratio calculé avec les anciennes DPGF. Le périmètre reste visible et modifiable ; rien ne devient la référence de l'agence sans validation. */
export function EconomicRatio({ ratio, canWrite, onSaved, onOpenPrice }) {
  const [lines, setLines] = useState(() => Object.fromEntries(ratio.dossiers.map((one) => [one.key, one.kept]))), [used, setUsed] = useState(ratio.counted), [price, setPrice] = useState(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const results = Object.fromEntries(ratio.dossiers.map((one) => [one.key, calculate(one, lines[one.key] || [])])), chosen = ratio.dossiers.filter((one) => used.includes(one.key) && results[one.key].ratio !== null);
  const value = chosen.length ? Math.round(middle(chosen.map((one) => results[one.key].ratio)) * 100) / 100 : null, count = chosen.reduce((sum, one) => sum + lines[one.key].length, 0), twice = new Set(chosen.map((one) => one.name.toLowerCase())).size < chosen.length;
  const toggle = (key, id) => setLines({ ...lines, [key]: lines[key].includes(id) ? lines[key].filter((one) => one !== id) : [...lines[key], id] });
  const save = async () => {
    const wanted = price === null ? null : Number(price), final = wanted ?? value;
    if (ratio.reference && !window.confirm(`Remplacer votre référence de ${euro.format(ratio.reference.price)} par ${euro.format(final)} ?\nL’ancienne valeur reste dans l’historique.`)) return;
    setBusy(true); setError("");
    try { await validateEconomicRatio(ratio.itemKey, { dossiers: chosen.map((one) => ({ key: one.key, lines: lines[one.key] })), ...(wanted ? { price: wanted } : {}) }); setPrice(null); await onSaved(); }
    catch (reason) { setError(reason?.detail?.message || reason?.message || "Le ratio n’a pas pu être enregistré."); } finally { setBusy(false); }
  };
  const same = ratio.reference?.calculation && ratio.reference.price === value;
  return <section className="ratio" data-economic-ratio={ratio.itemKey}>
    <header><h3>Ratio calculé avec vos anciennes DPGF</h3><em className={`lib-status ${same ? "is-ok" : "is-warn"}`} data-ratio-status>{same ? "Validé" : "À vérifier"}</em></header>
    <p className="ratio-value"><strong data-ratio-value>{value === null ? "—" : euro.format(value)}</strong> par {ratio.basis}</p>
    <p className="lib-hint" data-ratio-summary>{chosen.length ? `${chosen.length > 1 ? `Médiane de ${chosen.length} dossiers` : "Un seul dossier : il ne représente pas encore tous vos projets"}, ${count} ligne${count > 1 ? "s" : ""} de prix.` : "Gardez au moins un dossier avec une surface."}</p>
    {error && <p className="lib-error" role="alert">{error}</p>}{twice && <p className="lib-error" role="alert">Deux documents du même projet sont cochés : gardez-en un seul.</p>}
    <details data-ratio-detail><summary>Voir le calcul et les sources</summary>{ratio.dossiers.map((one) => { const now = results[one.key]; return <article key={one.key} data-ratio-dossier={one.key}>
      <label className="ratio-dossier"><input type="checkbox" checked={used.includes(one.key)} disabled={!canWrite} onChange={() => setUsed(used.includes(one.key) ? used.filter((key) => key !== one.key) : [...used, one.key])} /><span><b>{one.name}</b><small>{[one.nature, one.document !== one.name && one.document, one.date ? day(one.date) : "Date du prix inconnue"].filter(Boolean).join(" · ")}</small></span><strong>{now.ratio === null ? "—" : `${euro.format(now.ratio)}/m²`}</strong></label>
      <p data-ratio-formula>{euro.format(now.money)} ÷ {number.format(now.surface)} m²</p>
      <ul>{one.lines.map((line) => <li key={line.id} data-ratio-line={line.part}><label><input type="checkbox" disabled={!canWrite || line.part === "OUT"} checked={lines[one.key].includes(line.id)} onChange={() => toggle(one.key, line.id)} /><span><b>{line.designation}</b><small>{[line.quantity && `${number.format(line.quantity)} ${line.unit}`, line.price && `${euro.format(line.price)}/${line.unit}`].filter(Boolean).join(" × ")}</small><small>{lines[one.key].includes(line.id) ? PARTS[line.part] || PARTS.EXTRA : line.why || "Retirée du calcul"}</small></span></label><span className="ratio-amount">{line.amount ? euro.format(line.amount) : ""}{onOpenPrice && line.itemKey && <button type="button" data-ratio-open-price onClick={() => onOpenPrice(line.itemKey)}>Voir le prix</button>}</span></li>)}</ul></article>; })}</details>
    {canWrite && value !== null && <div className="lib-actions">{price !== null && <label className="ratio-price">Ratio retenu, en euros HT par m²<input autoFocus type="number" min="0.01" step="any" data-ratio-price value={price} onChange={(event) => setPrice(event.target.value)} /></label>}
      <button type="button" className="lib-main" data-ratio-validate disabled={busy || twice || (price !== null && !(Number(price) > 0))} onClick={save}>Valider comme ratio agence</button>
      <button type="button" data-ratio-modify onClick={() => setPrice(price === null ? String(value) : null)}>{price === null ? "Modifier" : "Revenir au calcul"}</button></div>}
    {ratio.reference?.calculation && <details data-ratio-kept><summary>Calcul de votre référence actuelle, {euro.format(ratio.reference.price)}</summary><ul>{ratio.reference.calculation.dossiers.map((one) => <li key={one.key}><span><b>{one.name}</b><small>{one.lines.length} lignes, {euro.format(one.amount)} ÷ {number.format(one.quantity)} m²</small></span><span className="ratio-amount">{euro.format(one.ratio)}</span></li>)}</ul></details>}
  </section>;
}
