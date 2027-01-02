import { useCallback, useEffect, useState, useRef } from "react";
import "../library-screens.css";
import { ArrowLeft, BookOpenCheck, Check, Info, Search, X } from "lucide-react";
import { TeamQuestionnaireEditor } from "../components/TeamQuestionnaireEditor";
import { DocumentTemplateStudio } from "../components/DocumentTemplateStudio";
import { PriceLibrary } from "../components/PriceLibrary";
import { DpgfStructure } from "../components/DpgfStructure";
import { PrestationCatalog } from "../components/PrestationCatalog";
import { RedactionLibrary } from "../components/RedactionLibrary";
import { DpgfGenerationRules } from "../components/DpgfGenerationRules";
import { DpgfConsultationPolicy } from "../components/DpgfConsultationPolicy";
import { PricingRules } from "../components/PricingRules";
import { WorkTemplates } from "../components/WorkTemplates";
import { HistoryCheck } from "../components/HistoryCheck";
import { AgencyHistory } from "../components/AgencyHistory";
import { EconomySheets } from "../components/EconomySheets";
import { PlanningLibrary } from "../components/PlanningLibrary";
import { FeasibilityRulesLibrary } from "../components/FeasibilityRulesLibrary";
import { PointsLibrary } from "../components/FeasibilityLibrary";
import { FramingLibrary } from "../components/FramingLibrary";
import { HistoricalTexts } from "../components/HistoricalTexts";
import { AgencyClauses } from "../components/AgencyClauses";
import { ReferenceCctpLibrary } from "../components/ReferenceCctpLibrary";
import { getWritingBlocks, listTeamClauses, deleteTeamClause, getOrganization, proposeTeamClause, rejectTeamClause, validateTeamClause } from "../api/client";
import { useWorkspaces } from "../hooks/useWorkspaces";
import "../team.css";

