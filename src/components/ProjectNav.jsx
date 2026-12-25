import { FeasibilityAttention } from "./FeasibilityAttention";
import { PackSubTabs } from "./PackShell";
import { MobileProjectNav } from "./MobileProjectNav";
import { activeTab } from "../productPacks";
import { ArrowLeft, BookOpenCheck, CalendarRange, ClipboardCheck, FileSpreadsheet, FileText, FolderOpen, LayoutDashboard, Send } from "lucide-react";

const ITEMS = [
  ["overview", "Vue d’ensemble", LayoutDashboard],
  ["documents", "Documents", FolderOpen],   // UO4TcFnC : source de données commune, point d'entrée du projet (jamais une étape obligatoire)
  ["feasibility", "Faisabilité", ClipboardCheck],
  ["cctp", "CCTP", FileText],
  ["estimate", "DPGF", FileSpreadsheet],
  ["planning", "Planning", CalendarRange],
  ["consultation", "Consultation", Send],
];

/** Navigation d'un projet (UX-PROJET-CTX-01) : seulement un retour vers « Projets » puis les onglets du projet. L'onglet actif indique la section ;
 *  le nom du projet n'est pas répété ici (il figure dans l'en-tête de la page). */
export function ProjectNav({ project, active, onNavigate, onBack, planningEnabled = false, pack = null, tabState = {}, onTab = () => {} }) {
  if (!project) return null;
  if (pack?.navigation) {   // DZ-02 : navigation pilotée par la configuration du pack (Algérie)
    const icons = Object.fromEntries(ITEMS.map(([id, , Icon]) => [id, Icon]));
    return <><nav className="project-nav" aria-label={`Navigation du projet ${project.name}`} data-project-nav data-pack={pack.id}>
      <div className="project-nav-identity project-breadcrumb" data-breadcrumb>
        <button type="button" data-breadcrumb-projects onClick={onBack} title="Retour à tous les projets"><ArrowLeft size={14}/> Projets</button>
      </div>
      <div className="project-nav-items">
        {pack.navigation.map(({ section, label }) => { const Icon = icons[section]; return <button key={section} type="button" className={active === section ? "active" : ""} aria-current={active === section ? "page" : undefined} data-project-section={section} onClick={() => onNavigate(section)}>{Icon && <Icon size={15}/>}<span>{label}</span></button>; })}
      </div>
    </nav>
    <MobileProjectNav active={active} onNavigate={onNavigate} planningEnabled sections={pack.navigation.map(({ section }) => section)} />
    <PackSubTabs pack={pack} section={active} active={activeTab(pack, active, tabState[active])} onSelect={onTab} /></>;
  }
  return <><nav className="project-nav" aria-label={`Navigation du projet ${project.name}`} data-project-nav>
    <div className="project-nav-identity project-breadcrumb" data-breadcrumb>
      <button type="button" data-breadcrumb-projects onClick={onBack} title="Retour à tous les projets"><ArrowLeft size={14}/> Projets</button>
    </div>
    <div className="project-nav-items">
      {ITEMS.filter(([id]) => id !== "planning" || planningEnabled).map(([id, label, Icon]) => <button key={id} type="button" className={active === id ? "active" : ""} aria-current={active === id ? "page" : undefined} data-project-section={id} onClick={() => onNavigate(id)}><Icon size={15}/><span>{label}</span></button>)}
    </div>
  </nav>
  <MobileProjectNav active={active} onNavigate={onNavigate} planningEnabled={planningEnabled} />
  {active === "cctp" && <FeasibilityAttention projectId={project.id} active={active} addInfo addLabel="Ajouter au CCTP" onAdd={async (item) => {
    const detail = { questionRule:item.questionRule, id: item.id, label: item.label, summary: item.summary || "", handled: false };
    window.dispatchEvent(new CustomEvent("calepin:cctp-insert", { detail }));
    if (!detail.handled) throw new Error("Ouvrez d’abord le chapitre Plâtrerie du CCTP pour y ajouter ce point.");
  }} onOpenFeasibility={() => onNavigate("feasibility")} />}</>;   {/* Planning et DPGF affichent leur propre carte, avec le bouton d'ajout */}
}
