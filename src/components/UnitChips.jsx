/** Aide de saisie d'une réponse chiffrée (même règle que question_measures.py côté serveur), partagée par le questionnaire et le test d'une réponse. */
export function measureHint(measure,value){
 const text=String(Array.isArray(value)?'':value??'').trim(); if(!measure||!text)return measure?.example?{text:`Exemple : ${measure.example}`}:null;
 const bare=/^[<>≤≥=~]*\s*(-?\d+(?:[  ]?\d{3})*(?:[.,]\d+)?)$/.exec(text.replace(/^oui\s*[—–-]\s*/i,'')); if(!bare)return null;
 const number=Number(bare[1].replace(/[  ]/g,'').replace(',','.'));
 if(number<=0)return {error:true,text:`Valeur impossible : elle ne sera pas reprise dans les documents. Exemple : ${measure.example}`};
 return measure.unit&&number>=measure.min&&number<=measure.max?{text:`Lu comme : ${text} ${measure.unit}`}:{error:true,missing:true,text:`Précisez l’unité dans la réponse${measure.units?.length?` (${measure.units.join(', ')})`:''}.`};
}

/** 1044 : unité manquante ; l'utilisateur la choisit, rien n'est deviné. */
export function UnitChips({measure,value,onChange}){
 const text=String(Array.isArray(value)?'':value??'').trim();
 if(!measure?.units?.length||!measureHint(measure,text)?.missing)return null;
 return <span className="pl-units" role="group" aria-label="Unité de la réponse" data-unit-chips>{measure.units.map(unit=><button type="button" key={unit} data-unit={unit} onClick={event=>{event.preventDefault();onChange(`${text} ${unit}`)}}>{unit}</button>)}</span>;
}
