import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

const TABS = [["spec", "Prescriptions"], ["descriptive", "Devis descriptif"], ["bpu", "BPU"], ["dqe", "DQE"], ["planning", "Planning"], ["interfaces", "Interfaces et contrôles"]];
const UNIT = { M2: "m²", ML: "ml", U: "u" };
const STATUS = { TO_COMPLETE: "À compléter", PRICED: "Chiffré", TO_CONFIRM: "À confirmer", DETECTED: "Détecté", PROPOSED: "Proposé" };
const SYNC = { SYNCED: "À jour", SOURCE_CHANGED: "Source modifiée", MANUAL_OVERRIDE: "Texte personnalisé", CONFLICT: "Conflit" };
const SEVERITY = { ERROR: "Erreur", WARNING: "À vérifier", INFO: "Information", COVERAGE_LIMITATION: "Couverture limitée" };
const money = (value) => (value == null ? "—" : `${new Intl.NumberFormat("fr-FR").format(value)} DZD`);

/** DZ-03D : livrables d'un ouvrage (prescriptions, devis descriptif, BPU, DQE, planning, interfaces). Un seul modèle les alimente ; aucune quantité, aucun prix ni aucune marque n'est inventé. Aperçu : rien n'est enregistré. */
export default function DzDeliverables({ work, answers }) {
  const [model, setModel] = useState(null), [error, setError] = useState("");
  const [tab, setTab] = useState("spec"), [brand, setBrand] = useState("GENERIC"), [pricing, setPricing] = useState("SYSTEM"), [level, setLevel] = useState("WORK_ITEM");
  const [quantity, setQuantity] = useState(""), [price, setPrice] = useState(""), [overrides, setOverrides] = useState({}), [hashes, setHashes] = useState({}), [editing, setEditing] = useState("");
  useEffect(() => {
    let alive = true;
    const options = { brand_mode: brand, pricing_breakdown_mode: pricing, planning_detail_level: level, manual_overrides: overrides, previous_hashes: hashes,
      ...(quantity !== "" ? { quantity: Number(quantity), quantity_source: "MANUAL" } : {}), ...(price !== "" ? { unit_price: Number(price) } : {}) };
    apiFetch("/packs/dz/partitions/deliverables", { method: "POST", body: JSON.stringify({ work_item_id: work.id, answers, options }) })
      .then((m) => { if (alive) { setModel(m); setError(""); } }).catch(() => alive && setError("Les livrables ne sont pas disponibles pour cet ouvrage."));
    return () => { alive = false; };
  }, [work.id, answers, brand, pricing, level, quantity, price, overrides, hashes]);
  if (error) return <p className="muted" role="alert">{error}</p>;
  if (!model) return <p className="muted">Calcul des livrables…</p>;
  const blocks = model.specification.sections.flatMap((s) => s.blocks);
  const edit = (block, text) => { setHashes((h) => ({ ...h, [block.block_id]: h[block.block_id] ?? block.source_hash })); setOverrides((o) => ({ ...o, [block.block_id]: text })); };
  const acceptUpdate = (block) => { setOverrides((o) => { const next = { ...o }; delete next[block.block_id]; return next; }); setHashes((h) => { const next = { ...h }; delete next[block.block_id]; return next; }); };
  const planning = model.planning;
  return <section className="dz-deliv" data-dz-deliverables>
    <h5>Livrables de l’ouvrage</h5>
    <p className="muted">Une seule définition de l’ouvrage alimente tous les livrables. Aucun prix, aucune quantité et aucune marque ne sont inventés.</p>
    <div className="dz-deliv-options" data-dz-options>
      <label>Références produits<select data-dz-brand value={brand} onChange={(e) => setBrand(e.target.value)}><option value="GENERIC">Sans marque</option><option value="WITH_REFERENCES">Avec produits de référence vérifiés</option></select></label>
      <label>Décomposition du BPU<select data-dz-pricing value={pricing} onChange={(e) => setPricing(e.target.value)}><option value="SYSTEM">Système complet</option><option value="COMPONENT">Par composants</option></select></label>
      <label>Détail du planning<select data-dz-level value={level} onChange={(e) => setLevel(e.target.value)}><option value="WORK_ITEM">Ouvrage</option><option value="WORK_PHASE">Phases</option><option value="DETAILED">Détaillé</option></select></label>
    </div>
    {model.issues.length > 0 && <ul className="dz-deliv-issues" data-dz-issues>{model.issues.map((i) => <li key={i.id} data-severity={i.severity}><b>{SEVERITY[i.severity]}</b> · {i.label}</li>)}</ul>}
    <nav role="tablist" aria-label="Livrables" className="dz-deliv-tabs">{TABS.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} data-dz-deliv-tab={id} onClick={() => setTab(id)}>{label}</button>)}</nav>

    {tab === "spec" && <div data-dz-spec><h6>{model.specification.title}</h6>
      {model.specification.sections.map((s) => <section key={s.number}><b>{s.number} {s.title}</b>
        {s.blocks.map((b) => <div key={b.block_id} className="dz-deliv-block" data-dz-block data-status={b.status} data-sync={b.sync_status}>
          {editing === b.block_id ? <textarea rows={3} defaultValue={b.text} onBlur={(e) => { edit(b, e.target.value); setEditing(""); }} autoFocus /> : <p>{b.text}</p>}
          <small className="muted">
            {b.status === "TO_CONFIRM" && <b> À confirmer · </b>}{SYNC[b.sync_status]}
            {b.regulatory_sources.length > 0 && ` · ${b.regulatory_sources.map((r) => r.label.split(" — ")[0]).join(", ")}`}
            {" "}<button type="button" className="link-button" onClick={() => setEditing(b.block_id)}>Modifier</button>
          </small>
          {b.update_prompt && <p className="dz-q-warn" role="alert" data-dz-update-prompt>{b.update_prompt} <button type="button" className="link-button" onClick={() => acceptUpdate(b)}>Mettre à jour</button></p>}
          <details><summary>Pourquoi ce texte ?</summary><small data-dz-provenance>Règles : {b.trigger_rule_ids.join(", ") || "aucune (bloc standard)"} · Faits : {b.source_fact_ids.join(", ") || "—"} · Bloc : {b.block_id}</small></details>
        </div>)}</section>)}
    </div>}

    {tab === "descriptive" && <div data-dz-descriptive><p><b>{model.price_item.designation_short}</b></p><p>{model.descriptive.designation}</p><small className="muted">Unité : {UNIT[model.descriptive.unit] || model.descriptive.unit}{model.descriptive.location ? ` · ${model.descriptive.location}` : ""}</small></div>}

    {tab === "bpu" && <table className="dz-deliv-table" data-dz-bpu><thead><tr><th>Désignation</th><th>Unité</th><th>Prix unitaire</th></tr></thead>
      <tbody>{model.bpu.map((l) => <tr key={l.price_item_id}><td>{l.designation_short}</td><td>{UNIT[l.unit] || l.unit}</td><td>{l.unit_price == null ? <label>Prix<input type="number" min="0" step="any" aria-label="Prix unitaire" data-dz-price value={price} onChange={(e) => setPrice(e.target.value)} /></label> : money(l.unit_price)}</td></tr>)}</tbody></table>}

    {tab === "dqe" && <table className="dz-deliv-table" data-dz-dqe><thead><tr><th>Désignation</th><th>Unité</th><th>Quantité</th><th>PU</th><th>Montant</th></tr></thead>
      <tbody>{model.dqe.map((l, index) => <tr key={l.price_item_id} data-status={l.status}><td>{l.designation_short}</td><td>{UNIT[l.unit] || l.unit}</td>
        <td>{index === 0 ? <input type="number" min="0" step="any" aria-label="Quantité" placeholder="Quantité à renseigner" data-dz-quantity value={quantity} onChange={(e) => setQuantity(e.target.value)} /> : l.quantity ?? "—"}</td>
        <td>{money(l.unit_price)}</td><td>{money(l.total)}</td></tr>)}</tbody>
      <caption>{model.dqe.some((l) => l.quantity == null) ? "Quantité à renseigner : aucune quantité fictive n’est utilisée." : `Source de la quantité : ${model.price_item.quantity_source === "MANUAL" ? "saisie" : model.price_item.quantity_source}`}</caption></table>}

    {tab === "planning" && <div data-dz-planning><ol>{planning.activities.map((a) => <li key={a.template_id}>{a.label} <small className="muted">(issue du modèle de planning)</small></li>)}</ol>
      {planning.dependencies.length > 0 && <ul>{planning.dependencies.map((d, i) => <li key={i}>{d.before} avant {d.after.toLowerCase()}</li>)}</ul>}
      <small className="muted">Aucune durée n’est calculée.</small></div>}

    {tab === "interfaces" && <div data-dz-interfaces-tab>
      {model.interfaces.length ? <ul>{model.interfaces.map((i) => <li key={i.interface_type}>{i.label} <small className="muted">· {STATUS[i.status] || i.status}</small></li>)}</ul> : <p className="muted">Aucune interface détectée.</p>}
      {model.controls.length > 0 && <><b>Points de contrôle</b><ul>{model.controls.map((c) => <li key={c.control_id}>{c.label} <small className="muted">· {STATUS[c.status] || c.status}</small></li>)}</ul></>}
    </div>}
    <small className="muted">{blocks.length} bloc{blocks.length > 1 ? "s" : ""} de rédaction · Calepin propose, le MOE valide.</small>
  </section>;
}
