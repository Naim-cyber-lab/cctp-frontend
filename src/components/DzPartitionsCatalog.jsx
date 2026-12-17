import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";
import DzQuestionnaire from "./DzQuestionnaire";

const SYSTEMS = { DRYWALL: "Cloison sèche sur ossature", HOLLOW_BRICK: "Brique creuse", CONCRETE_BLOCK: "Bloc béton", AAC_BLOCK: "Béton cellulaire", OTHER: "Autre", TO_DEFINE: "À définir" };
const UNITS = { M2: "m²", ML: "ml", U: "U", M3: "m³", FORFAIT: "forfait" };
const CONFIGURABLE = {
  DRYWALL_PARTITION: ["Ossature", "Nombre de parements (face A / B)", "Classe de plaque", "Isolant", "Hauteur", "Humidité, acoustique, feu, résistance mécanique"],
  MASONRY_PARTITION: ["Matériau", "Épaisseur d’élément", "Finition face A / B", "Isolation complémentaire", "Hauteur"],
  WALL_LINING: ["Type de doublage", "Support", "Isolant", "Performance thermique ou acoustique"],
  ENCLOSURE: ["Élément à habiller", "Démontable ou non", "Dimensions"],
  INTERNAL_INSULATION: ["Fonction", "Famille de matériau", "Épaisseur"],
};
const INTERFACES = { DRYWALL_PARTITION: ["Menuiseries", "Électricité", "Plomberie", "CVC", "Faux plafond", "Structure"], MASONRY_PARTITION: ["Menuiseries", "Électricité", "Plomberie", "Structure"], WALL_LINING: ["Électricité", "Menuiseries", "Structure"], ENCLOSURE: ["CVC", "Plomberie", "Électricité"], INTERNAL_INSULATION: ["Cloison ou doublage porteur"] };

/** DZ-03B : référentiel canonique des ouvrages Cloisons / Doublages / Isolation (lecture seule). Aucune marque, aucun prix, aucune valeur réglementaire. */
export default function DzPartitionsCatalog() {
  const [model, setModel] = useState(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState("");
  useEffect(() => { let alive = true; apiFetch("/packs/dz/partitions").then((m) => { if (alive) setModel(m); }).catch(() => alive && setError("Le référentiel des ouvrages n’est pas disponible pour cette agence.")); return () => { alive = false; }; }, []);
  if (error) return <p className="pack-note" role="alert">{error}</p>;
  if (!model) return <p className="pack-note">Chargement du référentiel…</p>;
  const families = Object.fromEntries(model.families.map((f) => [f.id, f]));
  const open = model.seed_work_items.find((w) => w.id === openId);
  return <section className="dz-catalog" data-dz-catalog aria-label="Référentiel des ouvrages">
    <header><h3>{model.lot.label}</h3><p className="muted">Ouvrages canoniques du pack Algérie. Les variantes (largeurs d’ossature, épaisseurs…) sont des paramètres, pas des ouvrages distincts. Aucune marque n’apparaît dans le nom d’un ouvrage.</p></header>
    <div className="dz-catalog-grid">
      <ul className="dz-catalog-list" aria-label="Ouvrages">
        {model.seed_work_items.map((w) => <li key={w.id}><button type="button" className={openId === w.id ? "active" : ""} data-dz-work={w.id} onClick={() => setOpenId(w.id)}>
          <b>{w.label}</b><span>{families[w.family]?.label} · {SYSTEMS[w.construction_system] || "Selon l’ouvrage"} · {UNITS[w.unit] || w.unit}</span></button></li>)}
      </ul>
      <article className="dz-catalog-detail" data-dz-detail aria-live="polite">
        {!open && <p className="muted">Choisissez un ouvrage pour voir sa famille, ses caractéristiques configurables et ses interfaces possibles.</p>}
        {open && <>
          <h4>{open.label}</h4>
          <dl>
            <dt>Famille</dt><dd>{families[open.family]?.label}</dd>
            <dt>Système constructif</dt><dd>{SYSTEMS[open.construction_system] || "Selon la configuration"}</dd>
            <dt>Unité</dt><dd>{UNITS[open.unit] || open.unit}</dd>
            <dt>Caractéristiques configurables</dt><dd>{(CONFIGURABLE[open.family] || []).join(" · ")}</dd>
            <dt>Interfaces possibles</dt><dd>{(INTERFACES[open.family] || []).join(" · ")}</dd>
            <dt>Références réglementaires</dt><dd>{model.regulatory_sources.filter((s) => s.applies_to.includes(open.family)).map((s) => s.label).join(" ; ") || "Aucune référence renseignée"} <small className="muted">(à auditer)</small></dd>
            <dt>Produits compatibles</dt><dd className="muted">Aucun produit rattaché pour le moment : le rattachement se fera depuis des fiches techniques validées.</dd>
          </dl>
          <DzQuestionnaire work={open} />
        </>}
      </article>
    </div>
    <details className="dz-catalog-families"><summary>Familles et types d’ouvrages ({model.families.length})</summary>
      <ul>{model.families.map((f) => <li key={f.id}><b>{f.rank} — {f.label}</b> : {f.work_types.map((t) => t.label).join(", ")}</li>)}</ul></details>
  </section>;
}
