// Comparing guesses with the word, and hiding the word behind blanks.

// "Ice-Cream!" and "ice cream" are the same guess; Arabic spelling variants count as equal too.
function normalize(text) {
  return String(text)
    .normalize('NFKD')
    .replace(/[̀-ًͯ-ٰٟـ]/g, '') // accents, Arabic vowel marks
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function distance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = row;
  }
  return prev[b.length];
}

const isCorrect = (guess, word) => { const g = normalize(guess); return g !== '' && g === normalize(word); };

// One letter off, as in skribbl.
function isClose(guess, word) {
  const a = normalize(guess);
  const b = normalize(word);
  return b.length > 2 && Math.abs(a.length - b.length) <= 1 && distance(a, b) === 1;
}

const isLetter = (ch) => /[\p{L}\p{N}]/u.test(ch);

// ['P', '_', '_', ' ', '_']: letters not revealed yet become '_', spaces and dashes stay.
const mask = (word, revealed) => [...word].map((ch, i) => (!isLetter(ch) || revealed.has(i) ? ch : '_'));

// Positions to reveal as hints, in order. At least half the letters always stay hidden.
function hintPositions(word, count) {
  const letters = [...word].map((ch, i) => (isLetter(ch) ? i : -1)).filter((i) => i >= 0);
  const max = Math.min(count, Math.floor(letters.length / 2));
  return Array.from({ length: max }, () => letters.splice(Math.floor(Math.random() * letters.length), 1)[0]);
}

const letterCount = (word) => [...word].filter(isLetter).length;

module.exports = { normalize, isCorrect, isClose, mask, hintPositions, letterCount };
