import { useState } from "react";
import { createPriceReference } from "../api/client";
import { Plus, X } from "lucide-react";
import "../devis-platrerie.css";

export const money = new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" });
/** Les trois statuts Planning d'une ligne : à définir (action) / associée (clic → Planning) / non planifiée (décision traitée). */
export function PlanningStatus({ entry, rowId, editable, fresh, onAssociate }) {
  const goPlanning = () => document.querySelector('[data-project-section="planning"]')?.click();
  const base = { display: "block", color: "#5b6157" };
  if (entry.state === "UNMAPPED") return <small className="devis-planning-link" data-dpgf-planning="UNMAPPED" style={base}>⚠ Planning à définir{editable && <> <button type="button" className="link-button" data-dpgf-associate-planning={rowId} onClick={onAssociate}>{fresh ? "Associer maintenant" : "Associer au planning"}</button></>}</small>;
  if (entry.state === "NO_TASK") return <small className="devis-planning-link" data-dpgf-planning="NO_TASK" title="Aucun besoin de tâche Planning pour cette ligne." style={base}>Planning : Non planifié{editable && <> <button type="button" className="link-button" data-dpgf-associate-planning={rowId} onClick={onAssociate}>Modifier</button></>}</small>;
  const count = (entry.task_ids || []).length;
  const label = entry.state === "INCLUDED" ? entry.text : `${count || 1} ${count > 1 ? "tâches associées" : "tâche associée"}`;
  return <small className="devis-planning-link" data-dpgf-planning={entry.state} style={base}>✓ Planning : <button type="button" className="link-button" data-dpgf-planning-open={rowId} title="Voir dans le Planning" onClick={goPlanning}>{label}</button></small>;
}

const POLICY = [
  ["membranePricing", "Membrane / pare-vapeur", "Comprise dans l'élément principal ou chiffrée à part"],
  ["penetrationPricing", "Réservations, traversées, calfeutrements", "Compris ou chiffrés à part"],
  ["siteConstraintPricing", "Site occupé / phasage", "Compris ou forfait à part"],
  ["controlPricing", "Contrôles, prototypes, études", "Compris ou option à part"],
  ["airtightnessTestPricing", "Essais d'étanchéité à l'air", "Compris ou chiffrés à part"],
];
const MODE = { INCLUDED: "Inclus dans le prix principal", SEPARATE: "Ligne séparée" };

/** Règles de chiffrage de CE projet : la règle de l'agence s'applique par défaut ; le projet peut y déroger sans jamais modifier la règle agence. */