// Bibliothèque agence transverse : 4 catégories (Questionnaires, Ouvrages & rédaction, Économie, Planning) au lieu d'une organisation par module CCTP / DPGF.
// Les clés de section historiques (questions, clauses, types, references, history, pricing) sont conservées pour les liens existants.
// LIBRARY-NAV-RESTRUCTURE-01 : la Bibliothèque suit le parcours métier (Faisabilité · CCTP · DPGF · Planning) et non les objets techniques internes.
const CATEGORIES = [
  ["historical", "Documents historiques", [["historical", "Documents historiques"]], true],
  ["faisabilite", "Faisabilité", [["feasframing", "Cadrage"], ["feaspoints", "Points de vigilance"], ["feasnotice", "Notice"], ["feasrules", "Règles métier"]], true],
  ["cctp", "CCTP", [["types", "Mes ouvrages"], ["questions", "Questions et règles"], ["clauses", "Textes et clauses"], ["templates", "Mise en page"]], true],
  ["economie", "Prix et prestations", [["catalogue", "Catalogue de prestations"], ["feasprices", "Ratios d’estimation"], ["prices", "Prix à vérifier"]], false],
  ["dpgf", "DPGF", [["generation", "Règles de chiffrage"], ["structure", "Postes de la DPGF"], ["consultationrules", "Cadre de consultation"]], false],
  ["planning", "Planning", [["tasks", "Activités & séquences"]], false],
];
const SECTION_INTRO = {
  feasframing: "Les questions posées au début d’une étude, celles de Calepin et les vôtres, et ce que chaque réponse déclenche.",
  feaspoints: "Les vérifications habituelles de votre agence et celles que Calepin crée selon le cadrage.",
  feasprices: "Les ratios utilisés dans l’estimation : ceux de votre agence et le Standard Calepin, à titre indicatif.",
  feasnotice: "Les textes de la notice : ceux de Calepin et les vôtres.",
  feasrules: "Les règles qui signalent un point à traiter ou une réserve selon le cadrage du projet.",
  questions: "Les questions posées pour rédiger le CCTP, leurs réponses et les règles qui en découlent.",
  clauses: "Les textes qui composent ou complètent le CCTP : toujours inclus, ajoutés selon le projet, ou disponibles manuellement.",
  templates: "Personnalisez la présentation du document sans modifier les prescriptions techniques.",
  types: "Les ouvrages de votre agence : ceux que vous avez validés, prêts à reprendre dans un CCTP, et ceux lus dans vos anciens documents, à vérifier.",
  structure: "Les lignes de travaux de vos DPGF : celles de Calepin et les vôtres. Le Standard Calepin n’est jamais modifié.",
  generation: "Ce que Calepin fait des ouvrages du CCTP dans la DPGF : une ligne à part, ou compris dans le prix principal.",
  consultationrules: "Que voient et que doivent remplir les entreprises ?",
  prices: "Les prix lus dans vos anciens documents. Ils ne sont proposés qu’une fois validés. Rattachez-les à une prestation pour les comparer.",
  catalogue: "Toutes vos prestations et leurs prix, communs à l’estimation et à la DPGF. Ouvrez une ligne pour comparer ou corriger ses prix.",
  tasks: "Les activités que Calepin crée dans le planning, leur source et leur place dans la séquence.",
};
// Sections qui restent atteignables (liens existants, assistant) mais ne sont plus des entrées de navigation : fusionnées dans « Textes & clauses » et « Prix ».
const HIDDEN_SECTIONS = { dpgfrules: "dpgf", writingblocks: "cctp", references: "economie", history: "economie", pricing: "dpgf" };
const CATEGORY_OF = { ...Object.fromEntries(CATEGORIES.flatMap(([id, , sections]) => sections.map(([key]) => [key, id]))), ...HIDDEN_SECTIONS };
const ORIGINS = [["all", "Tout"], ["agency", "Personnalisé par l’agence"], ["standard", "Standard Calepin"]];
/** Sur téléphone, les rubriques défilent : celle qui est ouverte reste visible. */
const showTab = (node) => { const bar = node?.parentElement; if (bar && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = node.offsetLeft - bar.offsetLeft - 16; };
const STATUS = { proposed: "À valider", validated: "Validée", rejected: "Refusée" };

/** Bibliothèque agence : le référentiel de l'agence, en deux domaines séparés — CCTP (questions & règles, clauses, modèles d'ouvrages) et DPGF (références de prix, règles de chiffrage).
 *  Par défaut un administrateur l'édite ; un membre le consulte (édition selon le droit « bibliothèque ») ; un lecteur le lit seulement. `kind="estimation"` ouvre directement le domaine Estimation. */
export function AgencyLibraryPage({ user, onOpenSettings, kind = "cctp", insertContext = null, onUseInCctp, initialSection = null, initialFocus = "", onBack = null, backLabel = "Retour aux projets" }) {
  const { isAgency, active } = useWorkspaces();
  const [team, setTeam] = useState(null);
  const categories = CATEGORIES.filter(([, , , agencyOnly]) => isAgency || !agencyOnly); // sans agence : seules l'économie personnelle et le planning existent
  const firstSection = initialSection && CATEGORY_OF[initialSection] && (isAgency || !CATEGORIES.find(([id]) => id === CATEGORY_OF[initialSection])?.[3]) ? initialSection : kind === "estimation" ? "catalogue" : (isAgency ? "types" : "catalogue");
  const [section, setSection] = useState({ references: "catalogue", history: "prices" }[firstSection] || firstSection);   // anciens liens
  // Agence tout juste créée : la section demandée n'est connue qu'une fois l'agence chargée ; on y va alors, sauf si l'utilisateur a déjà changé de section.
  const wasAgency = useRef(isAgency);
  useEffect(() => {
    if (!isAgency || wasAgency.current) return;
    wasAgency.current = true;
    if (initialSection && firstSection === initialSection) setSection((current) => (current === "catalogue" ? initialSection : current));
  }, [isAgency]);
  const [origin, setOrigin] = useState("all"), [checked, setChecked] = useState(0);   // une durée validée apparaît aussitôt dans la liste des activités
  const [openActivity, setOpenActivity] = useState("");   // fiche d'activité ouverte depuis une prestation
  useEffect(() => { if (section !== "tasks") setOpenActivity(""); }, [section]);
  const [focusRule, setFocusRule] = useState(initialFocus || "");
  const [query, setQuery] = useState(""); // « Rechercher dans la bibliothèque… » : s'applique à la section CCTP affichée
  const [priceStart, setPriceStart] = useState(firstSection === "history" ? { origin: "history" } : {});   // liste des prix ouverte sur un document, ou sur la saisie d'un prix
  const openPrices = (next, start = {}) => { setPriceStart(start); setSection(next); setQuery(""); };
  const [writingKind, setWritingKind] = useState("all"), [writingCounts, setWritingCounts] = useState({});
  useEffect(() => {
    if (!isAgency || !["clauses", "writingblocks"].includes(section)) return undefined;
    let live = true;
    Promise.all([listTeamClauses(false).catch(() => []), getWritingBlocks({ document: "cctp" }).catch(() => ({ blocks: [] }))]).then(([clauses, blocks]) => { if (live) setWritingCounts({ clauses: clauses.length, blocks: (blocks.blocks || []).length, all: clauses.length + (blocks.blocks || []).length }); });
    return () => { live = false; };
  }, [isAgency, section]);
  useEffect(() => { if (isAgency) getOrganization().then(setTeam).catch(() => {}); }, [isAgency, active?.id]);
  const role = team?.role;
  const [models, setModels] = useState(false);   // 1050 : anciens CCTP utilisés comme modèles de présentation et de style
  const canPublish = Boolean(team?.canManageLibrary);
  const canPropose = ["admin", "member"].includes(role);
  const canWriteEstimation = !isAgency || (role ? role !== "viewer" : true);
  const [openWork, setOpenWork] = useState(initialSection === "types" ? initialFocus || "" : "");   // fiche ouverte depuis « Documents historiques »
  const [worksStart, setWorksStart] = useState(null);   // liste des ouvrages ouverte sur « À vérifier », ou sur un document
  const cctpSection = ["questions", "templates", "clauses", "types", "writingblocks"].includes(section);
  const category = CATEGORY_OF[section];
  const currentSections = categories.find(([id]) => id === category)?.[2] || [];
  useEffect(() => { window.dispatchEvent(new CustomEvent("calepin:library-section", { detail: { section } })); return () => window.dispatchEvent(new CustomEvent("calepin:library-section", { detail: { section: "" } })); }, [section]);
  const activeKey = { writingblocks: "clauses", references: "catalogue", history: "prices", pricing: "generation", dpgfrules: "generation" }[section] || section;   // la section fusionnée reste visuellement active
  return <main className="agency-library layout-settings" data-agency-library data-agency-id={active?.id || ""} data-library-kind={kind === "estimation" ? "estimation" : undefined}>
    {onBack && <button type="button" className="secondary library-back" data-library-back onClick={onBack}><ArrowLeft size={15} /> {backLabel}</button>}
    <header className="agency-library-head"><h1><BookOpenCheck size={24} style={{ verticalAlign: "-4px" }} /> Bibliothèque {isAgency ? (active?.name || "agence") : "personnelle"}</h1><p data-library-intro>Retrouvez ici les méthodes et personnalisations utilisées par {isAgency ? "votre agence" : "vous"} dans Calepin.</p></header>
    {isAgency && team && !canPublish && cctpSection && <p className="library-note" data-library-readonly title="Un administrateur ou un membre autorisé valide les modifications proposées."><Info size={13} /> {role === "viewer" ? "Lecture seule : votre rôle de lecteur ne permet pas de modifier la bibliothèque." : "Les modifications sont soumises à validation."}</p>}
    <nav className="library-sections library-categories" aria-label="Catégories de la bibliothèque">{categories.map(([id, label, sections]) => <button key={id} type="button" className={category === id ? "active" : ""} data-library-category={id} aria-pressed={category === id} onClick={() => { setSection(sections[0][0]); setQuery(""); setOpenWork(""); setWorksStart(null); setPriceStart({}); }}>{label}</button>)}</nav>
    {currentSections.length > 1 && <nav className="library-sections library-groups" aria-label="Sections">{currentSections.map(([key, name]) => <button key={key} type="button" aria-pressed={activeKey === key} ref={activeKey === key ? showTab : undefined} className={activeKey === key ? "active" : ""} data-library-section={key} onClick={() => { setSection(key); setQuery(""); setOpenWork(""); setWorksStart(null); setPriceStart({}); }}>{name}</button>)}</nav>}
    {SECTION_INTRO[activeKey] &&<p className="library-section-intro muted" data-library-section-intro>{SECTION_INTRO[activeKey]} <small data-library-existing-note>Vos modifications servent aux nouveaux projets. Les projets gelés ne changent pas.</small></p>}
    {(section === "templates" || !isAgency) && role !== "viewer" && <section className="library-models" data-library-models><div><b>Modèles de CCTP</b><p className="muted">Importez vos anciens CCTP pour que Calepin reprenne leur présentation et leur style. À ne pas confondre avec les documents d’un projet, qui servent à le renseigner.</p></div><button type="button" className="secondary" data-library-models-open onClick={() => setModels(true)}>Gérer les modèles de CCTP</button></section>}
    {models && <ReferenceCctpLibrary onClose={() => setModels(false)} />}
    {activeKey === "generation" && <nav className="lib lib-switch" aria-label="Règles de chiffrage">{[["generation", "Lignes créées dans la DPGF"], ["dpgfrules", "Compris ou chiffré à part"]].map(([key, name]) => <button key={key} type="button" className={(section === "pricing" ? "dpgfrules" : section) === key ? "lib-main" : ""} data-library-rules={key} aria-pressed={(section === "pricing" ? "dpgfrules" : section) === key} onClick={() => setSection(key)}>{name}</button>)}</nav>}
    {((cctpSection && !["types", "templates", "questions"].includes(section) && !(["historical", "blocks"].includes(writingKind) && activeKey === "clauses")) || ["prices", "catalogue", "feaspoints", "feasprices"].includes(section) || section === "tasks" || section === "structure" || section === "writingblocks") && <label className="library-search" style={section === "prices" ? { width: "100%", maxWidth: 520 } : undefined}><Search size={15} /><input type="search" data-library-search value={query} onChange={(event) => setQuery(event.target.value)} placeholder={section === "prices" ? "Rechercher un ouvrage, un poste, un document ou un projet…" : "Filtrer cette catégorie…"} aria-label={section === "prices" ? "Rechercher un prix" : "Filtrer cette catégorie"} /></label>}
    {["feasnotice", "feasrules", "tasks"].includes(section) && <HistoryCheck key={section} section={section} start={priceStart.check} onChanged={() => setChecked((n) => n + 1)} />}
    {section === "tasks" && <PlanningLibrary onImport={isAgency ? () => setSection("historical") : undefined} focusKey={focusRule} openKey={openActivity} onOpenPrestation={(key) => openPrices("catalogue", { open: key })} query={query} refresh={checked} />}
    {section === "prices" && <PriceLibrary onImport={isAgency ? () => setSection("historical") : undefined} key={JSON.stringify(priceStart)} start={priceStart} canWrite={canWriteEstimation} query={query} onOpenWork={isAgency ? (id) => { setOpenWork(id); setSection("types"); setQuery(""); } : undefined} onOpenRatio={(key) => openPrices("feasprices", { open: key })} onOpenRule={(ruleKey) => { setFocusRule(ruleKey); setSection("generation"); setQuery(""); }} />}
    {section === "questions" && team && <div className="team-grid team-grid-single"><TeamQuestionnaireEditor canPropose={canPropose} canPublish={canPublish} refreshKey={team} externalQuery={query} onOpenBlock={(id) => { setFocusRule(id); setQuery(""); setSection("writingblocks"); }} /></div>}
    {section === "templates" && team && <DocumentTemplateStudio canPublish={canPublish} />}
    {(section === "clauses" || section === "writingblocks") && team && <>
      {/* RJlSHXDs : une seule famille visible « Bibliothèque de rédaction » ; la différence se lit dans le mode d'utilisation (bloc automatique / clause libre), pas dans deux univers séparés. */}
      <section className="writing-library" data-writing-library>
        <h2 style={{ margin: "8px 0 2px" }}>Bibliothèque de rédaction</h2>
        <nav className="lib lib-switch" data-writing-library-kinds aria-label="Type de contenu">{[["all", "Tous"], ["blocks", "Blocs automatiques"], ["clauses", "Clauses libres"], ["historical", "Textes historiques"]].map(([id, label]) => <button key={id} type="button" className={writingKind === id ? "lib-main" : ""} data-writing-library-kind={id} aria-pressed={writingKind === id} onClick={() => setWritingKind(id)}>{label}{writingCounts[id] !== undefined ? ` (${writingCounts[id]})` : ""}</button>)}</nav>
        <p className="muted" data-writing-library-legend style={{ margin: "0 0 8px", fontSize: ".9rem" }}><b>Bloc automatique</b> : texte du moteur de génération Calepin, inséré selon les réponses du questionnaire (Standard Calepin, ou adapté par votre agence). <b>Clause libre</b> : texte validé par l’agence, proposé au MOE qui décide de l’ajouter ou non au CCTP. <b>Texte historique</b> : passage d’un ancien document, à copier ou à reprendre.</p>
      </section>
      {writingKind === "historical" && <HistoricalTexts canPropose={canPropose} onOpenHistory={() => setSection("historical")} />}
      {["all", "clauses"].includes(writingKind) && <AgencyClauses canPropose={canPropose} canPublish={canPublish} userEmail={user?.email} query={query} insertContext={insertContext} onUseInCctp={onUseInCctp} />}
      {["all", "blocks"].includes(writingKind) && <section className="library-text-blocks" data-library-text-blocks style={{ marginTop: 16 }}><h3>Blocs automatiques</h3><RedactionLibrary focusKey={focusRule} search={writingKind === "blocks" ? null : query} canPublish={!isAgency || canPublish} /></section>}</>}
    {section === "feasframing" && team && <FramingLibrary canEdit={canPublish} check={priceStart.check} onOpenRules={() => { setSection("feasrules"); setQuery(""); }} />}
    {section === "feaspoints" && team && <PointsLibrary check={priceStart.check} canEdit={canPublish} query={query} onOpenRules={() => { setSection("feasrules"); setQuery(""); }} />}
    {section === "feasprices" && <EconomySheets onImport={isAgency ? () => setSection("historical") : undefined} key={`feasibility:${priceStart.open || ""}`} openKey={priceStart.open || ""} onOpenPrice={(key) => openPrices("catalogue", { open: key })} checkPrices={priceStart.check} canWrite={canWriteEstimation} query={query} origin={origin === "history" ? "all" : origin} onOriginChange={setOrigin} />}
    {section === "feasnotice" && team && <RedactionLibrary only="notice" canPublish={canPublish} focusKey={String(focusRule || "").startsWith("NOTICE.") ? focusRule : ""} />}
    {section === "feasrules" && <FeasibilityRulesLibrary canPublish={!isAgency || canPublish} agencyName={active?.name || ""} />}
    {section === "historical" && <AgencyHistory onOpenWorks={(start) => { setOpenWork(""); setWorksStart(start); setSection("types"); }} onOpenSection={(key, check) => openPrices(key, key === "prices" ? { check, origin: check ? "check" : "history" } : { check })} onOpenPrices={(name) => { openPrices("prices", { origin: "all" }); setQuery(name); }} />}
    {section === "types" && <WorkTemplates openId={openWork} start={worksStart} onImport={() => setSection("historical")} />}
    {section === "catalogue" && <PrestationCatalog key={priceStart.open || ""} start={priceStart.open || ""} query={query} canWrite={canWriteEstimation} canPublish={!isAgency || canPublish} onOpenCheck={() => openPrices("prices")} onOpenRatio={(key) => openPrices("feasprices", { open: key })} onOpenRule={(ruleKey) => { setFocusRule(ruleKey); setSection("generation"); setQuery(""); }} onOpenActivity={(id) => { setOpenActivity(id); setSection("tasks"); setQuery(""); }} onOpenPost={(key) => { setSection("structure"); setQuery(key); }} onOpenWork={isAgency ? (id) => { setOpenWork(id); setSection("types"); setQuery(""); } : undefined} />}
    {section === "structure" && <DpgfStructure query={query} canEdit={!isAgency || canPublish} onOpenPrices={(key) => openPrices("catalogue", { open: key })} onOpenRule={(key) => { setFocusRule(key); setSection("generation"); setQuery(""); }} onOpenWork={(id) => { setOpenWork(id); setSection("types"); setQuery(""); }} />}
    {section === "generation" && <DpgfGenerationRules canPublish={!isAgency || canPublish} focusKey={focusRule} onOpenPrices={(itemKey) => openPrices("catalogue", { open: itemKey })} />}
    {section === "consultationrules" && <DpgfConsultationPolicy canPublish={!isAgency || canPublish} />}
    {(section === "dpgfrules" || section === "pricing") && <PricingRules />}
  </main>;
}
