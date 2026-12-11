import type { Attr } from './rules';

// Keyword rules for session mode: the GM describes what happens, and the words in it pick the
// Attribute pair (and sometimes the Difficulty). No AI: a fixed, readable table the GM can predict.
// English and French keywords, matched on word starts so "jumps", "jumping" and "sautent" all count.

export interface PairRule {
  pair: [Attr, Attr];
  label: string;
  words: string[];
}

export const PAIR_RULES: PairRule[] = [
  { pair: ['MIG', 'MIG'], label: 'raw strength', words: ['lift', 'push', 'shove', 'break', 'smash', 'force', 'carry', 'drag', 'bend', 'pull', 'soulev', 'pousse', 'casse', 'brise', 'enfonce', 'porter', 'tire'] },
  { pair: ['DEX', 'MIG'], label: 'athletics', words: ['climb', 'jump', 'leap', 'swim', 'run', 'sprint', 'chase', 'grapple', 'vault', 'grimp', 'saut', 'nag', 'cour', 'escalad', 'bondi'] },
  { pair: ['DEX', 'INS'], label: 'precision', words: ['sneak', 'hide', 'aim', 'shoot', 'throw', 'lockpick', 'pick', 'disarm', 'steal', 'pickpocket', 'dodge', 'catch', 'balance', 'trap', 'faufil', 'cache', 'vise', 'lance', 'crochet', 'desamorc', 'vole', 'esquiv', 'rattrap', 'equilibr', 'piege'] },
  { pair: ['INS', 'INS'], label: 'knowledge', words: ['recall', 'know', 'remember', 'study', 'decipher', 'translate', 'analy', 'research', 'identify', 'appraise', 'puzzle', 'riddle', 'souven', 'connai', 'etudi', 'dechiffr', 'tradui', 'identifi', 'enigme'] },
  { pair: ['INS', 'WLP'], label: 'awareness', words: ['notice', 'spot', 'search', 'perceive', 'sense', 'listen', 'look', 'track', 'investigat', 'read', 'persuad', 'convinc', 'negotiat', 'remarqu', 'repere', 'fouill', 'percev', 'ecout', 'regard', 'trace', 'enquet', 'convainc', 'negoci'] },
  { pair: ['MIG', 'WLP'], label: 'endurance', words: ['endure', 'resist', 'withstand', 'survive', 'hold', 'poison', 'cold', 'heat', 'march', 'intimidat', 'threat', 'endur', 'resist', 'surviv', 'tien', 'froid', 'chaleur', 'menac'] },
  { pair: ['DEX', 'WLP'], label: 'composure in motion', words: ['ride', 'drive', 'steer', 'pilot', 'sail', 'perform', 'dance', 'react', 'chevauch', 'condui', 'pilot', 'danse', 'reagi'] },
  { pair: ['WLP', 'WLP'], label: 'resolve', words: ['fear', 'courage', 'focus', 'concentrat', 'meditat', 'charm', 'temptation', 'panic', 'despair', 'peur', 'courage', 'concentr', 'medit', 'charme', 'tentation', 'panique', 'desespoir'] },
];

/** Words that set the Difficulty when the GM didn't give one. */
export const DIFFICULTY_WORDS: { dl: number; words: string[] }[] = [
  { dl: 16, words: ['impossible', 'legendary', 'insane', 'heroic', 'legendaire', 'insense', 'heroique'] },
  { dl: 13, words: ['hard', 'difficult', 'dangerous', 'treacherous', 'collaps', 'storm', 'difficile', 'dangereu', 'perilleu', 'effondr', 'tempete'] },
  { dl: 7, words: ['easy', 'simple', 'trivial', 'calm', 'facile', 'calme'] },
];

export const DEFAULT_PAIR: [Attr, Attr] = ['INS', 'WLP'];

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const tokens = (s: string) => norm(s).split(/[^a-z]+/).filter(Boolean);

/** Keywords of 4+ letters match any word they start ("climb" → "climbing"); shorter ones only
 *  plain inflections, so "run" matches "runs"/"running" but not "rune". */
export function keywordMatches(word: string, keyword: string): boolean {
  const k = norm(keyword);
  if (k.length >= 4) return word.startsWith(k);
  const forms = [k, k + 's', k + 'ed', k + 'ing', k + k.slice(-1) + 'ing', k + k.slice(-1) + 'ed'];
  if (/(s|x|z|ch|sh)$/.test(k)) forms.push(k + 'es');
  return forms.includes(word);
}

export interface Reading {
  pair: [Attr, Attr];
  label: string;
  /** The keyword that decided, or null when nothing matched and the default was used. */
  matched: string | null;
  dl: number | null;
  dlWord: string | null;
}

/** The first rule whose keyword starts a word in the prompt wins; ties go to the earliest word. */
export function readPrompt(prompt: string): Reading {
  const words = tokens(prompt);
  let best: { rule: PairRule; at: number; word: string } | null = null;
  for (const rule of PAIR_RULES) {
    for (const k of rule.words) {
      const at = words.findIndex((w) => keywordMatches(w, k));
      if (at >= 0 && (!best || at < best.at)) best = { rule, at, word: words[at] };
    }
  }
  let dl: number | null = null, dlWord: string | null = null;
  for (const d of DIFFICULTY_WORDS) {
    const w = words.find((x) => d.words.some((k) => keywordMatches(x, k)));
    if (w) { dl = d.dl; dlWord = w; break; }
  }
  return best
    ? { pair: best.rule.pair, label: best.rule.label, matched: best.word, dl, dlWord }
    : { pair: DEFAULT_PAIR, label: 'awareness', matched: null, dl, dlWord };
}
