import './lot-index.css';
import '../questionnaire-compact.css';
import "./work-review.css";
import { publishLive } from '../utils/questionnaireLive';
import { UnitChips, measureHint } from './UnitChips';
import {InlinePersonalizationTrigger} from './InlinePersonalization';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Copy, Ellipsis, Eye, FileSearch, Info, Layers3, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { WorksRecap } from './WorksRecap';
import { SaveWorkTemplateModal } from './SaveWorkTemplateModal';
import { PastWorks } from './PastWorks';
import { WorkPeekDrawer } from './WorkPeek';
import { CompatibilityAlerts, ReusedWork, useCompatibility } from './ReusedWork';
import { QuestionnaireTodo } from './QuestionnaireTodo';
import { TYPE_QUESTION, conflictOf, countStatus, doubtOf, hiddenDecisions, withStatus } from '../utils/questionnaireStatus';
import { useWorkspaces } from '../hooks/useWorkspaces';
import { downloadWorksRecap, getPastWorks, listQuestionChanges } from '../api/client';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isQuestionVisible, widgetFits, widgetScope } from '../utils/questionnaireLogic';
import { ProjectContextSummary, useInheritedProjectAnswers, PROJECT_GLOBAL_QUESTION_IDS } from './ProjectGeneralInfo';

const parseOptions=value=>(value||'').split(';').map(item=>item.trim()).filter(Boolean);
// Ces codes doivent rester alignés avec ceux attendus par les moteurs de rendu CCTP et
// Notice (platrerie_cctp_renderer.py / platrerie_notice_renderer.py).
const FAMILY_CODE={CLO:'cloison',DOU:'doublage',PLF:'plafond',GAI:'gaine',HAB:'habillage',PFI:'protection_feu',ACO:'acoustique',COM:'combles',END:'enduit',INP:'installation_provisoire',DEP:'demolition_depose'};
// Ces cartes ne concernent que les ouvrages de la famille correspondante (mise en page en
// colonnes façon « type de cloison / de plafond… », comme dans la maquette de référence).
// CCTP-05 : ces familles ont leur propre questionnaire. Seules l'identité, la géométrie, la prescription et les responsabilités
// du lot leur restent communes ; feu, acoustique, interfaces… ne leur sont pas posés (le contrat applicability_112 les exclut aussi).
// CCTP-09 : ouvrages fixés sur deux supports distincts (bas / haut). Une ancienne réponse unique « support réel » n'est jamais copiée
// dans les deux champs : elle est rappelée, et proposée seulement si elle contient déjà les deux informations.
const TWO_SUPPORT_FAMILIES=new Set(['cloison','habillage','gaine','installation_provisoire']);
const splitLegacySupport=(text,options)=>{
 const pick=part=>options.find(option=>!/^(autre|à confirmer)$/i.test(option)&&part.toLowerCase().includes(option.toLowerCase()));
 const found=String(text||'').match(/(.+?)\s+(?:en\s+)?pied\s*[\/;,\-–]\s*(.+?)\s+(?:en\s+)?t[êe]te/i);
 return found?{bottom:pick(found[1]),top:pick(found[2])}:null;
};
const FAMILY_DESC={prestation_perso:'Prestation issue d’un document, sans questionnaire',cloison:'Distribution, séparation, cloison spéciale',doublage:'Doublage thermique, acoustique ou habillage de mur',plafond:'Fixe, suspendu, démontable, acoustique',gaine:'Gaines techniques, réseaux, coffres',habillage:'Bâtis-supports, poutres, retombées, éléments divers',protection_feu:'Protection de structure ou élément existant',acoustique:'Panneaux, îlots et corrections acoustiques',combles:'Rampants, combles perdus ou aménagés',enduit:'Enduits plâtre, reprises et réparations',installation_provisoire:'Cloison provisoire, protection de zone, sas de chantier',demolition_depose:'Dépose de cloisons, doublages, plafonds réalisée par le lot'};
const FAMILY_LABEL={prestation_perso:'Prestation personnalisée',cloison:'Cloison',doublage:'Doublage',plafond:'Plafond / faux-plafond',gaine:'Gaine / coffre',habillage:'Habillage',protection_feu:'Protection feu',acoustique:'Traitement acoustique',combles:'Combles / rampants',enduit:'Enduit / reprise',installation_provisoire:'Installation provisoire',demolition_depose:'Démolition / dépose'};
// Une proposition IA n'est pertinente que pour l'ouvrage dont la réponse en est issue.
const sameAsCandidate=(candidate,value)=>candidate&&String(Array.isArray(value)?value.join(' ; '):value??'')===String(Array.isArray(candidate.value)?candidate.value.join(' ; '):candidate.value??'');
const filled=value=>value!==''&&value!=null&&(!Array.isArray(value)||value.length>0);

// Retours MOE V22.5 : formulation contextualisée de l'étanchéité à l'air pour une cloison.
const labelFor=(question,family)=>question.id==='Q-AIR01'&&family==='cloison'?'Une continuité d’étanchéité à l’air avec le doublage est-elle requise ?':question.label;
// Questions à choix multiples : une pastille par choix (plusieurs possibles). La valeur reste le texte « a ; b » attendu par la rédaction.
const MULTI_TYPES=['multi','multi_text'];
const isNone=item=>/^aucune?( particularité| exigence particulière)?$/i.test(item.trim());
const asItems=value=>(Array.isArray(value)?value:String(value??'').split(' ; ')).map(item=>String(item).trim()).filter(Boolean);
const EXTRA_PREFIX='Autre : ';

// Questions personnalisées par l'agence (badge discret « Agence ») : lues une fois, relues après une modification depuis le crayon.
let agencyIdsPromise=null;
const loadAgencyIds=()=>agencyIdsPromise||(agencyIdsPromise=listQuestionChanges().then(rows=>new Set(rows.filter(row=>row.status==='validated'&&row.kind==='question').map(row=>row.questionId))).catch(()=>new Set()));
if(typeof window!=='undefined')window.addEventListener('calepin:question-changed',()=>{agencyIdsPromise=null});

// CCTP-10 : réponse libre d'une liste extensible, enregistrée « Autre : texte » (vraie réponse pour les règles, le CCTP, l'assistant et l'historique).
const isOtherAnswer=value=>/^autre(\s*:|$)/i.test(String(value||'').trim());
const otherText=value=>String(value||'').replace(/^\s*autre\s*:?\s?/i,'');
const otherAnswer=text=>text.trim()?`Autre : ${text}`:'Autre';
// Rappel de l'ancienne réponse « support réel » (Q-G04) pour les ouvrages à deux supports : jamais copiée automatiquement.
function LegacySupport({work,manifest,onChange}){
 const legacy=String(work?.answers?.['Q-G04']||'').trim();
 if(!legacy||!TWO_SUPPORT_FAMILIES.has(work?.family)||String(work?.answers?.['Q-SUP01']||'').trim())return null;
 const optionsOf=id=>parseOptions(manifest.questions.find(question=>question.id===id)?.options);
 const guess=splitLegacySupport(legacy,optionsOf('Q-SUP01'));
 const top=guess?splitLegacySupport(legacy,optionsOf('Q-SUP03')):null;
 const proposal=guess?.bottom&&top?.top?{bottom:guess.bottom,top:top.top}:null;
 return <div className="pl-legacy" data-support-legacy><b>Ancienne réponse « support réel » :</b> <i>{legacy}</i><p>Cette réponse mélangeait le pied et la tête de l’ouvrage. Indiquez maintenant le support bas et le support haut ci-dessous.</p>{proposal&&<button type="button" className="secondary" data-support-legacy-apply onClick={()=>{onChange('Q-SUP01',proposal.bottom);onChange('Q-SUP03',proposal.top)}}>Proposition : bas = {proposal.bottom} · haut = {proposal.top} (confirmer)</button>}</div>;
}

// CCTP-11 : exigences par performance et par localisation. Une ligne par exigence, enregistrée « performance | niveau | localisation ».
const parseRequirements=value=>String(value||'').split('\n').filter(line=>line.length).map(line=>{const [performance='',level='',where='']=line.split('|').map(cell=>cell.trim());return {performance,level,where}});
const joinRequirements=rows=>rows.map(row=>`${row.performance} | ${row.level} | ${row.where}`).join('\n');
function RequirementsField({question,value,onChange,label,choices}){
 const rows=parseRequirements(value); const options=choices?.length?choices:parseOptions(question.options);   // yh8Rvy0F : seules les performances choisies sont proposées
 const set=(index,patch)=>onChange(joinRequirements(rows.map((row,i)=>i===index?{...row,...patch}:row)));
 return <div className="pl-question pl-requirements" data-question-id={question.id} data-requirements><span className="pl-question-head"><b>{label}</b><small>{question.id}</small></span>
  {rows.length>0&&<div className="pl-req-table" role="table" aria-label={label}><div className="pl-req-row head" role="row"><span>Performance</span><span>Niveau exigé</span><span>Localisation</span><span/></div>
   {rows.map((row,index)=><div className="pl-req-row" role="row" key={index} data-requirement-row><select aria-label="Performance" value={row.performance} onChange={event=>set(index,{performance:event.target.value})}><option value="">Sélectionner…</option>{options.map(option=><option key={option}>{option}</option>)}</select><input aria-label="Niveau exigé" value={row.level} onChange={event=>set(index,{level:event.target.value})} placeholder="Ex. EI60, 48 dB"/><input aria-label="Localisation" value={row.where} onChange={event=>set(index,{where:event.target.value})} placeholder="Ex. local archives"/><button type="button" aria-label="Retirer cette exigence" onClick={()=>onChange(joinRequirements(rows.filter((_,i)=>i!==index)))}>×</button></div>)}</div>}
  <button type="button" className="secondary" data-requirement-add onClick={()=>onChange(joinRequirements([...rows,{performance:'',level:'',where:''}]))}>+ Ajouter une exigence</button>
 </div>;
}

// yh8Rvy0F : performance cochée → blocs détaillés qui lui correspondent (même table que le contrat applicability_112)
const PERF_WIDGETS={'Feu':['CW-FIRE'],'Acoustique':['CW-ACOUSTIC'],'Thermique':['CW-THERMAL'],'Hygiène':['CW-HUMIDITY','CW-ENV'],'Résistance aux chocs':['CW-IMPACT'],'Sûreté':['CW-SECURITY'],'Sismique':['CW-SEISMIC']};

