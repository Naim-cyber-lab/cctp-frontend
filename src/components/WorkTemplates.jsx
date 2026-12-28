import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, Clock3, Copy, Eye, MoreHorizontal, Pencil, Plus, Search, Upload, X } from "lucide-react";
import { archiveWorkTemplate, createWorkTemplate, getAgencyHistory, getQuestionnaireCatalog, getWorkTemplate, ignoreHistoryWork, importWorkTemplates, listWorkTemplates, restoreWorkTemplate } from "../api/client";
import { chapters } from "../data/chapters";
import { answerText } from "./AnswerField";
import { modelEntry } from "./PastWorks";
import { WorkSheet } from "./WorkSheet";
import { WorkToCheck } from "./WorkToCheck";
import { WorkTemplateEditor } from "./WorkTemplateEditor";
import "../consultations.css";
import "../library.css";

const lotTitle = (id) => chapters.find((item) => item.id === id)?.title || `Lot ${id}`;
const day = (value) => new Date(value).toLocaleDateString("fr-FR");
const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word, many = `${word}s`) => `${n} ${n > 1 ? many : word}`;
const PAGE = 20;
/** Caractéristiques qui distinguent deux ouvrages, dans l'ordre où un architecte les cherche. */
const MAIN = [/type d.ouvrage|type de (cloison|doublage|plafond)|système/i, /épaisseur/i, /isolant|isolation/i, /acoustique|\bdB\b|affaiblissement/i, /feu|\bEI\b/i, /parement|plaque/i, /hauteur/i];
export function mainFacts(item, questions, max = 4) {
  const rows = (item.answers || []).map((row) => ({ label: questions.get(row.questionId)?.label || "", text: answerText(row.value).trim(), id: row.questionId })).filter((row) => row.id !== "Q-W01" && row.text && row.text.length <= 45 && !/^(oui|non|sans objet|à confirmer|non concerné)/i.test(row.text));
  const ranked = MAIN.flatMap((wanted) => rows.filter((row) => wanted.test(row.label)));
  return [...new Set([...ranked, ...rows].map((row) => row.text))].filter((text) => !fold(item.name).includes(fold(text))).slice(0, max);
}
const who = (email) => String(email || "").split("@")[0];

