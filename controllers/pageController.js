const { FACES, LANGUAGES, OPTIONS, SPEED_BONUS, WORD_POINTS } = require('../config/game');
const Drawing = require('../public/js/drawing');

// One page holds every screen; the socket connection has to survive moving between them.
exports.game = (req, res) => {
  const code = String(req.params.code || '').toUpperCase().slice(0, 12);
  res.render('game', { code, faces: FACES, languages: LANGUAGES, options: OPTIONS, palette: Drawing.PALETTE, wordPoints: WORD_POINTS, speedBonus: SPEED_BONUS });
};
