import { LibraryBig } from "lucide-react";
import "../library-screens.css";

/** Rubrique encore vide pour l'agence : dit comment la remplir, et laisse consulter le standard. */
export function LibEmpty({ onImport, onStandard, children, ...rest }) {
  return <div className="lib-none" data-library-none {...rest}><LibraryBig size={26} aria-hidden="true" /><b>Aucune référence agence pour le moment</b>
    <p>{children || "Importez vos anciens livrables pour retrouver vos références dans Calepin."}</p>
    {onImport && <button type="button" className="lib-main" data-library-none-import onClick={onImport}>Importer mes historiques</button>}
    {onStandard && <button type="button" data-library-none-standard onClick={onStandard}>Consulter le standard Calepin</button>}</div>;
}
