import { useEffect, useState } from "react";
import { CalendarRange, ClipboardCheck, FileSpreadsheet, FileText, FolderOpen, LayoutDashboard, MoreHorizontal, Send, X } from "lucide-react";
import { claimOverlay, onOverlayExclusive, setOverlay } from "../overlays";

/** 1025 — Navigation projet mobile : barre du bas (Accueil · Documents · CCTP · Plus) ; « Plus » ouvre une feuille avec les autres modules.
 *  Invisible au-delà de 767 px (le CSS la masque) ; un seul overlay à la fois. */
const MAIN = [["overview", "Accueil", LayoutDashboard], ["documents", "Documents", FolderOpen], ["cctp", "CCTP", FileText]];
const MORE = [["feasibility", "Faisabilité", ClipboardCheck], ["estimate", "DPGF", FileSpreadsheet], ["planning", "Planning", CalendarRange], ["consultation", "Consultation", Send]];

export function MobileProjectNav({ active, onNavigate, planningEnabled = false, sections = null }) {
  const [sheet, setSheet] = useState(false);
  useEffect(() => { setOverlay("more", sheet); if (sheet) claimOverlay("more"); return () => setOverlay("more", false); }, [sheet]);
  useEffect(() => onOverlayExclusive("more", () => setSheet(false)), []);
  const allowed = (id) => (id !== "planning" || planningEnabled) && (!sections || sections.includes(id));
  const more = MORE.filter(([id]) => allowed(id));
  const go = (id) => { setSheet(false); onNavigate(id); };
  const inMore = more.some(([id]) => id === active);
  return <>
    <nav className="mobile-project-nav" aria-label="Navigation du projet (mobile)" data-mobile-project-nav>
      {MAIN.filter(([id]) => allowed(id)).map(([id, label, Icon]) => <button key={id} type="button" className={active === id ? "active" : ""} aria-current={active === id ? "page" : undefined} data-mobile-section={id} onClick={() => go(id)}><Icon size={20}/><span>{label}</span></button>)}
      {more.length > 0 && <button type="button" className={inMore || sheet ? "active" : ""} aria-expanded={sheet} data-mobile-more onClick={() => setSheet((value) => !value)}><MoreHorizontal size={20}/><span>{inMore ? (more.find(([id]) => id === active) || [])[1] : "Plus"}</span></button>}
    </nav>
    {sheet && <div className="mobile-sheet-backdrop" onClick={() => setSheet(false)} data-mobile-more-sheet>
      <div className="mobile-sheet" role="dialog" aria-label="Autres modules du projet" onClick={(event) => event.stopPropagation()}>
        <header><b>Autres modules</b><button type="button" aria-label="Fermer" onClick={() => setSheet(false)}><X size={20}/></button></header>
        {more.map(([id, label, Icon]) => <button key={id} type="button" className={active === id ? "active" : ""} data-mobile-section={id} onClick={() => go(id)}><Icon size={20}/><span>{label}</span></button>)}
      </div>
    </div>}
  </>;
}
