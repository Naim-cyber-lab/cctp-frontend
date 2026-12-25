import { Inbox } from "lucide-react";
import { packModule } from "../productPacks";
import DzPartitionsCatalog from "./DzPartitionsCatalog";

/** DZ-02 : sous-onglets d'un module du pack (Études : Cadrage / Analyse…). Absents en France. */
export function PackSubTabs({ pack, section, active, onSelect }) {
  const module = packModule(pack, section);
  if (!module?.tabs) return null;
  return <nav className="pack-subtabs" aria-label={module.label} data-pack-subtabs={section}>
    {module.tabs.map((tab) => <button key={tab.id} type="button" className={active?.id === tab.id ? "active" : ""} aria-current={active?.id === tab.id ? "page" : undefined} data-pack-tab={tab.id} onClick={() => onSelect(section, tab.id)}>{tab.label}</button>)}
  </nav>;
}

/** Note d'un onglet « engine » : l'écran existant s'affiche en dessous, la note dit ce qu'il couvre. */
export function PackEngineNote({ tab }) {
  if (!tab?.note) return null;
  return <p className="pack-note" data-pack-note>{tab.note}</p>;
}

/** État vide propre d'un onglet « shell » : jamais de faux contenu métier. */
export function PackShellPanel({ tab, project }) {
  if (tab.render === "dz-partitions") return <section className="pack-shell" data-pack-shell={tab.id} aria-label={tab.label}><DzPartitionsCatalog /></section>;
  return <section className="pack-shell" data-pack-shell={tab.id} aria-label={tab.label}>
    <div className="pack-empty"><Inbox size={26} aria-hidden="true" /><b>{tab.emptyTitle}</b><span>{tab.emptyText}</span></div>
    {tab.items?.length > 0 && <ul className="pack-future" data-pack-future>{tab.items.map((item) => <li key={item}>{item}</li>)}</ul>}
    {project?.name && <small className="muted">Projet : {project.name}</small>}
  </section>;
}