// 1041 : unité attendue d'une réponse chiffrée (même règle que le CCTP et la DPGF : question_measures.py)
const withMeasure=(manifest,question)=>manifest.measures?.[question.id]?{...question,measure:manifest.measures[question.id]}:question;
/** 1044 : le crayon transmet la question ET l'ouvrage concerné. */
const openPersonalization=(questionId,workId)=>window.dispatchEvent(new CustomEvent('calepin:inline-personalize',{detail:{entityType:'question',entityId:questionId,workId:workId||null}}));
function QuestionField({question,value,onChange,candidate,family,choices,workId}){
 const [agency,setAgency]=useState(false);
 useEffect(()=>{let live=true;loadAgencyIds().then(ids=>{if(live)setAgency(ids.has(question.id))});return()=>{live=false}},[question.id]);
 // PLATRERIE-01 : certaines listes dépendent de la famille d'ouvrage (options_by_family) ; une ancienne réponse hors liste reste affichée.
 const baseOptions=parseOptions(question.options_by_family?.[family]||question.options);
 // vK9C5Dm7 : toute question dont les réponses sont exclusivement Non / Oui / À confirmer utilise la même liste déroulante (jamais un pseudo-champ texte).
 const yesNoConfirm=baseOptions.length>=2&&baseOptions.every(option=>['non','oui','à confirmer'].includes(option.toLowerCase()))&&['single','yes_no_value'].includes(question.answer_type);
 const legacyAnswer=question.answer_type==='single'&&Array.isArray(question.legacy_options)&&question.legacy_options.includes(value);   // PLATRERIE-02 : ancienne réponse retirée de la liste, conservée tant qu'on ne la change pas
 const options=(question.options_by_family&&question.answer_type==='single'&&value&&!baseOptions.includes(value))||legacyAnswer||(yesNoConfirm&&value&&!baseOptions.includes(value))?[...baseOptions,value]:baseOptions; const isLong=['textarea','multi_text','responsibility_matrix'].includes(question.answer_type);
 const label=labelFor(question,family);
 if(question.answer_type==='requirements')return <RequirementsField question={question} value={value} onChange={onChange} label={label} choices={choices}/>;
 if(options.length&&MULTI_TYPES.includes(question.answer_type)){
  const items=asItems(value); const extra=question.id==='Q-P06'?(items.find(item=>item.startsWith(EXTRA_PREFIX))||'').slice(EXTRA_PREFIX.length):'';
  const chosen=question.id==='Q-P06'?items.filter(item=>!item.startsWith(EXTRA_PREFIX)):items;
  const ext=Boolean(question.extensible); const otherItem=ext?chosen.find(isOtherAnswer):undefined; const isOtherOption=option=>ext&&option==='Autre';
  const shown=[...options,...chosen.filter(item=>!options.includes(item)&&!(ext&&isOtherAnswer(item)))];
  const commit=(list,extraText)=>{const out=[...list];if(question.id==='Q-P06'&&extraText.trim())out.push(EXTRA_PREFIX+extraText.trim());onChange(out.join(' ; '))};
  const isOn=option=>isOtherOption(option)?otherItem!==undefined:chosen.includes(option);
  const toggle=option=>{
   const on=isOn(option);
   let next=on?chosen.filter(item=>isOtherOption(option)?!isOtherAnswer(item):item!==option):[...chosen,option];
   if(!on&&isNone(option))next=[option]; else if(!on)next=next.filter(item=>!isNone(item));
   commit(next,isNone(option)&&!on?'':extra);
  };
  return <div className="pl-question pl-multi" data-question-id={question.id} data-multi-question><span className="pl-question-head"><b>{label}</b>{agency&&<span className="pl-agency-badge" data-agency-badge title="Question personnalisée par votre agence">Agence</span>}<small>{question.id}</small><InlinePersonalizationTrigger label="Personnaliser cette question pour mon agence" onOpen={()=>openPersonalization(question.id,workId)}/></span>
   <div className="pl-chips" role="group" aria-label={label}>{shown.map(option=><button type="button" key={option} className={isOn(option)?'on':''} aria-pressed={isOn(option)} data-choice={option} onClick={()=>toggle(option)}>{question.option_labels?.[option]||option}</button>)}</div>
   {otherItem!==undefined&&<input className="pl-other-input" data-other-input value={otherText(otherItem)} onChange={event=>commit(chosen.map(item=>item===otherItem?otherAnswer(event.target.value):item),extra)} placeholder="Précisez votre réponse…" aria-label={`${label} — réponse personnalisée`}/>}
   {question.id==='Q-P06'&&<div className="pl-extra"><b>Quelles limites de prestations voulez-vous ajouter ?</b><textarea rows={2} data-multi-extra value={extra} onChange={event=>commit(chosen.filter(item=>!isNone(item)),event.target.value)} placeholder="Ajoutez ici une limite particulière au projet…"/></div>}
   {candidate&&<span className="pl-evidence"><Sparkles size={12}/><span><b>Proposition IA · {Math.round(candidate.confidence*100)} %</b><small>{candidate.evidence||candidate.source}</small></span></span>}
  </div>;
 }
 return <label className="pl-question" data-question-id={question.id}><span className="pl-question-head"><b>{label}</b>{agency&&<span className="pl-agency-badge" data-agency-badge title="Question personnalisée par votre agence">Agence</span>}<small>{question.id}</small><InlinePersonalizationTrigger label="Personnaliser cette question pour mon agence" onOpen={()=>openPersonalization(question.id,workId)}/></span>{question.help&&<small className="pl-help" data-question-help>{question.help}</small>}{legacyAnswer&&question.legacy_note&&<small className="pl-help pl-legacy-note" data-legacy-answer>{question.legacy_note}</small>}{options.length&&(question.answer_type==='single'||yesNoConfirm)?<><select value={question.extensible&&isOtherAnswer(value)?'Autre':(value||'')} onChange={event=>onChange(event.target.value==='Autre'&&isOtherAnswer(value)?value:event.target.value)}><option value="">Sélectionner…</option>{options.map(option=><option key={option} value={option}>{question.option_labels?.[option]||option}</option>)}</select>{question.extensible&&isOtherAnswer(value)&&<input className="pl-other-input" data-other-input value={otherText(value)} onChange={event=>onChange(otherAnswer(event.target.value))} placeholder="Précisez votre réponse…" aria-label={`${label} — réponse personnalisée`}/>}</>:isLong?<textarea rows={3} value={Array.isArray(value)?value.join(' ; '):value||''} onChange={event=>onChange(event.target.value)} placeholder="À renseigner…"/>:<input value={Array.isArray(value)?value.join(' ; '):value||''} onChange={event=>onChange(event.target.value)} placeholder={options.length?options.join(' · '):'À renseigner…'}/>}{(()=>{const hint=measureHint(question.measure,value);return hint?<small className="pl-help" data-measure-hint style={hint.error?{color:'#8a2d2d'}:undefined}>{hint.text}</small>:null})()}<UnitChips measure={question.measure} value={value} onChange={onChange}/> {candidate&&<span className="pl-evidence"><Sparkles size={12}/><span><b>Proposition IA · {Math.round(candidate.confidence*100)} %</b><small>{candidate.evidence||candidate.source}</small></span></span>}</label>
}

/** Indicateurs de la « revue documentaire » : calculés sur les mêmes questions visibles que le questionnaire (même moteur de règles). */
export function enumerateQuestions(manifest,state){
 const questionMap=Object.fromEntries(manifest.questions.map(question=>[question.id,withMeasure(manifest,question)]));
 const widgets=manifest.widgets.map(widget=>({...widget,scope:widgetScope(widget)}));
 const visible=(widget,answers)=>widget.questions.map(id=>questionMap[id]).filter(question=>question&&!PROJECT_GLOBAL_QUESTION_IDS.has(question.id)&&isQuestionVisible(question.id,manifest.applicability,answers));
 const items=[];
 widgets.filter(widget=>widget.scope==='project').forEach(widget=>visible(widget,state.project).forEach(question=>items.push({scope:'project',id:question.id,question,value:state.project[question.id],answered:filled(state.project[question.id])})));
 (state.works||[]).forEach(work=>{const answers={...state.project,...(work.answers||{}),__family:work.family};widgets.filter(widget=>widget.scope==='work'&&widgetFits(widget,work.family)).forEach(widget=>visible(widget,answers).forEach(question=>items.push({scope:work.id,work,id:question.id,question,value:(work.answers||{})[question.id],answered:filled((work.answers||{})[question.id])})))});
 return [...new Map(items.map(item => [JSON.stringify([item.scope, item.id]), item])).values()];
}
export function questionnaireStats(manifest,state){
 const items=enumerateQuestions(manifest,state);
 const prov=item=>state.provenance?.[item.scope]?.[item.id];
 const proposals=items.filter(item=>prov(item)?.status==='DOCUMENT_INFERRED');
 return {total:items.length,answered:items.filter(item=>item.answered).length,found:items.filter(item=>prov(item)?.status==='DOCUMENT_CONFIRMED').length,
  toVerify:proposals.filter(item=>prov(item).validation==='UNREVIEWED').length,proposals:proposals.length,verified:proposals.filter(item=>prov(item).validation!=='UNREVIEWED').length,
  missing:items.filter(item=>!item.answered).length,conflicts:(state.conflicts||[]).filter(conflict=>!conflict.resolved&&conflict.kind!=='to_confirm').length};
}

const where=item=>`${item.documentName||'document'}${item.page?` — p.${item.page}`:''}`;

/** 07 Finalisation : écran de contrôle avant génération — pleine largeur, du plus important au moins important (obligatoire / recommandé / facultatif / à confirmer). Une question vide n'est jamais lue « Non ». */
function FinalisationReview({review,completed,total,open,onToggle,onGo}){
 const LEVELS={mandatory:['Obligatoire','#b42318'],recommended:['Recommandé','#b45309'],optional:['Facultatif','#2563a8']};
 const count=review.missing.length;
 return <section className="pl-final" data-finalisation-review>
  <div className="pl-final-card" data-final-state><h3>État du questionnaire</h3>
   <p className="pl-final-big"><b>{completed}</b> / {total} réponses renseignées</p>
   <ul className="pl-final-counts">{review.mandatory>0&&<li data-final-count="mandatory"><i style={{background:LEVELS.mandatory[1]}}/> {review.mandatory} information{review.mandatory>1?'s':''} importante{review.mandatory>1?'s':''} manquante{review.mandatory>1?'s':''}</li>}
    {review.toConfirm.length>0&&<li data-final-count="confirm"><i style={{background:'#c2710c'}}/> {review.toConfirm.length} réponse{review.toConfirm.length>1?'s':''} à confirmer</li>}
    {review.recommended>0&&<li data-final-count="recommended"><i style={{background:LEVELS.recommended[1]}}/> {review.recommended} information{review.recommended>1?'s':''} recommandée{review.recommended>1?'s':''}</li>}
    {review.optional>0&&<li data-final-count="optional"><i style={{background:LEVELS.optional[1]}}/> {review.optional} information{review.optional>1?'s':''} facultative{review.optional>1?'s':''}</li>}
    {count===0&&review.toConfirm.length===0&&<li data-final-count="none">Rien ne manque : le questionnaire est complet.</li>}</ul></div>
  {count>0&&<div className="pl-final-card" data-unanswered-yesno><h3>Informations à compléter</h3>
   <p><b>{count} réponse{count>1?'s restent non renseignées':' reste non renseignée'}.</b></p>
   <p className="pl-final-note">Une question non renseignée n’est jamais interprétée comme « Non ».</p>
   <button type="button" className="secondary" data-final-toggle aria-expanded={open} onClick={onToggle}>{open?'Masquer les questions':'Afficher les questions'}</button>
   {open&&<div className="pl-final-list" data-final-list>{Object.entries(review.groups).map(([step,items])=><details key={step} open className="pl-final-group"><summary>{step.replace(/^d+s*/,'')} — {items.length}</summary>
    {items.map(item=><div key={item.scope+item.id} className="pl-final-row" data-final-row={item.id}><span className="pl-final-q"><b>{item.question.label}</b><small>{item.work?(item.work.answers?.['Q-W01']||item.work.label||'Ouvrage')+' · ':''}{item.widgetTitle} · <em style={{color:LEVELS[item.level][1]}}>{LEVELS[item.level][0]}</em></small></span><button type="button" className="secondary" onClick={()=>onGo(item)}>Répondre</button></div>)}</details>)}</div>}</div>}
  {review.toConfirm.length>0&&<div className="pl-final-card" data-final-confirm><h3>À confirmer</h3><p><b>{review.toConfirm.length} réponse{review.toConfirm.length>1?'s restent':' reste'} à confirmer.</b></p>
   <ul className="pl-final-confirm-list">{review.toConfirm.map(item=><li key={item.scope+item.id}><button type="button" className="link-button" onClick={()=>onGo(item)}>{item.question.label}</button></li>)}</ul></div>}
 </section>;
}

