import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Plus, Search, X } from "lucide-react";
import { getPastWorks } from "../api/client";
import { joinLines } from "../utils/insertPastWork";
import "../past-works.css";

const fold = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plural = (n, word) => `${n} ${word}${n > 1 ? "s" : ""}`;
const FEW = 30;
const telling = (version) => version.answers.map((row) => row.text).filter((text) => !/^(oui|non)$/i.test(text) && text.length < 60).slice(0, 4);

/** Ouvrages déjà décrits dans les anciens CCTP. `use` : « answers » (questionnaire) ou « text » (page de rédaction). */
export function PastWorks({ cctpId, use, onPick }) {
  const [data, setData] = useState(null), [error, setError] = useState(""), [again, setAgain] = useState(0);
  const [query, setQuery] = useState(""), [family, setFamily] = useState(""), [open, setOpen] = useState(""), [turns, setTurns] = useState({}), [all, setAll] = useState(false), [busy, setBusy] = useState("");
  useEffect(() => {
    let current = true;
    setError("");
    getPastWorks(cctpId).then((value) => current && setData(value), (reason) => current && setError(reason.message || "La liste n’a pas pu être chargée."));
    return () => { current = false; };
  }, [cctpId, again]);
  // dans la page, seul un ouvrage dont on a le texte peut être inséré
  const works = useMemo(() => (data?.works || []).map((work) => ({ ...work, versions: use === "text" ? work.versions.filter((version) => version.text) : work.versions })).filter((work) => work.versions.length), [data, use]);
  const families = useMemo(() => [...new Map(works.map((work) => [work.family, work.familyLabel])).entries()].sort((a, b) => a[1].localeCompare(b[1], "fr")), [works]);
  const list = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return works.filter((work) => (!family || work.family === family) && words.every((word) => work.versions.some((version) => fold(`${work.name} ${work.familyLabel} ${version.source.title} ${version.answers.map((row) => row.text).join(" ")} ${version.text}`).includes(word))));
  }, [works, query, family]);
  const pick = async (work, version) => {
    setBusy(work.key); setError("");
    try { await onPick(work, version); } catch (reason) { setError(reason.message || "L’ouvrage n’a pas pu être repris."); } finally { setBusy(""); }
  };

  if (error && !data) return <p className="pw-empty" role="alert">{error} <button type="button" onClick={() => setAgain(again + 1)}>Réessayer</button></p>;
  if (!data) return <p className="pw-empty" aria-live="polite">Lecture de vos anciens CCTP…</p>;
  if (!works.length) return <p className="pw-empty" data-past-works-empty>{data.documents ? "Aucun ouvrage de plâtrerie n’a été reconnu dans vos anciens CCTP." : "Vous n’avez pas encore d’ancien CCTP. Importez-les en PDF ou Word depuis la Bibliothèque : leurs ouvrages apparaîtront ici."}</p>;
  return (
    <div className="pw" data-past-works={use}>
      <label className="pw-search"><Search size={16} aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cloison 98/48, BA13, EI 60…" aria-label="Chercher un ouvrage" data-past-works-search /></label>
      {families.length > 1 && <div className="pw-families" role="group" aria-label="Type d’ouvrage">
        <button type="button" aria-pressed={!family} onClick={() => setFamily("")}>Tous</button>
        {families.map(([code, label]) => <button type="button" key={code} aria-pressed={family === code} data-past-works-family={code} onClick={() => setFamily(family === code ? "" : code)}>{label}</button>)}
      </div>}
      {error && <p className="pw-error" role="alert">{error}</p>}
      <ul>
        {(all ? list : list.slice(0, FEW)).map((work) => {
          const at = (turns[work.key] || 0) % work.versions.length, version = work.versions[at], more = open === work.key;
          const turn = (step) => setTurns({ ...turns, [work.key]: (at + step + work.versions.length) % work.versions.length });
          return (
            <li key={work.key} data-past-work={work.name}>
              <div className="pw-head">
                <button type="button" className="pw-name" aria-expanded={more} onClick={() => setOpen(more ? "" : work.key)}><b>{version.title}</b><small>{work.familyLabel}{version.answers.length > 0 ? `, ${plural(version.answers.length, "réponse")}` : use === "answers" ? ", réponses à compléter" : ""}</small></button>
                <button type="button" className="pw-use" data-past-work-use disabled={Boolean(busy)} onClick={() => pick(work, version)}><Plus size={15} aria-hidden="true" /> {use === "text" ? "Insérer" : "Reprendre"}</button>
              </div>
              {!more && telling(version).length > 0 && <p className="pw-short">{telling(version).join(", ")}</p>}
              <div className="pw-source">
                {work.versions.length > 1 && <button type="button" aria-label="Version précédente" onClick={() => turn(-1)}><ChevronLeft size={15} /></button>}
                <small title={version.source.title}>{work.versions.length > 1 && `${at + 1}/${work.versions.length}, `}{version.source.title}, {new Date(version.source.updatedAt).toLocaleDateString("fr-FR")}</small>
                {work.versions.length > 1 && <button type="button" aria-label="Version suivante" data-past-work-next onClick={() => turn(1)}><ChevronRight size={15} /></button>}
              </div>
              {more && <div className="pw-more" data-past-work-detail>
                {version.answers.length > 0 && <dl>{version.answers.map((row) => <div key={row.questionId}><dt>{row.label}</dt><dd>{row.text}</dd></div>)}</dl>}
                {version.toConfirm.length > 0 && <p className="pw-doubt"><b>À saisir vous-même, lecture incertaine :</b> {version.toConfirm.map((row) => `${row.label} : ${row.text}`).join(" ; ")}</p>}
                {version.text && <div className="pw-text">{joinLines(version.text).map((line, i) => <p key={i}>{line}</p>)}</div>}
              </div>}
            </li>
          );
        })}
      </ul>
      {!list.length && <p className="pw-empty">Aucun ouvrage ne correspond à cette recherche.</p>}
      {!all && list.length > FEW && <button type="button" className="pw-all" onClick={() => setAll(true)}>Afficher les {list.length} ouvrages</button>}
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
        <header><div><h3>Mes ouvrages</h3><p>Le texte s’insère après l’article où se trouve votre curseur, sinon à la fin du lot.</p></div><button type="button" aria-label="Fermer" onClick={onClose}><X size={18} /></button></header>
        <PastWorks use="text" {...props} />
      </section>
    </div>
  );
}
