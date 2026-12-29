import { useCallback, useEffect, useState } from "react";
import { listPrestations } from "../api/client";

/** Catalogue commun, relu à chaque ouverture : un prix d'agence tout juste enregistré est proposé aussitôt. */
export function usePrestations(usage = "", department = "", project = "") {
  const [data, setData] = useState(null), [error, setError] = useState("");
  const load = useCallback(() => listPrestations({ ...(usage ? { usage } : {}), ...(department ? { department } : {}), ...(project ? { project } : {}) }).then((value) => { setData(value); setError(""); return value; }, (reason) => { setError(reason?.detail?.message || reason?.message || "La liste n’a pas pu être chargée."); }), [usage, department, project]);
  useEffect(() => { load(); }, [load]);
  return { data, error, reload: load };
}
