// Everything that tunes the game lives here.

const FACES = ['orange', 'pink', 'blue', 'yellow', 'green', 'violet', 'mint', 'red'];

const LANGUAGES = { en: 'English', ar: 'Arabic' };

// Allowed values for each room setting (these also fill the lobby's dropdowns).
const OPTIONS = {
  rounds: [1, 2, 3, 4, 5, 6, 8, 10],
  drawTime: [30, 45, 60, 80, 100, 120, 150, 180],
  pickTime: [10, 15, 20, 30],
  hints: [0, 1, 2, 3, 4, 5],
  language: Object.keys(LANGUAGES),
  difficulty: ['easy', 'medium', 'hard', 'mixed'],
};

const DEFAULT_SETTINGS = {
  rounds: 3,
  drawTime: 80,
  pickTime: 15,
  hints: 2,
  language: 'en',
  difficulty: 'mixed',
  showCamera: false, // everyone sees the artist's webcam
};

// Levels are how hard a word is to DRAW: easy = one simple shape, medium = an object or animal with
// details, hard = a scene, a job or an idea.
// Points a word is worth to everyone who guesses it. Speed adds up to SPEED_BONUS on top.
const WORD_POINTS = { easy: 100, medium: 200, hard: 300 };
const SPEED_BONUS = 200;

const TIMING = {
  reveal: 6000,          // "the word was..." screen between turns
  publicStart: 10000,    // quick play: countdown once two players are in
  publicRestart: 20000,  // quick play: podium, then a new game
  reconnectGrace: 20000, // how long a dropped player keeps their seat
};

const LIMITS = { minPlayers: 2, maxPlayers: 15, name: 16, message: 100, rooms: 500 };

module.exports = { FACES, LANGUAGES, OPTIONS, DEFAULT_SETTINGS, WORD_POINTS, SPEED_BONUS, TIMING, LIMITS };
