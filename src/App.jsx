import { HelpOnboarding } from "./components/HelpOnboarding";
import { apiFetch, getPlanningAvailability } from "./api/client";
import { ArrowLeft, BookOpenCheck, FileText } from "lucide-react";
import { MyTasksProvider } from "./hooks/useMyTasks";
import { claimOverlay, onOverlayExclusive, setOverlay } from "./overlays";
import { listenNotificationClicks, syncPush } from "./utils/push";
import { prefetchPreview } from "./utils/prefetch";
import { markOpened } from "./utils/recentProjects";
import { PageErrorBoundary } from './components/PageErrorBoundary';
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Topbar } from "./components/Topbar";
import { useTeamRealtime } from "./hooks/useTeamRealtime";
import { MentionToasts } from "./components/MentionToasts";
import { ShareToasts } from "./components/ShareToasts";
import { NotificationToasts } from "./components/NotificationBell";
import { useNotifications } from "./hooks/useNotifications";
import { CatalogProvider, useCatalog } from "./catalog/CatalogContext";
import { useProjects } from "./hooks/useProjects";
import { WorkspaceProvider, useWorkspaces } from "./hooks/useWorkspaces";
import { TasksPanel } from "./components/TasksPanel";
import { DiscussionPanel } from "./components/DiscussionPanel";
import { goToThreadObject } from "./components/ProjectThreads";
import { PersonalDocumentsPanel } from "./components/PersonalDocumentsPanel";
import { NewProjectEntry } from "./components/NewProjectEntry";
import { useAuth } from "./auth/AuthContext";
import { AiUnavailableModal } from "./components/AiUnavailableModal";
import { renumberSection } from "./utils/chapterNumbering";
import { useCctpPresence } from "./hooks/useCctpPresence";
import { CctpAccessPanel } from "./components/CctpAccessPanel";
import { ProjectNav } from "./components/ProjectNav";
import { ExactNavigation } from "./components/ExactNavigation";
import { openTarget } from "./utils/openDeliverable";
import "./components/question-differences.css";
import { PackEngineNote, PackShellPanel } from "./components/PackShell";
import { activeTab, productPack } from "./productPacks";
import { useCountryContext } from "./hooks/useCountryContext";
import { SiteAssistant } from "./components/SiteAssistant";
import { CommandPalette } from "./components/CommandPalette";

const lazyNamed = (loader, name) =>
  lazy(() => loader().then((module) => ({ default: module[name] })));
const ProjectsPage = lazyNamed(() => import("./pages/ProjectsPage"), "ProjectsPage");
const SelectionPage = lazyNamed(() => import("./pages/SelectionPage"), "SelectionPage");
const DraftPage = lazyNamed(() => import("./pages/DraftPage"), "DraftPage");
const AssistantPage = lazyNamed(() => import("./pages/AssistantPage"), "AssistantPage");
const LoginPage = lazyNamed(() => import("./pages/LoginPage"), "LoginPage");
const SetPasswordPage = lazyNamed(
  () => import("./pages/SetPasswordPage"),
  "SetPasswordPage",
);
const DocumentEditorPage = lazyNamed(
  () => import("./pages/DocumentEditorPage"),
  "DocumentEditorPage",
);
const ConsultationsPage = lazyNamed(() => import("./pages/ConsultationsPage"), "ConsultationsPage");
const CompanyPortalPage = lazyNamed(() => import("./pages/CompanyPortalPage"), "CompanyPortalPage");
const QuotesPage = lazyNamed(() => import("./pages/QuotesPage"), "QuotesPage");
const ProfilePage = lazyNamed(() => import("./pages/ProfilePage"), "ProfilePage");
const TasksPage = lazyNamed(() => import("./pages/TasksPage"), "TasksPage");
import { InlinePersonalizationHost } from "./components/InlinePersonalization";
const AgencyLibraryPage = lazyNamed(() => import("./pages/AgencyLibraryPage"), "AgencyLibraryPage");
const VerifyAccountPage = lazyNamed(() => import("./pages/VerifyAccountPage"), "VerifyAccountPage");
const ProjectOverviewPage = lazyNamed(() => import("./pages/ProjectOverviewPage"), "ProjectOverviewPage");
const ProjectDocumentsPage = lazyNamed(() => import("./pages/ProjectDocumentsPage"), "ProjectDocumentsPage");
const FeasibilityPage = lazyNamed(() => import("./pages/FeasibilityPage"), "FeasibilityPage");
const PlanningPage = lazyNamed(() => import("./pages/PlanningPage"), "PlanningPage");

function RouteLoader({ label = "Chargement…" }) {
  return (
    <div className="route-loader" role="status" aria-live="polite">
      <span className="route-loader-spinner" aria-hidden="true" />
      {label}
    </div>
  );
}

export function App() {
  const {
    user,
    loading: authLoading,
    login,
    register,
    setPassword,
    forgotPassword,
    sendVerificationCode,
    verifyCode,
    logout,
  } = useAuth();
  const consultationToken = new URLSearchParams(window.location.search).get("consultation");
  if (consultationToken)
    return (
      <Suspense fallback={<RouteLoader label="Ouverture du dossier de consultation…" />}>
        <CompanyPortalPage token={consultationToken} />
      </Suspense>
    );
  const passwordToken = new URLSearchParams(window.location.search).get("token");
  if (window.location.pathname === "/set-password" && passwordToken)
    return (
      <Suspense fallback={<RouteLoader label="Ouverture du lien sécurisé…" />}>
        <SetPasswordPage token={passwordToken} onSetPassword={setPassword} />
      </Suspense>
    );
  if (authLoading)
    return <div className="auth-loading">Chargement de votre espace…</div>;
  if (!user)
    return (
      <Suspense fallback={<RouteLoader label="Ouverture…" />}>
        <LoginPage
          onLogin={login}
          onRegister={register}
          onForgotPassword={forgotPassword}
        />
      </Suspense>
    );
  // Tant que l'adresse e-mail n'est pas confirmée, rien d'autre que cet écran n'est accessible (le serveur refuse aussi toute autre requête).
  if (!user.isVerified)
    return (
      <Suspense fallback={<RouteLoader label="Ouverture…" />}>
        <VerifyAccountPage email={user.email} onSend={sendVerificationCode} onVerify={verifyCode} onLogout={logout} />
      </Suspense>
    );
  // 1050 : aucune étape de personnalisation n'est imposée ici ; l'import des anciens CCTP se fait depuis la Bibliothèque, quand on le souhaite.
  return (
    <CatalogProvider>
      <AuthenticatedApp user={user} onLogout={logout} />
    </CatalogProvider>
  );
}

