import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { createPortal } from "react-dom";
import { usePanelGuard } from "../hooks/usePanelGuard";
import { DpgfRulePanel } from "./DpgfRulePanel";
import { PlanningStatus, PriceOrigin, RuleTag } from "./DevisPlatrerie";
import { PlanningUnmatchedLines } from "./PlanningUnmatchedLines";
import { asText } from "../utils/dpgfGrid";
import "../library.css";
import "../dpgf-rule.css";

const TABS = [["rule", "Chiffrage"], ["price", "Prix"], ["origin", "Origine"], ["cctp", "CCTP"]];
const euro = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });

/** Ce qui reste à régler sur le poste, avec l'action qui le règle. */
function Issues({ row, editable, devis, api }) {
  const { line } = row, hint = line.indicativeQuantity;
  if (!row.issues.length) return null;
  return <section className="dg-issues" data-panel-issues aria-label="À régler">{row.issues.map((one) => <div key={one.code} className={`is-${one.tone}`} data-panel-issue={one.code} {...(one.code === "CHANGED" ? { "data-devis-changed": "" } : {})}><b>{one.label}</b><p>{one.text}</p>{editable && <span>
    {one.code === "CHANGED" && row.price !== null && <button type="button" data-devis-ack onClick={() => devis.acknowledge(line)}>Prix vérifié</button>}
    {one.code === "CHANGED" && <button type="button" onClick={() => api.current.focus(row.key, "price")}>Changer le prix</button>}
    {one.code === "UNIT" && <button type="button" onClick={() => api.current.focus(row.key, "unit")}>Changer l’unité</button>}
    {one.code === "QUANTITY" && hint && hint.unit === line.unit && <button type="button" data-devis-indicative title="Quantité indicative saisie dans le questionnaire" onClick={() => api.current.set("Quantité indicative", [{ key: row.key, field: "quantity", value: hint.value }])}>Reprendre {asText(hint.value)} {line.unit}</button>}
    {one.code === "QUANTITY" && <button type="button" onClick={() => api.current.focus(row.key, "qty")}>Saisir la quantité</button>}
    {one.code === "PRICE" && <button type="button" onClick={() => api.current.focus(row.key, "price")}>Saisir le prix</button>}</span>}</div>)}</section>;
}