/** Provenance d'une réponse issue des documents : trouvée (vert), à confirmer (bleu), modifiée / confirmée, ou conflit à arbitrer. */
function ProvenanceBar({prov,conflict,onConfirm,onUseCandidate,onOpenSource}){
 // 1051 : réponse déduite d'un document, jamais enregistrée sans accord
 if(conflict&&!conflict.resolved&&conflict.kind==='to_confirm')return <div className="pl-prov pl-prov-inferred" data-to-confirm={conflict.questionId} role="group" aria-label="Réponse à confirmer">
  <span><b>À confirmer</b> — {conflict.past?`lu dans « ${conflict.past} »`:'proposition lue dans vos documents'}{conflict.candidates[0]?.page?`, page ${conflict.candidates[0].page}`:''} : <b>{[conflict.candidates[0]?.value??''].flat().join(', ')}</b>{conflict.reason&&<small style={{display:'block'}}>{conflict.reason}</small>}</span>
  <span>{conflict.candidates[0]?.documentId&&<button type="button" className="link-button" onClick={()=>onOpenSource(conflict.candidates[0])}>Voir la source</button>}{conflict.past&&<button type="button" className="link-button" data-to-confirm-skip onClick={()=>onUseCandidate(null)}>Ne pas reprendre</button>}<button type="button" data-to-confirm-use onClick={()=>onUseCandidate(conflict.candidates[0])}>Confirmer</button></span></div>;
 if(conflict&&!conflict.resolved)return <div className="pl-conflict" data-conflict={conflict.questionId} role="group" aria-label="Documents contradictoires">
  <b>⚠ {conflict.kind==='update'?'Nouvelle information contradictoire détectée':'Documents contradictoires'}</b>
  {conflict.candidates.map((candidate,index)=><div key={index} data-conflict-candidate><span><b>{candidate.documentName||'Votre réponse'}{candidate.page?` — p.${candidate.page}`:''}</b> : {String(candidate.value)}</span>
   <span>{candidate.documentId&&<button type="button" className="link-button" onClick={()=>onOpenSource(candidate)}>Voir la source</button>}<button type="button" data-conflict-use onClick={()=>onUseCandidate(candidate)}>Utiliser {String(candidate.value)}</button></span></div>)}
  <small>Vous pouvez aussi saisir une autre valeur dans le champ ci-dessus : le conflit disparaît dès que vous la validez.</small></div>;
 if(!prov)return null;
 if (prov.status === "DOCUMENT_CONFIRMED" && prov.documentId && !prov.origin && onOpenSource) {
  return <div className="pl-prov pl-prov-document"><span>{where(prov)}</span>
   <button type="button" className="link-button" onClick={() => onOpenSource(prov)}>Voir la source</button>
  </div>;
 }
 if(prov.level==='PUBLIC_DCE'||prov.level==='DEMO_HYPOTHESIS'||prov.level==='DEMO_ASSUMPTION'||prov.status==='DEMO_HYPOTHESIS'){
  const doc=prov.level==='PUBLIC_DCE';const done=prov.validation==='CONFIRMED_BY_USER';
  return <div className={`pl-prov pl-prov-${doc?'document':'demo'}`} data-provenance={doc?'document':'demo'} data-provenance-level={prov.level}>
   <span><b className={`pl-badge ${doc?'doc':'demo'}`}>{done?'Validé par vous':doc?'Document':'Proposé par Calepin'}</b> {doc?where(prov):'suggestion métier, pas lue dans vos documents — à accepter ou à modifier'}{!doc&&<details className='pl-prov-why' data-prov-why><summary>Pourquoi cette proposition ?</summary><p>Calepin propose cette valeur d’après le contexte du projet et les usages courants du métier. Elle ne vient pas de vos documents et n’invente aucune valeur réglementaire : elle reste à vous de l’accepter ou de la modifier (champ ci-dessus).</p></details>}</span>
   <span>{doc&&prov.sourceUrl&&<a className="link-button" data-prov-source href={prov.sourceUrl} target="_blank" rel="noreferrer">Voir la source</a>}{!done&&<button type="button" data-prov-confirm onClick={onConfirm}>{doc?'Confirmer':'Accepter'}</button>}</span></div>;
 }
 if(prov.origin==='DOCUMENT_INGESTION'&&prov.validation!=='EDITED_BY_USER')return <div className="pl-prov pl-prov-ingestion" data-provenance="ingestion" data-provenance-fact={prov.factId||''}>
  <details><summary><b className="pl-badge doc" data-prov-origin={prov.status==="DOCUMENT_INFERRED"||prov.derived?"inferred":"document"}>{prov.status==="DOCUMENT_INFERRED"||prov.derived?"Déduit d’un document":"Issu d’un document"}</b> Renseigné depuis vos documents — {where(prov)}</summary>
   <ul className="pl-prov-detail">{prov.excerpt&&<li data-prov-excerpt>Passage : « {prov.excerpt} »</li>}{prov.factId&&<li>Information extraite n° {prov.factId}</li>}{prov.validatedAt&&<li data-prov-validated>Validée le {new Date(prov.validatedAt).toLocaleDateString('fr-FR')}</li>}<li>Historique des corrections : dans Documents › Informations extraites</li></ul></details>
  <span>{prov.documentId&&<button type="button" className="link-button" data-prov-source onClick={()=>onOpenSource(prov)}>Voir la source</button>}{prov.factId&&<> · <button type="button" className="link-button" data-prov-fact onClick={()=>window.dispatchEvent(new CustomEvent('calepin:open-fact',{detail:{factId:prov.factId}}))}>Voir l’information dans Documents</button></>}</span>
 </div>;
 const reviewed=prov.validation!=='UNREVIEWED';
 const kind=prov.validation==='EDITED_BY_USER'?'edited':prov.validation==='CONFIRMED_BY_USER'?'confirmed':prov.status==='DOCUMENT_INFERRED'?'inferred':'found';
 return <div className={`pl-prov pl-prov-${kind}`} data-provenance={kind}>
  <span>{kind==='found'&&<>🟢 Trouvé dans les documents — {where(prov)}</>}{kind==='inferred'&&<>🔵 Proposition à confirmer — {where(prov)}</>}
   {kind==='confirmed'&&<>✓ Confirmé par vous — {where(prov)}</>}{kind==='edited'&&<><b className="pl-badge" data-prov-origin="manual">Modifiée manuellement</b> Valeur documentaire initiale : <b>{String(prov.original)}</b> ({where(prov)})</>}</span>
  <span>{prov.documentId&&<button type="button" className="link-button" data-prov-source onClick={()=>onOpenSource(prov)}>{kind==='edited'?'Voir la source initiale':'Voir la source'}</button>}
   {!reviewed&&<button type="button" data-prov-confirm onClick={onConfirm}>Confirmer</button>}</span>
 </div>;
}

const DOC_MODES=[{id:'notice',label:'Notice descriptive',hint:'Synthétique, centrée sur les prestations essentielles'},{id:'cctp',label:'CCTP détaillé',hint:'Prescription technique et contractuelle complète'}];

