/**
 * Phonetic transliteration from Devanagari (Hindi) to Roman script (Hinglish),
 * spelled the way people actually type it: "नमस्ते दोस्तों, आज हम बात करेंगे" -> "namaste doston, aaj ham baat karenge".
 *
 * Mirrors server/worker/capflow_worker/hinglish.py — keep the two in sync.
 */

const NUKTA = '़';
const HALANT = '्';
const NASALS = ['ं', 'ँ']; // anusvara, chandrabindu
const VISARGA = 'ः';
const LABIALS = ['p', 'ph', 'b', 'bh', 'm'];

const CONSONANTS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'ळ': 'l',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
};

// Consonant + nukta (क़ ख़ ग़ ज़ ड़ ढ़ फ़ य़)
const NUKTA_CONSONANTS = { 'क': 'q', 'ख': 'kh', 'ग': 'gh', 'ज': 'z', 'ड': 'd', 'ढ': 'dh', 'फ': 'f', 'य': 'y' };

const VOWELS = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri',
  'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o', 'ऍ': 'e',
};

const MATRAS = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o', 'ॅ': 'e',
};

// Common words whose everyday Hinglish spelling doesn't follow the rules
const WORD_OVERRIDES = Object.fromEntries(
  Object.entries({
    'में': 'mein', 'नहीं': 'nahi', 'नही': 'nahi', 'हूँ': 'hoon', 'हूं': 'hoon',
    'यह': 'ye', 'वह': 'wo', 'वो': 'wo', 'क्यों': 'kyun', 'क्यूँ': 'kyun', 'क्यूं': 'kyun',
    'चाहिए': 'chahiye', 'चाहिये': 'chahiye',
  }).map(([hindi, roman]) => [hindi.normalize('NFD'), roman]),
);

/** Split a Devanagari word into syllable units: { cons, vowel, independent, nasal, visarga }. */
function parseUnits(word) {
  const units = [];
  for (let i = 0; i < word.length; i++) {
    const char = word[i];
    let unit;

    if (CONSONANTS[char]) {
      let cons = CONSONANTS[char];
      if (word[i + 1] === NUKTA) {
        cons = NUKTA_CONSONANTS[char] ?? cons;
        i++;
      }
      unit = { cons, base: char, vowel: 'a', schwa: true };
      if (word[i + 1] === HALANT) {
        unit.vowel = null;
        unit.schwa = false;
        i++;
      } else if (MATRAS[word[i + 1]]) {
        unit.vowel = MATRAS[word[i + 1]];
        unit.schwa = false;
        i++;
      }
    } else if (VOWELS[char]) {
      unit = { cons: '', vowel: VOWELS[char], independent: true };
    } else if (MATRAS[char]) {
      unit = { cons: '', vowel: MATRAS[char] };
    } else if (NASALS.includes(char) && units.length) {
      units[units.length - 1].nasal = true;
      continue;
    } else if (char === VISARGA && units.length) {
      units[units.length - 1].visarga = true;
      continue;
    } else {
      continue; // stray nukta / halant / unknown sign
    }

    if (NASALS.includes(word[i + 1])) {
      unit.nasal = true;
      i++;
    } else if (word[i + 1] === VISARGA) {
      unit.visarga = true;
      i++;
    }
    units.push(unit);
  }
  return units;
}

/** Drop the inherent "a" that isn't pronounced in Hindi: final (कमल -> kamal) and medial VC_CV (करना -> karna). */
function deleteSchwas(units) {
  const deletable = (u) => u.schwa && !u.nasal && !u.visarga;
  // A nasalised syllable already ends in a consonant sound: ज़िंदगी -> zindagi, not zindgi
  const hasOpenVowel = (u) => u && u.vowel !== null && !u.nasal;
  const last = units.length - 1;

  if (last > 0 && deletable(units[last])) {
    // Keep it after a conjunct ending in र/य/व: मित्र -> mitra, सत्य -> satya
    const afterConjunct = units[last - 1].vowel === null && ['र', 'य', 'व'].includes(units[last].base);
    if (!afterConjunct) units[last].vowel = null;
  }

  for (let i = last - 1; i >= 1; i--) {
    const next = units[i + 1];
    if (deletable(units[i]) && hasOpenVowel(units[i - 1]) && next.cons && next.vowel !== null) {
      units[i].vowel = null;
    }
  }
}

/** Hinglish vowel spelling: आ is doubled only in closed syllables, final ई/ऊ are shortened. */
function spellVowel(units, i) {
  const unit = units[i];
  const isFinal = i === units.length - 1;
  const next = units[i + 1];
  const closed = !next || (next.cons && next.vowel === null);

  if (unit.vowel === 'aa') {
    if (isFinal) {
      if (unit.independent) return 'aa';
      return unit.nasal && i === 0 ? 'aa' : 'a'; // हाँ -> haan, कहाँ -> kahan, का -> ka
    }
    return closed || unit.nasal || unit.independent ? 'aa' : 'a'; // बात -> baat, आज -> aaj, पानी -> pani
  }
  if (isFinal && !unit.independent) {
    if (unit.vowel === 'ee') return 'i'; // की -> ki, भी -> bhi
    if (unit.vowel === 'oo') return unit.nasal ? 'oo' : 'u'; // तू -> tu
  }
  return unit.vowel;
}

function transliterateWord(word) {
  if (WORD_OVERRIDES[word]) return WORD_OVERRIDES[word];

  const units = parseUnits(word);
  deleteSchwas(units);

  let out = '';
  units.forEach((unit, i) => {
    const next = units[i + 1];
    let cons = unit.cons;

    if (unit.base === 'ज' && unit.vowel === null && next?.base === 'ञ') {
      cons = 'g'; // ज्ञ -> gy (ज्ञान -> gyaan)
    } else if (unit.base === 'ञ' && units[i - 1]?.base === 'ज' && units[i - 1].vowel === null) {
      cons = 'y';
    } else if (unit.base === 'च' && unit.vowel === null && next?.base === 'छ') {
      cons = 'c'; // च्छ -> cch (अच्छा -> accha)
    } else if (unit.base === 'छ' && (units[i - 1]?.base === 'च' || (unit.vowel === null && !next))) {
      cons = 'ch'; // कुछ -> kuch
    }

    out += cons;
    if (unit.vowel !== null) out += spellVowel(units, i);
    if (unit.nasal) out += next && LABIALS.includes(next.cons) ? 'm' : 'n';
    if (unit.visarga) out += 'h';
  });
  return out;
}

/**
 * Converts Devanagari text into natural conversational Hinglish (Roman alphabet).
 * Non-Devanagari text (English words, punctuation, emoji) passes through untouched.
 */
export function devanagariToHinglish(text) {
  if (!text) return '';

  return text
    .normalize('NFD') // precomposed nukta letters (क़) -> base + nukta
    .replace(/[‌‍]/g, '')
    .replace(/[।॥]/g, '.')
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[ऀ-ॿ]+/g, transliterateWord);
}

/**
 * Checks if a string contains any Devanagari characters.
 */
export function containsDevanagari(text) {
  return /[ऀ-ॿ]/.test(text);
}