/** Fiche du poste choisi, à droite du tableur : Chiffrage, Prix, Origine, CCTP. Une seule fiche à la fois ; elle suit le poste choisi. */
export function DpgfLinePanel({ row, rowKey, tab, wanted, editable, devis, api, planning, onTab, onLeave, onStay, onOpenWork, onChanged }) {
  const manual = row?.manual, title = row?.designation || "Poste compris dans un autre ouvrage", panel = useRef(null), [assoc, setAssoc] = useState(false);
  const head = (close) => <header className="dg-head"><div><small>{row ? `Poste ${row.number}${row.line.templateCode ? ` · ${row.line.templateCode}` : ""}` : "Poste sans ligne séparée"}</small><h2 data-inline-title>{title}</h2></div><button type="button" className="lib-icon" aria-label="Fermer la fiche" data-inline-close onClick={close}><X size={18} /></button>
    <div role="tablist" aria-label="Fiche du poste" onKeyDown={(event) => { const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]; if (!step) return; event.preventDefault(); const next = TABS[(TABS.findIndex(([id]) => id === tab) + step + TABS.length) % TABS.length][0]; onTab(next); event.currentTarget.querySelector(`[data-panel-tab="${next}"]`)?.focus(); }}>{TABS.map(([id, name]) => <button key={id} type="button" role="tab" tabIndex={tab === id ? 0 : -1} aria-selected={tab === id} data-panel-tab={id} onClick={() => onTab(id)}>{name}</button>)}</div></header>;
  const ignoreKey = (event) => Boolean(event.target.closest?.("[data-c], [role=menu], [role=dialog]:not([data-inline-drawer])"));
  const facts = row && <dl className="lib-table"><div><dt>Prix utilisé</dt><dd data-panel-price>{row.price === null ? "Aucun" : `${euro.format(row.price)} / ${row.unit}`}</dd></div><div><dt>Quantité</dt><dd>{row.quantity === null ? "À renseigner" : `${asText(row.quantity)} ${row.unit}`}</dd></div><div><dt>Total HT</dt><dd>{row.amount === null ? "Incomplet" : euro.format(row.amount)}</dd></div></dl>;
  const issues = row && <Issues {...{ row, editable, devis, api }} />;
  const plan = row && planning && <section className="dg-plan"><h4>Planning</h4><PlanningStatus entry={planning} rowId={row.key} editable={editable} onAssociate={() => setAssoc(true)} />{assoc && createPortal(<PlanningUnmatchedLines projectId={devis.cctpId} revision={0} onlyKey={row.key} onClose={() => setAssoc(false)} onChanged={onChanged} />, document.body)}</section>;
  const save = row && row.price !== null && editable && <button type="button" data-panel-save-price onClick={() => api.current.savePrice(row)}>Enregistrer ce prix dans ma bibliothèque</button>;
  const guard = usePanelGuard({ node: panel, onClose: onLeave, outside: false, ignoreKey: manual ? ignoreKey : () => true });
  useEffect(() => { if (manual && wanted && wanted !== rowKey) onLeave(); }, [manual, wanted, rowKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (manual) {
    const from = row.line.priceProvenance;
    return <aside ref={panel} className="inline-drawer lib dr is-docked" role="dialog" aria-modal="false" aria-label="Fiche du poste" data-inline-drawer data-panel-view={tab}>{head(guard.requestClose)}<div className="dr-body">
      {tab === "rule" && <>{issues}<p>Ce poste a été ajouté à la DPGF : il n’a pas de règle de chiffrage. Il est toujours compté à part, avec sa quantité et son prix.</p>{facts}{plan}{editable && <p className="dg-links"><button type="button" data-devis-manual-edit onClick={() => api.current.edit(row)}>Modifier la prestation</button></p>}</>}
      {tab === "price" && <>{issues}{facts}{from ? <dl className="lib-table" data-panel-provenance>{[["Origine du prix", from.label || from.source], ["Document", from.document], ["Projet", from.project], ["Date", from.date && new Date(from.date).toLocaleDateString("fr-FR")], ["Hypothèses", from.assumptions]].filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl> : row.price !== null && <p>Prix saisi dans ce projet.</p>}<p className="dg-links">{editable && <button type="button" onClick={() => api.current.edit(row)}>Consulter les références de prix</button>}{save}</p></>}
      {tab === "origin" && <><p>{row.line.itemKey ? "Poste ajouté depuis la bibliothèque." : row.line.sourceDocumentId ? "Poste repris d’un document importé." : "Poste ajouté à la main dans ce projet."}</p>{row.line.sourceDocumentId && <dl className="lib-table">{[["Feuille", row.line.sourceSheet], ["Ligne", row.line.sourceRow], ["Code", row.line.externalCode]].filter(([, value]) => value).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}</>}
      {tab === "cctp" && <><p>Ce poste n’est lié à aucun ouvrage du CCTP. S’il demande une prescription technique, décrivez-la dans le CCTP.</p>{row.description && <dl className="lib-table"><div><dt>Description</dt><dd>{row.description}</dd></div></dl>}<p className="dg-links"><button type="button" data-devis-added-cctp onClick={() => document.querySelector("[data-project-section='cctp']")?.click()}>Ouvrir le CCTP</button></p></>}
    </div></aside>;
  }
  const open = (target) => onOpenWork?.({ workId: row?.line.workId, ...target });
  return <DpgfRulePanel key={rowKey} target={{ entityType: "dpgf_line", entityId: rowKey, projectId: devis.cctpId }} beforeApply={devis.settle} onApplied={devis.reload} onOpen={onOpenWork} startWhy={tab === "origin"} dock={{
    view: tab, wanted, head, onLeave, onStay, onView: onTab, ignoreKey,
    price: row ? <>{issues}{facts}{row.line.rule && <RuleTag line={row.line} editable={editable} devis={devis} />}<PriceOrigin line={row.line} editable={editable} devis={devis} />{row.line.priceSource !== "CUSTOM" && save}</> : <p>Ce poste n’a pas de ligne : son prix est compris dans un autre ouvrage ou n’est pas compté.</p>,
    cctp: (info, away) => <><dl className="lib-table"><div><dt>Ouvrage</dt><dd>{info?.origin?.work || row?.line.workLabel || "Projet"}{info?.origin?.location && <small>{info.origin.location}</small>}</dd></div>{row?.description && <div><dt>Description</dt><dd>{row.description}</dd></div>}</dl>
      {info?.origin?.triggers?.length > 0 && <section><h4>Caractéristiques</h4><dl className="lib-table">{info.origin.triggers.map((one) => <div key={one.id}><dt>{one.label}</dt><dd>{one.answer}</dd></div>)}</dl></section>}
      <section data-panel-cctp-text><h4>Texte du CCTP</h4>{info?.origin?.passage?.length ? info.origin.passage.map((text, index) => <p key={index}>{text}</p>) : <p className="lib-hint">{info ? "Le texte de cet ouvrage n’est pas encore rédigé." : "Lecture…"}</p>}</section>
      <p className="dg-links"><button type="button" data-devis-goto onClick={() => away(() => open({ questionId: row?.line.sourceQuestionIds?.[0] }))}>{editable ? "Modifier l’ouvrage dans le CCTP" : "Voir l’ouvrage dans le CCTP"}</button></p></>,
  }} />;
}
