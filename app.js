require('dotenv').config({ quiet: true });

const http = require('http');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const { Server } = require('socket.io');

const errorHandler = require('./middleware/errorHandler');
const online = require('./services/onlineCamera');
const { asset } = require('./utils/assets');
const AppError = require('./utils/AppError');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 64 * 1024 });
const isProd = process.env.NODE_ENV === 'production';

app.locals.asset = asset;
app.locals.publicUrl = ''; // set by demo.js
app.locals.onlineCamera = online.enabled;
app.set('trust proxy', parseInt(process.env.TRUST_PROXY, 10) || 1);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      frameAncestors: ["'self'"],
      upgradeInsecureRequests: isProd ? [] : null,
    },
  },
}));
app.use(compression());
app.use(express.static(path.join(__dirname, 'public'), { maxAge: isProd ? '1d' : 0 }));

app.get('/healthz', (req, res) => res.json({ ok: true }));
app.use('/', require('./routes/pageRoutes'));

app.use((req, res, next) => next(new AppError("We couldn't find that page.", 404)));
app.use(errorHandler);

require('./sockets')(io);

if (require.main === module) {
  online.open();
  const PORT = process.env.PORT || 3000;
  server.listen(PORT, '0.0.0.0', () => console.log(`Air Scribble running on http://localhost:${PORT}`));
}

module.exports = { app, server, io };
