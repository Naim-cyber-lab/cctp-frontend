import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, Plus, Search, Star, Upload, X } from "lucide-react";
import { createWorkTemplate, getPastWorks, listWorkTemplates, uploadReferenceCctp } from "../api/client";
import { joinLines } from "../utils/insertPastWork";
import "../past-works.css";

const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
const FEW = 30;
const telling = (version) => version.answers.filter((row) => !LONG.has(row.questionId)).map((row) => row.text).filter((text) => !/^(oui|non)$/i.test(text) && text.length < 60).slice(0, 4);

const LONG = new Set(["Q-PERF01", "Q-W05", "Q-W06", "Q-CPL01"]);
const FAVORITES = "calepin.ouvrages.favoris";
const readFavorites = () => { try { return JSON.parse(localStorage.getItem(FAVORITES) || "[]"); } catch { return []; } };
const same = (a, b) => { const flat = (rows) => JSON.stringify(rows.map((row) => [row.questionId, String(row.value)]).sort()); return flat(a) === flat(b); };

/** Ouvrages de l'agence : ses modèles, puis ceux décrits dans les anciens CCTP. `use` : « answers » (questionnaire) ou « text » (page de rédaction). `taken` : noms des ouvrages déjà créés. `onPick` reçoit [{ work, version }]. */
export function PastWorks({ cctpId, use, onPick, taken = [], families: kinds = [] }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [again, setAgain] = useState(0);
  const [query, setQuery] = useState(""), [family, setFamily] = useState(""), [open, setOpen] = useState(""), [turns, setTurns] = useState({}), [all, setAll] = useState(false), [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState([]), [progress, setProgress] = useState(""), [report, setReport] = useState(null), [dragging, setDragging] = useState(false);
  const [sort, setSort] = useState(""), [favorites, setFavorites] = useState(readFavorites), [kindOf, setKindOf] = useState({}), [saved, setSaved] = useState("");
  const star = (key) => { const next = favorites.includes(key) ? favorites.filter((one) => one !== key) : [...favorites, key]; setFavorites(next); try { localStorage.setItem(FAVORITES, JSON.stringify(next)); } catch { /* stockage indisponible */ } };
  const picker = useRef(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const importing = Boolean(progress);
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
    const kept = works.filter((work) => (!family || work.family === family) && (sort !== "favorites" || favorites.includes(work.key)) && (sort !== "recent" || work.lastUsed) && (sort !== "most" || work.uses) && words.every((word) => work.versions.some((version) => fold(`${work.name} ${work.familyLabel} ${version.source.title} ${version.answers.map((row) => row.text).join(" ")} ${version.text}`).includes(word))));
    if (sort === "recent") kept.sort((a, b) => String(b.lastUsed).localeCompare(String(a.lastUsed)));
    if (sort === "most") kept.sort((a, b) => b.uses - a.uses);
    return kept;
  }, [works, query, family, sort, favorites]);
  const versionOf = (work) => work.versions[(turns[work.key] || 0) % work.versions.length];
  const pick = async (picked) => {
    setBusy(true); setError("");
    try { await onPick(picked.map((work) => ({ work: { ...work, family: work.family || kindOf[work.key] }, version: versionOf(work) }))); } catch (reason) { if (alive.current) setError(reason.message || "L’ouvrage n’a pas pu être repris."); } finally { if (alive.current) setBusy(false); }
  };
  // enregistrer sans toucher à l'ancien CCTP : même contenu = déjà là, contenu différent sous le même nom = variante distincte
  const saveModels = async (picked) => {
    setBusy(true); setError(""); setSaved("");
    let added = 0, already = 0;
    try {
      const existing = (await listWorkTemplates({ lotId: "06", status: "ACTIVE" })).templates || [];
      for (const work of picked) {
        const version = versionOf(work), answers = version.answers.map(({ questionId, value }) => ({ questionId, value }));
        const alike = (name) => existing.find((item) => fold(item.name).trim() === fold(name).trim());
        const base = version.title.slice(0, 140); let name = base, twin = alike(name);
        for (let n = 2; twin && !same(twin.answers || [], answers); n += 1) { name = `${base} (variante ${n})`; twin = alike(name); }
        if (twin) { already += 1; continue; }
        existing.push(await createWorkTemplate({ name, lotId: "06", workFamily: work.familyLabel, description: `Repris de « ${version.source.title} »`.slice(0, 2000), answers })); added += 1;
      }
      const value = await getPastWorks(cctpId);
      if (alive.current) { setData(value); setChosen([]); }
    } catch (reason) { if (alive.current) setError(reason.message || "Le modèle n’a pas pu être enregistré."); }
    finally { if (alive.current) { setBusy(false); setSaved([added && `${added > 1 ? `${added} modèles enregistrés` : "1 modèle enregistré"} dans la bibliothèque de l’agence`, already && `${already} déjà enregistré${already > 1 ? "s" : ""} à l’identique`].filter(Boolean).join(", ")); } }
  };
  const picks = chosen.map((key) => works.find((work) => work.key === key)).filter(Boolean);
  const names = new Set(taken.map((name) => fold(name).trim()));
  // un fichier refusé n'arrête pas les autres
  const importFiles = async (selected) => {
    const files = Array.from(selected || []);
    if (!files.length || importing) return;
    const failed = [], known = new Set(works.map((work) => work.key));
    let done = 0;
    setReport(null);
    for (const [i, file] of files.entries()) {
      if (!alive.current) return;
      setProgress(`Lecture de « ${file.name} »${files.length > 1 ? ` (${i + 1} sur ${files.length})` : ""}…`);
      try {
        if (!/\.(pdf|docx)$/i.test(file.name)) throw new Error("ce n’est ni un PDF ni un Word (.docx).");
        await uploadReferenceCctp(file); done += 1;
      } catch (reason) { failed.push(`${file.name} : ${reason.message}`); }
    }
    try {
      const value = await getPastWorks(cctpId);
      if (!alive.current) return;
      setData(value); setReport({ done, failed, added: value.works.filter((work) => !known.has(work.key) && (use !== "text" || work.versions.some((version) => version.text))).length });
    } catch (reason) { if (alive.current) setError(reason.message || "La liste n’a pas pu être chargée."); } finally { if (alive.current) setProgress(""); }
  };
  const drop = {
    onDragOver: (event) => { if (![...event.dataTransfer.types].includes("Files")) return; event.preventDefault(); setDragging(true); },
    onDragLeave: (event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false); },
    onDrop: (event) => { if (!event.dataTransfer.files.length) return; event.preventDefault(); event.stopPropagation(); setDragging(false); importFiles(event.dataTransfer.files); },
  };
  const importer = <>
    <input ref={picker} hidden multiple type="file" accept=".pdf,.docx" data-past-works-files onChange={(event) => { importFiles([...event.target.files]); event.target.value = ""; }} />
    <button type="button" className="pw-import" data-past-works-import disabled={importing} onClick={() => picker.current.click()}><Upload size={15} aria-hidden="true" /> Importer d’anciens CCTP</button>
  </>;
  const status = <div aria-live="polite" className="pw-status">
    {importing && <p data-past-works-progress>{progress}</p>}
    {report && report.done > 0 && <p data-past-works-report>{plural(report.done, "CCTP importé")}, {report.added ? `${plural(report.added, "ouvrage")} ${report.added > 1 ? "ajoutés" : "ajouté"} à la liste` : "aucun nouvel ouvrage reconnu"}.</p>}
    {saved && <p data-past-works-saved>{saved}.</p>}
    {report?.failed.map((line) => <p key={line} className="pw-error" role="alert">{line}</p>)}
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
                <button type="button" className="pw-name" aria-expanded={more} onClick={() => setOpen(more ? "" : work.key)}><b>{version.title}{work.template && <span className="pw-tag" data-past-work-model>Modèle agence</span>}</b><small>{work.familyLabel}{version.answers.length > 0 ? `, ${plural(version.answers.length, "réponse")}` : use === "answers" ? ", réponses à compléter" : ""}{use === "answers" && version.toConfirm.length > 0 && `, ${version.toConfirm.length} à confirmer`}{names.has(fold(version.title).trim()) && <em data-past-work-taken>Déjà dans ce lot</em>}</small></button>
                {!work.family && <select aria-label={`Type d’ouvrage de ${version.title}`} value={kindOf[work.key] || ""} onChange={(event) => setKindOf({ ...kindOf, [work.key]: event.target.value })}><option value="">Type d’ouvrage…</option>{kinds.map((kind) => <option key={kind.code} value={kind.code}>{kind.label}</option>)}</select>}
                <button type="button" className="pw-icon" aria-pressed={favorites.includes(work.key)} aria-label={`Favori : ${version.title}`} title="Favori" data-past-work-star onClick={() => star(work.key)}><Star size={17} /></button>
                <button type="button" className="pw-icon" aria-expanded={more} aria-label={`Voir le détail de ${version.title}`} title="Voir le détail" data-past-work-eye onClick={() => setOpen(more ? "" : work.key)}><Eye size={17} /></button>
                <button type="button" className="pw-use" data-past-work-use disabled={busy} onClick={() => pick([work])}><Plus size={15} aria-hidden="true" /> {use === "text" ? "Insérer" : "Reprendre"}</button>
              </div>
              {!more && telling(version).length > 0 && <p className="pw-short">{telling(version).join(", ")}</p>}
              <div className="pw-source">
                {work.versions.length > 1 && <button type="button" aria-label="Version précédente" onClick={() => turn(-1)}><ChevronLeft size={15} /></button>}
                <small title={version.source.title}>{work.versions.length > 1 && `${at + 1}/${work.versions.length}, `}{version.source.title}, {new Date(version.source.updatedAt).toLocaleDateString("fr-FR")}{work.uses > 0 && `, repris ${work.uses} fois`}</small>
                {work.versions.length > 1 && <button type="button" aria-label="Version suivante" data-past-work-next onClick={() => turn(1)}><ChevronRight size={15} /></button>}
              </div>
              {more && <div className="pw-more" data-past-work-detail>
                {version.answers.length > 0 && <dl>{version.answers.map((row) => <div key={row.questionId}><dt>{row.label}</dt><dd>{row.text}</dd></div>)}</dl>}
                {version.toConfirm.length > 0 && <p className="pw-doubt"><b>{use === "answers" ? "À confirmer après la reprise :" : "Lecture incertaine :"}</b> {version.toConfirm.map((row) => `${row.label} : ${row.text}`).join(" ; ")}</p>}
                {version.sections?.length > 0 ? <div className="pw-sections" data-past-work-sections>{version.sections.map((section) => <div key={section.title}><h6>{section.title}{section.title === "Localisation" && <em>Ancien projet, non reprise</em>}</h6>{section.lines.map((line, i) => <p key={i}>{line.text}{line.conditional && <em>Sous condition</em>}{line.toAdapt && <em>À adapter</em>}</p>)}</div>)}</div> : version.text && !(work.template && use === "answers") && <div className="pw-text">{joinLines(version.text).map((line, i) => <p key={i}>{line}</p>)}</div>}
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
          <span className="pw-foot-actions">{data.canSaveTemplates && picks.some((work) => !work.template) && <button type="button" className="pw-import" data-past-works-save disabled={busy} onClick={() => saveModels(picks.filter((work) => !work.template))}>Enregistrer comme {picks.filter((work) => !work.template).length > 1 ? "modèles" : "modèle"}</button>}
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
