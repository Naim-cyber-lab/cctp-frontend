import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, FolderOpen, Plus, Search, Star, Upload, X } from "lucide-react";
import { getPastWorks, importWorkTemplates } from "../api/client";
import { droppedFiles, useReferenceImport } from "../hooks/useReferenceImport";
import { ImportProgress } from "./ImportProgress";
import { joinLines } from "../utils/insertPastWork";
import "../past-works.css";

const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
const FEW = 30;
const telling = (version) => version.answers.filter((row) => !LONG.has(row.questionId)).map((row) => row.text).filter((text) => !/^(oui|non)$/i.test(text) && text.length < 60).slice(0, 4);

const LONG = new Set(["Q-PERF01", "Q-W05", "Q-W06", "Q-CPL01"]);
const FAVORITES = "calepin.ouvrages.favoris";
const readFavorites = () => { try { return JSON.parse(localStorage.getItem(FAVORITES) || "[]"); } catch { return []; } };
const proofText = (proof) => [proof?.excerpt && `« ${proof.excerpt.length > 150 ? `${proof.excerpt.slice(0, 150)}…` : proof.excerpt} »`, proof?.page && `page ${proof.page}`].filter(Boolean).join(", ");
const sourceOf = (version) => ({ type: version.source.type, id: version.source.id, title: version.source.title, page: version.page, article: version.article, updatedAt: version.source.updatedAt });
const sizeOf = (work) => work.versions.length > 1 && work.versions.slice(1).every((version) => version.change?.relation === "IDENTICAL");

/** Ouvrage lu dans un ancien CCTP → modèle à enregistrer ; toutes les sources du même ouvrage sont gardées. */
export function modelEntry(work, version = work.versions[0]) {
  const alike = work.versions.filter((one) => one === version || (version === work.versions[0] && one.change?.relation === "IDENTICAL"));
  return { name: version.title.slice(0, 160), workFamily: work.familyLabel, family: work.family, text: version.text.slice(0, 30000), location: (version.location || "").slice(0, 2000), sources: alike.map(sourceOf),
    answers: version.answers.map(({ questionId, value, proof }) => ({ questionId, value, ...(proof ? { metadata: { proof } } : {}) })) };
}

