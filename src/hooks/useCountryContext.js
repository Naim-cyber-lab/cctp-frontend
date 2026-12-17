import { useEffect, useState } from "react";
import { getCountryContext } from "../api/client";

// 979 : CountryContext — point d'accès unique au pays d'exercice de l'agence (FR | DZ). Les composants ne lisent pas le profil agence eux-mêmes et ne multiplient pas les « if DZ ».
let cache = null;
export function resetCountryContext() { cache = null; }
export function useCountryContext() {
  const [value, setValue] = useState(cache);
  useEffect(() => { if (cache) return undefined; let alive = true; getCountryContext().then((data) => { cache = data; if (alive) setValue(data); }).catch(() => {}); return () => { alive = false; }; }, []);
  return value || { country: "FR", pack: "PACK_FR", currency: "EUR", countries: [] };
}
