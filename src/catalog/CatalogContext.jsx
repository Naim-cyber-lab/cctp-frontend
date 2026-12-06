import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../api/client';
const CatalogContext=createContext(null);
// CCTP-03 : filtres de lots dans l'ordre métier (VRD, Clos couvert, Second œuvre, Techniques) ; « Non classé » n'est jamais mis en avant ; les lots archivés ne comptent pas.
const CATEGORY_ORDER=['VRD','Clos couvert','Second œuvre','Techniques'];
export const lotCategories=(chapters=[])=>{const present=new Set(chapters.filter(item=>!item.archived).map(item=>item.category));return ['Tous',...CATEGORY_ORDER.filter(name=>present.has(name)),...[...present].filter(name=>name&&!CATEGORY_ORDER.includes(name)&&name!=='Non classé'),...(present.has('Non classé')?['Non classé']:[])]};
export function CatalogProvider({children}){const[catalog,setCatalog]=useState({chapters:[],promptGuides:[],aiEditPresets:[]});const[loading,setLoading]=useState(true);const[error,setError]=useState('');useEffect(()=>{apiFetch('/catalog').then(setCatalog).catch(reason=>setError(reason.message)).finally(()=>setLoading(false))},[]);const value=useMemo(()=>({...catalog,loading,error,categories:lotCategories(catalog.chapters)}),[catalog,loading,error]);return <CatalogContext.Provider value={value}>{children}</CatalogContext.Provider>}
export const useCatalog=()=>useContext(CatalogContext);
