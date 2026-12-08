const express = require('express');
const page = require('../controllers/pageController');
const { pageLimiter } = require('../middleware/rateLimits');

const router = express.Router();

router.use(pageLimiter);
router.get('/', page.game);
router.get('/r/:code', page.game); // invite link

module.exports = router;
