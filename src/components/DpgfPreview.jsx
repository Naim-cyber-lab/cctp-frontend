import { useState } from "react";
import { Download, PenLine } from "lucide-react";
import { ExportDialog } from "./DpgfDialogs";
import { chaptersOf, asText, many, sum } from "../utils/dpgfGrid";
import "../dpgf-grid.css";

const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
/** Aperçu final : le document tel qu'il sera remis, sans origine, alerte ni règle. Mêmes postes et même numérotation que la grille et qu'Excel. */
export function DpgfPreview({ devis, lots, name, vatRate, notes, editable, onVat, onNotes, onOpenLine }) {
  const [mode, setMode] = useState("internal"), [descriptions, setDescriptions] = useState(true), [quantities, setQuantities] = useState(true), [exporting, setExporting] = useState(false), company = mode === "company";
  const parts = lots.map((lot, index) => ({ ...lot, number: index + 1, chapters: chaptersOf(devis.data, lot.lotId) })).map((lot) => ({ ...lot, rows: lot.chapters.flatMap((one) => one.rows) }));
  const all = parts.flatMap((lot) => lot.rows), total = sum(all), vat = Math.round(total * (Number(vatRate) || 0)) / 100, open = all.filter((row) => row.amount === null).length, span = 3 + Number(descriptions);
  const amount = (rows) => (company || rows.every((row) => row.amount === null) ? "" : euro.format(sum(rows)));
  return <div className="dg-preview" data-dpgf-preview={mode}>
    <div className="dg-bar"><div className="dg-chips" role="radiogroup" aria-label="Document">{[["internal", "Estimation interne"], ["company", "Cadre pour les entreprises"]].map(([id, label]) => <button key={id} type="button" role="radio" aria-checked={mode === id} className={mode === id ? "on" : ""} data-preview-mode={id} onClick={() => setMode(id)}>{label}</button>)}</div>
      <label className="dg-tick"><input type="checkbox" data-preview-descriptions checked={descriptions} onChange={(event) => setDescriptions(event.target.checked)} /> Descriptions</label>
      {company && <label className="dg-tick"><input type="checkbox" data-preview-quantities checked={quantities} onChange={(event) => setQuantities(event.target.checked)} /> Quantités préremplies</label>}
      <label className="dg-vat">TVA <input inputMode="decimal" data-preview-vat value={vatRate} disabled={!editable} onChange={(event) => onVat(event.target.value.replace(",", ".").replace(/[^\d.]/g, ""))} /> %</label>
      <button type="button" className="is-main dg-right" onClick={() => setExporting(true)}><Download size={15} /> Exporter</button></div>
    <article className="dg-paper"><header><small>{company ? "Cadre à compléter par l’entreprise" : "Estimation du maître d’œuvre"}</small><h2>{name}</h2><p>Décomposition du prix global et forfaitaire</p></header>
      <div className="dg-paper-scroll"><table><thead><tr><th>N°</th><th>Désignation</th>{descriptions && <th>Description</th>}<th>Unité</th><th className="is-num">Quantité</th><th className="is-num">PU HT</th><th className="is-num">Total HT</th></tr></thead>
        {parts.map((lot) => <tbody key={lot.lotId} data-preview-lot={lot.lotId}><tr className="is-lot"><td>{lot.number}</td><td colSpan={span + 1}>{lot.designation}</td><td className="is-num">{amount(lot.rows)}</td></tr>
          {lot.chapters.flatMap((chapter) => [chapter.title && <tr key={chapter.key} className="is-chapter"><td>{lot.number}.{chapter.number}</td><td colSpan={span + 1}>{chapter.title}</td><td className="is-num" data-preview-chapter-total>{amount(chapter.rows)}</td></tr>,
            ...chapter.rows.map((row) => <tr key={row.key} data-preview-line={row.key}><td>{lot.number}.{row.number}</td><td><button type="button" title="Ouvrir ce poste dans le tableur" data-preview-goto onClick={() => onOpenLine(lot.lotId, row.key)}>{row.designation || "Sans désignation"}<PenLine size={13} /></button></td>{descriptions && <td className="is-text">{row.description}</td>}<td>{row.unit}</td><td className={`is-num${company && (!quantities || row.quantity === null) ? " is-fill" : ""}`}>{company && !quantities ? "" : asText(row.quantity)}</td><td className={`is-num${company ? " is-fill" : ""}`}>{company || row.price === null ? "" : euro.format(row.price)}</td><td className="is-num">{company || row.amount === null ? "" : euro.format(row.amount)}</td></tr>)])}
          {!lot.rows.length && <tr><td /><td colSpan={span + 2}>Aucun poste</td></tr>}</tbody>)}
        <tfoot><tr><td /><td colSpan={span + 1}>{open && !company ? `Total HT partiel (${many(open, "poste")} à chiffrer)` : "Total HT"}</td><td className="is-num" data-preview-total>{company ? "" : euro.format(total)}</td></tr><tr><td /><td colSpan={span + 1}>TVA {Number(vatRate) || 0} %</td><td className="is-num">{company ? "" : euro.format(vat)}</td></tr><tr className="is-grand"><td /><td colSpan={span + 1}>Total TTC</td><td className="is-num">{company ? "" : euro.format(total + vat)}</td></tr></tfoot></table></div></article>
    {!company && <label className="dg-notes">Notes générales et hypothèses (gardées dans Calepin, non exportées)<textarea rows={3} data-preview-notes value={notes} disabled={!editable} onChange={(event) => onNotes(event.target.value)} /></label>}
    {exporting && <ExportDialog projectId={devis.cctpId} name={name} start={mode} onClose={() => setExporting(false)} />}
  </div>;
}
