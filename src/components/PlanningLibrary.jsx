import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { getPlanningLibrary, restorePlanningTaskTemplate } from "../api/client";
import { usePrestations } from "../hooks/usePrestations";
import { ActivityForm } from "./ActivityForm";
import { LibEmpty } from "./LibEmpty";
import { ActivitySheet, ActivityTable, LooseDurations, Sequences } from "./PlanningActivities";

const ORIGINS = [["all", "Tout"], ["agency", "Agence"], ["history", "Historique"], ["standard", "Standard Calepin"]];
const plain = (text) => String(text || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Planning › Activités & séquences : activités, durées de l'agence et durées historiques dans une seule liste. `refresh` change quand une durée vient d'être validée. */
export function PlanningLibrary({ query = "", focusKey = "", openKey = "", refresh = 0, onImport, onOpenPrestation }) {
  const { data: prestations } = usePrestations("", "", "");
  const [data, setData] = useState(null), [error, setError] = useState(""), [editing, setEditing] = useState(null), [reload, setReload] = useState(0);
  const [tab, setTab] = useState("activities"), [origin, setOrigin] = useState("all"), [open, setOpen] = useState(openKey);
  useEffect(() => {
    let live = true;
    getPlanningLibrary().then((result) => live && setData(result), (reason) => live && setError(reason?.detail?.message || reason?.message || "Bibliothèque d’activités indisponible"));
    return () => { live = false; };
  }, [reload, refresh]);
  const activities = data?.activities || [];
  const edit = (item, start = null) => { setOpen(""); setEditing({ item, start }); };
  const fail = (reason) => setError(reason?.detail?.message || reason?.message || "Action impossible");
  const saved = (id, problem = "") => { setEditing(null); setError(problem); setOpen(id); setReload((n) => n + 1); };
  const restore = (item) => restorePlanningTaskTemplate(item.override_id).then(() => { setOpen(""); setError(""); setReload((n) => n + 1); }).catch(fail);
  const wanted = plain(query.trim());
  const shown = activities.filter((item) => (origin === "all" || (origin === "agency" ? item.origin === "AGENCY" : origin === "history" ? item.history.length > 0 : item.origin !== "AGENCY" && item.source_level === "CALEPIN_STANDARD")) && (!wanted || plain([item.label, item.family, ...(item.aliases || []), ...item.prestations.map((row) => row.label), ...item.history.map((row) => row.document.name)].join(" ")).includes(wanted)));
  const detailed = (prestations?.items || []).filter((one) => one.level === "DETAILED");
  const sheet = activities.find((item) => item.template_id === open);
  return <section data-planning-library>
    {error && <div className="err" role="alert">{error}</div>}
    <div className="lib">
      <div className="lib-tabs" role="tablist" aria-label="Planning">{[["activities", "Activités et durées"], ["sequences", "Séquences et dépendances"]].map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} data-planning-tab={key} onClick={() => setTab(key)}>{label}</button>)}</div>
      {!data ? !error && <p>Chargement…</p> : tab === "sequences" ? <Sequences dependencies={data.dependencies} query={query} /> : <>
        <div className="pl-bar"><nav className="library-filters" data-library-origin-filters aria-label="Origine">{ORIGINS.map(([id, label]) => <button key={id} type="button" className={origin === id ? "lib-main" : ""} data-library-origin={id} aria-pressed={origin === id} onClick={() => setOrigin(id)}>{label}</button>)}</nav>
          {data.canEdit && <button type="button" data-planning-template-new onClick={() => edit(null)}><Plus size={15} /> Nouvelle activité</button>}</div>
        <LooseDurations rows={data.loose.filter((row) => !wanted || plain(`${row.title} ${row.document.name}`).includes(wanted))} activities={activities} canEdit={data.canEdit} onData={setData} onCreate={(row) => edit(null, { label: row.title, days: Number.isInteger(row.days) ? row.days : null, durationId: row.id })} />
        {shown.length ? <ActivityTable activities={shown} focusKey={focusKey} onOpen={setOpen} /> : !wanted && origin !== "standard" ? <LibEmpty data-planning-library-empty onImport={onImport} onStandard={() => setOrigin("standard")} /> : <p className="lib-empty" data-planning-library-empty>Aucune activité ne correspond.</p>}</>}
      {sheet && <ActivitySheet key={sheet.template_id} item={sheet} activities={activities} catalog={detailed} onOpenPrestation={onOpenPrestation} canEdit={data.canEdit} onData={setData} onClose={() => setOpen("")} onCustomize={edit} onRestore={restore} />}
      {editing && <ActivityForm item={editing.item} start={editing.start} activities={activities} prestations={detailed} onClose={() => { setEditing(null); setOpen(editing.item?.template_id || ""); }} onSaved={saved} />}
    </div>
  </section>;
}