export function ProjectPricingRules({ devis, editable, lotId = "06", onClose }) {
  const [newLabel, setNewLabel] = useState("");
  const { data, setPolicy } = devis;
  const items = data.customItems || [];
  const manual = data.manualLines || [];
  const withLine = (item) => manual.find((row) => row.policyId === item.id);
  const addCustom = () => {
    const label = newLabel.trim();
    if (!label) return;
    const item = { id: crypto.randomUUID(), label, mode: "SEPARATE" };
    devis.saveCustomItems([...items, item], [...manual, { id: crypto.randomUUID(), lotId, designation: label, shortDescription: "", unit: "forfait", quantity: { value: null }, unitPrice: null, policyId: item.id }]);
    setNewLabel("");
  };
  const setMode = (item, mode) => {
    const existing = withLine(item);
    const next = items.map((x) => (x.id === item.id ? { ...x, mode } : x));
    if (mode === "SEPARATE" && !existing) devis.saveCustomItems(next, [...manual, { id: crypto.randomUUID(), lotId, designation: item.label, shortDescription: "", unit: "forfait", quantity: { value: null }, unitPrice: null, policyId: item.id }]);
    else if (mode === "INCLUDED" && existing) devis.saveCustomItems(next, manual.filter((row) => row.id !== existing.id));
    else devis.saveCustomItems(next);
  };
  const removeCustom = (item) => { const existing = withLine(item); devis.saveCustomItems(items.filter((x) => x.id !== item.id), existing ? manual.filter((row) => row.id !== existing.id) : undefined); };
  const agency = data.agencyPolicy || {}, overrides = data.policyOverrides || {};
  return <div className="confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="estimate-documents project-rules" role="dialog" aria-modal="true" aria-label="Règles de chiffrage du projet" data-devis-policy>
      <header><h2>Règles de chiffrage du projet</h2><button type="button" aria-label="Fermer" data-devis-policy-close onClick={onClose}><X size={18} /></button></header>
      <p className="consult-hint">La règle de votre agence, telle qu’elle était à la création de ce projet, s’applique par défaut. Vous pouvez y déroger pour ce projet seulement : la règle de l’agence n’est jamais modifiée, et les règles qu’elle modifie ensuite ne changent pas ce projet sans votre accord.</p>
      {((data.policyOutdated || []).length > 0 || data.agencyRules?.outdated) && <div className="rules-outdated" data-devis-rules-outdated><span>{(data.policyOutdated || []).length > 0 ? `${data.policyOutdated.length} règle${data.policyOutdated.length > 1 ? "s" : ""} de chiffrage de l’agence ${data.policyOutdated.length > 1 ? "ont" : "a"} changé depuis la création de ce projet.` : ""}{(data.policyOutdated || []).length > 0 && data.agencyRules?.outdated ? " " : ""}{data.agencyRules?.outdated ? <span data-devis-policy-generation-outdated>Des règles de génération de l’agence sont disponibles ; ce projet garde les siennes tant que vous ne les appliquez pas.</span> : null}</span>{editable && <button type="button" className="secondary" data-devis-rules-sync onClick={() => devis.syncAgencyRules()}>Appliquer les règles actuelles de l’agence</button>}</div>}
      {POLICY.map(([key, label, hint]) => <label key={key} data-devis-rule={key}><span><b>{label}</b><small>{hint}</small>{overrides[key] ? <small className="rule-override" data-devis-rule-override>Choix propre à ce projet · règle agence : {MODE[agency[key]]}</small> : <small>Règle agence : {MODE[agency[key]]}</small>}</span>
        <select value={overrides[key] ? `PROJECT_${overrides[key]}` : "AGENCY"} disabled={!editable} data-devis-policy-select={key} onChange={(event) => setPolicy(key, event.target.value === "AGENCY" ? agency[key] : event.target.value.replace("PROJECT_", ""))}>
          <option value="AGENCY">Règle agence — {MODE[agency[key]]}</option>
          <option value={`PROJECT_${agency[key] === "INCLUDED" ? "SEPARATE" : "INCLUDED"}`}>{agency[key] === "INCLUDED" ? "Ligne séparée pour ce projet" : "Inclus dans le prix principal pour ce projet"}</option>
        </select></label>)}
      {items.length > 0 && <h5 className="devis-policy-title">Éléments ajoutés pour ce projet</h5>}
      {items.map((item) => <label key={item.id} data-devis-custom-item={item.id}><span><b>{item.label}</b><small>Ajouté pour ce projet</small></span>
        <span className="custom-actions"><select value={item.mode} disabled={!editable} data-devis-custom-mode onChange={(event) => setMode(item, event.target.value)}><option value="INCLUDED">Compris dans les prix</option><option value="SEPARATE">Ligne séparée</option></select>
          <button type="button" className="custom-remove" data-devis-custom-remove title="Retirer cet élément" onClick={() => removeCustom(item)}>Retirer</button></span></label>)}
      {editable && <div className="custom-add" data-devis-custom-add><input value={newLabel} data-devis-custom-label placeholder="Ex. Échafaudage, évacuation des gravats…" onChange={(event) => setNewLabel(event.target.value)} onKeyDown={(event) => event.key === "Enter" && addCustom()} /><button type="button" data-devis-custom-save disabled={!newLabel.trim()} onClick={addCustom}><Plus size={13} /> Ajouter un élément</button></div>}
    </section>
  </div>;
}