/** Bibliothèque agence › CCTP › Mes ouvrages (LIB-UX-15) : les ouvrages lus dans les anciens CCTP et les ouvrages validés dans une seule liste. Valider change le statut, rien n'est copié ailleurs. */
export function WorkTemplates({ openId = "", start = null, onImport }) {
  const [filters, setFilters] = useState({ lotId: "" }), [family, setFamily] = useState(""), [tab, setTab] = useState(start?.tab || "all"), [doc, setDoc] = useState(start?.doc || ""), [limit, setLimit] = useState(PAGE);
  const [found, setFound] = useState(null), [catalog, setCatalog] = useState([]), [picked, setPicked] = useState([]), [report, setReport] = useState(null), alive = useRef(true);
  const [query, setQuery] = useState(""), [sheet, setSheet] = useState(openId), [editing, setEditing] = useState(false);
  const show = (id, edit = false) => { setEditing(edit); setSheet(id); };
  useEffect(() => { setSheet(openId); }, [openId]);
  const [state, setState] = useState({ loading: true, templates: [], canManage: false, error: "" });
  const [menu, setMenu] = useState(null);
  const [history, setHistory] = useState(null);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await listWorkTemplates({ status: "ALL" });
      setState({ loading: false, templates: data.templates || [], canManage: Boolean(data.canManage), error: "" });
    } catch (reason) { setState((current) => ({ ...current, loading: false, error: reason.message })); }
  }, []);
  useEffect(() => { load(); }, [load]);
  // ouvrages lus dans les anciens CCTP : la liste reste utilisable s'ils ne peuvent pas être chargés
  const loadFound = useCallback(() => getAgencyHistory().then((value) => { if (alive.current) setFound(value); }, () => { if (alive.current) setFound((now) => now || { works: [], documents: [], canManage: false }); }), []);
  useEffect(() => { alive.current = true; loadFound(); getQuestionnaireCatalog().then((value) => alive.current && setCatalog(value.questions || [])).catch(() => {}); return () => { alive.current = false; }; }, [loadFound]);
  const questions = useMemo(() => new Map(catalog.map((question) => [question.id, question])), [catalog]);
  const decide = async (work, message) => { setBusy(true); setReport(null); setState((current) => ({ ...current, error: "" })); try { const result = await work(); await Promise.all([load(), loadFound()]); if (alive.current) { setPicked([]); setReport(message(result)); } } catch (reason) { if (alive.current) setState((current) => ({ ...current, error: reason.message || "L’action n’a pas abouti." })); } finally { if (alive.current) setBusy(false); } };
  const saveWorks = (works) => decide(() => importWorkTemplates(works), (result) => ({ saved: result.saved, already: result.already.length, ask: result.ask.length }));
  const ignore = (work, ignored) => decide(() => ignoreHistoryWork(work.key, [...new Set(work.versions.map((version) => version.source.id))], ignored), () => ({ text: ignored ? `« ${work.name} » est ignoré. Vous le retrouvez dans « Archivés et ignorés ».` : `« ${work.name} » est de nouveau à vérifier.` }));
  useEffect(() => {
    if (!menu) return undefined;
    const close = (event) => { if (!event.target.closest("[data-template-menu], [data-template-menu-button]")) setMenu(null); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);

  const act = async (action) => {
    setBusy(true); setMenu(null);
    try { await action(); await Promise.all([load(), loadFound()]); } catch (reason) { setState((current) => ({ ...current, error: reason.message })); } finally { setBusy(false); }
  };
  const duplicate = (item) => act(async () => {
    await createWorkTemplate({ name: `${item.name} (copie)`, description: item.description, lotId: item.lotId, workFamily: item.workFamily, workType: item.workType, questionnaireVersion: item.questionnaireVersion, answers: item.answers.map(({ questionId, value, metadata }) => ({ questionId, value, metadata })), ...(item.origin?.texts ? { texts: item.origin.texts } : {}) });
  });
  const openHistory = async (item) => {
    setMenu(null);
    try { setHistory({ item, versions: (await getWorkTemplate(item.id)).versions || [] }); } catch (reason) { setState((current) => ({ ...current, error: reason.message })); }
  };
  const words = fold(query).split(/\s+/).filter(Boolean), works = found?.works || [];
  const fits = (work) => (!filters.lotId || filters.lotId === "06") && (!family || work.familyLabel === family) && (!doc || work.versions.some((version) => version.source.id === doc)) && words.every((word) => fold(`${work.name} ${work.familyLabel} ${work.versions.map((version) => `${version.source.title} ${version.text}`).join(" ")}`).includes(word));
  // la recherche porte aussi sur les réponses : « 98/48 », « EI 60 », « laine minérale »
  const said = (item) => fold(`${item.name} ${item.description || ""} ${item.workFamily} ${item.workType || ""} ${lotTitle(item.lotId)} ${(item.answers || []).map((row) => `${questions.get(row.questionId)?.label || ""} ${answerText(row.value)}`).join(" ")}`);
  const mine = state.templates.filter((item) => (!filters.lotId || item.lotId === filters.lotId) && words.every((word) => said(item).includes(word)) && (!family || item.workFamily === family) && (!doc || (item.origin?.sources || []).some((row) => row.id === doc)));
  const toCheck = works.filter((work) => work.status === "TO_CHECK" && fits(work)), ignored = works.filter((work) => work.status === "IGNORED" && fits(work)), valid = mine.filter((item) => item.status === "ACTIVE"), archived = mine.filter((item) => item.status !== "ACTIVE");
  const families = [...new Set([...state.templates.map((item) => item.workFamily), ...works.map((work) => work.familyLabel), ...(family ? [family] : [])])].filter(Boolean).sort((a, b) => a.localeCompare(b, "fr")), documents = (found?.documents || []).filter((item) => item.kind === "DOCUMENT" && item.works > 0);
  const easy = toCheck.filter((work) => !work.near), chosen = easy.filter((work) => picked.includes(work.key)), checks = ["all", "check"].includes(tab) ? toCheck : [], rows = tab === "check" ? [] : tab === "archived" ? archived : valid, shownChecks = checks.slice(0, limit), shownRows = rows.slice(0, Math.max(0, limit - shownChecks.length));
  const open = (next) => { setTab(next); setLimit(PAGE); setPicked([]); };
  const filtered = Boolean(query || filters.lotId || family || doc);

  const creator = <button type="button" className="lib-main" data-agency-type-create disabled={!state.canManage} title={state.canManage ? "" : "Réservé aux administrateurs et aux membres autorisés à gérer la bibliothèque."} onClick={() => setCreating(true)}><Plus size={16} /> Créer un ouvrage</button>;
  const importer = onImport && <button type="button" data-types-import title="Importer vos anciens CCTP" onClick={onImport}><Upload size={16} /> Importer</button>;
  const historyModal = history && <div className="consult-modal-backdrop" data-template-history-modal onMouseDown={(event) => event.target === event.currentTarget && setHistory(null)}>
      <div className="consult-modal" role="dialog" aria-label={`Historique de ${history.item.name}`}>
        <h3>Historique · {history.item.name}</h3>
        {history.item.origin && <div className="template-origin" data-template-origin-detail>
          {history.item.origin.sources?.length > 0 && <p><b>Documents d’origine :</b> {history.item.origin.sources.map((row) => [row.title, row.article && `article ${row.article}`, row.page && `page ${row.page}`].filter(Boolean).join(", ")).join(" ; ")}</p>}
          {history.item.origin.validatedAt && <p><b>Enregistré le</b> {day(history.item.origin.validatedAt)}</p>}
          {history.item.origin.project?.location && <p><b>Emplacement dans l’ancien projet</b> (jamais repris) : {history.item.origin.project.location}</p>}
          {history.item.origin.text && <details><summary>Texte d’origine</summary><p className="template-origin-text">{history.item.origin.text}</p></details>}</div>}
        <ul className="template-versions">{history.versions.map((version) => <li key={version.id}><b>Version {version.versionNumber}</b><span>{day(version.createdAt)}{version.createdBy ? ` · ${who(version.createdBy)}` : ""}</span><small>{version.changeNote || `${version.answerCount} réponse${version.answerCount > 1 ? "s" : ""}`}</small></li>)}</ul>
        <div className="consult-buttons"><button type="button" data-template-history-close onClick={() => setHistory(null)}><X size={14} /> Fermer</button></div>
      </div>
    </div>;

  if (sheet) return <><WorkSheet key={sheet} id={sheet} startEditing={editing} onBack={() => { setSheet(""); load(); loadFound(); }} onHistory={openHistory} onDuplicate={async (item) => { await duplicate(item); setSheet(""); }} onChanged={loadFound} onArchive={async (item) => { await act(() => archiveWorkTemplate(item.id)); setSheet(""); }} onRestore={async (item) => { await act(() => restoreWorkTemplate(item.id)); setSheet(""); }} />{historyModal}</>;
  return <section className="settings-section work-templates" data-agency-types data-work-templates>
    <header className="lib work-head"><h2>Mes ouvrages {!state.loading && <span className="lib-status" data-template-count>{toCheck.length + valid.length}</span>}</h2>{!state.loading && <div className="lib-actions">{importer}{creator}</div>}</header>
    {state.error && <div className="login-error" role="alert">{state.error}</div>}
    {state.loading ? <p className="panel-empty">Chargement…</p> : state.templates.length === 0 && !works.length && !filtered ? <div data-agency-types-empty>
      <p><b>Enregistrez les solutions techniques que votre agence utilise régulièrement.</b></p>
      <p>Un modèle d’ouvrage permet de préremplir le questionnaire d’un futur projet tout en conservant les contrôles et règles métier. Vous pourrez également enregistrer un ouvrage directement depuis un CCTP.</p>
      {!state.canManage && <p><small data-agency-types-soon>La création est réservée aux gestionnaires de la bibliothèque.</small></p>}
    </div> : <>
      <div className="lib work-list" data-work-list>
      <div className="lib-tabs" role="tablist" aria-label="Mes ouvrages">{[["all", `Tous (${toCheck.length + valid.length})`], ["check", `À vérifier (${toCheck.length})`], ["valid", `Validés (${valid.length})`], ["archived", `Archivés et ignorés (${archived.length + ignored.length})`]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} data-template-tab={key} onClick={() => open(key)}>{label}</button>)}</div>
      <div className="lib-filters" data-template-filters>
        <label><span>Recherche</span><span className="lib-search"><Search size={16} aria-hidden="true" /><input type="search" data-template-search value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE); }} placeholder="Nom, épaisseur, isolant…" aria-label="Rechercher un ouvrage" /></span></label>
        <label><span>Lot</span><select data-template-lot aria-label="Lot" value={filters.lotId} onChange={(event) => setFilters({ lotId: event.target.value })}><option value="">Tous</option>{chapters.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
        <label><span>Famille</span><select data-template-family aria-label="Famille d’ouvrage" value={family} onChange={(event) => setFamily(event.target.value)}><option value="">Toutes</option>{families.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
        {documents.length > 0 && <label><span>Document</span><select data-template-document aria-label="Document d’origine" value={doc} onChange={(event) => setDoc(event.target.value)}><option value="">Tous</option>{documents.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}
      </div>
      <div aria-live="polite">{report && <p className="lib-done" data-history-report>{report.text || [report.saved.length > 0 && `${plural(report.saved.length, "ouvrage validé", "ouvrages validés")}. Vous pouvez ${report.saved.length > 1 ? "les" : "le"} reprendre dans vos projets.`, report.already > 0 && `${plural(report.already, "ouvrage était", "ouvrages étaient")} déjà dans votre bibliothèque : la source a été ajoutée.`, report.ask > 0 && `${plural(report.ask, "ouvrage ressemble", "ouvrages ressemblent")} à un ouvrage existant : choisissez dans la liste.`].filter(Boolean).join(" ")} {report.saved?.length > 0 && <button type="button" data-history-see onClick={() => show(report.saved[0])}>Voir l’ouvrage</button>}</p>}</div>
      {checks.length > 0 && found.canManage && easy.length > 1 && <div className="lib-bulk"><label><input type="checkbox" data-history-pick-all checked={chosen.length === easy.length} onChange={(event) => setPicked(event.target.checked ? easy.map((work) => work.key) : [])} /> Sélectionner les ouvrages à vérifier</label><button type="button" className="lib-main" data-history-save-picked disabled={busy || !chosen.length} onClick={() => saveWorks(chosen.map((work) => modelEntry(work)))}>{chosen.length ? `Valider ${plural(chosen.length, "ouvrage")}` : "Valider la sélection"}</button><small>Les informations encore à vérifier ne sont pas gardées avec la sélection.</small></div>}
      {checks.length > 0 && !found.canManage && <p className="lib-hint">Seul un gestionnaire de la bibliothèque peut valider ces ouvrages.</p>}
      {shownChecks.length > 0 && <ul className="lib-cards">{shownChecks.map((work) => <WorkToCheck key={work.key} work={work} questions={questions} canManage={found.canManage} busy={busy} picked={picked.includes(work.key)} onPick={() => setPicked(picked.includes(work.key) ? picked.filter((key) => key !== work.key) : [...picked, work.key])} onSave={saveWorks} onIgnore={() => ignore(work, true)} />)}</ul>}
      {tab === "archived" && ignored.length > 0 && <ul className="lib-list" data-history-ignored>{ignored.map((work) => <li key={work.key}><div><b>{work.name}</b><p>{work.familyLabel}, {work.versions[0].source.title}</p></div><span className="lib-status">Ignoré</span>{found.canManage && <button type="button" data-history-restore disabled={busy} onClick={() => ignore(work, false)}>Remettre à vérifier</button>}</li>)}</ul>}
      {!found && <p className="lib-hint">Lecture de vos anciens CCTP…</p>}
      {!checks.length && !rows.length && !(tab === "archived" && ignored.length) && <p className="lib-empty" data-template-none>{filtered ? "Aucun ouvrage ne correspond à votre recherche." : tab === "check" ? "Tout est vérifié." : tab === "archived" ? "Aucun ouvrage archivé ni ignoré." : "Aucun ouvrage validé pour l’instant."}</p>}
      </div>
      {shownRows.length > 0 && <ul className="template-list" data-template-list>
        {shownRows.map((item) => <li key={item.id} className={item.status === "ARCHIVED" ? "archived" : ""} data-template={item.id}>
          <div className="template-main"><b><button type="button" className="template-open" data-template-open={item.id} onClick={() => show(item.id)}>{item.name}</button></b><span>{lotTitle(item.lotId)} · {item.workFamily}{item.workType ? ` · ${item.workType}` : ""}</span>
            {mainFacts(item, questions).length > 0 && <span className="template-facts" data-template-facts>{mainFacts(item, questions).join(" · ")}</span>}
            <small>{plural((item.answers || []).length, "réponse enregistrée", "réponses enregistrées")} · Version {item.versionNumber || 1} · Modifié le {day(item.updatedAt)}{item.updatedBy ? ` par ${who(item.updatedBy)}` : ""}</small></div>
          <em className={`template-status ${item.status === "ACTIVE" ? "active" : "archived"}`} data-template-status-badge>{item.status === "ACTIVE" ? "Validé" : "Archivé"}</em>
          <div className="template-actions"><button type="button" aria-label={`Consulter ${item.name}`} title="Consulter" data-template-see={item.id} onClick={() => show(item.id)}><Eye size={17} /></button>{state.canManage && item.status === "ACTIVE" && <button type="button" aria-label={`Modifier ${item.name}`} title="Modifier" data-template-edit={item.id} onClick={() => show(item.id, true)}><Pencil size={16} /></button>}<button type="button" aria-label={`Actions pour ${item.name}`} aria-haspopup="menu" data-template-menu-button={item.id} onClick={() => setMenu(menu === item.id ? null : item.id)}><MoreHorizontal size={17} /></button>
            {menu === item.id && <div className="sel-bar-menu template-menu" role="menu" data-template-menu>
              {state.canManage && <button type="button" role="menuitem" data-template-duplicate disabled={busy} onClick={() => duplicate(item)}><Copy size={14} /> Dupliquer</button>}
              <button type="button" role="menuitem" data-template-history onClick={() => openHistory(item)}><Clock3 size={14} /> Voir l’historique</button>
              {state.canManage && (item.status === "ACTIVE"
                ? <button type="button" role="menuitem" data-template-archive disabled={busy} onClick={() => act(() => archiveWorkTemplate(item.id))}><Archive size={14} /> Archiver</button>
                : <button type="button" role="menuitem" data-template-restore disabled={busy} onClick={() => act(() => restoreWorkTemplate(item.id))}><Archive size={14} /> Restaurer</button>)}
            </div>}
          </div>
        </li>)}
      </ul>}
      {checks.length + rows.length > limit && <p className="lib"><button type="button" data-work-more onClick={() => setLimit(limit + PAGE)}>Afficher la suite</button></p>}
    </>}
    {creating && <WorkTemplateEditor onClose={() => setCreating(false)} onSaved={() => { setCreating(false); setFilters({ lotId: "" }); setFamily(""); setDoc(""); open("all"); setQuery(""); load(); }} />}
    {historyModal}
  </section>;
}