const STANDARD_TYPES=TYPE_QUESTION; // question qui donne le type d'un ouvrage de cette famille
export function PlatrerieQuestionnaire({focus,manifest,state,candidates,onOpenProof,docMode,onChangeDocMode,projectId,onChangeProject,onChangeWork,onCreateWork,onChangeWorkFamily,onDeleteWork,onDuplicateWork,onProgressChange,onBack,onGenerate,generating,onProvenance,onResolveConflict,onAddDocuments,lotName='Plâtrerie',onOrigin,onWorkTexts,onFlush}){
 const [peek,setPeek]=useState(null);   // LIB-UX-14 : ouvrage dont on regarde le texte du CCTP
 const {isAgency}=useWorkspaces();const [templateWork,setTemplateWork]=useState(null);
 // La question à laquelle on répond garde sa place à l'écran : répondre peut faire apparaître, disparaître ou replier d'autres blocs (questions conditionnelles, étapes), ce qui décalait la page.
 const anchor=useRef(null);
 const remember=event=>{const node=event.target?.closest?.('[data-question-id]');if(node)anchor.current={id:node.getAttribute('data-question-id'),top:node.getBoundingClientRect().top,at:Date.now()}};
 useLayoutEffect(()=>{
  const adjust=()=>{const a=anchor.current;if(!a||Date.now()-a.at>900)return;const node=document.querySelector(`[data-question-id="${CSS.escape(a.id)}"]`);if(!node)return;const delta=node.getBoundingClientRect().top-a.top;if(Math.abs(delta)<2)return;let scroller=node.parentElement;while(scroller&&scroller!==document.body&&!(scroller.scrollHeight>scroller.clientHeight+1&&/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)))scroller=scroller.parentElement;(scroller&&scroller!==document.body?scroller:window).scrollBy({top:delta,behavior:'instant'})};
  adjust();const timers=[80,250,600].map(ms=>setTimeout(adjust,ms));return()=>timers.forEach(clearTimeout);
 });
 // Ticket 991 : nature, destination, occupation et phases viennent des Informations générales (source unique) ; on les recopie dans les réponses projet pour la génération mais on ne les redemande plus.
 const inherited=useInheritedProjectAnswers(projectId);
 useEffect(()=>{Object.entries(inherited).forEach(([id,value])=>{if(String(state.project?.[id]??'')!==String(value))onChangeProject(id,value)})},[inherited]);// eslint-disable-line react-hooks/exhaustive-deps
 const questionMap=useMemo(()=>Object.fromEntries(manifest.questions.map(question=>[question.id,withMeasure(manifest,question)])),[manifest]);
 const questionsById=useMemo(()=>new Map(Object.entries(questionMap)),[questionMap]);
 const candidateMap=useMemo(()=>Object.fromEntries(candidates.map(item=>[item.questionId,item])),[candidates]);
 const widgets=useMemo(()=>manifest.widgets.map(widget=>({...widget,scope:widgetScope(widget)})),[manifest]);
 const steps=useMemo(()=>[...new Set(widgets.map(widget=>widget.step))],[widgets]);
 const families=useMemo(()=>widgets.filter(widget=>widget.id.startsWith('CW-FAMILY-')).map(widget=>({code:FAMILY_CODE[widget.id.replace('CW-FAMILY-','')]||widget.id,label:FAMILY_LABEL[FAMILY_CODE[widget.id.replace('CW-FAMILY-','')]]||widget.title,desc:FAMILY_DESC[FAMILY_CODE[widget.id.replace('CW-FAMILY-','')]]||''})),[widgets]);
 const [todoOpen,setTodoOpen]=useState(null); // null : fermé ; '' : premier onglet utile ; sinon l'onglet demandé
 const [workSearch,setWorkSearch]=useState('');const [workFamily,setWorkFamily]=useState('');const [workStatus,setWorkStatus]=useState('');
 const [answerView,setAnswerView]=useState('Toutes');
 const [groupBy,setGroupBy]=useState('ouvrage');
 const answerRows=useMemo(()=>{
  const rows=enumerateQuestions(manifest,state);
  for(const [id,value] of Object.entries(inherited||{})){
   if(questionMap[id]&&filled(value)&&PROJECT_GLOBAL_QUESTION_IDS.has(id))rows.push({scope:'project',id,value,question:questionMap[id],answered:true,inherited:true});
  }
  return withStatus(rows.map(i=>{
   const p=state.provenance?.[i.scope]?.[i.id];
   const widget=widgets.find(w=>w.questions.includes(i.id)&&(!i.work||widgetFits(w,i.work.family)));
   const pending=String(i.value)==='À confirmer'||(p?.validation!=='CONFIRMED_BY_USER'&&p?.validation!=='EDITED_BY_USER'&&
    (['DEMO_ASSUMPTION','DEMO_HYPOTHESIS'].includes(p?.level)||['DOCUMENT_INFERRED','DEMO_HYPOTHESIS'].includes(p?.status)||p?.status==='TO_CONFIRM'));
   const origin=i.inherited?'Projet':!i.answered?'À compléter':pending?'À confirmer':p?.validation==='EDITED_BY_USER'?'Manuelles':
    p?.origin==='DOCUMENT_INGESTION'||p?.level==='PUBLIC_DCE'||['DOCUMENT_CONFIRMED','DOCUMENT_INFERRED'].includes(p?.status)?'Documents':
    p?.level?.startsWith('DEMO_')||p?.status==='DEMO_HYPOTHESIS'?'Suggestions validées':
    ['RULE','REFERENCE','REFERENTIAL'].includes(p?.origin)?'Règles': 'Manuelles';
   return {...i,p,origin,step:widget?.step||'Projet',group:widget?.title,pending:i.answered&&pending};
  }),state).map(i=>({...i,registered:i.status==='done'}));
 },[manifest,state,inherited,questionMap,widgets]);
 const filteredAnswers=label=>answerRows.filter(i=>label==='Toutes'||(label==='Renseignées'?i.registered:i.origin===label));
 const ownRows=useMemo(()=>answerRows.filter(row=>!row.inherited),[answerRows]); // les informations générales du projet se comptent dans le cadrage
 const hidden=useMemo(()=>hiddenDecisions(answerRows,state),[answerRows,state]);
 const counts=useMemo(()=>{const all=countStatus(ownRows);const more=kind=>hidden.filter(row=>(row.kind==='to_confirm')===(kind==='confirm')).length;const confirm=all.confirm+more('confirm'),conflict=all.conflict+more('conflict');return {...all,confirm,conflict,todo:confirm+conflict+all.missing}},[ownRows,hidden]);
 const workCounts=useMemo(()=>Object.fromEntries(state.works.map(work=>[work.id,countStatus(ownRows.filter(row=>row.scope===work.id))])),[ownRows,state.works]);
 // CCTP-08 : une question Oui/Non sans réponse a trois états (non renseignée / Oui / Non). Non renseignée n'est JAMAIS lue comme « Non » : on la signale avant la génération.
 // 07 Finalisation : mêmes questions applicables que le questionnaire (enumerateQuestions), classées par niveau, groupées par étape.
 const finalReview=useMemo(()=>{
  const widgetOf=id=>widgets.find(w=>w.questions.includes(id));
  const missing=[];const toConfirm=[];
  ownRows.forEach(item=>{
   const widget=widgetOf(item.id);const base={...item,step:widget?.step||'Autres',widgetTitle:widget?.title||''};
   if(!item.answered&&item.status!=='confirm'){const isYesNo=item.question.answer_type==='single'&&/(^|;\s*)oui(\s*;|$)/i.test(String(item.question.options||''));
    const level=item.status==='missing'?'mandatory':isYesNo?'recommended':'optional';missing.push({...base,level});}
   if(item.status==='confirm')toConfirm.push(base);
  });
  const groups={};missing.forEach(item=>{(groups[item.step]=groups[item.step]||[]).push(item)});
  return {missing,toConfirm,groups,mandatory:missing.filter(i=>i.level==='mandatory').length,recommended:missing.filter(i=>i.level==='recommended').length,optional:missing.filter(i=>i.level==='optional').length};
 },[widgets,ownRows]);
 const documentReview=Object.values(state.provenance||{}).some(scope=>Object.values(scope||{}).some(entry=>!entry?.past))||(state.conflicts||[]).some(conflict=>!conflict.past); // une reprise d'ancien CCTP n'est pas une extraction des documents du projet
 // L'étape et l'ouvrage courant survivent à un rafraîchissement du navigateur (ticket 992) : deux axes indépendants, mémorisés par projet.
 const storageKey=projectId?`calepin.questionnaire.${projectId}`:null;
 const saved=useMemo(()=>{try{return storageKey?JSON.parse(localStorage.getItem(storageKey)||'null'):null}catch{return null}},[storageKey]);// eslint-disable-line react-hooks/exhaustive-deps
 const [stepIndex,setStepIndex]=useState(()=>{const index=saved?steps.indexOf(saved.step):-1;return index>=0?index:0});
 const [activeWorkId,setActiveWorkId]=useState(()=>state.works.find(item=>item.id===saved?.work)?.id||state.works[0]?.id||null);
 useEffect(()=>{if(projectId)publishLive({projectId,activeWorkId})},[projectId,activeWorkId]);
 const [ctxEditing,setCtxEditing]=useState(false);
 const [questionView,setQuestionView]=useState(()=>['todo','done'].includes(saved?.view)?saved.view:'all');
 const statusOf=useMemo(()=>new Map(answerRows.map(row=>[row.scope+'|'+row.id,row.status])),[answerRows]);
 const inView=status=>questionView==='all'||(questionView==='todo'?['missing','confirm','conflict'].includes(status):status==='done');
 // une question à laquelle on vient de répondre reste affichée jusqu'au prochain changement d'étape, d'ouvrage ou de vue
 const held=useRef({at:'',ids:new Set()});const heldAt=[questionView,stepIndex,activeWorkId].join('|');if(held.current.at!==heldAt)held.current={at:heldAt,ids:new Set()};
 const inQuestionView=(scope,id)=>{const key=scope+'|'+id;if(inView(statusOf.get(key)))held.current.ids.add(key);return held.current.ids.has(key)};
 useEffect(()=>{if(storageKey&&steps[stepIndex])try{localStorage.setItem(storageKey,JSON.stringify({step:steps[stepIndex],work:activeWorkId,view:questionView}))}catch{/* stockage indisponible : le contexte reste en mémoire */}},[storageKey,stepIndex,activeWorkId,steps,questionView]);
 const [open,setOpen]=useState(widgets[0]?.id);
 const [creating,setCreating]=useState(false);
 const [tplMode,setTplMode]=useState(false); // false : création libre ; 'past' : ouvrages de l'agence ; 'standard' : types du Calepin
 const [stdFamily,setStdFamily]=useState('');const [stdPicks,setStdPicks]=useState([]);
 const reusable=useRef(false);
 const compat=useCompatibility(projectId,state);
 const [createFamily,setCreateFamily]=useState('');
 const [createLabel,setCreateLabel]=useState('');
 const [createLoc,setCreateLoc]=useState('');
 const [createFn,setCreateFn]=useState('');
 const [editingId,setEditingId]=useState(null);
 const activeWork=state.works.find(item=>item.id===activeWorkId)||state.works[0]||null;
 const [dismissed,setDismissed]=useState([]);
 const [recapOpen,setRecapOpen]=useState(false);const [finalListOpen,setFinalListOpen]=useState(false);
 const showMain=!recapOpen;
 const asText=value=>Array.isArray(value)?value.join(' ; '):String(value??'');
 const isProjectId=id=>/^Q-(?:P|R)\d+$/.test(id);
 const currentAnswer=id=>isProjectId(id)?state.project[id]:activeWork?.answers[id];
 const proposals=candidates.filter(item=>questionMap[item.questionId]&&!dismissed.includes(item.questionId)&&asText(currentAnswer(item.questionId))!==asText(item.value));
 const canApply=item=>isProjectId(item.questionId)||Boolean(activeWork);
 const acceptProposal=item=>{if(!canApply(item))return;if(isProjectId(item.questionId))onChangeProject(item.questionId,item.value);else onChangeWork(activeWork.id,item.questionId,item.value)};
 const confident=proposals.filter(item=>item.confidence>0.9&&canApply(item));

 const allAnswersFor=work=>({...state.project,...(work?.answers||{}),__family:work?.family});
 const visibleQuestionsFor=(widget,answers)=>widget.questions.map(id=>questionMap[id]).filter(question=>question&&!(question.id in inherited)&&!PROJECT_GLOBAL_QUESTION_IDS.has(question.id)&&isQuestionVisible(question.id,manifest.applicability,answers));

 const completed=counts.done,total=counts.total;
 useEffect(()=>{onProgressChange?.({answered:completed,total})},[completed,total,onProgressChange]);

 const step=steps[stepIndex]; const stepWidgets=widgets.filter(widget=>widget.step===step);
 const stepHasWorkWidgets=stepWidgets.some(widget=>widget.scope==='work');
 const isOuvragesStep=step==='02 Ouvrages';
 const gated=stepHasWorkWidgets&&!isOuvragesStep&&!state.works.length;
 // Widgets réellement applicables à l'ouvrage courant sur cette étape : sert à ouvrir d'office le premier groupe et à distinguer « aucune question applicable » d'un écran non chargé.
 const applicableWidgets=stepWidgets.filter(widget=>widgetFits(widget,activeWork?.family)&&(widget.scope==='project'||activeWork)&&visibleQuestionsFor(widget,widget.scope==='project'?state.project:allAnswersFor(activeWork)).some(question=>inQuestionView(widget.scope==='project'?'project':activeWork.id,question.id)));
 const stepQuestions=stepWidgets.filter(widget=>widgetFits(widget,activeWork?.family)&&(widget.scope==='project'||activeWork)).flatMap(widget=>visibleQuestionsFor(widget,widget.scope==='project'?state.project:allAnswersFor(activeWork)).map(question=>statusOf.get((widget.scope==='project'?'project':activeWork.id)+'|'+question.id)));
 useEffect(()=>{if(isOuvragesStep||gated||!applicableWidgets.length)return;if(!applicableWidgets.some(widget=>widget.id===open))setOpen(applicableWidgets[0].id)},[stepIndex,activeWorkId,applicableWidgets.length,questionView]);// eslint-disable-line react-hooks/exhaustive-deps
 useEffect(()=>{setCtxEditing(false)},[stepIndex,activeWorkId]);

 useEffect(()=>{if(!isOuvragesStep||!projectId)return;let live=true;getPastWorks(projectId).then(data=>{if(live)reusable.current=(data.works||[]).length>0},()=>{});return()=>{live=false}},[isOuvragesStep,projectId]);
 // ce que l'agence a déjà décrit vient d'abord ; sans rien à reprendre, on arrive directement sur la création
 const startCreate=()=>{setTplMode(reusable.current?'past':false);setCreating(true);setEditingId(null);setCreateFamily('');setCreateLabel('');setCreateLoc('');setCreateFn('')};
 // types d'ouvrages du questionnaire : une famille et son type, sans composition ni performance que l'utilisateur n'aurait pas choisie
 const standards=families.flatMap(family=>parseOptions(questionMap[STANDARD_TYPES[family.code]]?.options).filter(option=>!isOtherAnswer(option)&&option!=='Autre'&&!/^Autre /.test(option)).map(option=>({key:family.code+option,family:family.code,familyLabel:family.label,question:STANDARD_TYPES[family.code],option,name:option.toLowerCase().startsWith(family.label.slice(0,5).toLowerCase())?option:`${family.label} : ${option}`})));
 const useStandards=()=>{let last;for(const item of standards.filter(one=>stdPicks.includes(one.key))){last={id:crypto.randomUUID(),family:item.family};onCreateWork(item.family,item.name,{[item.question]:item.option},last.id)}const single=stdPicks.length===1;setStdPicks([]);setTplMode(false);if(single)openCharacteristics(last.id,last.family);else setCreating(false)};
 // « comme la dernière fois » : l'ouvrage arrive avec les réponses lues dans l'ancien CCTP ; localisation et quantités restent à saisir
 const usePastWorks=items=>{if(items.some(({work})=>!work.family))throw new Error('Choisissez d’abord le type d’ouvrage des modèles qui n’en ont pas.');let last;for(const {work,version} of items){last={id:crypto.randomUUID(),family:work.family};const values=Object.fromEntries(version.answers.map(row=>[row.questionId,row.value]));const from=version.templateId?{templateId:version.templateId,templateVersionId:version.templateVersionId,templateName:work.name,versionNumber:version.versionNumber}:{past:version.source.title};onCreateWork(work.family,version.title,values,last.id,{...from,key:work.key,at:new Date().toISOString(),values},version.toConfirm,version.texts)}
  setTplMode(false);if(items.length===1)openCharacteristics(last.id,last.family);else setCreating(false)};
 const createTabs=<div className="pl-create-mode" data-create-mode><button type="button" className={tplMode==='past'?'on':''} aria-pressed={tplMode==='past'} data-create-from-past onClick={()=>setTplMode('past')}>{isAgency?'Ma bibliothèque':'Mes ouvrages'}</button><button type="button" className={tplMode==='standard'?'on':''} aria-pressed={tplMode==='standard'} data-create-standard onClick={()=>setTplMode('standard')}>Standard Calepin</button><button type="button" className={!tplMode?'on':''} aria-pressed={!tplMode} data-create-new onClick={()=>setTplMode(false)}>Création libre</button></div>;
 const submitCreate=()=>{if(!createFamily||!createLabel.trim())return;const id=crypto.randomUUID();const extra={};if(createLoc.trim())extra['Q-W02']=createLoc.trim();if(createFn.trim())extra['Q-W04']=createFn.trim();onCreateWork(createFamily,createLabel.trim(),extra,id);openCharacteristics(id,createFamily)};
 const editWork=id=>{setActiveWorkId(id);setEditingId(id);setCreating(false)};
 // Un clic sur un ouvrage (ou sa création) mène DIRECTEMENT à ses caractéristiques : l'identité (nom, localisation, fonction) vient
 // d'être saisie à la création, et reste modifiable par le crayon ou « Modifier l'ouvrage ».
 const openCharacteristics=(id,family)=>{const next=Math.min(steps.indexOf('02 Ouvrages')+1,steps.length-1);const nextName=steps[next];const first=widgets.find(widget=>widget.step===nextName&&widget.scope==='work'&&widgetFits(widget,family));setActiveWorkId(id);setEditingId(null);setCreating(false);setRecapOpen(false);setStepIndex(next);if(first)setOpen(first.id)};
 // GA8ihKLt : après suppression du dernier ouvrage on revient à l'état vide seul (jamais l'état vide + le formulaire de création ensemble).
 const removeWork=id=>{onDeleteWork(id);if(editingId===id)setEditingId(null);if(activeWorkId===id)setActiveWorkId(null);if(state.works.length<=1){setCreating(false);setTplMode(false);setEditingId(null)}};
 const registerWidgets=work=>widgets.filter(widget=>widget.step==='02 Ouvrages'&&widget.scope==='work'&&widgetFits(widget,work.family));
 const editingWork=state.works.find(item=>item.id===editingId)||null;
 const goToAnswer=id=>{setQuestionView('all');const widget=widgets.find(item=>item.scope==='work'&&item.questions.includes(id)&&widgetFits(item,activeWork?.family));if(!widget)return;if(widget.step==='02 Ouvrages'){setCtxEditing(true)}else{setStepIndex(steps.indexOf(widget.step));setOpen(widget.id)}setTimeout(()=>[...document.querySelectorAll(`[data-question-id="${id}"]`)].at(-1)?.scrollIntoView({block:'center',behavior:'smooth'}),250)};
 // Éditeur d'identité d'un ouvrage : utilisé dans l'étape « Ouvrages » ET directement dans les étapes suivantes (« Modifier l'ouvrage » reste sur l'étape courante, ticket 992).
 const identityEditor=(work,onClose,closeLabel,kicker)=><div className="pl-work-editor" data-work-editor><div className="pl-editor-head"><div><small>{kicker}</small><b>{work.answers['Q-W01']||work.label}</b></div><label>Famille<select value={work.family} onChange={event=>{const next=event.target.value;if(next===work.family)return;const hasDetails=Object.keys(work.answers).some(id=>!['Q-W01','Q-W02','Q-W03','Q-W04'].includes(id)&&filled(work.answers[id]));if(hasDetails&&!window.confirm('Changer de famille réinitialisera les réponses techniques déjà saisies pour cet ouvrage. Continuer ?'))return;onChangeWorkFamily(work.id,next)}}>{families.map(family=><option key={family.code} value={family.code}>{family.label}</option>)}</select></label></div>
  <p className="pl-works-intro">Renseignez ici l’identité et le type de cet ouvrage. Ses performances (feu, acoustique, thermique…), interfaces et cas particuliers se complètent dans les étapes suivantes, ouvrage par ouvrage.</p>
  {registerWidgets(work).map(widget=>{const questions=visibleQuestionsFor(widget,allAnswersFor(work));if(!questions.length)return null;return <div className="pl-editor-block" key={widget.id}><h4>{widget.title}</h4><div className="pl-fields">{questions.map(question=><QuestionField key={question.id} workId={work.id} family={work.family} question={question} value={work.answers[question.id]} candidate={sameAsCandidate(candidateMap[question.id],work.answers[question.id])?candidateMap[question.id]:null} onChange={value=>onChangeWork(work.id,question.id,value)}/>)}</div></div>})}
  <div className="pl-editor-actions"><button className="secondary" onClick={onClose}><Check size={14}/> {closeLabel}</button></div>
 </div>;

 const workName=work=>work.answers['Q-W01']||work.label;
 const shownWorks=state.works.length>6?state.works.filter(work=>(!workFamily||work.family===workFamily)&&(!workStatus||(workCounts[work.id].todo>0)===(workStatus==='todo'))&&(workName(work)+' '+(work.answers['Q-W02']||'')).toLowerCase().includes(workSearch.trim().toLowerCase())):state.works;
 const readyWorks=state.works.filter(work=>Object.entries(work.answers).some(([id,value])=>id!=='Q-W01'&&filled(value)));
 const emptyWork=state.works.find(work=>!readyWorks.includes(work))||null;
 const canGenerate=readyWorks.length>0;
 const goCreate=()=>{setStepIndex(Math.max(0,steps.indexOf('02 Ouvrages')));startCreate()};
 const goToFinalItem=item=>{
  setQuestionView('all');
  requestAnimationFrame(()=>{
   const el=document.querySelector('[data-question-id="'+CSS.escape(item.id)+'"]');
   if(el){el.scrollIntoView({block:'center'});el.classList.add('pl-focus-flash');setTimeout(()=>el.classList.remove('pl-focus-flash'),1800)}
  });
  if(item.work){goToQuestion(item.work,item.id);return}const widget=widgets.find(w=>w.questions.includes(item.id));if(widget){setRecapOpen(false);setStepIndex(Math.max(0,steps.indexOf(widget.step)));setOpen(widget.id)}};
 const goToQuestion=(work,qid)=>{setQuestionView('all');const widget=widgets.find(item=>item.questions.includes(qid)&&widgetFits(item,work.family));setRecapOpen(false);setActiveWorkId(work.id);if(!widget){goDescribe(work);return}const index=steps.indexOf(widget.step);setStepIndex(Math.max(0,index));if(widget.step==='02 Ouvrages')editWork(work.id);else{setEditingId(null);setOpen(widget.id)}};
 useEffect(()=>{
  if(!focus?.questionId)return;
  setQuestionView('all');
  if((state.conflicts||[]).some(row=>!row.resolved&&row.kind==='to_confirm'&&row.questionId===focus.questionId&&(!focus.workId||row.workId===focus.workId)))setTodoOpen('confirm');
  const work=state.works.find(item=>item.id===focus.workId)||activeWork||state.works[0];
  if(isProjectId(focus.questionId)){const widget=widgets.find(item=>item.questions.includes(focus.questionId));if(widget){setRecapOpen(false);setStepIndex(Math.max(0,steps.indexOf(widget.step)));setOpen(widget.id)}}
  else if(work)goToQuestion(work,focus.questionId);
  // 1030 : la question ciblée est rendue visible puis surlignée quelques secondes
  const timer=setTimeout(()=>{const at=`[data-question-id="${focus.questionId}"]`,node=document.querySelector(`[data-todo-panel] ${at}`)||document.querySelector(at);if(!node)return;node.scrollIntoView({block:'center',behavior:'smooth'});node.classList.add('pl-focus-flash');node.setAttribute('data-focused','true');setTimeout(()=>{node.classList.remove('pl-focus-flash');node.removeAttribute('data-focused')},6000)},350);
  return()=>clearTimeout(timer);
 },[focus]);
 const goDescribe=work=>{setStepIndex(Math.max(0,steps.indexOf('02 Ouvrages')));editWork(work.id)};
 const isLastStep=stepIndex>=steps.length-1;
 const nextStepLabel=(steps[stepIndex+1]||'').replace(/^\d+\s*/,'');
 const canSubmitCreate=Boolean(createFamily&&createLabel.trim());
 const goNext=()=>{
  if(isOuvragesStep&&creating){submitCreate();return}
  if(isOuvragesStep&&!state.works.length){startCreate();return}
  if(isOuvragesStep)setEditingId(null);
  setStepIndex(Math.min(stepIndex+1,steps.length-1))
 };
 const blockReason=!state.works.length?'Aucun ouvrage n’a encore été créé.':`L’ouvrage « ${workName(emptyWork||state.works[0])} » est encore vide : renseignez au moins une information.`;

 const fromDocuments=row=>row.answered&&row.origin==='Documents'&&row.status==='done';
 const listed=(rows,kind)=>rows.map(row=>({key:kind+row.scope+row.id,scope:row.scope,id:row.id,row}));
 const todoLists={confirm:[...listed(ownRows.filter(row=>row.status==='confirm'),'c'),...hidden.filter(row=>row.kind==='to_confirm').map(row=>({key:row.id,scope:row.workId,id:row.questionId}))],
  conflict:[...listed(ownRows.filter(row=>row.status==='conflict'),'x'),...hidden.filter(row=>row.kind!=='to_confirm').map(row=>({key:row.id,scope:row.workId,id:row.questionId}))],
  missing:listed(ownRows.filter(row=>row.status==='missing'),'m'),documents:listed(ownRows.filter(fromDocuments),'d')};
 const renderTodo=(item,tab)=>{const {scope,id,row}=item,doubt=doubtOf(state,scope,id),conflict=conflictOf(state,scope,id)||doubt,prov=state.provenance?.[scope]?.[id],change=value=>scope==='project'?onChangeProject(id,value):onChangeWork(scope,id,value);
  return <div className="pl-qwrap" data-to-confirm-row={doubt?id:undefined}>
   {row?<QuestionField workId={scope==='project'?null:scope} family={row.work?.family} question={row.question} value={row.value} candidate={null} onChange={change}/>:<b>{questionMap[id]?.label||conflict?.label||'Question'}</b>}
   <ProvenanceBar prov={doubt?null:prov} conflict={conflict} onConfirm={()=>onProvenance?.(scope,id,{validation:'CONFIRMED_BY_USER'})} onUseCandidate={candidate=>onResolveConflict?.(conflict.id,candidate)} onOpenSource={source=>onOpenProof?.(source)}/>
   {tab==='confirm'&&(doubt?!doubt.past:row?.answered)&&<button type="button" className="link-button" data-todo-reject onClick={()=>doubt?onResolveConflict?.(doubt.id,null):change('')}>Rejeter cette réponse</button>}
   {row&&<button type="button" className="link-button" data-todo-go onClick={()=>{setTodoOpen(null);goToFinalItem(row)}}>Voir dans le questionnaire</button>}
  </div>};
 const proposalList=proposals.length>0&&<section className="pl-proposals" data-proposals aria-label="Propositions de l’IA à valider"><header><span><b><Sparkles size={15}/> {proposals.length} proposition{proposals.length>1?'s':''} de l’IA à valider</b><small>Chaque réponse est justifiée par un extrait de vos pièces. Rien n’est appliqué sans votre accord.</small></span>{confident.length>0&&<button type="button" className="pl-accept-all" onClick={()=>confident.forEach(acceptProposal)}>Tout accepter ({confident.length} sûre{confident.length>1?'s':''}, &gt; 90 %)</button>}</header>
   <ul>{proposals.map(item=>{const question=questionMap[item.questionId];const applicable=canApply(item);const target=!isProjectId(item.questionId)&&activeWork?` · ouvrage « ${activeWork.answers['Q-W01']||activeWork.label} »`:'';return <li key={item.questionId}><div className="pl-proposal-main"><b>{question.label}</b><span className="pl-proposal-value">→ {asText(item.value)}</span><small>Confiance {Math.round(item.confidence*100)} %{target}</small></div><blockquote className="pl-proof">{item.excerpt?<>« {item.excerpt} »</>:item.evidence}{item.documentId?<button type="button" onClick={()=>onOpenProof?.(item)} title="Ouvre la pièce à la page concernée"><FileSearch size={12}/> Voir la preuve : {item.source}{item.page?`, p. ${item.page}`:''}</button>:<small>Source : {item.source}</small>}</blockquote><div className="pl-proposal-actions"><button type="button" className="accept" disabled={!applicable} title={applicable?undefined:'Créez d’abord un ouvrage pour appliquer cette réponse'} onClick={()=>acceptProposal(item)}><Check size={13}/> Accepter</button><button type="button" onClick={()=>setDismissed(list=>[...list,item.questionId])}>Ignorer</button></div></li>})}</ul></section>;

 return <section className="pl-questionnaire" onChangeCapture={remember} onClickCapture={remember} onInputCapture={remember}>
  <header><button onClick={onBack}><ArrowLeft size={16}/> Modifier ma demande</button><div><span><FileSearch size={18}/></span><div><b data-lot-name>{lotName}</b>{projectId&&<ProjectContextSummary projectId={projectId} compact/>}</div></div><div className="pl-doc-modes">{DOC_MODES.map(mode=><button key={mode.id} type="button" className={docMode===mode.id?'on':''} aria-pressed={docMode===mode.id} title={mode.hint} onClick={()=>onChangeDocMode(mode.id)}><b>{mode.label}</b></button>)}</div></header>
  <div className="pl-summary" data-document-review={documentReview||counts.todo||onAddDocuments?'':undefined}>
   <span data-review-progress><b>{completed}</b> / {total} réponses renseignées</span>
   <div className="pl-progress" role="progressbar" aria-label="Avancement du questionnaire" aria-valuemin={0} aria-valuemax={total} aria-valuenow={completed}><i style={{width:`${total?Math.min(100,completed/total*100):0}%`}}/></div>
   <div className="pl-summary-actions">
    <button type="button" className={counts.todo+proposals.length?'todo':''} data-todo-open onClick={()=>setTodoOpen('')}>À traiter <b data-todo-count>{counts.todo+proposals.length}</b></button>
    {todoLists.documents.length>0&&<button type="button" data-todo-documents onClick={()=>setTodoOpen('documents')}>{todoLists.documents.length} réponse{todoLists.documents.length>1?'s':''} issue{todoLists.documents.length>1?'s':''} des documents</button>}
    {onAddDocuments&&<button type="button" data-add-documents onClick={onAddDocuments}>Ajouter des documents</button>}
   </div>
  </div>
  {todoOpen!==null&&<QuestionnaireTodo key={todoOpen} start={todoOpen} lists={todoLists} titleOf={scope=>scope==='project'?'Projet':workName(state.works.find(work=>work.id===scope)||{answers:{},label:'Ouvrage'})} render={renderTodo} proposals={{count:proposals.length,node:proposalList}} onClose={()=>setTodoOpen(null)}/>}
  <nav className="pl-steps">{steps.map((item,index)=><button key={item} className={!recapOpen&&index===stepIndex?'on':''} onClick={()=>{setRecapOpen(false);setStepIndex(index)}}>{item}</button>)}<button type="button" data-recap-tab className={`pl-recap-tab ${recapOpen?'on':''}`} onClick={()=>setRecapOpen(true)}>Récapitulatif{state.works.length>0&&<b>{state.works.length}</b>}</button></nav>
  {recapOpen&&<WorksRecap works={state.works} familyLabel={code=>families.find(item=>item.code===code)?.label||code} onFix={goToQuestion} onCreate={()=>{setRecapOpen(false);goCreate()}} onExport={(columns,rows)=>downloadWorksRecap(projectId,columns,rows)}/>}
  {showMain&&isOuvragesStep&&<section className="pl-works">
   {state.works.length>0&&<div className="pl-works-head"><h3>Mes ouvrages</h3><button type="button" className="secondary pl-add-work" onClick={startCreate}><Plus size={15}/> Ajouter un ouvrage</button></div>}
   {state.works.length>6&&<div className="pl-works-tools" data-work-tools><input type="search" aria-label="Rechercher un ouvrage" placeholder="Rechercher un ouvrage" value={workSearch} onChange={event=>setWorkSearch(event.target.value)}/>
    <select aria-label="Famille d’ouvrage" value={workFamily} onChange={event=>setWorkFamily(event.target.value)}><option value="">Toutes les familles</option>{families.filter(family=>state.works.some(work=>work.family===family.code)).map(family=><option key={family.code} value={family.code}>{family.label}</option>)}</select>
    <select aria-label="État" value={workStatus} onChange={event=>setWorkStatus(event.target.value)}><option value="">Tous les états</option><option value="todo">À traiter</option><option value="done">Rien à traiter</option></select></div>}
   {state.works.length===0
    ?(creating?null:<div className="pl-works-empty"><Layers3 size={26}/><b>Aucun ouvrage créé</b><p>Un ouvrage correspond à un type de prestation homogène : par exemple « Cloison séparative bureaux », « Doublage périphérique » ou « Plafond acoustique salles de réunion ».</p><button className="primary" onClick={startCreate}><Plus size={15}/> Créer mon premier ouvrage</button><button className="secondary" data-empty-past onClick={()=>{startCreate();setTplMode('past')}}>{isAgency?'Choisir dans mon agence':'Reprendre un ancien ouvrage'}</button></div>)
    :<div className="pl-work-list">{shownWorks.length===0&&<p className="pl-works-intro">Aucun ouvrage ne correspond à cette recherche.</p>}{shownWorks.map(work=>{const own=workCounts[work.id],loc=String(work.answers['Q-W02']||'').trim();return <article key={work.id} className={work.id===editingId?'active':''} onClick={()=>openCharacteristics(work.id,work.family)} title="Ouvrir les caractéristiques de cet ouvrage" data-work-open><div><b>{work.answers['Q-W01']||work.label}</b><span className="pl-work-family">{families.find(item=>item.code===work.family)?.label||work.family}{loc&&<>, {loc}</>} · <span data-work-count>{own.done}/{own.total} réponses renseignées</span></span><span className="pl-work-meta">{own.confirm>0&&<span className="pl-badge todo" data-work-confirm>{own.confirm} réponse{own.confirm>1?'s':''} à confirmer</span>}{own.conflict>0&&<span className="pl-badge rw-badge">{own.conflict} conflit{own.conflict>1?'s':''} à résoudre</span>}{own.missing>0&&<span className="pl-badge todo" data-work-missing>{own.missing} point{own.missing>1?'s':''} à compléter</span>}{own.todo===0&&<span className="pl-badge done">Rien à traiter</span>}{(compat.works[work.id]||[]).some(row=>row.status==='CONFLICT')&&<span className="pl-badge rw-badge" data-work-conflict>Point à corriger</span>}</span></div><div className="pl-work-actions"><button className="pl-work-edit" data-work-edit onClick={event=>{event.stopPropagation();editWork(work.id)}} title="Modifier cet ouvrage dans ce projet" aria-label="Modifier cet ouvrage dans ce projet"><Pencil size={13}/><span>Modifier</span></button><span onClick={event=>event.stopPropagation()}><InlinePersonalizationTrigger icon="settings" label="Personnaliser le modèle d’ouvrage de mon agence" onOpen={()=>setPeek(work.id)}/></span><details className="pl-work-more" data-work-more onClick={event=>event.stopPropagation()}><summary aria-label={`Autres actions pour ${workName(work)}`}><Ellipsis size={16}/></summary><div><button type="button" onClick={event=>{event.currentTarget.closest('details').open=false;onDuplicateWork(work.id)}} title="Dupliquer cet ouvrage"><Copy size={14}/> Dupliquer</button><button type="button" onClick={event=>{event.currentTarget.closest('details').open=false;removeWork(work.id)}} title="Supprimer cet ouvrage"><Trash2 size={14}/> Supprimer</button></div></details></div></article>})}
    </div>}
   {creating&&tplMode==='past'&&<div className="pl-create-work" data-past-picker><div className="pl-create-head"><b>Ajouter des ouvrages</b><button onClick={()=>setCreating(false)}>Annuler</button></div>{createTabs}<div className="pl-create-section"><PastWorks cctpId={projectId} use="answers" families={families} taken={state.works.map(workName)} project={state.project} questions={questionsById} onPick={usePastWorks}/></div></div>}
   {creating&&tplMode==='standard'&&<div className="pl-create-work" data-standard-picker><div className="pl-create-head"><b>Ajouter des ouvrages</b><button onClick={()=>setCreating(false)}>Annuler</button></div>{createTabs}
    <div className="pl-create-section pw"><span>Types d’ouvrages courants. Le nom et le type sont remplis ; composition et performances restent à renseigner.</span>
     <div className="pw-families" role="group" aria-label="Type d’ouvrage"><button type="button" aria-pressed={!stdFamily} onClick={()=>setStdFamily('')}>Tous</button>{families.filter(family=>standards.some(item=>item.family===family.code)).map(family=><button type="button" key={family.code} aria-pressed={stdFamily===family.code} onClick={()=>setStdFamily(family.code)}>{family.label}</button>)}</div>
     <ul>{standards.filter(item=>!stdFamily||item.family===stdFamily).map(item=>{const on=stdPicks.includes(item.key);return <li key={item.key} className={on?'is-picked':undefined} data-standard-choice={item.option}><label className="pw-head"><span className="pw-check"><input type="checkbox" checked={on} onChange={()=>setStdPicks(on?stdPicks.filter(key=>key!==item.key):[...stdPicks,item.key])}/></span><span className="pw-name"><b>{item.name}</b><small>{item.familyLabel}</small></span></label></li>})}</ul>
     <div className="pw-foot"><span><b>{stdPicks.length} ouvrage{stdPicks.length>1?'s':''} sélectionné{stdPicks.length>1?'s':''}</b></span><button type="button" className="pw-use" data-standard-take disabled={!stdPicks.length} onClick={useStandards}><Plus size={15}/> Ajouter au CCTP</button></div>
    </div></div>}
   {creating&&!tplMode&&<div className="pl-create-work"><div className="pl-create-head"><b>Ajouter des ouvrages</b><button onClick={()=>setCreating(false)}>Annuler</button></div>{createTabs}
    <div className="pl-create-section"><span>1. Famille d’ouvrage</span><div className="pl-family-grid">{families.map(family=><button key={family.code} className={createFamily===family.code?'on':''} onClick={()=>setCreateFamily(family.code)}><b>{family.label}</b><small>{family.desc}</small></button>)}</div></div>
    <div className="pl-create-section"><span>2. Identifier l’ouvrage</span><div className="pl-create-fields"><label className="full">Nom de l’ouvrage *<input autoFocus value={createLabel} onChange={event=>setCreateLabel(event.target.value)} placeholder="Ex. Cloison séparative bureaux"/></label><label>Localisation<input value={createLoc} onChange={event=>setCreateLoc(event.target.value)} placeholder="Ex. Bureaux / circulations"/></label><label>Fonction principale<input value={createFn} onChange={event=>setCreateFn(event.target.value)} placeholder="Ex. Séparation intérieure"/></label></div></div>
   </div>}
   {editingWork&&!creating&&<div className="pl-work-editor"><div className="pl-editor-head"><div><small>Ouvrage en cours de description <span className="pl-scope" data-edit-scope>Ce projet uniquement</span></small><b>{editingWork.answers['Q-W01']||editingWork.label}</b></div><label>Famille<select value={editingWork.family} onChange={event=>{const next=event.target.value;if(next===editingWork.family)return;const hasDetails=Object.keys(editingWork.answers).some(id=>!['Q-W01','Q-W02','Q-W03','Q-W04'].includes(id)&&filled(editingWork.answers[id]));if(hasDetails&&!window.confirm('Changer de famille réinitialisera les réponses techniques déjà saisies pour cet ouvrage. Continuer ?'))return;onChangeWorkFamily(editingWork.id,next)}}>{families.map(family=><option key={family.code} value={family.code}>{family.label}</option>)}</select></label></div>
    <p className="pl-works-intro">Renseignez ici l’identité et le type de cet ouvrage. Ses performances (feu, acoustique, thermique…), interfaces et cas particuliers se complètent dans les étapes suivantes, ouvrage par ouvrage.</p>
    {registerWidgets(editingWork).map(widget=>{const questions=visibleQuestionsFor(widget,allAnswersFor(editingWork));if(!questions.length)return null;return <div className="pl-editor-block" key={widget.id}><h4>{widget.title}</h4><div className="pl-fields">{questions.map(question=><QuestionField key={question.id} workId={editingWork.id} family={editingWork.family} question={question} value={editingWork.answers[question.id]} candidate={sameAsCandidate(candidateMap[question.id],editingWork.answers[question.id])?candidateMap[question.id]:null} onChange={value=>onChangeWork(editingWork.id,question.id,value)}/>)}</div></div>})}
    <div className="pl-editor-actions"><button className="secondary" onClick={()=>setEditingId(null)}><Check size={14}/> Enregistrer et fermer</button></div>
   </div>}
  </section>}
  {showMain&&gated&&<div className="pl-gate"><Layers3 size={20}/><b>Créez d’abord un ouvrage</b><p>Les caractéristiques, performances et interfaces se renseignent ouvrage par ouvrage. Retournez à l’étape « 02 Ouvrages » pour en créer un avant de continuer.</p><button className="secondary" onClick={()=>setStepIndex(steps.indexOf('02 Ouvrages'))}>Aller à « Ouvrages »</button></div>}
  {showMain&&!isOuvragesStep&&!gated&&<>
   <details className="lot-index" open={isLastStep || undefined} aria-label="Rechercher dans le questionnaire">
    <summary>Questions et réponses du lot <span>{answerRows.length}</span></summary>
    <div className="lot-tools">{['Toutes','Renseignées','Documents','Manuelles','Projet','Règles','Suggestions validées','À compléter','À confirmer'].map(label=>{
     const count=filteredAnswers(label).length;
     return (count>0||answerView===label)&&<button type="button"  key={label} aria-pressed={answerView===label} onClick={()=>setAnswerView(label)}>{label} <span>{count}</span></button>
    })}
    {answerView&&<label>Grouper par <select value={groupBy} onChange={e=>setGroupBy(e.target.value)}><option value="ouvrage">Ouvrage</option><option value="step">Étape</option></select></label>}</div>
    {answerView&&Object.entries(filteredAnswers(answerView).reduce((groups,i)=>{
     const key=groupBy==='step'?i.step:i.scope;
     (groups[key]??=[]).push(i);return groups;
    },Object.create(null))).map(([key,rows])=><details open key={groupBy+key}><summary>{groupBy==='step'?key:rows[0].work?workName(rows[0].work):'Projet'} <span>{rows.length}</span></summary>{rows.map(i=><div className="lot-answer" key={i.scope+i.id}>
     <div><b>{i.question.label}</b><div>{asText(i.value)||'À compléter'}</div><small>{[groupBy==='step'?(i.work?workName(i.work):'Projet'):i.group,i.origin!=='À compléter'&&(i.origin==='Manuelles'?'Manuelle':i.origin),i.p?.validation==='CONFIRMED_BY_USER'&&'Validée'].filter(Boolean).join(' · ')}</small>
     {i.p?.documentId&&onOpenProof?<button type="button" className="link-button" onClick={()=>onOpenProof(i.p)}>Voir la source</button>:i.p?.sourceUrl&&<a href={i.p.sourceUrl} target="_blank" rel="noreferrer">Voir la source</a>}
     </div>{i.inherited
      ? <button type="button" title="Voir dans les informations générales" aria-label="Voir dans les informations générales" onClick={() => window.dispatchEvent(new CustomEvent("calepin:open-general-info"))}><ArrowRight size={17}/></button>
      : <button type="button" title="Voir la question" aria-label="Voir la question" onClick={() => goToFinalItem(i)}><ArrowRight size={17}/></button>}
    </div>)}</details>)}
   </details>
   {isLastStep&&canGenerate&&<FinalisationReview review={finalReview} completed={counts.done} total={counts.total} open={finalListOpen} onToggle={()=>setFinalListOpen(value=>!value)} onGo={goToFinalItem}/>}
   {stepHasWorkWidgets&&state.works.length>1&&<div className="pl-worktabs">{state.works.map(work=><button key={work.id} className={work.id===activeWorkId?'on':''} onClick={()=>setActiveWorkId(work.id)}>{work.answers['Q-W01']||work.label}</button>)}</div>}
   {stepHasWorkWidgets&&activeWork&&<div className="pl-work-context" data-work-context data-current-work={activeWork.id}><span><small>Ouvrage actuel</small><b>{workName(activeWork)}</b></span><span className="pl-work-meta"><span className="pl-badge">{families.find(item=>item.code===activeWork.family)?.label||activeWork.family}</span><span className="pl-badge" data-work-progress>{workCounts[activeWork.id].done} / {workCounts[activeWork.id].total} renseignées</span>{workCounts[activeWork.id].todo>0&&<span className="pl-badge todo">{workCounts[activeWork.id].todo} à traiter</span>}</span>{state.templateOrigin?.[activeWork.id]&&<span className="pl-template-origin" data-template-origin><Layers3 size={12}/> {state.templateOrigin[activeWork.id].past?<>Repris de : <b>{state.templateOrigin[activeWork.id].past}</b></>:<>Prérempli depuis : <b>{state.templateOrigin[activeWork.id].templateName}</b> (version {state.templateOrigin[activeWork.id].versionNumber||1})</>} — à vérifier</span>}<button type="button" aria-expanded={ctxEditing} onClick={()=>setCtxEditing(value=>!value)} data-work-edit-identity><Pencil size={12}/> {ctxEditing?'Fermer l’édition':'Modifier l’ouvrage'}</button>{projectId&&<button type="button" data-work-peek-open onClick={()=>setPeek(activeWork.id)}><Eye size={12}/> Aperçu CCTP</button>}{isAgency&&projectId&&<button type="button" data-save-as-template onClick={()=>setTemplateWork(activeWork)}><Layers3 size={12}/> Enregistrer comme modèle d’ouvrage</button>}</div>}
   {stepHasWorkWidgets&&activeWork&&state.templateOrigin?.[activeWork.id]?.values&&<ReusedWork key={activeWork.id} work={activeWork} origin={state.templateOrigin[activeWork.id]} labels={Object.fromEntries(manifest.questions.map(question=>[question.id,question.label]))}
     adapt={['Q-W02','Q-G01','Q-HYG01'].filter(id=>questionMap[id]&&isQuestionVisible(id,manifest.applicability,allAnswersFor(activeWork)))} onSaveModel={isAgency&&projectId?()=>setTemplateWork(activeWork):null}
     alerts={compat.works[activeWork.id]} onGo={goToAnswer} onOpenProof={onOpenProof} onOrigin={patch=>onOrigin?.(activeWork.id,patch)}
     fromDocuments={Object.entries(state.provenance?.[activeWork.id]||{}).filter(([id,prov])=>filled(activeWork.answers[id])&&prov.validation!=='EDITED_BY_USER'&&!prov.past&&(prov.origin==='DOCUMENT_INGESTION'||prov.status==='DOCUMENT_CONFIRMED')).map(([id])=>id)}
     doubts={(state.conflicts||[]).filter(row=>!row.resolved&&row.workId===activeWork.id).map(row=>row.questionId)}
     missing={[...new Set(widgets.filter(widget=>widget.scope==='work'&&widgetFits(widget,activeWork.family)).flatMap(widget=>visibleQuestionsFor(widget,allAnswersFor(activeWork))).filter(question=>!filled(activeWork.answers[question.id])&&!/optionnel|facultati/i.test(String(question.display_rule||''))&&question.scope==='Tous ouvrages').map(question=>question.id))]}
     renderField={id=><QuestionField workId={activeWork.id} family={activeWork.family} question={questionMap[id]} value={activeWork.answers[id]} onChange={value=>onChangeWork(activeWork.id,id,value)}/>}/>}
   {stepHasWorkWidgets&&activeWork&&!state.templateOrigin?.[activeWork.id]?.values&&<CompatibilityAlerts rows={compat.works[activeWork.id]} onOpenProof={onOpenProof} onGo={goToAnswer}/>}
   {ctxEditing&&activeWork&&identityEditor(activeWork,()=>setCtxEditing(false),'Enregistrer','Modifier l’ouvrage actuel')}
   {!applicableWidgets.length&&!ctxEditing&&stepQuestions.length>0&&<p className="pl-view-empty" data-view-empty>{questionView==='todo'?'Rien à traiter dans cette étape.':'Aucune réponse renseignée dans cette étape.'} <button type="button" className="link-button" onClick={()=>setQuestionView('all')}>Voir toutes les questions</button></p>}
   {!stepQuestions.length&&!ctxEditing&&<div className="pl-empty-step" data-no-applicable-questions><Info size={20}/>{stepHasWorkWidgets?<><b>Aucune question nécessaire pour cet ouvrage à cette étape.</b><p>Les réponses déjà renseignées ne nécessitent aucune précision supplémentaire.</p></>:<><b>Les informations communes au projet sont déjà renseignées.</b><p>Nature, destination, occupation et phases viennent des Informations générales : elles ne sont pas redemandées dans le lot.</p></>}{!isLastStep&&<button type="button" className="primary" onClick={goNext}>Étape suivante : {nextStepLabel} <ArrowRight size={14}/></button>}</div>}
   {stepQuestions.length>0&&<div className="pl-view" role="group" aria-label="Questions affichées" data-question-view={questionView}>{[['todo','À traiter',stepQuestions.filter(status=>['missing','confirm','conflict'].includes(status)).length],['all','Toutes',stepQuestions.length],['done','Renseignées',stepQuestions.filter(status=>status==='done').length]].map(([id,label,count])=><button type="button" key={id} aria-pressed={questionView===id} data-question-view-set={id} onClick={()=>setQuestionView(id)}>{label} ({count})</button>)}</div>}
   <div className="pl-widgets">{stepWidgets.filter(widget=>widgetFits(widget,activeWork?.family)).map(widget=>{
    const answers=widget.scope==='project'?state.project:allAnswersFor(activeWork);
    const applicable=visibleQuestionsFor(widget,answers),questions=applicable.filter(question=>inQuestionView(widget.scope==='project'?'project':activeWork?.id,question.id));
    if(!questions.length)return null;
    const count=applicable.filter(question=>statusOf.get((widget.scope==='project'?'project':activeWork.id)+'|'+question.id)==='done').length;
    const onChange=widget.scope==='project'?onChangeProject:(id,value)=>onChangeWork(activeWork.id,id,value);
    return <section className={`pl-widget ${open===widget.id?'open':''}`} key={widget.id}><button className="pl-widget-title" onClick={()=>setOpen(open===widget.id?'':widget.id)}><span><small>{widget.step}</small><b>{widget.title}</b></span><span>{count}/{applicable.length}<ChevronDown size={16}/></span></button>{open===widget.id&&<div className="pl-fields">{widget.id==='CW-SUPPORT'&&<LegacySupport work={activeWork} manifest={manifest} onChange={onChange}/>}{questions.map(question=>{const scopeKey=widget.scope==='project'?'project':activeWork.id;const prov=state.provenance?.[scopeKey]?.[question.id];const conflict=(state.conflicts||[]).find(item=>!item.resolved&&item.questionId===question.id&&item.workId===scopeKey);const current=(widget.scope==='project'?state.project:activeWork.answers)[question.id];return <div className="pl-qwrap" key={question.id}><QuestionField workId={widget.scope==='project'?null:activeWork?.id} family={activeWork?.family} question={question} value={current} choices={question.id==='Q-PERF02'?asItems(activeWork?.answers?.['Q-PERF01']):undefined} candidate={widget.scope==='project'||sameAsCandidate(candidateMap[question.id],activeWork.answers[question.id])?candidateMap[question.id]:null} onChange={value=>{
     if(question.id==='Q-PERF01'&&activeWork){
      // Désélectionner une performance déjà renseignée : jamais de suppression silencieuse
      const removed=asItems(current).filter(item=>!asItems(value).includes(item));
      for(const perf of removed){
       const ids=(PERF_WIDGETS[perf]||[]).flatMap(wid=>widgets.find(item=>item.id===wid)?.questions||[]);
       const rows=parseRequirements(activeWork.answers['Q-PERF02']);
       const hasRows=rows.some(row=>row.performance===perf&&(row.level||row.where));
       if(ids.some(id=>filled(activeWork.answers[id]))||hasRows){
        if(!window.confirm(`Des exigences ${perf.toLowerCase()} ont déjà été renseignées. Souhaitez-vous les supprimer ?`))return;
        ids.forEach(id=>{if(filled(activeWork.answers[id]))onChange(id,'')});
        if(rows.some(row=>row.performance===perf))onChange('Q-PERF02',joinRequirements(rows.filter(row=>row.performance!==perf)));
       }
      }
     }
     onChange(question.id,value);
    }}/><ProvenanceBar prov={prov} conflict={conflict} onConfirm={()=>onProvenance?.(scopeKey,question.id,{validation:'CONFIRMED_BY_USER'})} onUseCandidate={candidate=>onResolveConflict?.(conflict.id,candidate)} onOpenSource={item=>onOpenProof?.(item)}/></div>})}</div>}</section>
   })}</div>
  </>}
  {peek&&createPortal((()=>{const work=state.works.find(item=>item.id===peek);return work&&<WorkPeekDrawer key={`peek-${peek}`} projectId={projectId} work={work} name={workName(work)} project={state.project} origin={state.templateOrigin?.[peek]} texts={state.workTexts?.[peek]||{}} onTexts={change=>onWorkTexts(peek,change)} questions={questionsById} onClose={()=>setPeek(null)}
    isAgency={isAgency} isAsked={id=>isQuestionVisible(id,manifest.applicability,allAnswersFor(work))} onGo={id=>goToQuestion(work,id)} onSaveModel={isAgency?async()=>{await onFlush?.();setTemplateWork(work)}:null}/>})(),document.body)}
  {templateWork&&createPortal(<SaveWorkTemplateModal projectId={projectId} work={templateWork} origin={state.templateOrigin?.[templateWork.id]} texts={state.workTexts?.[templateWork.id]||{}} onClose={()=>setTemplateWork(null)}/>,document.body)}
  <footer>{isLastStep&&!canGenerate
   ?<div className="pl-blocked" role="alert"><span><Info size={15}/> <b>Génération impossible pour l’instant.</b> {blockReason}</span><div><button className="secondary" onClick={()=>emptyWork?goDescribe(emptyWork):goCreate()}>{emptyWork?`Décrire « ${workName(emptyWork)} »`:'Créer mon premier ouvrage'} <ArrowRight size={13}/></button></div></div>
   :<span><Info size={15}/> {counts.todo>0?`${counts.todo} point${counts.todo>1?'s':''} à traiter avant de générer. Les questions facultatives peuvent rester vides.`:'Rien à traiter. Les questions facultatives peuvent rester vides.'}</span>}
   <div className="pl-footer-actions">
    {!isLastStep&&canGenerate&&<button type="button" className="ghost" onClick={onGenerate} disabled={generating} title={`Générer ${docMode==='notice'?'la notice':'le CCTP'} avec les réponses actuelles, sans renseigner les étapes suivantes`}>Générer maintenant</button>}
    {isLastStep
     ?<button type="button" onClick={onGenerate} disabled={generating||!canGenerate} title={canGenerate?undefined:blockReason}><Sparkles size={16}/>{generating?'Génération en cours…':`Générer ${docMode==='notice'?'la notice':'le CCTP'}`}</button>
     :<button type="button" onClick={goNext} disabled={isOuvragesStep&&creating&&!canSubmitCreate} title={isOuvragesStep&&creating&&!canSubmitCreate?'Choisissez une famille et renseignez le nom de l’ouvrage.':undefined}>{isOuvragesStep&&creating?'Créer et décrire l’ouvrage':isOuvragesStep&&!state.works.length?'Créer mon premier ouvrage':`Étape suivante : ${nextStepLabel}`} <ArrowRight size={16}/></button>}
   </div></footer>
 </section>
}
