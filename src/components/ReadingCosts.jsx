import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

// SCAN-11 : coût des lectures par l'IA payante, pour l'administrateur de l'agence. La lecture faite sur le serveur de Calepin est gratuite.
const money = (n) => `${Number(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: n && n < .1 ? 4 : 2 })} $`;

export function ReadingCosts() {
  const [data, setData] = useState(null), [caps, setCaps] = useState({ document: "", month: "" }), [note, setNote] = useState(null);
  useEffect(() => { apiFetch("/reading-costs").then((d) => { setData(d); setCaps({ document: d.limits.document ?? "", month: d.limits.month ?? "" }); }).catch((e) => setNote({ error: true, text: e?.message || "Le coût n’a pas pu être affiché." })); }, []);
  const save = async (event) => {
    event.preventDefault();
    const number = (v) => (String(v).trim() === "" ? null : Number(String(v).replace(",", ".")));
    try { const limits = await apiFetch("/reading-costs/limits", { method: "PUT", body: JSON.stringify({ document: number(caps.document), month: number(caps.month) }) }); setData((d) => ({ ...d, limits })); setNote({ text: "Plafonds enregistrés." }); }
    catch (e) { setNote({ error: true, text: "Plafonds non enregistrés : indiquez un montant supérieur à 0, ou laissez vide." }); }
  };
  return <section className="settings-section" data-section="costs">
    <h2>Coût des lectures</h2>
    <p>La lecture des pages et la recherche des réponses se font gratuitement sur le serveur de Calepin. Seule la recherche complémentaire par l’IA en ligne est payante.</p>
    {note && <div className={note.error ? "login-error" : "settings-notice"} role={note.error ? "alert" : "status"}>{note.text}</div>}
    {data && <>
      <p data-cost-month>Ce mois-ci : <b>{money(data.spentMonth)}</b> (estimation d’après la quantité de texte lue).</p>
      <form onSubmit={save} data-cost-limits><div className="grid-2">
        <label>Plafond par document ($)<input inputMode="decimal" value={caps.document} onChange={(e) => setCaps({ ...caps, document: e.target.value })} placeholder="Aucun plafond" /></label>
        <label>Plafond par mois ($)<input inputMode="decimal" value={caps.month} onChange={(e) => setCaps({ ...caps, month: e.target.value })} placeholder="Aucun plafond" /></label></div>
        <p><button className="primary">Enregistrer les plafonds</button> <small>Une alerte s’affiche à 80 %. Au plafond, la recherche payante s’arrête et tout ce qui est lu est gardé.</small></p></form>
      {data.documents.length ? <ul className="settings-members" data-cost-documents>{data.documents.map((d) => <li key={d.id}><span className="who"><b>{d.name}</b><small>{d.calls} {d.calls > 1 ? "appels" : "appel"}, le {new Date(d.last).toLocaleDateString("fr-FR")}</small></span><b>{money(d.cost)}</b></li>)}</ul>
        : <p className="settings-readonly">Aucune lecture payante pour le moment.</p>}</>}
  </section>;
}
