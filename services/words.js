const { WORD_POINTS } = require('../config/game');
const { letterCount } = require('./guess');

const LISTS = { en: require('../config/words.en.json'), ar: require('../config/words.ar.json') };
const SLOTS = {
  easy: ['easy', 'easy', 'easy'],
  medium: ['medium', 'medium', 'medium'],
  hard: ['hard', 'hard', 'hard'],
  mixed: ['easy', 'medium', 'hard'],
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];

const card = (word, level) => ({ word, level, points: WORD_POINTS[level], letters: letterCount(word) });

// Three words for the artist. `used` holds the words already drawn this game.
function chooseThree(settings, used) {
  const out = [];
  const fresh = (list) => {
    const free = list.filter((w) => !out.some((c) => c.word === w));
    const unused = free.filter((w) => !used.has(w));
    return pick(unused.length ? unused : free);
  };
  SLOTS[settings.difficulty].forEach((level) => out.push(card(fresh(LISTS[settings.language][level]), level)));
  return out;
}

module.exports = { chooseThree };
