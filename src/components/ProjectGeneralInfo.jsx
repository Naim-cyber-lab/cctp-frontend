import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

const NATURE = { NEW_BUILD: "Construction neuve", RENOVATION: "Rénovation", EXTENSION: "Extension", RESTRUCTURING: "Restructuration", MIXED: "Opération mixte" };
const USAGE = { HOUSING_INDIVIDUAL: "Maison individuelle", HOUSING_COLLECTIVE: "Logement collectif", OFFICE: "Bureaux", EDUCATION: "Enseignement", HEALTHCARE: "Santé", CULTURAL: "Culture", SPORTS: "Sport", OTHER: "Autre" };
const OCCUPIED = { TRUE: "Site occupé", FALSE: "Site non occupé" };

/** PROJECT-01 (première étape) : encart « Informations générales du projet » au-dessus des lots.
 *  La source de vérité est le cadrage de la Faisabilité : aucune copie, aucune ressaisie. Une absence de réponse n'est jamais présentée comme « Non ». */
function useProjectFacts(projectId) {
  const [project, setProject] = useState(null);
  useEffect(() => {
    let live = true;
    const load = () => apiFetch(`/cctps/${projectId}/feasibility/canonical`).then((data) => { if (live) setProject(data?.state?.project || {}); }).catch(() => { if (live) setProject({}); });
    load();
    window.addEventListener("calepin:feasibility-changed", load);
    return () => { live = false; window.removeEventListener("calepin:feasibility-changed", load); };
  }, [projectId]);
  return project;
}

/** PROJECT-01 §10 : contexte général du projet en tête d'un lot — lecture seule (jamais de copie locale du formulaire) ; « Voir les informations générales » ramène à la fiche projet. */
export function ProjectContextSummary({ projectId }) {
  const project = useProjectFacts(projectId);
  if (!project) return null;
  const drivers = project.cadrage_drivers || {};
  const values = [NATURE[project.project_nature], USAGE[drivers.building_type], OCCUPIED[project.occupied_site]].filter(Boolean);
  return <section data-project-context style={{ border: "1px solid var(--line, #dde3df)", borderRadius: 10, padding: "8px 12px", margin: "8px 0", display: "grid", gap: 4 }}>
    <b>Contexte général du projet</b>
    {values.length ? <span data-project-context-values>{values.join(" · ")}</span> : <small data-project-context-empty>Les informations générales du projet ne sont pas encore renseignées. Elles sont communes à tous les lots.</small>}
    <div><button type="button" className="link-button" data-project-context-open onClick={() => window.dispatchEvent(new CustomEvent("calepin:open-general-info"))}>Voir les informations générales</button></div>
  </section>;
}

export function ProjectGeneralInfo({ projectId, onOpen }) {
  const [project, setProject] = useState(null);
  useEffect(() => {
    let live = true;
    const load = () => apiFetch(`/cctps/${projectId}/feasibility/canonical`).then((data) => { if (live) setProject(data?.state?.project || {}); }).catch(() => { if (live) setProject({}); });
    load();
    window.addEventListener("calepin:feasibility-changed", load);
    return () => { live = false; window.removeEventListener("calepin:feasibility-changed", load); };
  }, [projectId]);
  if (!project) return null;
  const drivers = project.cadrage_drivers || {};
  const items = [
    { key: "nature", label: "Nature de l’opération", value: NATURE[project.project_nature] },
    { key: "usage", label: "Destination du bâtiment", value: USAGE[drivers.building_type] },
    { key: "occupied", label: "Occupation pendant les travaux", value: OCCUPIED[project.occupied_site] },
    { key: "description", label: "Description de l’opération", value: String(project.programme_summary || "").trim() ? "Renseignée" : "" },
  ];
  const done = items.filter((item) => item.value).length;
  const missing = items.length - done;
  return <section className="project-general-info" data-project-general-info data-general-info-done={done} style={{ border: "1px solid var(--line, #dde3df)", borderRadius: 12, padding: "12px 16px", margin: "0 0 16px", display: "grid", gap: 6 }}>
    <b>Informations générales du projet</b>
    {done === 0
      ? <p data-general-info-empty style={{ margin: 0 }}>Ces informations sont communes à tous les lots et ne seront demandées qu’une seule fois.</p>
      : <p data-general-info-summary style={{ margin: 0 }}>{items.filter((item) => item.value).map((item) => item.key === "description" ? "Description renseignée" : item.value).join(" · ")}</p>}
    <small data-general-info-count>{done} / {items.length} renseignée{done > 1 ? "s" : ""}{missing > 0 ? ` · ${missing} information${missing > 1 ? "s" : ""} générale${missing > 1 ? "s" : ""} reste${missing > 1 ? "nt" : ""} à renseigner` : ""}</small>
    <div><button type="button" className="secondary" data-general-info-open onClick={onOpen}>{done === 0 ? "Renseigner les généralités" : "Voir / Modifier"}</button></div>
  </section>;
}