/** Enregistrer un prix saisi comme référence de l'agence : jamais automatique ; le prix du projet reste indépendant de la référence. */
export function SaveReferenceModal({ line, devis, onClose }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(false);
  const today = new Date().toISOString().slice(0, 10);
  const save = async () => {
    setBusy(true); setError("");
    try { await createPriceReference({ designation: line.designation, unit: line.unit, unitPrice: Number(line.unitPrice), sourceType: "MANUAL", sourceProjectId: devis.data.cctpId, templateCode: line.templateCode, lotId: "06", sourceDate: new Date().toISOString() }); setDone(true); devis.refreshSuggestions?.(); }
    catch (reason) { setError(reason.message); } finally { setBusy(false); }
  };
  return <div className="confirm-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="estimate-documents price-modal" role="dialog" aria-modal="true" aria-label="Enregistrer comme référence agence" data-devis-reference-modal>
      <header><h2>Enregistrer comme référence agence</h2><button type="button" aria-label="Fermer" onClick={onClose}><X size={18} /></button></header>
      <dl className="reference-facts"><dt>Prix</dt><dd data-reference-price>{money.format(line.unitPrice)} / {line.unit}</dd><dt>Ouvrage</dt><dd>{line.designation}</dd><dt>Projet source</dt><dd>{devis.data.cctpName}</dd><dt>Date</dt><dd>{new Date(today).toLocaleDateString("fr-FR")}</dd></dl>
      <p className="consult-hint">La référence est indépendante du projet : modifier ensuite le prix ici ne change pas la référence enregistrée.</p>
      {error && <div className="err" role="alert">{error}</div>}
      {done ? <p className="price-message" data-reference-saved>Référence enregistrée dans la Bibliothèque agence › DPGF.</p> : null}
      <p className="price-modal-actions"><button type="button" className="secondary" onClick={onClose}>{done ? "Fermer" : "Annuler"}</button>{!done && <button type="button" className="primary" data-reference-save disabled={busy} onClick={save}>Enregistrer</button>}</p>
    </section>
  </div>;
}

const SOURCE = { MANUAL: "Manuel", IMPORTED_QUOTE: "Devis importé", MOE_ESTIMATE: "Estimation MOE", COMPANY_OFFER: "Offre entreprise", AWARDED_OFFER: "Offre retenue" };
const dateFr = (value) => (value ? new Date(value).toLocaleDateString("fr-FR") : "");
/** Provenance d'un prix proposé : source, projet, date (et auteur pour une saisie manuelle). Jamais un prix « agence » sans explication. */
export function provenanceParts(item) {
  const manual = item.sourceType === "MANUAL";
  const source = manual ? `Saisi manuellement${item.author ? ` par ${item.author}` : ""}` : [SOURCE[item.sourceType] || "Devis importé", item.file].filter(Boolean).join(" — ");
  return [["Source", source], ["Projet", item.project], ["Date", dateFr(item.date)]].filter(([, value]) => value);
}
const provenanceText = (item) => provenanceParts(item).map(([label, value]) => `${label} : ${value}`).join(" · ");

/** Prix proposé par l'historique (DPGF V0.3) : jamais appliqué seul. « PU proposé : 48 €/m² · Basé sur 5 références » + Utiliser / Voir les références ; après modification :
 *  « modifié depuis 48 € ». Sans historique suffisant : « À renseigner · Pas assez de références comparables ». Aucun jargon interne (signature, type canonique…). */
