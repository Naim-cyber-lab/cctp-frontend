import { useEffect, useState } from "react";
import { apiFetch } from "../api/client";

const TEXT = {
  dpgf: "Projet de démonstration : les quantités et les prix de ce DPGF sont des données de démonstration (hypothèses), jamais des valeurs extraites des documents du DCE.",
  feasibility: "Projet de démonstration : les faits issus des documents citent leur source ; le classement ERP et l’effectif restent à confirmer.",
};

/** Mention « Donnée de démonstration » : visible uniquement sur le projet exemple, jamais sur un vrai projet. */
export function DemoNotice({ projectId, kind }) {
  const [demo, setDemo] = useState(false);
  useEffect(() => { let live = true; apiFetch(`/cctps/${projectId}`).then((full) => { if (live) setDemo(Boolean(full?.sections?.__document?.seedKey)); }).catch(() => {}); return () => { live = false; }; }, [projectId]);
  return demo ? <p className="demo-notice" data-demo-notice={kind} role="note" style={{ margin: "6px 0", padding: "6px 10px", background: "#fff7e0", border: "1px solid #ecd9a0", borderRadius: 8, fontSize: 13 }}>{TEXT[kind]}</p> : null;
}
