// Map common Cyrillic, Greek, and symbol homoglyphs used in Fortnite display names to ASCII.
const LOOKALIKES = {
  // Cyrillic (lowercase, applied after toLowerCase)
  '\u0430': 'a', // а
  '\u0432': 'b', // в
  '\u0435': 'e', // е
  '\u043A': 'k', // к
  '\u043C': 'm', // м
  '\u043D': 'h', // н
  '\u043E': 'o', // о
  '\u0440': 'p', // р
  '\u0441': 'c', // с
  '\u0442': 't', // т
  '\u0443': 'y', // у
  '\u0445': 'x', // х
  '\u0455': 's', // ѕ
  '\u0456': 'i', // і
  '\u0458': 'j', // ј
  '\u04CF': 'l', // ӏ
  '\u0501': 'd', // ԁ
  '\u051B': 'q', // ԛ
  '\u051D': 'w', // ԝ
  // Greek
  '\u03B1': 'a', // α
  '\u03B5': 'e', // ε
  '\u03B9': 'i', // ι
  '\u03BA': 'k', // κ
  '\u03BD': 'v', // ν
  '\u03BF': 'o', // ο
  '\u03C1': 'p', // ρ
  '\u03C4': 't', // τ
  '\u03C5': 'u', // υ
  '\u03C7': 'x', // χ
  '\u03F2': 'c', // ϲ
  // Other look-alikes seen in Epic display names
  '\u01C3': '!', // ǃ (retroflex click)
  '\u0131': 'i', // ı (dotless i)
  '\u0261': 'g', // ɡ (script g)
};

const LOOKALIKE_RE = new RegExp(
  `[${Object.keys(LOOKALIKES).join('')}]`,
  'g'
);

export function normalizeName(s) {
  return String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(LOOKALIKE_RE, (ch) => LOOKALIKES[ch])
    .trim()
    .replace(/\s+/g, ' ');
}
