const rateLimit = require('express-rate-limit');

// A whole class can share one campus IP, so the limit is generous.
const pageLimiter = rateLimit({ windowMs: 60 * 1000, limit: 300, standardHeaders: 'draft-7', legacyHeaders: false });

module.exports = { pageLimiter };