function PriceProposal({ line, editable, devis }) {
  const [open, setOpen] = useState(false);
  const proposal = line.priceProposal;
  const decision = line.priceDecision || {};
  if (!proposal) return null;
  const hasPrice = line.unitPrice !== null && line.unitPrice !== undefined && Number(line.unitPrice) > 0;
  const isProposal = proposal.kind === "PROPOSAL";
  const resolution = line.priceResolution || {};
  const standard = resolution.source === "STANDARD_NORMANDIE" && !isProposal;
  return <div className="price-proposal" data-dpgf-proposal={proposal.kind} data-dpgf-decision={decision.state || "NONE"}>
    <span className={`price-badge ${resolution.source || "NONE"}`} data-dpgf-source-badge={resolution.source || "NONE"}>{resolution.label || "Aucune référence"}</span>
    {proposal.unitMigrationNote && <small className="err-text" data-dpgf-unit-migration style={{ display: "block" }}>⚠ {proposal.unitMigrationNote}</small>}
    {standard && <div className="standard-proposal" data-dpgf-standard-proposal><b>Prix standard Normandie — indicatif : {money.format(resolution.unitPriceHT)}/{proposal.unit || line.unit}</b>
      <small>Fourchette {money.format(resolution.priceRange[0])} – {money.format(resolution.priceRange[1])} · {resolution.sampleCount} observations · {resolution.projectCount} projets · zone {resolution.geographicScope} · confiance {resolution.confidence}</small>
      <small className="muted">{resolution.disclaimer}</small>
      {editable && <button type="button" className="proposal-use" data-dpgf-use-standard onClick={() => devis.acceptStandard(line)}>Utiliser ce prix</button>}</div>}
    {resolution.source === "AGENCY_CURATED" && !hasPrice && <div className="standard-proposal agency-proposal" data-dpgf-agency-proposal><b>Référence agence : {money.format(resolution.unitPriceHT)}/{proposal.unit || line.unit}</b>
      <small>{resolution.priceRange ? `Fourchette ${money.format(resolution.priceRange[0])} – ${money.format(resolution.priceRange[1])} · ` : ""}confiance {resolution.confidence}{resolution.economicDate ? ` · prix de ${resolution.economicDate}` : ""}</small>
      {editable && <button type="button" className="proposal-use" data-dpgf-use-agency onClick={() => devis.acceptAgency(line)}>Utiliser la référence agence</button>}</div>}
    {(resolution.warnings || []).map((w) => <small key={w} className="muted" data-dpgf-stale-warning>{w}</small>)}
    {isProposal && <>
      <span data-dpgf-proposal-label><b>{`PU proposé : ${money.format(decision.state === "MODIFIED" ? decision.proposedUnitPriceHT : proposal.proposedUnitPriceHT)}/${proposal.unit}`}</b></span>
      <small data-dpgf-proposal-detail>{proposal.detail}</small>
      {decision.state === "MODIFIED" && <small className="modified-from" data-dpgf-modified-from>modifié depuis {money.format(decision.proposedUnitPriceHT)}</small>}
      {decision.state === "ACCEPTED" && <small data-dpgf-accepted>Prix de l’historique retenu</small>}
      {editable && !(hasPrice && Math.abs(Number(line.unitPrice) - proposal.proposedUnitPriceHT) < 0.005) && <button type="button" className="proposal-use" data-dpgf-use-proposal onClick={() => devis.acceptPrice(line)}>Utiliser {money.format(proposal.proposedUnitPriceHT)}</button>}
      <button type="button" className="proposal-refs" data-dpgf-references-toggle aria-expanded={open} onClick={() => setOpen(!open)}>Voir les références</button>
      {editable && <button type="button" className="proposal-refs" data-dpgf-other-price onClick={() => document.querySelector(`[data-devis-line="${line.stableKey}"] [data-devis-price]`)?.focus()}>Saisir un autre PU</button>}
      {editable && !decision.declinedProposalId && !hasPrice && <button type="button" className="proposal-refs" data-dpgf-decline onClick={() => devis.declinePrice(line)}>Ne pas utiliser</button>}
      {decision.declinedProposalId === proposal.proposalId && <small className="muted" data-dpgf-declined>Proposition écartée</small>}
    </>}
    {!isProposal && !hasPrice && !standard && <small className="proposal-none" data-dpgf-no-history><b>À renseigner</b> · Aucun prix comparable disponible — renseignez un PU ou importez une estimation.</small>}
    {!isProposal && hasPrice && decision.state === "MANUAL" && <small data-dpgf-manual>Saisi par vous</small>}
    {!isProposal && proposal.informative?.length === 1 && !hasPrice && <button type="button" className="proposal-refs" data-dpgf-references-toggle aria-expanded={open} onClick={() => setOpen(!open)}>1 référence (information)</button>}
    {open && <div className="proposal-references" data-dpgf-references>
      {isProposal && <b data-dpgf-method>{proposal.methodLabel}</b>}
      <table><thead><tr><th>Projet</th><th>PU HT</th><th>Qté</th><th>Date du prix</th><th>Source</th></tr></thead>
        <tbody>{(isProposal ? proposal.references : proposal.informative).map((ref) => <tr key={ref.id} data-dpgf-reference>
          <td>{ref.project}</td><td>{money.format(ref.unitPriceHT)}/{ref.unit}{ref.derivedFromAmount ? " (calculé)" : ""}</td><td>{ref.quantity ?? "—"}</td><td>{ref.priceDate || "date inconnue"}</td><td data-dpgf-reference-source>{ref.source}</td></tr>)}</tbody></table>
      {(proposal.warnings || []).map((warning) => <small key={warning} className="muted">{warning}</small>)}
      {isProposal && <small className="muted">Aucune actualisation de prix dans le temps n’est appliquée.</small>}
    </div>}
  </div>;
}

