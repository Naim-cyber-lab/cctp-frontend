const text = value => Array.isArray(value) ? value.join(' ; ') : String(value ?? '');
const normalized = value => text(value).trim().toLocaleLowerCase('fr');
// CCTP-10 : une réponse libre « Autre : texte » compte comme « Autre » dans les conditions d'égalité.
const comparable = value => { const x = normalized(value); return x.startsWith('autre :') ? 'autre' : x; };
const contains = (value, needle) => normalized(value).includes(normalized(needle));

export function evaluateQuestionnaireExpression(expression, answers = {}) {
  if (!expression || expression.op === 'true') return true;
  const args = expression.args || [];
  if (expression.op === 'and') return args.every(item => evaluateQuestionnaireExpression(item, answers));
  if (expression.op === 'or') return args.some(item => evaluateQuestionnaireExpression(item, answers));

  const value = answers[expression.q];
  switch (expression.op) {
    case 'eq': return comparable(value) === normalized(expression.value);
    case 'neq': return comparable(value) !== normalized(expression.value);
    case 'contains': return contains(value, expression.value);
    case 'not_contains': return !contains(value, expression.value);
    case 'in': return (expression.values || []).some(item => normalized(item) === normalized(value));
    case 'contains_any': return (expression.values || []).some(item => contains(value, item));
    case 'project_env_aggressive': return ['agress', 'extérieur', 'corrosion'].some(item => contains(answers['Q-P07'], item));
    case 'acoustic_absorption_goal': return ['αw', 'alpha', 'tr', 'aire d'].some(item => contains(answers['Q-ACO02'], item));
    case 'humidity_severe': return /(^|\s)(eb\+|ec)(\s|$)|hr élevée|forte/.test(normalized(answers['Q-HYG01']));
    case 'impact_specific': return ['scolaire', 'publique', 'renforcé', 'spécifique'].some(item => contains(answers['Q-CHO01'], item));
    case 'has_conserved_door': return contains(answers['Q-MEN02'], 'porte conservée');
    case 'metal_frame_or_electrical': return ['ossature', 'métall', 'électri', 'mise à la terre'].some(item => contains(`${text(answers['Q-W06'])} ${text(answers['Q-AUT01'])}`, item));
    case 'global_air_required': return normalized(answers['Q-AIR01']) === 'oui';
    case 'air_required_current_scope': return normalized(answers['Q-AIR01']) === 'oui' || normalized(answers['Q-MEM01']) === 'oui';
    case 'renovation_or_existing': return /rénov|renov|reprise/i.test(text(answers['Q-P01'])) || normalized(answers['Q-X01']) === 'oui';
    case 'not_none_identified': return Boolean(normalized(value)) && !['aucun identifié', 'aucun identifie', 'aucun'].includes(normalized(value));
    default: return true;
  }
}

// Portée par famille d'ouvrage : appliquée seulement aux questions qui la demandent (scope.strict_family), pour ne pas
// changer l'affichage des autres. La famille de l'ouvrage est transmise dans `answers.__family`.
function fitsFamily(scope, family) {
  if (!scope?.strict_family || !family) return true;
  return Array.isArray(scope.families) ? scope.families.includes(family) : !(scope.exclude_families || []).includes(family);
}

export function isQuestionVisible(questionId, applicability, answers) {
  const rule = applicability?.rules?.[questionId];
  if (!fitsFamily(rule?.scope, answers?.__family)) return false;
  return evaluateQuestionnaireExpression(rule?.display?.expr, answers);
}

// Quels blocs du questionnaire concernent quelle famille d'ouvrage (utilisé par le questionnaire et par le panneau d'impact)
export const isProjectQuestion=id=>/^Q-(?:P|R)\d+$/.test(id);
export const widgetScope=widget=>widget.questions.every(isProjectQuestion)?'project':'work';
const WIDGET_FAMILY={'CW-FAMILY-CLO':'cloison','CW-FAMILY-DOU':'doublage','CW-FAMILY-PLF':'plafond','CW-FAMILY-GAI':'gaine','CW-FAMILY-HAB':'habillage','CW-FAMILY-PFI':'protection_feu','CW-FAMILY-ACO':'acoustique','CW-FAMILY-COM':'combles','CW-FAMILY-END':'enduit','CW-FAMILY-INP':'installation_provisoire','CW-FAMILY-DEP':'demolition_depose','CW-SPEC-PLF':'plafond','CW-SPEC-GAI':'gaine','CW-SPEC-PFI':'protection_feu'};
const OWN_QUESTIONNAIRE_FAMILIES=new Set(['installation_provisoire','demolition_depose']);
const OWN_QUESTIONNAIRE_SHARED=new Set(['CW-REGISTER','CW-GEOMETRY','CW-SUPPORT','CW-PRESCRIPTION','CW-RESP']);
export const widgetFits=(widget,family)=>WIDGET_FAMILY[widget.id]?WIDGET_FAMILY[widget.id]===family:(!OWN_QUESTIONNAIRE_FAMILIES.has(family)||OWN_QUESTIONNAIRE_SHARED.has(widget.id));
