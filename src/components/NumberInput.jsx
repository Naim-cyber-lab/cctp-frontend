import { useEffect, useState } from "react";

// Champ numérique Calepin (ticket 1016) : même hauteur, bordure et focus que les listes déroulantes, suffixe intégré (m²…), sans flèches natives du navigateur.
// Valeur vide = inconnue (null), jamais 0. `onChange` reçoit un nombre ou null.
export function NumberInput({ value, onChange, suffix, integer = false, placeholder = "", error = "", ...rest }) {
  const [text, setText] = useState(value == null ? "" : String(value).replace(".", ","));
  useEffect(() => {   // resynchronise si la valeur change de l'extérieur (ingestion, rechargement), sans casser une saisie en cours comme « 12, »
    const current = text.trim() === "" ? null : Number(text.replace(",", "."));
    if ((value ?? null) !== (Number.isNaN(current) ? null : current)) setText(value == null ? "" : String(value).replace(".", ","));
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const pattern = integer ? /^\d*$/ : /^\d*[.,]?\d*$/;
  return <>
    <span className={`num-input${error ? " has-error" : ""}`}>
      <input type="text" inputMode={integer ? "numeric" : "decimal"} autoComplete="off" placeholder={placeholder} value={text} aria-invalid={error ? "true" : undefined}
        onChange={(event) => {
          const raw = event.target.value.replace(/\s/g, "");
          if (!pattern.test(raw)) return;   // les caractères non numériques sont ignorés
          setText(raw);
          const parsed = raw === "" || raw === "," || raw === "." ? null : Number(raw.replace(",", "."));
          onChange(parsed == null || Number.isNaN(parsed) ? null : parsed);
        }} {...rest} />
      {suffix ? <i aria-hidden="true">{suffix}</i> : null}
    </span>
    {error ? <em className="num-error" role="alert">{error}</em> : null}
  </>;
}