/** D'où vient le prix affiché + les références de l'agence : sous le PU, « Suggestion agence · N références » ouvre la liste (dernière, médiane, fourchette ; Utiliser / Voir la source) ;
 *  un prix repris d'une référence garde sa provenance ; un prix saisi peut être enregistré comme référence. */
export function PriceOrigin({ line, editable, devis }) {
  const [showRefs, setShowRefs] = useState(false), [showAgency, setShowAgency] = useState(false), [sourceOf, setSourceOf] = useState(""), [saving, setSaving] = useState(false);
  const ref = devis.references?.[line.templateCode];
  const source = line.priceSource || "NONE";
  const agencyRefs = devis.suggestions?.[line.stableKey] || [];
  const summary = devis.summaries?.[line.stableKey];
  const unitOf = (item) => (item.unit ? ` / ${item.unit}` : "");
  const provenance = (item) => ({ source: SOURCE[item.sourceType] || "Devis importé", sourceType: item.sourceType, document: item.file, project: item.project, date: item.date, author: item.author, referenceId: item.referenceId });
  // DPGF-UX-PRICE-CELL-SIMPLIFY-01 : la cellule répond à « quel prix est utilisé ? » et « puis-je le modifier ? » : prix + UNE provenance courte, éventuellement une suggestion agence avec sa valeur.
  // Historique, standard, agence, auteur, date et capitalisation (« Enregistrer comme référence agence ») sont dans « Détail du prix » (ⓘ) ; aucune donnée n'est perdue.
  const hasPrice = Number(line.unitPrice) > 0;
  const resolution = line.priceResolution || {};
  const origin = line.priceProvenance?.sourceType;
  const shortLabel = !hasPrice ? "Aucun prix" : source !== "CUSTOM" ? (resolution.source === "STANDARD_NORMANDIE" ? "Standard Calepin" : resolution.source === "AGENCY_CURATED" ? "Référence agence" : "Historique")
    : !origin || origin === "MANUAL" ? "Prix projet" : origin === "AWARDED_OFFER" ? "Historique" : "Référence agence";
  const suggestion = agencyRefs.find((item) => Number(item.unitPrice) > 0 && Number(item.unitPrice) !== Number(line.unitPrice));
  const useSuggestion = (item) => devis.patchLine(line, { unitPrice: item.unitPrice, _provenance: provenance(item), _origin: item.sourceType === "AWARDED_OFFER" ? { kind: "AWARDED", project: item.project } : { kind: "LIBRARY", file: item.file, sheet: item.sheet, row: item.row } });
  return <div className="price-origin" data-devis-price-origin={source}>
    {line.priceProvenance && source === "CUSTOM"
      ? <span className="tag provenance is-short" data-devis-price-provenance data-full-provenance={provenanceText({ sourceType: origin, file: line.priceProvenance.document, project: line.priceProvenance.project, date: line.priceProvenance.date, author: line.priceProvenance.author })} title={`D'où vient ce prix — ${provenanceText({ sourceType: origin, file: line.priceProvenance.document, project: line.priceProvenance.project, date: line.priceProvenance.date, author: line.priceProvenance.author })}`}>Repris de · {origin === "MANUAL" ? "Saisi manuellement" : SOURCE[origin] || "Devis importé"}</span>
      : <span className="price-source" data-devis-price-source={shortLabel}>{shortLabel}</span>}
    <PriceProposal line={line} editable={editable} devis={devis} />
    {suggestion && hasPrice && <span className="price-suggestion" data-devis-suggestion>Suggestion agence : <b>{money.format(suggestion.unitPrice)}</b>{editable && <button type="button" data-devis-suggestion-use onClick={() => useSuggestion(suggestion)}>Utiliser</button>}</span>}
    <div className="price-detail" data-devis-price-detail role="group" aria-label="Détail du prix">
      {hasPrice && <small data-devis-price-used>Prix utilisé : {money.format(line.unitPrice)}{line.unit ? ` / ${line.unit}` : ""} · {shortLabel}</small>}
    {ref && <span className="refs-chip" data-devis-references title="Prix réellement retenus sur vos marchés attribués précédents"><button type="button" data-devis-references-toggle onClick={() => setShowRefs(!showRefs)}>{ref.count} référence{ref.count > 1 ? "s" : ""} comparable{ref.count > 1 ? "s" : ""} · médiane {money.format(ref.median)}</button>
      {editable && source !== "CUSTOM" && <button type="button" data-devis-use-median onClick={() => devis.patchLine(line, { unitPrice: ref.median, _origin: { kind: "AWARDED", project: ref.items?.[0]?.project, company: ref.items?.[0]?.company }, _provenance: { source: "Offres retenues (médiane)", sourceType: "AWARDED_OFFER", project: ref.items?.[0]?.project, date: ref.lastDate } })}>Utiliser la médiane</button>}</span>}
    {ref && showRefs && <div className="refs-list" data-devis-references-list><b>{ref.count} marché{ref.count > 1 ? "s" : ""} attribué{ref.count > 1 ? "s" : ""} · {money.format(ref.min)} à {money.format(ref.max)} (moyenne {money.format(ref.mean)}) · {ref.projects} projet{ref.projects > 1 ? "s" : ""}</b>
      {ref.items.map((item, i) => <span key={i}>{money.format(item.unitPrice)}{item.unit ? `/${item.unit}` : ""} · {item.company || "entreprise"} · {item.project} · {new Date(item.date).toLocaleDateString("fr-FR")}</span>)}</div>}
    {source === "CUSTOM" && line.priceProvenance && (() => {
      const origin = { sourceType: line.priceProvenance.sourceType, file: line.priceProvenance.document, project: line.priceProvenance.project, date: line.priceProvenance.date, author: line.priceProvenance.author };
      // DPGF-UX-RESPONSIVE-01 : libellé court dans la ligne (la provenance ne fixe jamais la largeur du tableau) ; le détail complet est en infobulle et au clic
      const short = origin.sourceType === "MANUAL" ? "Saisi manuellement" : SOURCE[origin.sourceType] || "Devis importé";
      return <span className="tag provenance" data-devis-price-provenance data-full-provenance={provenanceText(origin)} tabIndex={0} title={`D'où vient ce prix — ${provenanceText(origin)}`}>Repris de · {short}</span>;
    })()}
    {source === "CUSTOM" && !line.priceProvenance && <span className="tag custom">Prix de ce DPGF</span>}
    {agencyRefs.length > 0 && <button type="button" className="agency-suggestion" data-devis-agency-suggestion aria-expanded={showAgency} onClick={() => setShowAgency(!showAgency)}>Suggestion agence · {agencyRefs.length} référence{agencyRefs.length > 1 ? "s" : ""}</button>}
    {showAgency && <div className="refs-list agency-refs" data-devis-agency-refs>
      {summary && <b data-devis-agency-summary>{summary.count} référence{summary.count > 1 ? "s" : ""} agence · Dernière : {money.format(summary.last.unitPrice)}{summary.unit ? ` / ${summary.unit}` : ""}{summary.last.date ? ` (${dateFr(summary.last.date)})` : ""} · Médiane : {money.format(summary.median)} · Fourchette : {money.format(summary.min)} – {money.format(summary.max)}</b>}
      {agencyRefs.map((item, i) => <span key={(item.referenceId || item.file) + i} data-devis-agency-ref data-ref-match={item.match}>
        <em>{money.format(item.unitPrice)}{unitOf(item)}</em> <small className="ref-match">{item.match === "STRUCTURED" ? "Même ouvrage" : "Désignation proche"}</small>
        <small className="ref-prov" data-devis-reference-provenance>{provenanceText(item)}</small>
        {editable && <button type="button" data-devis-use-reference onClick={() => devis.patchLine(line, { unitPrice: item.unitPrice, _provenance: provenance(item), _origin: item.sourceType === "AWARDED_OFFER" ? { kind: "AWARDED", project: item.project } : { kind: "LIBRARY", file: item.file, sheet: item.sheet, row: item.row } })}>Utiliser {money.format(item.unitPrice)}</button>}
        <button type="button" data-devis-reference-source onClick={() => setSourceOf(sourceOf === i ? "" : i)}>Voir la source</button>
        {sourceOf === i && <small className="ref-source" data-devis-reference-source-detail>{[item.file, item.sheet, item.row ? `ligne ${item.row}` : ""].filter(Boolean).join(" · ") || "Saisie manuelle"} · « {item.designation} »</small>}
      </span>)}</div>}
      {editable && source === "CUSTOM" && Number(line.unitPrice) > 0 && <button type="button" className="save-reference" data-devis-save-reference onClick={() => setSaving(true)}>Enregistrer comme référence agence</button>}
    </div>
    {saving && <SaveReferenceModal line={line} devis={devis} onClose={() => setSaving(false)} />}
  </div>;
}

