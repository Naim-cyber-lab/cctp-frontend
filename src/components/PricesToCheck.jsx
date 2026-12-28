import { useCallback, useEffect, useRef, useState } from "react";
import { decideWaitingPrices, getWaitingPriceFiles, getWaitingPrices } from "../api/client";
import { ImportPreview } from "./PriceReferences";

/** LIB-UX-15 : prix importés, à vérifier là où ils serviront. `start` : fichier à ouvrir tout de suite. */
export function PricesToCheck({ start, canWrite, onChanged }) {
  const [files, setFiles] = useState([]), [review, setReview] = useState(null), [error, setError] = useState(""), [report, setReport] = useState(""), alive = useRef(true);
  const load = useCallback(() => getWaitingPriceFiles().then((value) => { if (alive.current) setFiles(value.files || []); }, () => {}), []);
  const check = useCallback(async (name) => { setError(""); setReport(""); try { const value = await getWaitingPrices(name); if (alive.current) setReview(value); } catch (reason) { if (alive.current) setError(reason.message || "Les prix n’ont pas pu être ouverts."); } }, []);
  useEffect(() => { alive.current = true; load(); if (typeof start === "string" && start) check(start); return () => { alive.current = false; }; }, [load, check, start]);
  return <>
    {error && <p className="lib-error" role="alert">{error}</p>}
    <div aria-live="polite">{report && <p className="lib-done" data-history-report>{report}</p>}</div>
    {files.length > 0 && <section data-prices-to-check><h3>Prix à vérifier</h3><ul className="lib-list" data-history-prices>{files.map((file) => <li key={file.name}><div><b>{file.name}</b><p>{file.count} prix lu{file.count > 1 ? "s" : ""}, pas encore utilisé{file.count > 1 ? "s" : ""} dans vos projets</p></div><span className="lib-status is-warn">À vérifier</span>{canWrite && <button type="button" onClick={() => check(file.name)}>Vérifier les prix</button>}</li>)}</ul></section>}
    {review && <ImportPreview preview={review} onClose={() => setReview(null)} onConfirm={(kept, ignored) => decideWaitingPrices({ file: review.file, keep: kept.map((line) => ({ id: line.id, unit: line.unit })), ignore: ignored.map((line) => line.id) })} onImported={(count, name) => { setReview(null); load(); onChanged?.(); setReport(count ? `${count} prix enregistré${count > 1 ? "s" : ""} depuis « ${name} ».` : `Les prix de « ${name} » sont ignorés.`); }} />}
  </>;
}
