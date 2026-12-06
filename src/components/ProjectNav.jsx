import { FeasibilityAttention } from "./FeasibilityAttention";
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
export function ProjectNav({ project, active, onNavigate, onBack, planningEnabled = false }) {
  if (!project) return null;
  return <><nav className="project-nav" aria-label={`Navigation du projet ${project.name}`} data-project-nav>
    <div className="project-nav-identity project-breadcrumb" data-breadcrumb>
      <button type="button" data-breadcrumb-projects onClick={onBack} title="Retour à tous les projets"><ArrowLeft size={14}/> Projets</button>
    </div>
    <div className="project-nav-items">
      {ITEMS.filter(([id]) => id !== "planning" || planningEnabled).map(([id, label, Icon]) => <button key={id} type="button" className={active === id ? "active" : ""} aria-current={active === id ? "page" : undefined} data-project-section={id} onClick={() => onNavigate(id)}><Icon size={15}/><span>{label}</span></button>)}
    </div>
  </nav>
  {active === "cctp" && <FeasibilityAttention projectId={project.id} active={active} addInfo addLabel="Ajouter au CCTP" onAdd={async (item) => {
    const detail = { id: item.id, label: item.label, summary: item.summary || "", handled: false };
    window.dispatchEvent(new CustomEvent("calepin:cctp-insert", { detail }));
    if (!detail.handled) throw new Error("Ouvrez d’abord le chapitre Plâtrerie du CCTP pour y ajouter ce point.");
  }} onOpenFeasibility={() => onNavigate("feasibility")} />}</>;   {/* Planning et DPGF affichent leur propre carte, avec le bouton d'ajout */}
}