/** Une ligne qui existe à cause d'une règle de chiffrage le dit : « Règle agence · Ligne séparée » ; le projet peut y déroger sans toucher à la règle agence. */
export function RuleTag({ line, editable, devis }) {
  const [open, setOpen] = useState(false);
  const own = line.rule.source === "PROJECT";
  const label = own ? "Choix de ce projet · Ligne séparée" : line.rule.source === "AGENCY" ? "Règle agence · Ligne séparée" : "Règle système · Ligne séparée";
  const hint = own ? "Cette prestation est chiffrée séparément à la demande de ce projet." : "Cette prestation est chiffrée séparément selon les règles de votre agence.";
  return <span className="rule-tag" data-devis-rule-tag={line.rule.source} title={hint}><em>{label}</em>
    {editable && <button type="button" data-devis-rule-edit onClick={() => setOpen(!open)}>Modifier pour ce projet</button>}
    {open && <span className="rule-choice" data-devis-rule-choice>
      <label><input type="radio" checked={!own} readOnly /> Règle agence — Ligne séparée</label>
      <label><input type="radio" checked={own} readOnly onChange={() => {}} /> <button type="button" data-devis-rule-include onClick={() => { devis.setPolicy(line.rule.subject, "INCLUDED"); setOpen(false); }}>Inclus dans le prix principal pour ce projet</button></label>
    </span>}
  </span>;
}

