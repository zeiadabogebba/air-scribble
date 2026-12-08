const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Stylesheet and script links carry a fingerprint of the file ("/css/app.css?v=3f9a1c2b"), so a
// deploy that changes a file changes its address: browsers that cached the old one for the day
// (express.static's maxAge) fetch the new one at once instead of showing the old design.
// Fingerprints are worked out once per file in production, every time in development.

const PUBLIC = path.join(__dirname, '..', 'public');
const remembered = new Map();
const cache = process.env.NODE_ENV === 'production';

function asset(url) {
  if (cache && remembered.has(url)) return remembered.get(url);
  let versioned = url;
  try {
    const hash = crypto.createHash('sha1').update(fs.readFileSync(path.join(PUBLIC, url))).digest('hex').slice(0, 10);
    versioned = `${url}?v=${hash}`;
  } catch { /* missing file: leave the link as it is */ }
  if (cache) remembered.set(url, versioned);
  return versioned;
}

module.exports = { asset };
