// npm run demo: runs the game on this computer and gives it a public https link (a free Cloudflare quick tunnel).
// The host plays on http://localhost, so the Python camera works as always. Everyone else opens the link.
const { spawn } = require('child_process');
const fs = require('fs');
const { app, server } = require('./app');

const PORT = process.env.PORT || 3000;
const installed = ['C:\\Program Files (x86)\\cloudflared\\cloudflared.exe', 'C:\\Program Files\\cloudflared\\cloudflared.exe'].find((f) => fs.existsSync(f));
const command = process.env.CLOUDFLARED || installed || 'cloudflared';

const fail = (message) => { console.error(`\n${message}\n`); process.exit(1); };

server.on('error', (err) => fail(err.code === 'EADDRINUSE'
  ? `Port ${PORT} is already in use. Close the other Air Scribble window first.` : err.message));

server.listen(PORT, '0.0.0.0', () => {
  console.log('Getting a public link…');
  const tunnel = spawn(command, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`], { windowsHide: true });
  process.once('exit', () => tunnel.kill());
  let log = '';
  let link = null;
  let ready = false;

  const read = (data) => {
    log = (log + data).slice(-8000);
    link = link || (log.match(/https:\/\/[a-z0-9]+(?:-[a-z0-9]+)+\.trycloudflare\.com/) || [])[0];
    if (ready || !link || !log.includes('Registered tunnel connection')) return;
    ready = true;
    app.locals.publicUrl = link; // invites use it, see app.js in public/js
    console.log(`
  Air Scribble is online!

  You (with the camera):  http://localhost:${PORT}
  Everyone else:          ${link}

  Keep this window open. Ctrl+C ends the game for everyone.
`);
  };
  tunnel.stdout.on('data', read);
  tunnel.stderr.on('data', read);
  tunnel.on('error', () => fail('cloudflared is not installed. Run this once, then open a new terminal:\n\n  winget install --id Cloudflare.cloudflared'));
  tunnel.on('close', () => {
    if (!ready) fail(`Could not get a public link. Check the internet connection and try again.\n\n${log.slice(-1200)}`);
    // Don't take the running game down with it: people on this Wi-Fi can still play.
    app.locals.publicUrl = '';
    console.error('\nThe public link stopped working. Press Ctrl+C and run npm run demo again for a new one.\n');
  });
  setTimeout(() => { if (!ready) console.log('Still waiting. Some networks block this; try a phone hotspot.'); }, 25000).unref();
});
