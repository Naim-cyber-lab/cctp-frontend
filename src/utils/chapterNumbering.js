const outerNumber = value => String(Math.max(1, Number(value) || 1));

// « 1.1 Objet » est un titre ; « 2.50 m », « 1.5 fois » ou « 2.50 x 3.00 » sont des quantités, à ne jamais modifier.
const NUMBER = /^(\s|&nbsp;)*\d+(\.\d+(?:\.\d+)*)(?=\s|&nbsp;|$)/;
const LETTERED = /^(\s|&nbsp;)*\d+[A-Za-z]?(\.\d+(?:\.\d+)*)(?=\s|&nbsp;|$)/;   // « 12a.2.3 » est un titre aussi, mais ce numéro choisi par l'utilisateur n'est jamais remplacé par celui du lot
const UNIT = new RegExp(
  '^(?:[%‰€°×*/=<>≤≥±+|]|(?:'
  + 'mm|cm|dm|dam|hm|km|m|ml|mL|cl|dl|l|hl|mg|g|kg|t|ms|s|mn|min|h|j|u|ha|'
  + 'Pa|kPa|MPa|GPa|mbar|bars?|kN|daN|MN|kW|kWh|MW|MWh|Wh|kWc|Wc|kV|kVA|VA|mA|dB|dBA|Hz|kHz|MHz|lx|lux|lm|kJ|MJ|'
  + '(?:kilo|centi|milli)?mètres?|(?:kilo)?grammes?|kilos?|tonnes?|litres?|minutes?|secondes?|heures?|jours?|semaines?|mois|ans?|années?|euros?|degrés?|unités?|pouces?|'
  + 'fois|x|X|à|et|ou|de|par)(?![\\p{L}\\p{Nd}\'’])'
  // une lettre majuscule seule peut commencer un titre (« A définir ») : unité seulement si rien ne la suit
  + '|[WVANKJL](?=\\s*(?:$|[.,;:/)²³])))', 'u');

/** `rest` : ce qui suit le numéro sur la même ligne. Vrai s'il s'agit d'un intitulé et non d'une quantité. */
const isTitle = rest => {
  const text = rest.replace(/&nbsp;/g, ' ').replace(/&#0?39;/g, "'").trim();
  return /\p{L}{2}/u.test(text) && !/^\d+[.,]\d/.test(text) && !UNIT.test(text);
};

/** Vrai si la ligne est un titre numéroté (« 1.2 Cloisons »), faux pour une cote ou une quantité (« 2.50 m »). */
export const isNumberedTitle = (line = '') => {
  const match = LETTERED.exec(line);
  return Boolean(match) && isTitle(line.slice(match[0].length));
};

export function renumberChapterText(value = '', chapterNumber = 1) {
  const number = outerNumber(chapterNumber);
  return value.split('\n').map(line => (isNumberedTitle(line) ? line.replace(NUMBER, (_, space, suffix) => `${number}${suffix}`) : line)).join('\n');
}

const INLINE = /^(?:a|abbr|b|big|em|font|i|ins|label|mark|s|small|span|strike|strong|sub|sup|u)$/;

export function renumberChapterHtml(value = '', chapterNumber = 1) {
  const number = outerNumber(chapterNumber);
  const parts = value.split(/(<[^>]*>)/);   // rangs impairs : balises ; rangs pairs : texte
  const nameOf = tag => /^<\/?([a-z][\w-]*)/i.exec(tag)?.[1].toLowerCase() || '';
  let excluded = 0, heading = 0, lineStart = true;
  return parts.map((part, index) => {
    if (index % 2) {
      const name = nameOf(part), step = part[1] === '/' ? -1 : 1;
      if (/^(?:td|th|li)$/.test(name)) excluded = Math.max(0, excluded + step);
      if (/^h[1-6]$/.test(name)) heading = Math.max(0, heading + step);
      if (name && !INLINE.test(name)) lineStart = true;
      return part;
    }
    if (!lineStart || !part.replace(/&nbsp;/g, ' ').trim()) return part;
    lineStart = false;
    const match = NUMBER.exec(part);
    if (!match || (excluded && !heading)) return part;   // cellules de tableau et puces : jamais des titres de chapitre
    // l'intitulé peut continuer dans d'autres balises de la même ligne : <strong>1.1 </strong>Objet
    let rest = part.slice(match[0].length);
    for (let next = index + 1; next < parts.length; next += 1) {
      if (next % 2 === 0) rest += parts[next];
      else if (!INLINE.test(nameOf(parts[next]))) break;
    }
    if (!/^(?:\s|&nbsp;)/.test(part.slice(match[0].length)) || !isTitle(rest)) return part;
    return `${number}${match[2]}${part.slice(match[0].length)}`;
  }).join('');
}

export function renumberSection(section, chapterNumber) {
  if (!section) return section;
  return {
    ...section,
    customNumber: String(chapterNumber).padStart(2, '0'),
    content: renumberChapterText(section.content || '', chapterNumber),
    html: renumberChapterHtml(section.html || '', chapterNumber),
  };
}