/** Ouvrages de l'agence : ses modèles, puis ceux décrits dans les anciens CCTP. `use` : « answers » (questionnaire) ou « text » (page de rédaction). `taken` : noms des ouvrages déjà créés. `onPick` reçoit [{ work, version }]. */
export function PastWorks({ cctpId, use, onPick, taken = [], families: kinds = [] }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [again, setAgain] = useState(0);
  const [query, setQuery] = useState(""), [family, setFamily] = useState(""), [open, setOpen] = useState(""), [turns, setTurns] = useState({}), [all, setAll] = useState(false), [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState([]), [asks, setAsks] = useState([]), [report, setReport] = useState(null), [dragging, setDragging] = useState(false);
  const [sort, setSort] = useState(""), [favorites, setFavorites] = useState(readFavorites), [kindOf, setKindOf] = useState({}), [saved, setSaved] = useState("");
  const star = (key) => { const next = favorites.includes(key) ? favorites.filter((one) => one !== key) : [...favorites, key]; setFavorites(next); try { localStorage.setItem(FAVORITES, JSON.stringify(next)); } catch { /* stockage indisponible */ } };
  const picker = useRef(null), folder = useRef(null), alive = useRef(true), known = useRef(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    let current = true;
    setError("");
    getPastWorks(cctpId).then((value) => current && setData(value), (reason) => current && setError(reason.message || "La liste n’a pas pu être chargée."));
    return () => { current = false; };
  }, [cctpId, again]);
  // dans la page, seul un ouvrage dont on a le texte peut être inséré
  const works = useMemo(() => (data?.works || []).map((work) => ({ ...work, versions: use === "text" ? work.versions.filter((version) => version.text) : work.versions })).filter((work) => work.versions.length)
    .sort((a, b) => Number(Boolean(b.template)) - Number(Boolean(a.template)) || (use === "answers" ? Number(b.versions.some((version) => version.answers.length)) - Number(a.versions.some((version) => version.answers.length)) : 0)), [data, use]);
  const families = useMemo(() => [...new Map(works.map((work) => [work.family, work.familyLabel])).entries()].sort((a, b) => a[1].localeCompare(b[1], "fr")), [works]);
  const list = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    const kept = works.filter((work) => (!family || work.family === family) && (sort !== "favorites" || favorites.includes(work.key)) && (sort !== "recent" || work.lastUsed) && (sort !== "most" || work.uses) && words.every((word) => work.versions.some((version) => fold(`${work.name} ${work.familyLabel} ${version.source.title} ${version.answers.map((row) => row.text).join(" ")} ${version.text} ${(work.aliases || []).join(" ")}`).includes(word))));
    if (sort === "recent") kept.sort((a, b) => String(b.lastUsed).localeCompare(String(a.lastUsed)));
    if (sort === "most") kept.sort((a, b) => b.uses - a.uses);
    return kept;
  }, [works, query, family, sort, favorites]);
  const versionOf = (work) => work.versions[(turns[work.key] || 0) % work.versions.length];
  const pick = async (picked) => {
    setBusy(true); setError("");
    try { await onPick(picked.map((work) => ({ work: { ...work, family: work.family || kindOf[work.key] }, version: versionOf(work) }))); } catch (reason) { if (alive.current) setError(reason.message || "L’ouvrage n’a pas pu être repris."); } finally { if (alive.current) setBusy(false); }
  };
  // enregistrer sans toucher à l'ancien CCTP : identique = une source de plus, différent = variante, impossible à départager = question posée
  const saveModels = async (items) => {
    setBusy(true); setError(""); setSaved("");
    try {
      const result = await importWorkTemplates(items.map(({ entry }) => entry));
      const value = await getPastWorks(cctpId);
      if (!alive.current) return;
      const added = result.saved.length, already = result.already.length;
      setData(value); setChosen([]);
      setAsks(result.ask.map((row) => ({ ...row, entry: items.find(({ entry }) => entry.name === row.name).entry })));
      setSaved([added && `${added > 1 ? `${added} modèles enregistrés` : "1 modèle enregistré"} dans la bibliothèque de l’agence`, already && `${already} déjà enregistré${already > 1 ? "s" : ""} à l’identique`].filter(Boolean).join(", "));
    } catch (reason) { if (alive.current) setError(reason.message || "Le modèle n’a pas pu être enregistré."); }
    finally { if (alive.current) setBusy(false); }
  };
  const modelOf = (work) => ({ entry: modelEntry(work, versionOf(work)) });
  const decide = (ask, decision) => { setAsks(asks.filter((one) => one !== ask)); saveModels([{ entry: { ...ask.entry, decision, templateId: ask.templateId } }]); };
  const picks = chosen.map((key) => works.find((work) => work.key === key)).filter(Boolean);
  const names = new Set(taken.map((name) => fold(name).trim()));
  const reload = async () => { try { const value = await getPastWorks(cctpId); if (alive.current) setData(value); return value; } catch (reason) { if (alive.current) setError(reason.message || "La liste n’a pas pu être chargée."); return null; } };
  // les premiers ouvrages apparaissent dès qu'un document est lu ; un document refusé ou illisible n'arrête pas les autres
  const { rows, busy: importing, add, retry } = useReferenceImport({
    onReady: () => { reload(); },
    onSettled: async (result) => {
      const value = await reload(), before = known.current || new Set();
      if (alive.current && value) setReport({ ...result, added: value.works.filter((work) => !before.has(work.key) && (use !== "text" || work.versions.some((version) => version.text))).length });
      known.current = null;
    },
  });
  const importFiles = async (selected) => {
    if (!selected.length) return;
    known.current = known.current || new Set(works.map((work) => work.key));
    setReport(null); setError("");
    const message = await add(selected);
    if (message && alive.current) setError(message);
  };
  const drop = {
    onDragOver: (event) => { if (![...event.dataTransfer.types].includes("Files")) return; event.preventDefault(); setDragging(true); },
    onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); },
    onDrop: (event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); event.stopPropagation(); setDragging(false); droppedFiles(event.dataTransfer).then(importFiles); },
  };
  const importer = <>
    <input ref={picker} hidden multiple type="file" accept=".pdf,.docx,.xlsx,.csv" data-past-works-files onChange={(event) => { importFiles([...event.target.files]); event.target.value = ""; }} />
    <input ref={folder} hidden multiple type="file" webkitdirectory="" data-past-works-folder onChange={(event) => { importFiles([...event.target.files]); event.target.value = ""; }} />
    <span className="pw-importers"><button type="button" className="pw-import" data-past-works-import onClick={() => picker.current.click()}><Upload size={15} aria-hidden="true" /> Importer d’anciens CCTP</button><button type="button" className="pw-import is-second" onClick={() => folder.current.click()}><FolderOpen size={15} aria-hidden="true" /> Un dossier entier</button></span>
  </>;
  const status = <div aria-live="polite" className="pw-status">
    {report && report.done > 0 && <p data-past-works-report>{plural(report.done, "CCTP importé")}, {report.added ? `${plural(report.added, "ouvrage")} ${report.added > 1 ? "ajoutés" : "ajouté"} à la liste` : "aucun nouvel ouvrage reconnu"}.</p>}
    {report?.known > 0 && <p>{plural(report.known, "document")} déjà importé{report.known > 1 ? "s" : ""} : rien n’a été ajouté en double.</p>}
    {report?.prices.map((row) => <p key={row.key} data-past-works-prices>« {row.name} » : {row.count} prix à vérifier dans la Bibliothèque, Documents historiques. Ils ne sont pas proposés avant.</p>)}
    {saved && <p data-past-works-saved>{saved}.</p>}
    {rows.length > 0 && (importing || report?.failed.length > 0 || rows.some((row) => row.status === "failed")) && <ImportProgress rows={rows} busy={importing} onRetry={retry} />}
    {asks.map((ask) => <div key={ask.name} className="pw-ask" data-past-work-ask role="group" aria-label={`Départager ${ask.name}`}>
      <p><b>« {ask.name} » et votre modèle « {ask.templateName} » : est-ce le même ouvrage ?</b> {ask.same.length > 0 && `En commun : ${ask.same.join(", ").toLowerCase()}. `}{ask.missing.length > 0 && `Précisé d’un seul côté : ${ask.missing.join(", ").toLowerCase()}.`}</p>
      <span><button type="button" className="pw-import" data-ask-same disabled={busy} onClick={() => decide(ask, "same")}>Oui, compléter le modèle</button><button type="button" className="pw-import" data-ask-other disabled={busy} onClick={() => decide(ask, "other")}>Non, garder les deux</button></span>
      <small>Si vous complétez, vos réponses déjà validées ne changent pas et l’ancienne version reste dans l’historique.</small></div>)}
  </div>;

  if (error && !data) return <p className="pw-empty" role="alert">{error} <button type="button" onClick={() => setAgain(again + 1)}>Réessayer</button></p>;
  if (!data) return <p className="pw-empty" aria-live="polite">Lecture de vos anciens CCTP…</p>;
  if (!works.length) return (
    <div className={`pw pw-start ${dragging ? "is-dragging" : ""}`} data-past-works-empty {...drop}>
      <b>{data.documents ? "Aucun ouvrage de plâtrerie reconnu pour l’instant" : "Commencez par vos anciens CCTP"}</b>
      <p>Choisissez ou déposez ici plusieurs PDF ou Word à la fois. Les cloisons, doublages et plafonds qu’ils décrivent apparaîtront dans cette liste, prêts à reprendre.</p>
      {importer}{status}
      <small>Ils restent visibles de vous seul, sauf si vous les partagez depuis la Bibliothèque.</small>
    </div>
  );
  return (
    <div className={`pw ${dragging ? "is-dragging" : ""}`} data-past-works={use} {...drop}>
      <label className="pw-search"><Search size={16} aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cloison 98/48, BA13, EI 60…" aria-label="Chercher un ouvrage" data-past-works-search /></label>
      {families.length > 1 && <div className="pw-families" role="group" aria-label="Type d’ouvrage">
        <button type="button" aria-pressed={!family} onClick={() => setFamily("")}>Tous</button>
        {families.map(([code, label]) => <button type="button" key={code} aria-pressed={family === code} data-past-works-family={code} onClick={() => setFamily(family === code ? "" : code)}>{label}</button>)}
      </div>}
      <div className="pw-tools"><span className="pw-count" aria-live="polite">{plural(list.length, "ouvrage")}</span><label>Afficher<select value={sort} data-past-works-sort onChange={(event) => setSort(event.target.value)}><option value="">Tous, modèles de l’agence d’abord</option><option value="favorites">Mes favoris</option><option value="recent">Récemment utilisés</option><option value="most">Les plus utilisés</option></select></label></div>
      {error && <p className="pw-error" role="alert">{error}</p>}
      {status}
      <ul>
        {(all ? list : list.slice(0, FEW)).map((work) => {
          const at = (turns[work.key] || 0) % work.versions.length, version = work.versions[at], more = open === work.key, picked = chosen.includes(work.key);
          const turn = (step) => setTurns({ ...turns, [work.key]: (at + step + work.versions.length) % work.versions.length });
          return (
            <li key={work.key} data-past-work={work.name} className={picked ? "is-picked" : undefined}>
              <div className="pw-head">
                <label className="pw-check"><input type="checkbox" checked={picked} aria-label={`Choisir ${version.title}`} data-past-work-check onChange={() => setChosen(picked ? chosen.filter((key) => key !== work.key) : [...chosen, work.key])} /></label>
                <button type="button" className="pw-name" aria-expanded={more} onClick={() => setOpen(more ? "" : work.key)}><b>{version.title}{work.template && <span className="pw-tag" data-past-work-model>Modèle agence</span>}</b><small>{work.familyLabel}{version.answers.length > 0 ? `, ${plural(version.answers.length, "réponse")}` : use === "answers" ? ", réponses à compléter" : ""}{use === "answers" && version.toConfirm.length > 0 && `, ${version.toConfirm.length} à confirmer`}{use === "answers" && version.absent?.length > 0 && `, ${version.absent.length} à compléter`}{names.has(fold(version.title).trim()) && <em data-past-work-taken>Déjà dans ce lot</em>}{work.model && <em data-past-work-known>Déjà dans vos modèles</em>}</small></button>
                {!work.family && <select aria-label={`Type d’ouvrage de ${version.title}`} value={kindOf[work.key] || ""} onChange={(event) => setKindOf({ ...kindOf, [work.key]: event.target.value })}><option value="">Type d’ouvrage…</option>{kinds.map((kind) => <option key={kind.code} value={kind.code}>{kind.label}</option>)}</select>}
                <button type="button" className="pw-icon" aria-pressed={favorites.includes(work.key)} aria-label={`Favori : ${version.title}`} title="Favori" data-past-work-star onClick={() => star(work.key)}><Star size={17} /></button>
                <button type="button" className="pw-icon" aria-expanded={more} aria-label={`Voir le détail de ${version.title}`} title="Voir le détail" data-past-work-eye onClick={() => setOpen(more ? "" : work.key)}><Eye size={17} /></button>
                <button type="button" className="pw-use" data-past-work-use disabled={busy} onClick={() => pick([work])}><Plus size={15} aria-hidden="true" /> {use === "text" ? "Insérer" : "Reprendre"}</button>
              </div>
              {!more && telling(version).length > 0 && <p className="pw-short">{telling(version).join(", ")}</p>}
              <div className="pw-source">
                {work.versions.length > 1 && <button type="button" aria-label="Version précédente" onClick={() => turn(-1)}><ChevronLeft size={15} /></button>}
                <small title={version.source.title}>{work.versions.length > 1 && `${at + 1}/${work.versions.length}, `}{version.change?.label && `variante ${version.change.label}, `}{version.source.title}, {new Date(version.source.updatedAt).toLocaleDateString("fr-FR")}{work.uses > 0 && `, repris ${work.uses} fois`}</small>
                {work.versions.length > 1 && <button type="button" aria-label="Version suivante" data-past-work-next onClick={() => turn(1)}><ChevronRight size={15} /></button>}
              </div>
              {(work.versions.length > 1 || work.variants?.length > 0) && <p className="pw-kin" data-past-work-kin>{work.versions.length > 1 && <span>{sizeOf(work) ? `Décrit à l’identique dans ${work.versions.length} documents` : `Trouvé dans ${work.versions.length} documents`}</span>}{work.variants?.length > 0 && <button type="button" data-past-work-variants onClick={() => setOpen(more ? "" : work.key)}>{plural(work.variants.length, "variante")} {work.system}</button>}</p>}
              {more && <div className="pw-more" data-past-work-detail>
                {work.variants?.length > 0 && <div className="pw-variants" data-past-work-variant-list><h6>Autres {work.system} de vos documents</h6><ul>{work.variants.map((one) => <li key={one.key}><b>{one.name}</b><small>{one.label ? `Différence : ${one.label}` : one.relation === "UNCERTAIN" ? "Proche, mais une information manque pour dire si c’est le même" : "Réponses différentes"}</small></li>)}</ul></div>}
                {version.answers.length > 0 && <dl>{version.answers.map((row) => <div key={row.questionId}><dt>{row.label}</dt><dd>{row.text}{proofText(row.proof) && <small data-past-work-proof>{proofText(row.proof)}</small>}</dd></div>)}</dl>}
                {version.absent?.length > 0 && <p className="pw-absent" data-past-work-absent><b>Non précisé dans ce document :</b> {version.absent.join(", ").toLowerCase()}</p>}
                {version.toConfirm.length > 0 && <p className="pw-doubt"><b>{use === "answers" ? "À confirmer après la reprise :" : "Lecture incertaine :"}</b> {version.toConfirm.map((row) => `${row.label} : ${row.text}`).join(" ; ")}</p>}
                {version.origins?.length > 0 && <div className="pw-variants" data-past-work-origins><h6>Documents d’origine</h6><ul>{version.origins.map((one, i) => <li key={i}><b>{one.title}</b>{(one.article || one.page) && <small>{[one.article && `article ${one.article}`, one.page && `page ${one.page}`].filter(Boolean).join(", ")}</small>}</li>)}</ul></div>}
                {version.original && <details className="pw-original"><summary>Texte d’origine</summary><div className="pw-text">{joinLines(version.original).map((line, i) => <p key={i}>{line}</p>)}</div></details>}
                {version.sections?.length > 0 ? <div className="pw-sections" data-past-work-sections>{version.sections.map((section) => <div key={section.title}><h6>{section.title}{section.title === "Localisation" && <em>Ancien projet, non reprise</em>}</h6>{section.lines.map((line, i) => <p key={i}>{line.text}{line.conditional && <em>Sous condition</em>}{line.toAdapt && <em>À adapter</em>}</p>)}</div>)}</div> : version.text && !(work.template && use === "answers") && <div className="pw-text">{joinLines(version.text).map((line, i) => <p key={i}>{line}</p>)}</div>}
                {version.general?.length > 0 && <details className="pw-original" data-past-work-general><summary>Prescriptions générales du document qui visent cet ouvrage ({version.general.length})</summary><p className="pw-absent">Elles ne sont pas reprises avec l’ouvrage : votre lot a ses propres généralités.</p><div className="pw-text">{version.general.map((row, i) => <p key={i}>{row.text}{row.page ? ` (page ${row.page})` : ""}</p>)}</div></details>}
              </div>}
            </li>
          );
        })}
      </ul>
      {!list.length && <p className="pw-empty">Aucun ouvrage ne correspond à cette recherche.</p>}
      {!all && list.length > FEW && <button type="button" className="pw-all" onClick={() => setAll(true)}>Afficher les {list.length} ouvrages</button>}
      <div className="pw-foot">
        {picks.length > 0 ? <>
          <span><b>{plural(picks.length, "ouvrage")} {picks.length > 1 ? "sélectionnés" : "sélectionné"}</b><button type="button" className="pw-clear" onClick={() => setChosen([])}>Tout décocher</button></span>
          <span className="pw-foot-actions">{data.canSaveTemplates && picks.some((work) => !work.template) && <button type="button" className="pw-import" data-past-works-save disabled={busy} onClick={() => saveModels(picks.filter((work) => !work.template).map(modelOf))}>Enregistrer comme {picks.filter((work) => !work.template).length > 1 ? "modèles" : "modèle"}</button>}
          <button type="button" className="pw-use" data-past-works-take disabled={busy} onClick={() => pick(picks)}><Plus size={15} aria-hidden="true" /> {use === "text" ? "Insérer dans le texte" : "Ajouter au CCTP"}</button></span>
        </> : <><span>Cochez plusieurs ouvrages pour les prendre en une fois.</span>{importer}</>}
      </div>
    </div>
  );
}

/** La même liste, ouverte par-dessus la page de rédaction. */
export function PastWorksDialog({ onClose, ...props }) {
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape") { event.stopPropagation(); onClose(); } };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return (
    <div className="pw-back" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="pw-dialog" role="dialog" aria-modal="true" aria-label="Mes ouvrages" data-past-works-dialog>
        <header><div><h3>Mes ouvrages</h3><p>Repris de vos anciens CCTP, à la suite de l’article où se trouve votre curseur, sinon à la fin du lot.</p></div><button type="button" aria-label="Fermer" onClick={onClose}><X size={18} /></button></header>
        <PastWorks use="text" {...props} />
      </section>
    </div>
  );
}