function AuthenticatedApp({ user, onLogout }) {
  const {
    chapters,
    loading: catalogLoading,
    error: catalogError,
  } = useCatalog();
  const {
    projects,
    loading,
    error,
    createProject,
    importProject,
    loadProject,
    updateProject,
    deleteProject,
    archiveProject,
    folders,
    addFolder,
    editFolder,
    removeFolder,
    patchProject,
    saveSection,
    getProgress,
    addProject,
    refresh,
    refreshQuiet,
  } = useProjects(user);
  const openChatRef = useRef(null);
  const invitationOpenedRef = useRef(false);
  const realtime = useTeamRealtime(user, { onOpenChat: (id) => openChatRef.current?.(id) });
  const [teamIntent, setTeamIntent] = useState(null); // conversation à ouvrir dans le panneau Discussion (clic sur une mention)
  const [tasksOpen, setTasksOpen] = useState(false);
  const [discussionOpen, setDiscussionOpen] = useState(false);
  useEffect(() => { setOverlay('discussion', discussionOpen); if (discussionOpen) claimOverlay('discussion'); return () => setOverlay('discussion', false); }, [discussionOpen]);   // 1025 : un seul overlay à la fois sur mobile
  useEffect(() => { setOverlay('tasks', tasksOpen); if (tasksOpen) claimOverlay('tasks'); return () => setOverlay('tasks', false); }, [tasksOpen]);
  useEffect(() => onOverlayExclusive('discussion', () => setDiscussionOpen(false)), []);
  useEffect(() => onOverlayExclusive('tasks', () => setTasksOpen(false)), []);
  // Un clic en dehors des panneaux « Tâches » / « Discussion » les ferme (pas seulement la croix) ; les boutons de l'en-tête, les fenêtres ouvertes depuis un panneau et le dock vocal sont ignorés.
  useEffect(() => {
    if (!tasksOpen && !discussionOpen) return undefined;
    const closeOutside = (event) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.isConnected) return;
      if (target.closest("[data-tasks-panel], [data-discussion-panel], .topbar-function, [role='dialog'], [role='alertdialog'], .voice-dock-wrap, .modal-backdrop, .task-create-backdrop, .task-modal-backdrop")) return;
      setTasksOpen(false); setDiscussionOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [tasksOpen, discussionOpen]);
  const navigateProjectRef = useRef(null), [keptDocs, setKeptDocs] = useState(null);
  useEffect(() => { navigateProjectRef.current = navigateProject; });
  useEffect(() => { const open = (event) => openTarget(event.detail?.module ? event.detail : { module: "general", field: event.detail?.field }); window.addEventListener("calepin:open-general-info", open); return () => window.removeEventListener("calepin:open-general-info", open); }, []);
  // 1035 §10 : « Voir l'information dans Documents » depuis une réponse de questionnaire (traçabilité réponse → fait)
  useEffect(() => {
    const open = (e) => {
      const id = e.detail?.factId; navigateProjectRef.current?.("documents");
      if (!id) return; let tries = 0;
      const t = setInterval(() => { const el = document.querySelector(`[data-fact="${id}"]`); if (el) { clearInterval(t); window.dispatchEvent(new CustomEvent("calepin:reveal-fact", { detail: { factId: id } })); el.scrollIntoView({ block: "center" }); el.classList.add("ef-flash"); setTimeout(() => el.classList.remove("ef-flash"), 2500); } else if (++tries > 40) clearInterval(t); }, 250);
    };
    window.addEventListener("calepin:open-fact", open); return () => window.removeEventListener("calepin:open-fact", open);
  }, []);
  // ING-UX-07 : depuis un contrôle qui signale une contradiction, on arrive sur le conflit, section ouverte
  const openDocumentConflict = () => {
    navigateProjectRef.current?.("documents"); let tries = 0;
    const t = setInterval(() => { if (document.querySelector('[data-category="conflicts"]') || (tries > 28 && document.querySelector("[data-category]"))) { clearInterval(t); setTimeout(() => window.dispatchEvent(new CustomEvent("calepin:reveal-fact", { detail: { conflict: true } })), 300); } else if (++tries > 40) clearInterval(t); }, 250);
  };
  useEffect(() => { const open = () => setDiscussionOpen(true); window.addEventListener("cctp:open-discussion", open); return () => window.removeEventListener("cctp:open-discussion", open); }, []);
  const [cctpSection, setCctpSection] = useState("documents"); // CCTP : « Documents » | « Bibliothèque agence »
  const [settingsSection, setSettingsSection] = useState({ id: "account", nonce: 0 });
  const [tasksScope, setTasksScope] = useState("mine");
  const [tasksFocus, setTasksFocus] = useState(null); // tâche à mettre en évidence sur la page Tâches
  const [shareToasts, setShareToasts] = useState([]);
  const notifications = useNotifications(user, realtime);
  // notifications système : si l'autorisation est déjà donnée, l'appareil est (ré)enregistré à chaque connexion ; un clic sur une notification ouvre le bon CCTP
  useEffect(() => {
    if (!user) return undefined;
    syncPush();
    return listenNotificationClicks();
  }, [user?.email]);
  const [focusCommentId, setFocusCommentId] = useState(null);
  const changedTimer = useRef(null), activeProjectRef = useRef(null), collaborativeRef = useRef(false), loadProjectRef = useRef(null);
  // 1042 : une validation dans Documents met à jour le questionnaire, le CCTP et la DPGF sans recharger la page
  useEffect(() => { const reload = (e) => { if (e.detail?.projectId) loadProjectRef.current?.(e.detail.projectId).catch(() => {}); }; window.addEventListener("calepin:project-changed", reload); return () => window.removeEventListener("calepin:project-changed", reload); }, []);
  // Un CCTP partagé avec moi doit apparaître sans recharger : événement en direct, retour sur l'onglet, et rafraîchissement régulier.
  useEffect(() => {
    const unsubscribe = realtime.subscribe?.((event) => {
      if (event?.type === "cctp_shared") {
        const id = `${event.cctpId}-${Date.now()}`;
        setShareToasts((items) => [...items.filter((item) => item.cctpId !== event.cctpId), { ...event, id }]);
        setTimeout(() => setShareToasts((items) => items.filter((item) => item.id !== id)), 15000);
      }
      if (event?.type === "cctp_shared" || event?.type === "_open") refreshQuiet();
      // Quelqu'un a modifié ce CCTP (nom, chapitres, partage, texte) : on le relit une seule fois, groupé si plusieurs événements se suivent.
      if (event?.type === "cctp_changed") {
        clearTimeout(changedTimer.current);
        changedTimer.current = setTimeout(() => {
          if (event.cctpId && event.cctpId === activeProjectRef.current && collaborativeRef.current) loadProjectRef.current?.(event.cctpId).catch(() => {});
          else refreshQuiet();
        }, 350);
      }
    });
    const onFocus = () => { if (document.visibilityState !== "hidden") refreshQuiet(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    const timer = setInterval(() => { if (document.visibilityState !== "hidden") refreshQuiet(); }, 30000);
    return () => { unsubscribe?.(); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onFocus); clearInterval(timer); };
  }, [realtime.subscribe, refreshQuiet]);
  // Lien direct vers une liste transversale de l'agence (?vue=cctp | quotes | consult) : ces listes ne sont plus dans la barre du haut, on y accède depuis les projets
  const directView = (() => { try { const value = new URLSearchParams(window.location.search).get("vue"); return ["cctp", "quotes", "consult"].includes(value) ? value : "projects"; } catch { return "projects"; } })();
  const [view, setView] = useState(directView === "cctp" ? "projects" : directView);
  const [workspaceTab, setWorkspaceTab] = useState(directView);
  // Planning V1 (plâtrerie) : onglet visible seulement si le module est activé pour ce compte (feature flag serveur) ; en cas d'erreur il reste masqué, jamais bloquant
  const [planningEnabledBase, setPlanningEnabled] = useState(false);
  const countryContext = useCountryContext();
  const pack = productPack(countryContext.country);   // DZ-02 : PACK_FR | PACK_DZ selon le pays de l agence
  const planningEnabled = planningEnabledBase || Boolean(pack.planningAlwaysEnabled);
  const [packTabs, setPackTabs] = useState({});
  const [docsStart, setDocsStart] = useState(null); // « Nouveau projet › À partir de documents » : documents d'abord, puis module choisi
  useEffect(() => { if (!user?.isVerified) { setPlanningEnabled(false); return undefined; } let alive = true; getPlanningAvailability().then((data) => { if (alive) setPlanningEnabled(!!data?.enabled); }).catch(() => { if (alive) setPlanningEnabled(false); }); return () => { alive = false; }; }, [user?.id, user?.isVerified]);
  const [projectScope, setProjectScope] = useState(false); // vrai tant que l'on navigue DANS un projet (onglets du projet) ; faux dans les vues globales
  const [consultProjectId, setConsultProjectId] = useState("");
  const [consultTarget, setConsultTarget] = useState(null);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [selectionProjectId, setSelectionProjectId] = useState(null);
  const [activeChapterId, setActiveChapterId] = useState(null);
  const [unavailableChapter, setUnavailableChapter] = useState(null);
  const project = projects.find((p) => p.id === activeProjectId);
  const collaborativeView = ["draft", "assistant", "preview"].includes(view);
  // Fil d'Ariane sous « Projets / <projet> » selon la page : CCTP, CCTP / lot, Estimation, Consultation, Documents
  const presenceLocation = view === "assistant" ? `Lot ${activeChapterId || ""}` : view === "preview" ? "Aperçu" : "Brouillon";
  const presence = useCctpPresence(collaborativeView ? activeProjectId : null, presenceLocation, view === "assistant" || view === "preview");
  useEffect(() => {
    if (!collaborativeView || !activeProjectId || !project?.shared) return;
    // Filet de sécurité seulement (le serveur prévient dès qu'il y a un changement) : une relecture toutes les 45 s au lieu de toutes les 4 s.
    const timer = setInterval(() => { if (document.visibilityState !== "hidden") loadProject(activeProjectId).catch(() => {}); }, 45000);
    return () => clearInterval(timer);
  }, [collaborativeView, activeProjectId, project?.shared, loadProject]);
  activeProjectRef.current = activeProjectId; collaborativeRef.current = collaborativeView; loadProjectRef.current = loadProject;
  // La liste ne renvoie que des résumés (sans chapitres ni page de garde) : tant que le CCTP complet n'est pas
  // arrivé, aucun éditeur ne doit s'ouvrir, sous peine d'afficher une page vide puis de l'enregistrer.
  const projectReady = Boolean(project) && !project.summaryOnly;
  const [captureProjectId, setCaptureProjectId] = useState(null);
  const [captureTarget, setCaptureTarget] = useState(null);
  const captureMode = projectReady && captureProjectId === project.id;
  useEffect(() => {
    if (!captureMode) return;
    const exitCapture = (event) => {
      if (event.key === "Escape" && !event.defaultPrevented) setCaptureProjectId(null);
    };
    window.addEventListener("keydown", exitCapture);
    return () => window.removeEventListener("keydown", exitCapture);
  }, [captureMode]);
  useEffect(() => {
    if (!captureMode || !captureTarget) return;
    const locate = () => {
      const element = captureTarget === "cctp"
        ? Array.from(document.querySelectorAll(".rich-chapter-body p, .rich-chapter-body li, .rich-chapter-body td"))
            .find(node => /4[.,]75/.test(node.textContent))
        : document.querySelector(captureTarget === "planning"
            ? '[data-planning-row="DOU-01"]'
            : '[data-devis-work="DOU-01"]');
      if (!element) return false;
      element.scrollIntoView({ block: "center" });
      element.setAttribute("data-demo-capture-target", captureTarget);
      return true;
    };
    if (locate()) return;
    const observer = new MutationObserver(() => { if (locate()) observer.disconnect(); });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [captureMode, captureTarget, view]);
  // DZ-02 : section de projet active (même calcul que la navigation) et onglet du pack ; un onglet « shell » remplace l écran par un état vide propre
  const activeSection = view === "project-overview" ? "overview" : view === "project-feasibility" ? "feasibility" : view === "project-planning" ? "planning" : view === "project-documents" ? "documents" : view === "quotes" ? "estimate" : view === "consult" ? "consultation" : "cctp";
  const packTab = projectReady && pack.navigation && ["project-overview", "project-feasibility", "project-planning", "project-documents", "draft", "assistant", "preview", "quotes", "consult"].includes(view) ? activeTab(pack, activeSection, packTabs[activeSection]) : null;
  const packShell = packTab?.kind === "shell" ? packTab : null;
  const packEngineTab = packTab?.kind === "engine" ? packTab : null;
  // Sur la page du brouillon, on prépare déjà l'aperçu (code + données) : le clic suivant s'affiche presque instantanément.
  useEffect(() => {
    if (view !== "draft" || !projectReady) return undefined;
    const timer = setTimeout(() => prefetchPreview(project), 700);
    return () => clearTimeout(timer);
  }, [view, projectReady, project?.id, project?.shared]); // eslint-disable-line react-hooks/exhaustive-deps
  const projectLoading = Boolean(project) && project.summaryOnly && ["draft", "assistant", "preview"].includes(view);
  const selectionProject = projects.find((p) => p.id === selectionProjectId);
  const [loadError, setLoadError] = useState("");
  const openDemo = async () => {
    const seeded = await apiFetch("/demo-seed-v3/DEMO_MDS_MOY_V3_FINAL", { method: "POST", body: "{}" });
    await refresh();
    openProject(seeded.projectId);
  };
  const openProject = (id) => {
    markOpened(id);   // les derniers projets consultés remontent en haut de la liste
    setLoadError("");
    setActiveProjectId(id);
    setProjectScope(true);
    setWorkspaceTab("projects");
    // un projet commencé sans CCTP rouvre le dernier module utilisé ; les autres projets s'ouvrent sur la vue d'ensemble comme avant
    let last = null;
    try { last = localStorage.getItem(`calepin.lastModule.${id}`); } catch { /* stockage indisponible */ }
    const withoutCctp = (projects.find((item) => item.id === id)?.selected || []).length === 0;
    setView(withoutCctp && last === "feasibility" ? "project-feasibility" : withoutCctp && last === "planning" && planningEnabled ? "project-planning" : "project-overview");
    loadProject(id).catch((reason) => setLoadError(reason?.message || "Impossible de charger ce CCTP."));
  };
  const importAndOpen = async (file, name) => {
    const created = await importProject(file, name);
    openProject(created.id);
  };
  const submitSelection = async (
    name,
    selected,
    cover,
    editedSections = null,
  ) => {
    const projectBeingEdited = selectionProject || project;
    if (selectionProjectId && projectBeingEdited) {
      const base = editedSections || projectBeingEdited.sections;
      await updateProject(projectBeingEdited.id, {
        name: name.trim(),
        selected,
        sections: {
          ...base,
          __document: { ...(base.__document || {}), ...cover },
        },
      });
      setActiveProjectId(projectBeingEdited.id);
      setSelectionProjectId(null);
      setView("draft");
    } else {
      const created = await createProject(name, selected, cover);
      setActiveProjectId(created.id);
      setSelectionProjectId(null);
      setView("draft");
    }
  };
  const goHome = () => {
    setLibraryBack(null);
    setWorkspaceTab("projects");
    setActiveProjectId(null);
    setSelectionProjectId(null);
    setCctpSection("documents"); // le logo ramène aux projets, même depuis la bibliothèque agence
    setView("projects");
  };
  const changeWorkspaceTab = (tab) => {
    setProjectScope(false);
    setWorkspaceTab(tab);
    setActiveProjectId(null);
    setSelectionProjectId(null);
    setView(tab === "projects" || tab === "cctp" ? "projects" : tab);
  };
  const [libraryStart, setLibraryStart] = useState(null); // section de la bibliothèque à ouvrir directement (ex. « clauses » depuis une clause insérée)
  const [libraryBack, setLibraryBack] = useState(null); // projet d'où la bibliothèque a été ouverte (« Retour au projet ») ; null = depuis la Home (« Retour aux projets »)
  const [libraryReturn, setLibraryReturn] = useState(null); // chapitre d'où la bibliothèque a été ouverte : « Utiliser dans le CCTP courant » y retourne
  const [pendingClause, setPendingClause] = useState(null);
  const openAgencyLibraryRef = useRef(null);
  const [libraryFocus, setLibraryFocus] = useState("");
  // Palette de recherche globale (Ctrl+K) : ouvrir un projet, ou une action rapide
  const openProjectRef = useRef(null); openProjectRef.current = openProject;
  const goHomeRef = useRef(null); goHomeRef.current = goHome;
  useEffect(() => {
    const onProject = (event) => { const id = event.detail?.id; if (id) openProjectRef.current?.(id); };
    const onAction = (event) => {
      const action = event.detail?.action;
      if (action === "projects") goHomeRef.current?.();
      if (action === "new-project") { goHomeRef.current?.(); setTimeout(() => [...document.querySelectorAll("button")].find((b) => /Nouveau projet/.test(b.textContent))?.click(), 400); }
      if (action === "library") openAgencyLibraryRef.current?.(null, null, null);
    };
    window.addEventListener("calepin:open-project", onProject); window.addEventListener("calepin:palette-action", onAction);
    return () => { window.removeEventListener("calepin:open-project", onProject); window.removeEventListener("calepin:palette-action", onAction); };
  }, []);
  useEffect(() => {
    const handler = (event) => { const { projectId, target } = event.detail || {}; openAgencyLibraryRef.current?.(projectId ? { projectId } : null, target?.section || null, target?.focus || null); };
    window.addEventListener("calepin:open-library", handler);
    return () => window.removeEventListener("calepin:open-library", handler);
  }, []);
  const openAgencyLibrary = (context = null, section = null, focus = null) => { setLibraryFocus(focus || ""); setLibraryBack((context && context.projectId) || (projectScope ? activeProjectId : null) || null); setLibraryStart(section); setLibraryReturn(context && context.projectId && context.chapterId ? context : null); setProjectScope(false); setActiveProjectId(null); setSelectionProjectId(null); setWorkspaceTab("cctp"); setCctpSection("library"); setView("projects"); };
  openAgencyLibraryRef.current = openAgencyLibrary;
  const useClauseInCctp = async (clause) => {
    const context = libraryReturn;
    if (!context) return;
    setPendingClause({ id: clause.id, nonce: Date.now() });
    setLibraryReturn(null); setProjectScope(true); setWorkspaceTab("cctp"); setActiveProjectId(context.projectId);
    await loadProject(context.projectId).catch(() => {});
    setActiveChapterId(context.chapterId); setView("assistant");
  };
  const navigateProject = (section) => {
    if (!project) return;
    if (["feasibility", "planning", "estimate", "cctp"].includes(section)) { try { localStorage.setItem(`calepin.lastModule.${project.id}`, section); } catch { /* stockage indisponible */ } }
    setProjectScope(true);
    if (section === "overview") { setWorkspaceTab("projects"); setView("project-overview"); return; }
    if (section === "cctp") {
      // Le CCTP ouvre directement le questionnaire du lot actif : les
      // propositions documentaires y sont visibles dans le même parcours que
      // la création d'un CCTP, plutôt que dans une page d'analyse séparée.
      // À ce stade, le questionnaire guidé complet concerne le lot 06
      // (Plâtrerie). Les autres lots conserveront le même parcours quand leur
      // manifeste sera disponible.
      if (!project.selected?.length) {
        // Sans lot, il n'existe aucun questionnaire à préremplir. Le parcours
        // commence donc par le choix du lot, pas par une page CCTP vide.
        setSelectionProjectId(project.id);
        setView("select");
        return;
      }
      // CCTP-LOTS-ENTRY-01 : le point d'entrée du module CCTP est toujours la liste des lots (jamais l'éditeur du premier lot, même s'il n'y en a qu'un) ; le lot s'ouvre ensuite volontairement.
      setWorkspaceTab("cctp");
      setView("draft");
      return;
    }
    if (section === "estimate") { setQuotesOpen({ cctpId: project.id, nonce: Date.now() }); setWorkspaceTab("quotes"); setView("quotes"); return; }
    if (section === "consultation") { setConsultProjectId(project.id); setWorkspaceTab("consult"); setView("consult"); return; }
    if (section === "documents") { setWorkspaceTab("projects"); setView("project-documents"); }
    if (section === "feasibility") { setWorkspaceTab("projects"); setView("project-feasibility"); }
    if (section === "planning") { setWorkspaceTab("projects"); setView("project-planning"); }
  };
  const openSettings = (sectionId = "account") => {
    setSettingsSection({ id: sectionId === "agency" ? "agency" : "account", nonce: Date.now() });
    changeWorkspaceTab("profile");
  };
  const openTasksPage = (scope = "mine", focusId = null) => {
    setTasksOpen(false);
    setTasksScope(scope);
    setTasksFocus(focusId ? { id: focusId, nonce: Date.now() } : null);
    changeWorkspaceTab("tasks");
  };
  // l'assistant ouvre une consultation précise (par son nom) : même mécanisme que le lien d'une notification de consultation
  const openConsultationFromAssistant = (projectId, consultationId) => {
    if (!projectId || !consultationId) return;
    setConsultProjectId(projectId);
    setConsultTarget({ consultationId, tab: "tracking", nonce: Date.now() });
    setWorkspaceTab("consult");
    if (!project || project.id !== projectId) setActiveProjectId(null);
    setView("consult");
  };
  const assistantNavigate = (destination, projectId = null, section = null, focus = null) => {
    if (destination === "projects") { goHome(); return; }
    if (destination === "tasks") { openTasksPage("mine"); return; }
    if (destination === "discussion") { setTasksOpen(false); setDiscussionOpen(true); return; }
    if (destination === "library") { openAgencyLibrary(null, section || null, focus || null); return; }   // section : ouvre directement la bonne rubrique (ex. « prices » = Bibliothèque › DPGF › Prix)
    if (destination === "profile") { openSettings("account"); return; }
    if (projectId && projectId !== project?.id) { openProject(projectId); return; }
    navigateProject(destination);
  };
  // Clic sur une mention (ou une notification de discussion) : le panneau Discussion s'ouvre sur la conversation concernée, sans quitter la page en cours.
  openChatRef.current = (conversationId) => {
    setDiscussionOpen(true);
    setTeamIntent({ conversationId, nonce: Date.now() });
  };
  // COLLAB-04 : « Voir l’élément » depuis un fil : ouvre le projet (s’il ne l’est pas déjà), ferme le panneau et mène jusqu’à l’objet.
  const gotoThreadRef = useRef(null);
  gotoThreadRef.current = (detail) => { setDiscussionOpen(false); if (detail.projectId !== project?.id || !String(view).startsWith("project-")) openProject(detail.projectId); goToThreadObject(detail); };
  useEffect(() => { const go = (event) => gotoThreadRef.current?.(event.detail); window.addEventListener("calepin:goto-thread-object", go); return () => window.removeEventListener("calepin:goto-thread-object", go); }, []);
  // Depuis une discussion : ouvre MON CCTP directement sur sa page d'aperçu.
  const openPreview = (id) => {
    setLoadError("");
    setWorkspaceTab("cctp");
    setSelectionProjectId(null);
    setActiveProjectId(id);
    setFinalTarget(null);
    setView("preview");
    loadProject(id).catch((reason) => setLoadError(reason?.message || "Impossible de charger ce CCTP."));
  };
  // Bandeau d'appel vocal : un clic rouvre l'aperçu du CCTP de l'appel.
  const openPreviewRef = useRef(openPreview);
  openPreviewRef.current = openPreview;
  useEffect(() => {
    const onOpen = (event) => event.detail?.id && openPreviewRef.current(event.detail.id);
    window.addEventListener("cctp:open-preview", onOpen);
    return () => window.removeEventListener("cctp:open-preview", onOpen);
  }, []);
  // lien d'une notification push de consultation : ouvre directement la consultation et l'onglet concernés
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const consultationId = params.get("consultation-open");
    if (!consultationId) return;
    const wantedTab = params.get("tab") || "tracking"; // lu AVANT le nettoyage de l'adresse : la réponse du serveur arrive après
    apiFetch(`/consultations/${consultationId}`).then((detail) => {
      setConsultProjectId(detail.cctpId);
      setConsultTarget({ consultationId, tab: wantedTab, nonce: Date.now() });
      setWorkspaceTab("consult");
      setActiveProjectId(null);
      setView("consult");
    }).catch(() => {});
    params.delete("consultation-open"); params.delete("tab");
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);
  // lien d'un devis partagé (e-mail, push) : ouvre directement le devis
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const devisId = params.get("devis-open");
    if (!devisId) return;
    openDevis(devisId);
    params.delete("devis-open");
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (invitationOpenedRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const sharedCctpId = params.get("cctp");
    if (!sharedCctpId) return;
    invitationOpenedRef.current = true;
    const linkedComment = params.get("comment");
    if (linkedComment) setFocusCommentId(linkedComment);
    openPreview(sharedCctpId);
    params.delete("cctp"); params.delete("view"); params.delete("comment");
    const query = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);
  // Un clic sur une notification ouvre le CCTP et la discussion concernée
  const [quotesOpen, setQuotesOpen] = useState(null);
  const openDevis = (cctpId) => {
    setQuotesOpen({ cctpId, nonce: Date.now() });
    setWorkspaceTab("quotes");
    setActiveProjectId(null);
    setView("quotes");
  };
  const openNotification = (item) => {
    if (!item.read) notifications.markRead([item.id]);
    // COLLAB : une mention dans un fil contextualisé ouvre le bon projet, le bon module, surligne l’objet puis ouvre son fil
    if (item.target?.thread && item.cctpId) {
      const thread = item.target.thread;
      window.dispatchEvent(new CustomEvent("calepin:goto-thread-object", { detail: { projectId: item.cctpId, module: thread.module, entityType: thread.entityType, entityId: thread.entityId } }));
      setTimeout(() => { window.dispatchEvent(new CustomEvent("calepin:open-thread", { detail: { projectId: item.cctpId, module: thread.module, entityType: thread.entityType, entityId: thread.entityId, label: thread.label } })); window.dispatchEvent(new Event("cctp:open-discussion")); }, 2500);
      return;
    }
    if (item.kind === "devis_access") { openPreview(item.cctpId); return; }
    if (item.kind === "reading") { openProject(item.cctpId); setTimeout(() => navigateProjectRef.current?.("documents"), 0); return; }
    if (item.kind === "task_assigned") { setTasksOpen(true); return; }
    if (item.kind === "validation") { setCctpSection("library"); changeWorkspaceTab("cctp"); return; }
    if (item.kind === "permission_changed") { if (item.target?.devis) openDevis(item.cctpId); else openPreview(item.cctpId); return; }
    if (String(item.kind).startsWith("devis_")) { openDevis(item.cctpId); return; }
    if (item.kind === "consult") {
      setConsultProjectId(item.cctpId);
      // anciennes notifications sans onglet mémorisé : une question ou une réponse d'entreprise mène aux Échanges
      const legacyTab = /^Question de|a répondu à votre demande de précision/.test(item.excerpt || "") ? "exchanges" : /attribué/.test(item.excerpt || "") ? "award" : "tracking";
      setConsultTarget(item.target?.consultationId ? { consultationId: item.target.consultationId, tab: item.target.tab || legacyTab, nonce: Date.now() } : null);
      setWorkspaceTab("consult");
      setActiveProjectId(null);
      setView("consult");
      return;
    }
    setFocusCommentId(item.commentId ? `${item.commentId}:${Date.now()}` : null);
    openPreview(item.cctpId);
  };
  const [answerFocus, setAnswerFocus] = useState(null);
  const [finalTarget, setFinalTarget] = useState(null), [lotReload, setLotReload] = useState(0);
  /** CCTP-UX-08 : Lots de travaux / Rédaction / Document final. Le lot en cours reste le même d'une vue à l'autre. */
  const showView = (next, target = null) => {
    if (next === "documents") { navigateProject("documents"); return; }
    if (next === "assistant") { const id = target?.chapterId || (project.selected.includes(activeChapterId) ? activeChapterId : project.selected.find((one) => String(project.sections[one]?.content || "").trim()) || project.selected[0]); if (id) editChapter(id); return; }
    setPreviewCompare(null); setFinalTarget(next === "preview" ? target : null); setView(next); if (next === "draft") window.scrollTo({ top: 0 });
  };
  const editChapter = (id, focus = null) => {
    setAnswerFocus(focus);
    setActiveChapterId(id);
    setView("assistant");
  };
  // Comparer un lot depuis l'aperçu complet, puis revenir au même endroit. Le CCTP est relu avant : les autres ont pu y écrire en direct.
  const [previewCompare, setPreviewCompare] = useState(null);
  const compareFromPreview = async (chapterId, offset) => {
    await loadProject(project.id);
    setPreviewCompare({ chapterId, offset, open: true });
    editChapter(chapterId);
  };
  useEffect(() => { if (view !== "assistant" && view !== "preview") setPreviewCompare(null); }, [view]);
  const reorderChapters = async (fromIndex, toIndex) => {
    if (!project || toIndex < 0 || toIndex >= project.selected.length) return;
    const selected = [...project.selected];
    const [moved] = selected.splice(fromIndex, 1);
    selected.splice(toIndex, 0, moved);
    const sections = { ...project.sections };
    selected.forEach((id, index) => {
      if (sections[id]) sections[id] = renumberSection(sections[id], index + 1);
    });
    await updateProject(project.id, { selected, sections });
  };
  const removeChapter = async (id) => {
    if (!project || !project.selected.includes(id)) return;
    const selected = project.selected.filter((item) => item !== id);
    const sections = { ...project.sections };
    delete sections[id];
    selected.forEach((chapterId, index) => {
      if (sections[chapterId]) sections[chapterId] = renumberSection(sections[chapterId], index + 1);
    });
    await updateProject(project.id, { selected, sections });
  };
  if (loading)
    return <div className="api-state">Chargement de vos projets…</div>;
  return (
    <WorkspaceProvider user={user} realtime={realtime}>
    <LibraryRouteSync open={view === "projects" && cctpSection === "library"} onOpen={() => openAgencyLibrary()} />
    <MyTasksProvider user={user} realtime={realtime}>
    <div className="app">
      <Topbar
        projectName={project?.name}
        lotCount={project?.selected?.length || 0}
        activeTab={workspaceTab}
        onTabChange={changeWorkspaceTab}
        onHome={goHome}
        user={user}
        onLogout={onLogout}
        chatUnread={realtime.chatUnread || 0}
        tasksOpen={tasksOpen}
        discussionOpen={discussionOpen}
        onOpenTasks={() => { setDiscussionOpen(false); setTasksOpen((open) => !open); }}
        onOpenDiscussion={() => { setTasksOpen(false); setDiscussionOpen((open) => !open); }}
        onOpenSettings={openSettings}
        projectScope={projectScope}
        onOpenLibrary={() => openAgencyLibrary(project ? { projectId: project.id, chapterId: view === "assistant" ? activeChapterId : null } : null)}
        notifications={{ items: notifications.items, unread: notifications.unread, onOpen: openNotification, onMarkAllRead: () => notifications.markRead(null) }}
      />
      <InlinePersonalizationHost projectId={project?.id || activeProjectId} screen={`${view}:${activeChapterId || ""}`} />
      {projectReady && (["project-overview", "project-feasibility", "project-planning", "project-documents", "draft", "assistant", "preview"].includes(view) || (projectScope && ["quotes", "consult"].includes(view))) && <ProjectNav project={project} onOpenLibrary={() => openAgencyLibrary({ projectId: project.id, chapterId: view === "assistant" ? activeChapterId : null })} planningEnabled={planningEnabled} active={activeSection} pack={pack} tabState={packTabs} onTab={(section, tab) => setPackTabs((current) => ({ ...current, [section]: tab }))} onNavigate={navigateProject} onBack={() => changeWorkspaceTab("projects")}/>}
      <TasksPanel
        open={tasksOpen}
        onClose={() => setTasksOpen(false)}
        onSeeAll={() => openTasksPage("mine")}
        onOpenTask={(task) => openTasksPage("mine", task.id)}
      />
      <DiscussionPanel
        open={discussionOpen}
        onClose={() => setDiscussionOpen(false)}
        user={user}
        realtime={realtime}
        projects={projects}
        onImported={addProject}
        onOpenProject={openPreview}
        onOpenProjectChat={(id) => { window.__pendingProjectChat = id; setDiscussionOpen(false); openPreview(id); }}
        intent={teamIntent}
      />
      {(error || catalogError) && (
        <div className="api-state api-error">{error || catalogError}</div>
      )}
      {captureMode ? <button type="button" className="secondary" data-demo-capture-exit onClick={() => setCaptureProjectId(null)}>Quitter le mode capture</button>
        : <NotificationToasts toasts={notifications.toasts} onDismiss={notifications.dismissToast} onOpen={(toast) => { notifications.dismissToast(toast.id); openNotification(toast); }} />}
      <ShareToasts toasts={shareToasts} onDismiss={(id) => setShareToasts((items) => items.filter((item) => item.id !== id))} onOpen={(toast) => { setShareToasts((items) => items.filter((item) => item.id !== toast.id)); openProject(toast.cctpId); }} />
      <MentionToasts toasts={realtime.toasts} onOpen={(toast) => { realtime.dismissToast(toast.id); openChatRef.current?.(toast.conversationId); }} onDismiss={realtime.dismissToast} />
      {/* 1047 : la page Documents reste en mémoire pendant qu'on consulte un élément lié : filtres, sélections et position sont intacts au retour */}
      {(view === "project-documents" || keptDocs === activeProjectId) && projectReady && <PageErrorBoundary key={`docs:${activeProjectId}`}><Suspense fallback={<RouteLoader label="Ouverture de la page…" />}>
        <div hidden={view !== "project-documents"} data-kept-documents={view !== "project-documents" ? "" : undefined}><ProjectDocumentsPage project={project} onNavigate={navigateProject} onOpenWork={(chapterId, target) => { setWorkspaceTab("cctp"); editChapter(chapterId, target); }} initialFiles={docsStart?.projectId === project.id ? docsStart.files : null} startWith={docsStart && docsStart.projectId === project.id ? { label: { feasibility: "la Faisabilité", dpgf: "le DPGF", planning: "le Planning" }[docsStart.entry], onContinue: () => { const entry = docsStart.entry; setDocsStart(null); navigateProject(entry === "dpgf" ? "estimate" : entry); } } : null}/></div></Suspense></PageErrorBoundary>}
      {project && <ExactNavigation projectId={project.id} view={view} navigate={navigateProject} onKeep={setKeptDocs} openLot={(chapterId, target) => { setWorkspaceTab("cctp"); editChapter(chapterId, target); }} />}
      <PageErrorBoundary key={`${view}:${activeProjectId}:${activeChapterId}`} {...(view === "project-feasibility" ? { homeLabel: "Revenir à la Faisabilité", onHome: () => navigateProject("feasibility") } : view === "project-planning" ? { homeLabel: "Revenir au Planning", onHome: () => navigateProject("planning") } : view === "quotes" ? { homeLabel: "Revenir à la DPGF", onHome: () => navigateProject("estimate") } : { onHome: goHome })}>
      <Suspense fallback={<RouteLoader label="Ouverture de la page…" />}>
      {packShell && <PackShellPanel tab={packShell} project={project} />}
      {!packShell && packEngineTab && <PackEngineNote tab={packEngineTab} />}
      <div hidden={Boolean(packShell)} data-pack-engine>
      {view === "projects" && (<div className="cctp-home layout-portfolio" data-cctp-home>
        <div className="cctp-home-bar" data-cctp-subnav>
          {workspaceTab === "cctp" && cctpSection !== "library" && <HelpOnboarding topic="cctp" />}
          {/* 1079 : bouton « Bibliothèque agence » retiré de l’accueil ; accès conservé dans le menu de l’agence (en haut à droite). */}
        </div>
        {cctpSection === "library" ? <AgencyLibraryPage key={`${libraryStart || "default"}:${libraryFocus}`} initialFocus={libraryFocus} user={user} onOpenSettings={openSettings} insertContext={libraryReturn} onUseInCctp={useClauseInCctp} initialSection={libraryStart} backLabel={libraryBack ? "Retour au projet" : "Retour aux projets"} onBack={() => { const target = libraryBack; setLibraryBack(null); if (target) { setCctpSection("documents"); openProject(target); } else goHome(); }} /> : <><PersonalDocumentsPanel onImported={refresh} /><ProjectsPage
          projects={projects}
          onDemo={openDemo}
          getProgress={getProgress}
          portfolio={workspaceTab === "projects"}
          onNew={() => {
            setActiveProjectId(null);
            setSelectionProjectId(null);
            setView("new-entry");
          }}
          onOpen={openProject}
          onDelete={deleteProject}
          onArchive={archiveProject}
          folders={folders}
          onCreateFolder={addFolder}
          onRenameFolder={editFolder}
          onDeleteFolder={removeFolder}
          onPatch={patchProject}
          onImport={importAndOpen}
          onRefresh={refreshQuiet}
        /></>}
      </div>)}
      {view === "project-overview" && projectReady && <ProjectOverviewPage project={project} progress={getProgress(project)} onNavigate={navigateProject} onOpenLot={editChapter} onCapture={(target) => {
        setCaptureProjectId(project.id);
        setCaptureTarget(target || null);
        if (target === "cctp") setView("preview");
        else if (target) navigateProject(target);
      }} planningEnabled={planningEnabled}/>} 
      {view === "project-feasibility" && projectReady && <FeasibilityPage project={project} onNavigate={navigateProject}/>} 
      {view === "project-planning" && projectReady && planningEnabled && <PlanningPage key={project.id} project={project} onNavigate={navigateProject}/>}
      {view === "consult" && <ConsultationsPage key={`${consultProjectId}-${consultTarget?.nonce || 0}`} initialProjectId={consultProjectId} target={consultTarget} projects={projects.filter((item) => !item.archived)} />}
      {view === "quotes" && (
        <QuotesPage
          projectScope={projectScope}
          user={user}
          onOpenSettings={openSettings}
          onRefresh={refreshQuiet}
          openRequest={quotesOpen}
          folders={folders}
          onCreateFolder={addFolder}
          onRenameFolder={editFolder}
          onDeleteFolder={removeFolder}
          projects={projects.filter((item) => !item.archived)}
          onOpenCctp={(id) => {
            setWorkspaceTab("cctp");
            openProject(id);
          }}
          onOpenWork={(id, chapterId, target) => {
            setLoadError("");
            setWorkspaceTab("cctp");
            setActiveProjectId(id);
            setView("draft");
            loadProject(id).then(() => editChapter(chapterId, target)).catch((reason) => setLoadError(reason?.message || "Impossible de charger ce CCTP."));
          }}
        />
      )}
      {projectLoading && (
        loadError ? (
          <div className="api-state api-error" role="alert" data-project-load-error>
            {loadError} <button onClick={goHome}>Retour à mes CCTP</button>
          </div>
        ) : (
          <RouteLoader label="Chargement du CCTP…" />
        )
      )}
      {view === "profile" && <ProfilePage user={user} initialSection={settingsSection.id} sectionNonce={settingsSection.nonce} />}
      {view === "tasks" && <TasksPage key={tasksFocus?.nonce || 0} user={user} projects={projects} initialScope={tasksScope} focusTaskId={tasksFocus?.id || null} />}
      {view === "new-entry" && (
        <NewProjectEntry
          planningEnabled={planningEnabled}
          onImport={importAndOpen}
          onExample={openDemo}
          onCancel={goHome}
          onChoose={async (entry, name, mode = "EMPTY", files = []) => {
            if (entry === "cctp") {
              // PARCOURS-CCTP-01 : « commencer par le CCTP » crée le projet avec son nom puis ouvre le module CCTP (choix du premier lot) ; avec « À partir de documents », les documents du projet d'abord. L'import d'un CCTP existant n'est jamais imposé.
              const createdCctp = await createProject(name, [], { initialModule: "cctp", creationMode: mode });
              try { localStorage.setItem(`calepin.lastModule.${createdCctp.id}`, "cctp"); } catch { /* stockage indisponible */ }
              openProject(createdCctp.id);
              if (mode === "FROM_DOCUMENTS") { setDocsStart({ projectId: createdCctp.id, entry, files }); setView("project-documents"); return; }
              setSelectionProjectId(createdCctp.id); setView("select"); return;
            }
            const created = await createProject(name, [], { initialModule: entry, creationMode: mode }); // initial_module et project_creation_mode : deux propriétés distinctes, jamais un type de projet
            if (entry === "feasibility") await apiFetch(`/cctps/${created.id}/feasibility`, { method: "POST", body: JSON.stringify({}) });
            try { localStorage.setItem(`calepin.lastModule.${created.id}`, entry); } catch { /* stockage indisponible */ }
            openProject(created.id);
            if (mode === "FROM_DOCUMENTS") { setDocsStart({ projectId: created.id, entry, files }); setView("project-documents"); return; } // les documents d'abord (référentiel unique), puis le module choisi
            setView(entry === "feasibility" ? "project-feasibility" : entry === "planning" ? "project-planning" : "quotes");
            if (entry === "dpgf") { setQuotesOpen({ cctpId: created.id, nonce: Date.now() }); setWorkspaceTab("quotes"); }
          }}
        />
      )}
      {view === "select" && (
        <SelectionPage
          initial={selectionProject}
          lotsOnly={Boolean(selectionProject)}
          onCancel={selectionProject ? () => { setSelectionProjectId(null); setView("draft"); } : goHome}
          onSubmit={submitSelection}
        />
      )}
      {view === "draft" && projectReady && (
        <DraftPage
          onProjectChanged={() => loadProject(project.id)}
          project={project}
          projects={projects}
          progress={getProgress(project)}
          getProgress={getProgress}
          onEdit={(id) => editChapter(id)}
          onOpenDocuments={(conflict) => (conflict === true ? openDocumentConflict() : navigateProject("documents"))}
          onOpenGeneralInfo={(fieldKey) => openTarget({ module: "field", fieldKey: fieldKey || "project_nature" })}
          onOpenDocuments={(conflict) => (conflict === true ? openDocumentConflict() : navigateProject("documents"))}
          onImportCctp={importAndOpen}
          onArchive={(id, archived) => { archiveProject(id, archived).then(() => changeWorkspaceTab("projects")); }}
          onConsult={() => {
            setConsultProjectId(project.id);
            setWorkspaceTab("consult");
            setActiveProjectId(null);
            setView("consult");
          }}
          onModify={() => {
            setSelectionProjectId(project.id);
            setView("select");
          }}
          onNew={() => {
            setActiveProjectId(null);
            setSelectionProjectId(null);
            setView("new-entry");
          }}
          onOpen={openProject}
          onPreview={() => showView("preview")}
          onWrite={() => showView("assistant")}
          onReorder={reorderChapters}
          onRemoveLot={removeChapter}
          onInlineSave={(changes) => updateProject(project.id, changes)}
        />
      )}
      {view === "preview" && projectReady && (
        <DocumentEditorPage
          project={project}
          focusCommentId={focusCommentId}
          onEditAnswer={(chapterId, target) => { setPreviewCompare(null); editChapter(chapterId, target); }}
          readOnly={project.accessRole === "read"}
          onCompare={compareFromPreview}
          returnTo={previewCompare}
          target={finalTarget}
          onView={showView}
          onEditWork={(chapterId, target) => { setPreviewCompare(null); editChapter(chapterId, target); }}
          onUnavailable={setUnavailableChapter}
          onSave={(name, sections) =>
            updateProject(project.id, { name, sections })
          }
        />
      )}
      {view === "assistant" && projectReady && (
        <AssistantPage
          key={lotReload}
          accessRole={project.accessRole}
          lots={project.selected.map((id) => ({ id, title: project.sections[id]?.customTitle || chapters.find((c) => c.id === id)?.title || id }))}
          onView={showView}
          onChangeLot={(id) => editChapter(id)}
          onReload={async () => { await loadProject(project.id); setAnswerFocus(null); setLotReload((n) => n + 1); }}
          userEmail={user?.email}
          pendingClause={pendingClause}
          onClauseConsumed={() => setPendingClause(null)}
          onOpenLibrary={(section) => openAgencyLibrary({ projectId: project.id, chapterId: activeChapterId }, typeof section === "string" ? section : null)}
          initialFocus={answerFocus}
          startComparison={Boolean(previewCompare?.open && previewCompare.chapterId === activeChapterId)}
          onComparisonClosed={() => { setPreviewCompare((current) => ({ ...current, open: false })); setView("preview"); }}
          projectId={project.id}
          projectName={project.name}
          projectInfo={project.sections?.__document}
          chapter={chapters.find((c) => c.id === activeChapterId)}
          chapterNumber={project.selected.indexOf(activeChapterId) + 1}
          existing={project.sections[activeChapterId]}
          onBack={() => setView("draft")}
          onSave={async (section, { baseHtml = null } = {}) => {
            await saveSection(project.id, activeChapterId, section, baseHtml);
          }}
        />
      )}
      </div>
      </Suspense>
      </PageErrorBoundary>
      {collaborativeView && project && <CctpAccessPanel project={project} presence={presence} currentEmail={user.email} currentLocation={presenceLocation} editingNow={view === "assistant" || view === "preview"}/>}
      {unavailableChapter && (
        <AiUnavailableModal
          chapter={unavailableChapter}
          onClose={() => setUnavailableChapter(null)}
        />
      )}
      <CommandPalette />
      {!captureMode && <SiteAssistant project={projectReady ? project : null} view={view === "projects" && cctpSection === "library" ? "library" : view} chapterId={view === "assistant" ? activeChapterId : null} onRemoveLot={projectReady ? removeChapter : null} onOpenLot={projectReady ? (lotId) => editChapter(lotId) : null} onOpenConsultation={openConsultationFromAssistant} onNavigate={assistantNavigate} onRefresh={refreshQuiet} />}
    </div>
    </MyTasksProvider>
    </WorkspaceProvider>
  );
}


/** Route globale de la Bibliothèque agence : `#/agencies/:agencyId/library` (jamais rattachée à un projet). L'identifiant est toujours celui de l'agence ACTIVE : changer d'agence change la bibliothèque affichée. */
function LibraryRouteSync({ open, onOpen }) {
  const { active, loading } = useWorkspaces();
  const agencyId = active?.id, opening = useRef(false);
  useEffect(() => { // lien direct / rechargement : /agencies/:id/library ouvre la bibliothèque de l'agence active
    if (loading || !agencyId) return;
    if (!open && /^#\/agencies\/[^/]+\/library/.test(window.location.hash)) { opening.current = true; onOpen(); }
  }, [loading, agencyId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!agencyId) return;
    const target = `#/agencies/${agencyId}/library`;
    if (open) { opening.current = false; if (window.location.hash !== target) window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}${target}`); return; }
    if (!opening.current && window.location.hash.startsWith("#/agencies/")) window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}`);
  }, [open, agencyId]);
  return null;
}
