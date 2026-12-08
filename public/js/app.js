(() => {
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => [...root.querySelectorAll(s)];
  const store = { get: (k) => localStorage.getItem(`as-${k}`), set: (k, v) => localStorage.setItem(`as-${k}`, v) };

  // el('p', { class: 'x', text: 'hi' }, child, child): text always goes in as text, never as HTML.
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) node.setAttribute(k, v === true ? '' : v);
    });
    node.append(...children.filter(Boolean));
    return node;
  }
  const picture = (src, size) => el('img', { class: 'icon', src, width: size, height: size, alt: '', style: `--s:${size / 10}rem` });
  const faceImg = (face, size) => picture(`/img/faces/${face}.svg`, size);
  const icon = (name, size) => picture(`/img/icons/${name}.svg`, size);

  const socket = io({ autoConnect: false });
  const board = new Board($('#canvas'), (op) => socket.emit('draw', op));

  const camera = new AirCamera({ socket, board, toast });

  let state = null;
  let prev = null;
  let deadline = null;
  let seat = null; // { code, token } of our place in a room
  let showLobby = false; // a guest who pressed "Back to lobby" on the podium
  const muted = new Set(); // player names

  try { seat = JSON.parse(sessionStorage.getItem('as-seat')); } catch { /* start fresh */ }

  let toastTimer;
  function toast(text) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('on'), 3200);
  }

  function show(screen) {
    if (document.body.dataset.screen === screen) return;
    document.body.dataset.screen = screen;
    $$('.screen').forEach((s) => { s.hidden = s.dataset.for !== screen; });
    window.scrollTo(0, 0);
  }

  // ---------------------------------------------------------------- home

  const faces = $('#face').dataset.faces.split(' ');
  const invited = document.body.dataset.code; // opened through an invite link
  let faceIndex = Math.max(0, faces.indexOf(store.get('face')));
  let tab = invited ? 'private' : 'quick';
  let language = store.get('language') === 'ar' ? 'ar' : 'en';

  function setFace(i) {
    faceIndex = (i + faces.length) % faces.length;
    $('#face').src = `/img/faces/${faces[faceIndex]}.svg`;
    $('.face-ring').dataset.tone = faces[faceIndex];
    store.set('face', faces[faceIndex]);
  }
  function setTab(name) {
    tab = name;
    $$('[data-tab]').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === tab));
    $('#play-form').dataset.mode = tab;
    $('#play-label').textContent = tab === 'private' ? 'Join room' : 'Play';
  }
  function setLanguage(l) {
    language = l;
    store.set('language', l);
    $('#lang span').textContent = l.toUpperCase();
  }
  setFace(faceIndex);
  setTab(tab);
  setLanguage(language);
  $('#name').value = store.get('name') || '';

  $$('[data-face]').forEach((b) => b.addEventListener('click', () => setFace(faceIndex + Number(b.dataset.face))));
  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $('#lang').addEventListener('click', () => {
    setLanguage(language === 'en' ? 'ar' : 'en');
    toast(language === 'ar' ? 'Words will be in Arabic' : 'Words will be in English');
  });
  $('#randomize').addEventListener('click', () => {
    const pick = (list) => list[Math.floor(Math.random() * list.length)];
    setFace(faceIndex + 1 + Math.floor(Math.random() * (faces.length - 1)));
    $('#name').value = pick(['Turbo', 'Wobbly', 'Sneaky', 'Cosmic', 'Sleepy', 'Dizzy', 'Jolly', 'Mighty']) + pick(['Panda', 'Pencil', 'Falcon', 'Noodle', 'Camel', 'Doodle', 'Koala', 'Mango']);
  });

  let step = 0;
  function setStep(i) {
    const steps = $$('.how .step');
    step = (i + steps.length) % steps.length;
    steps.forEach((s, n) => s.classList.toggle('on', n === step));
    $$('.how .dots i').forEach((d, n) => d.classList.toggle('on', n === step));
  }
  $$('[data-step]').forEach((b) => b.addEventListener('click', () => setStep(step + Number(b.dataset.step))));

  let entering = false;
  function enter(mode) {
    const name = $('#name').value.trim();
    const code = $('#code').value.trim();
    if (!name) { toast('Pick a nickname first.'); $('#name').focus(); return; }
    if (mode === 'join' && !code) { toast('Type the room code first.'); $('#code').focus(); return; }
    if (entering) return;
    if (!socket.connected) { toast("Can't reach the game right now. Trying again…"); return; }
    store.set('name', name);
    entering = true;
    $('.messages').replaceChildren();
    muted.clear();
    socket.emit('enter', { mode, name, code, language, face: faces[faceIndex] }, (res) => {
      if (!res.ok) { toast(res.message); return; }
      setSeat({ code: res.code, token: res.token });
      Sound.play('join');
    });
    setTimeout(() => { entering = false; }, 600); // ignore double clicks
  }
  $('#play-form').addEventListener('submit', (e) => { e.preventDefault(); enter(tab === 'private' ? 'join' : 'quick'); });
  $('#create').addEventListener('click', () => enter('create'));

  // ---------------------------------------------------------------- connection

  function setSeat(next) {
    seat = next;
    if (seat) sessionStorage.setItem('as-seat', JSON.stringify(seat));
    else sessionStorage.removeItem('as-seat');
    history.replaceState(null, '', seat ? `/r/${seat.code}` : '/');
  }

  function goHome(message) {
    if (camera.status !== 'off') camera.stop();
    camera.noArtist();
    setSeat(null);
    state = null;
    prev = null;
    deadline = null;
    showLobby = false;
    board.setEnabled(false);
    board.load([]);
    $$('dialog[open]').forEach((d) => d.close());
    $('#code').value = '';
    setTab('quick');
    document.title = 'Air Scribble';
    show('home');
    if (message) toast(message);
  }

  socket.on('connect', () => {
    $('#offline').hidden = true;
    if (!seat) return;
    // An invite link to another room wins over the seat we had.
    if (!state && invited && invited !== seat.code) {
      seat = null;
      sessionStorage.removeItem('as-seat');
      return;
    }
    const { code } = seat;
    socket.emit('resume', seat, (res) => {
      if (res.ok) return;
      goHome(state ? 'You were away too long and lost your seat.' : null);
      $('#code').value = code;
      if (invited) setTab('private');
    });
  });
  socket.on('disconnect', () => { $('#offline').hidden = false; board.setEnabled(false); });
  socket.on('connect_error', () => { $('#offline').hidden = false; });
  socket.on('kicked', () => goHome('You were kicked from the room.'));
  socket.on('replaced', () => goHome('You opened this game in another tab.'));
  socket.on('draw', (op) => board.apply(op));
  socket.on('draw:sync', (items) => board.load(items));
  socket.on('state', (next) => {
    if (!seat) return;
    prev = state;
    state = next;
    deadline = next.msLeft == null ? null : Date.now() + next.msLeft;
    render();
    sounds();
  });
  socket.on('artist:camera', (jpeg) => {
    if (state && state.phase === 'drawing' && !drawing() && !muted.has(byId(state.drawerId)?.name)) camera.artist(jpeg);
  });
  socket.on('chat', addMessage);

  // ---------------------------------------------------------------- rendering

  const byId = (id) => state.players.find((p) => p.id === id);
  const me = () => byId(state.you);
  const isHost = () => state.hostId === state.you && !state.isPublic;
  const drawing = () => state.drawerId === state.you;
  const points = (n) => n.toLocaleString('en');
  const nameOf = (p) => (p.id === state.you ? `${p.name} (You)` : p.name);

  function render() {
    if (state.phase !== 'gameover') showLobby = false;
    if (state.phase === 'lobby' || showLobby) { show('lobby'); renderLobby(); }
    else if (state.phase === 'gameover') { show('podium'); renderPodium(); }
    else { show('game'); renderGame(); }
    $$('[data-code-text]').forEach((n) => { n.textContent = state.code; });
    board.setEnabled(state.phase === 'drawing' && drawing());
    document.title = state.phase === 'choosing' && drawing() ? '✏️ Your turn! · Air Scribble' : `${state.code} · Air Scribble`;
    renderCamera();
    tick();
  }

  function renderCamera() {
    const { showCamera } = state.settings;
    if (prev && (prev.drawerId !== state.drawerId || prev.phase !== state.phase)) camera.noArtist();
    $('#cam-shared').hidden = !showCamera;
    renderBoxes();
    // Everyone must know before their camera can be shown.
    const notice = $('#dlg-notice');
    const ask = showCamera && !state.cameraOk;
    if (ask && !notice.open) notice.showModal();
    if (!ask && notice.open) notice.close();
  }

  // ---- the camera box: always there, and without a picture it says why

  const smallScreen = window.matchMedia('(max-width: 900px), (max-aspect-ratio: 1/1)'); // same as in app.css

  const online = 'online' in document.body.dataset; // the hosted game: air drawing needs only a browser

  function myCamera() {
    if (camera.status === 'on') {
      return camera.remote
        ? { title: 'Your camera is on', why: 'Your picture is in the camera window on your screen.' }
        : { title: 'Starting your camera…', why: 'Waiting for the first picture.' };
    }
    if (smallScreen.matches && !online) return { title: 'Your camera is off', why: 'Air drawing needs a computer and a wide window. Here, draw with touch or the mouse.' };
    return {
      starting: { title: 'Starting your camera…', why: 'This takes a few seconds.' },
      pair: { title: 'Your camera is not connected', why: 'Run the command on this computer to connect it.', button: 'Show command' },
      failed: { title: 'Your camera is off', why: camera.why, button: 'Try again' },
      off: { title: 'Your camera is off', why: "It isn't turned on. Turn it on to draw in the air!", button: 'Turn on camera' },
    }[camera.status];
  }

  function cameraStatus() {
    const { phase, isPublic, settings: { showCamera } } = state;
    const artist = byId(state.drawerId);
    if (drawing() && ['choosing', 'drawing'].includes(phase)) return { ...myCamera(), live: showCamera ? 'everyone sees this' : 'only you see this' };
    // A guesser may get their own camera ready.
    const button = (online || !smallScreen.matches) && ['off', 'failed'].includes(camera.status) ? 'Set up my camera' : null;
    const status = (title, why) => ({ title, why, button, live: artist ? artist.name : '' });
    if (!artist || phase === 'reveal') return status('No one is drawing', 'The next turn starts soon.');
    if (phase === 'choosing') return status('No one is drawing yet', `${artist.name} is choosing a word.`);
    if (!showCamera) return status(`${artist.name}'s camera is hidden`, isPublic ? 'Cameras are private in public games.' : 'The host chose to keep cameras private.');
    if (muted.has(artist.name)) return status(`${artist.name}'s camera is hidden`, `You muted ${artist.name}.`);
    if (!artist.connected) return status(`${artist.name}'s camera is off`, `${artist.name} lost connection.`);
    if (!artist.cameraOn) return status(`${artist.name}'s camera is off`, `${artist.name} is drawing without it.`);
    if (!artist.cameraOk) return status(`${artist.name}'s camera is hidden`, `${artist.name} hasn't agreed to show it.`);
    return status(`${artist.name}'s camera is on`, 'Waiting for the picture…');
  }

  function renderBox(id, { title, why, button, live }) {
    const box = $(`#${id}-box`);
    const on = $(`#${id}`).hasAttribute('src');
    const set = (node, text) => { if (node.textContent !== text) node.textContent = text; }; // don't read it out again
    box.classList.toggle('live', on);
    set($('.webcam-why b', box), on ? '' : title);
    set($('.webcam-why span', box), on ? '' : why);
    set($('button', box), button || '');
    $('button', box).hidden = on || !button;
    set($('figcaption', box), on ? `Live · ${live}` : 'Camera');
  }

  function renderBoxes() {
    if (!state) return;
    renderBox('webcam', cameraStatus());
    renderBox('lobby-webcam', { ...myCamera(), live: 'only you see this' });
  }
  camera.onChange = renderBoxes;
  smallScreen.addEventListener('change', renderBoxes);

  // Keep the focus where it was when a list is rebuilt around it.
  function rebuild(container, nodes) {
    const key = container.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    container.replaceChildren(...nodes);
    if (key) $(`[data-id="${key}"]`, container)?.focus();
  }

  function renderLobby() {
    const s = state.settings;
    $('#lobby-count').textContent = `${state.players.length} / ${state.maxPlayers}`;
    const tiles = state.players.map((p) => {
      const host = p.id === state.hostId && !state.isPublic;
      const [tone, status] = !p.connected ? ['warn', 'Reconnecting…'] : host ? ['ok', 'Host'] : ['ok', 'Ready'];
      return el('button', { class: 'card tile', type: 'button', 'data-id': p.id, disabled: p.id === state.you, onclick: () => playerDialog(p.id) },
        el('span', { class: 'crown' }, host ? icon('crown', 26) : null),
        faceImg(p.face, 84),
        el('span', { class: 'strong name', text: nameOf(p) }),
        el('span', { class: `pill ${tone}`, text: status }));
    });
    // One empty tile to invite the next player, until the room is full.
    if (tiles.length < state.maxPlayers) {
      tiles.push(el('button', { class: 'slot', type: 'button', 'data-id': 'invite', onclick: copyInvite },
        el('b', { text: '+' }), el('span', { text: 'Invite' })));
    }
    $('#tiles').classList.toggle('many', tiles.length > 8);
    rebuild($('#tiles'), tiles);

    const locked = !isHost() || state.phase !== 'lobby';
    $$('[data-setting]').forEach((f) => { f.value = s[f.dataset.setting]; f.disabled = locked; });
    $$('[name=difficulty]').forEach((r) => { r.checked = r.value === s.difficulty; r.disabled = locked; });
    $('#showCamera').checked = s.showCamera;
    $('#showCamera').disabled = locked;
    $('#camera-note').textContent = s.showCamera ? 'On: everyone sees whoever draws with a camera' : 'Off: cameras stay private';
    $('#invite').value = inviteUrl();
    const enough = state.players.filter((p) => p.connected).length > 1;
    $('#start').disabled = !isHost() || !enough;
    $('#start span').textContent = isHost() && enough ? 'Start game!' : isHost() || state.isPublic ? 'Waiting for players' : 'Waiting for host';
  }

  function renderPlayers() {
    const list = [...state.players].sort((a, b) => a.rank - b.rank);
    $('#players').classList.toggle('many', list.length > 11);
    rebuild($('#players'), list.map((p) => el('li', {}, el('button',
      {
        type: 'button',
        class: `player${p.guessed ? ' guessed' : ''}${p.id === state.you ? ' you' : ''}${p.connected ? '' : ' away'}`,
        'data-id': p.id,
        disabled: p.id === state.you,
        onclick: () => playerDialog(p.id),
      },
      el('b', { class: 'rank', text: `#${p.rank}` }),
      el('span', { class: 'info' },
        el('span', { class: 'strong', text: nameOf(p) }),
        el('span', { class: 'body-s', text: p.connected ? `${points(p.score)} points` : 'Reconnecting…' })),
      p.guessed ? icon('check', 24) : null,
      p.id === state.drawerId ? icon('brush', 28) : null,
      faceImg(p.face, 52)))));
  }

  // "P _ _ _ _  5"
  function renderWord() {
    const box = $('#word');
    const known = state.word;
    const labels = { choosing: 'Choosing…', drawing: !known ? 'Guess this' : drawing() ? 'Draw this' : 'You got it!', reveal: 'The word was' };
    $('#word-label').textContent = labels[state.phase];
    box.removeAttribute('aria-label');
    box.dir = state.settings.language === 'ar' ? 'rtl' : 'ltr';
    if (state.phase === 'choosing' || known) {
      box.textContent = known || '? ? ?';
      box.className = known && known.length > 12 ? 'long' : '';
      return;
    }
    const words = state.mask.join('').split(' ').map((w) => [...w]);
    const total = state.mask.length;
    box.className = `blanks${total > 14 ? ' xlong' : total > 9 ? ' long' : ''}`;
    box.replaceChildren(...words.map((w) => el('span', { class: 'blank-word' },
      ...w.map((ch) => el('i', { class: ch === '_' ? 'blank' : '', text: ch === '_' ? '' : ch })),
      el('small', { text: w.length }))));
    box.setAttribute('aria-label', `Words of ${words.map((w) => w.length).join(' and ')} letters`);
  }

  function renderGame() {
    const { phase, reveal } = state;
    const artist = byId(state.drawerId);
    const artistName = artist ? artist.name : '';
    const mine = drawing();

    $('#round').textContent = `Round ${state.round} of ${state.settings.rounds}`;
    $('#turn').textContent = phase === 'reveal' ? 'Turn over!'
      : phase === 'choosing' ? (mine ? 'Your turn!' : `${artistName} is choosing`)
        : mine ? 'You are drawing!' : `${artistName} is drawing`;
    renderWord();
    renderPlayers();

    const artistMode = mine && phase === 'drawing';
    $('#toolbar').hidden = !artistMode;
    $('.play').classList.toggle('artist', artistMode);
    const who = $('#who');
    who.hidden = phase !== 'drawing' || mine;
    if (artist) {
      $('img', who).src = `/img/faces/${artist.face}.svg`;
      $('span', who).textContent = `${artistName} is drawing`;
    }

    const hint = $('#hint');
    hint.hidden = phase !== 'drawing' || Boolean(state.word) || !state.hintsShown;
    if (!hint.hidden) {
      const letters = state.mask.filter((ch) => ch !== '_' && /[\p{L}\p{N}]/u.test(ch));
      hint.textContent = `Hint unlocked: ${letters.map((l) => l.toUpperCase()).join(', ')}`;
    }
    $('#rate').hidden = phase !== 'drawing' || mine;
    $$('[data-rate]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.rate) === state.myRating));

    // Someone else is choosing
    $('#waiting').hidden = phase !== 'choosing' || mine;
    if (phase === 'choosing' && artist) {
      $('#waiting-face').src = `/img/faces/${artist.face}.svg`;
      $('#waiting-text').textContent = `${artistName} is choosing a word`;
    }

    // Our turn to choose
    const pick = $('#pick');
    const opened = pick.hidden && Boolean(state.choices);
    pick.hidden = !state.choices;
    if (opened) {
      $('#word-cards').replaceChildren(...state.choices.map((c, i) => el('button', { class: `word-card ${c.level}`, type: 'button', onclick: () => socket.emit('choose', i) },
        el('span', { class: 'level caps', text: c.level }),
        el('b', { text: c.word, dir: 'auto', class: c.word.length > 13 ? 'xlong' : c.word.length > 9 ? 'long' : '' }),
        el('span', { class: 'worth', text: `${c.letters} letters · +${c.points} pts` }))));
      document.activeElement?.blur(); // so the 1, 2, 3 keys pick a card
    }

    // Between turns
    $('#reveal').hidden = phase !== 'reveal';
    if (reveal) {
      $('#reveal-word').textContent = `${reveal.word}!`;
      $('#reveal-word').classList.toggle('long', reveal.word.length > 10);
      $('#gains').classList.toggle('many', reveal.gains.length > 7);
      $('#gains').replaceChildren(...reveal.gains.map((g) => el('li', {},
        faceImg(g.face, 44),
        el('span', { class: 'body-l', text: g.id === reveal.artistId ? `${g.name} (artist)` : g.name }),
        el('b', { class: g.gain ? 'plus' : '', text: `+${g.gain}` }))));
    }

    // Chat box
    const input = $('#guess-input');
    const blocked = mine && phase !== 'reveal';
    if (blocked) input.value = '';
    input.disabled = blocked;
    $('#guess button').hidden = blocked;
    input.placeholder = blocked ? (phase === 'choosing' ? 'No chatting while you pick' : 'No chatting while you draw 😉')
      : phase === 'drawing' ? (me().guessed ? 'Chat with the others who know…' : 'Type your guess here…') : 'Say something…';
    $('#chat-title').textContent = phase !== 'drawing' ? 'Chat' : mine ? 'Guesses' : 'Guess the word';
    const started = phase === 'drawing' && (!prev || prev.phase !== 'drawing');
    if (started && !mine && matchMedia('(pointer: fine)').matches && !$('dialog[open]')) input.focus({ preventScroll: true });
  }

  function renderPodium() {
    const top = [...state.players].sort((a, b) => b.score - a.score).slice(0, 3);
    const place = (p, n) => el('div', { class: `place p${n}` },
      n === 1 ? icon('crown-lg', 64) : null,
      faceImg(p.face, n === 1 ? 170 : 140),
      el('b', { class: 'display-m', text: p.name }),
      el('span', { class: 'pts', text: `${points(p.score)} pts` }),
      el('div', { class: 'block' }, el('span', { text: p.rank })));
    // Second place stands on the left
    $('#podium').replaceChildren(...[[1, 2], [0, 1], [2, 3]].filter(([i]) => top[i]).map(([i, n]) => place(top[i], n)));

    const r = state.results;
    $('#best').hidden = !r.best;
    if (r.best) {
      const full = document.createElement('canvas');
      new Painter(full).all(r.best.items);
      const c = $('#best-canvas');
      c.width = 588;
      c.height = Math.round((588 * Drawing.HEIGHT) / Drawing.WIDTH);
      c.getContext('2d').drawImage(full, 0, 0, c.width, c.height);
      const { likes } = r.best;
      $('#best .caps').textContent = likes ? '👍 Most liked drawing' : '🎨 From the gallery';
      $('#best-text').textContent = `“${r.best.word}” by ${r.best.by}${likes ? ` · ${likes} like${likes > 1 ? 's' : ''}` : ''}`;
    }
    const stats = [
      r.fastest && ['⚡ Fastest guess', `${r.fastest.name} · ${Math.max(1, Math.round(r.fastest.ms / 1000))} s`],
      r.longest && ['✍ Longest stroke', `${r.longest.name} · ${(r.longest.px / 3780).toFixed(1)} m`], // 3780 CSS pixels = 1 m
      r.sharpest && ['🎯 Most words guessed', `${r.sharpest.name} · ${r.sharpest.count}`],
    ].filter(Boolean);
    $('#stats').hidden = !stats.length;
    $('#stats').replaceChildren(el('p', { class: 'caps', text: 'Game stats' }),
      ...stats.map(([k, v]) => el('div', {}, el('p', { class: 'body-s', text: k }), el('p', { class: 'display-s', text: v }))));
    $('#save').disabled = !r.best;
    $('#again').disabled = !isHost();
    $('#again span').textContent = isHost() ? 'Play again!' : state.isPublic ? 'Next game soon' : 'Waiting for host';
    $('#to-lobby span').textContent = state.isPublic ? 'Leave' : 'Back to lobby';
  }

  // ---------------------------------------------------------------- clock and sounds

  let lastSecond = null;
  function tick() {
    if (!state) return;
    const left = deadline == null ? 0 : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const hurry = state.phase === 'drawing' && left <= 10;
    $('#clock').textContent = state.phase === 'reveal' ? 0 : left;
    $('.timer').classList.toggle('hurry', hurry);
    if (hurry && left > 0 && left !== lastSecond) Sound.play('tick');
    lastSecond = left;
    if (state.phase === 'reveal') {
      const r = state.reveal;
      $('#next').textContent = r.nextId ? `Next: ${r.nextId === state.you ? 'you draw' : `${r.nextName} draws`} in ${left}…` : `Final scores in ${left}…`;
    }
    if (state.isPublic && deadline) {
      if (state.phase === 'lobby') $('#start span').textContent = `Starting in ${left}…`;
      if (state.phase === 'gameover') $('#again span').textContent = `Next game in ${left}…`;
    }
  }
  setInterval(tick, 200);

  function sounds() {
    if (!prev) return;
    const guessed = (s) => s.players.filter((p) => p.guessed).length;
    if (state.phase !== prev.phase) {
      if (state.phase === 'choosing' && drawing()) Sound.play('turn');
      if (state.phase === 'reveal') Sound.play(state.reveal.reason === 'all' || me().guessed ? 'good' : 'bad');
      if (state.phase === 'gameover') Sound.play('win');
    } else if (state.phase === 'drawing' && guessed(state) > guessed(prev)) {
      Sound.play('correct');
    }
    if (state.players.length > prev.players.length) Sound.play('join');
    if (state.players.length < prev.players.length) Sound.play('leave');
  }

  // ---------------------------------------------------------------- chat

  function addMessage({ type, name, text }) {
    if (muted.has(name) && ['guess', 'inside'].includes(type)) return;
    const box = $('.messages');
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    box.append(el('p', { class: `msg ${type}`, dir: 'auto' }, el('b', { text: name }), ' ', el('span', { text })));
    while (box.children.length > 150) box.firstChild.remove();
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  $('#guess').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#guess-input');
    const text = input.value.trim();
    if (text) socket.emit('chat', text);
    input.value = '';
    $('.messages').scrollTop = $('.messages').scrollHeight;
  });

  // ---------------------------------------------------------------- lobby and podium actions

  // During a demo (npm run demo) the host is on localhost, which nobody else can open: invite with the public link.
  function inviteUrl() {
    const here = ['localhost', '127.0.0.1'].includes(location.hostname);
    return `${(here && document.body.dataset.public) || location.origin}/r/${state.code}`;
  }
  async function copyInvite() {
    const url = inviteUrl();
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard access needs https; on a local network copy the old way.
      const t = el('textarea', { style: 'position:fixed;opacity:0' });
      t.value = url;
      document.body.append(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    toast('Invite link copied!');
  }
  $$('[data-invite]').forEach((b) => b.addEventListener('click', copyInvite));
  $('#invite').addEventListener('focus', (e) => e.target.select());

  $$('[data-setting]').forEach((f) => f.addEventListener('change', () => {
    const key = f.dataset.setting;
    socket.emit('settings', { [key]: key === 'language' ? f.value : Number(f.value) });
  }));
  $$('[name=difficulty]').forEach((r) => r.addEventListener('change', () => socket.emit('settings', { difficulty: r.value })));
  $('#showCamera').addEventListener('change', (e) => socket.emit('settings', { showCamera: e.target.checked }));
  $('#notice-ok').addEventListener('click', () => socket.emit('camera:ok'));
  $('#dlg-notice').addEventListener('cancel', (e) => e.preventDefault()); // Escape is not an answer

  const start = () => socket.emit('start', {}, (res) => { if (!res.ok) toast(res.message); });
  $('#start').addEventListener('click', start);
  $('#again').addEventListener('click', start);
  $('#to-lobby').addEventListener('click', () => {
    if (state.isPublic) leave();
    else if (isHost()) socket.emit('lobby');
    else { showLobby = true; render(); }
  });

  function leave() {
    socket.emit('leave');
    goHome();
  }
  $$('[data-leave]').forEach((b) => b.addEventListener('click', leave));

  // Every drawing of the game on one sheet.
  $('#save').addEventListener('click', () => socket.emit('gallery', {}, (list) => {
    if (!list.length) { toast('No drawings to save.'); return; }
    const cols = Math.min(3, list.length);
    const W = 526;
    const H = 364;
    const gap = 30;
    const sheet = document.createElement('canvas');
    sheet.width = cols * (W + gap) + gap;
    sheet.height = Math.ceil(list.length / cols) * (H + 56 + gap) + gap;
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = '#8e24b8';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.textAlign = 'center';
    ctx.font = '800 26px Nunito, sans-serif';
    const one = document.createElement('canvas');
    const painter = new Painter(one);
    list.forEach((d, i) => {
      const x = gap + (i % cols) * (W + gap);
      const y = gap + Math.floor(i / cols) * (H + 56 + gap);
      painter.all(d.items);
      ctx.drawImage(one, x, y, W, H);
      ctx.fillStyle = '#fff';
      ctx.fillText(`“${d.word}” by ${d.by}`, x + W / 2, y + H + 38, W);
    });
    const name = `air-scribble-${state.code}.png`;
    sheet.toBlob((blob) => {
      const a = el('a', { href: URL.createObjectURL(blob), download: name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    });
  }));

  // ---------------------------------------------------------------- drawing tools

  function renderTools() {
    $$('[data-color]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.color) === board.color));
    $$('[data-size]').forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.size) === board.size));
    $$('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tool === board.tool));
  }
  const setTool = (name) => { board.tool = name; renderTools(); };
  $$('[data-color]').forEach((b) => b.addEventListener('click', () => {
    board.color = Number(b.dataset.color);
    if (board.tool === 'eraser') board.tool = 'brush';
    renderTools();
  }));
  $$('[data-size]').forEach((b) => b.addEventListener('click', () => { board.size = Number(b.dataset.size); renderTools(); }));
  $$('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $$('[data-op]').forEach((b) => b.addEventListener('click', () => board.act([b.dataset.op])));
  $$('[data-rate]').forEach((b) => b.addEventListener('click', () => socket.emit('rate', Number(b.dataset.rate))));
  renderTools();

  document.addEventListener('keydown', (e) => {
    if (!state || $('dialog[open]') || e.target.matches('input:not(:disabled), textarea, select')) return;
    if (state.choices && ['1', '2', '3'].includes(e.key)) { socket.emit('choose', Number(e.key) - 1); return; }
    if (!board.enabled) return;
    const key = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (key === 'z') { e.preventDefault(); board.act([e.shiftKey ? 'r' : 'u']); }
      if (key === 'y') { e.preventDefault(); board.act(['r']); }
      return;
    }
    if (key === 'b') setTool('brush');
    if (key === 'f') setTool('fill');
    if (key === 'e') setTool('eraser');
  });

  // ---------------------------------------------------------------- dialogs and sound

  let dialogPlayer = null;
  function playerDialog(id) {
    const p = byId(id);
    if (!p || id === state.you) return;
    dialogPlayer = p;
    const d = $('#dlg-player');
    $('img', d).src = `/img/faces/${p.face}.svg`;
    $('h2', d).textContent = p.name;
    $('#mute').textContent = muted.has(p.name) ? 'Unmute' : 'Mute';
    $('#kick').textContent = isHost() ? 'Kick' : 'Vote kick';
    $('#kick').disabled = !isHost() && state.players.length < 3;
    d.showModal();
  }
  $('#mute').addEventListener('click', () => {
    const { name } = dialogPlayer;
    if (!muted.delete(name)) muted.add(name);
    toast(muted.has(name) ? `${name} is muted for you.` : `You can see ${name}'s messages again.`);
    if (state && muted.has(byId(state.drawerId)?.name)) camera.noArtist();
    renderBoxes();
    $('#dlg-player').close();
  });
  $('#kick').addEventListener('click', () => { socket.emit('kick', dialogPlayer.id); $('#dlg-player').close(); });

  $$('[data-dialog]').forEach((b) => b.addEventListener('click', () => $(`#dlg-${b.dataset.dialog}`).showModal()));
  // A click on the backdrop closes
  $$('dialog').forEach((d) => d.addEventListener('click', (e) => { if (e.target === d && !('keep' in d.dataset)) d.close(); }));

  function renderSound() { $$('.sound-toggle').forEach((b) => b.setAttribute('aria-pressed', !Sound.muted)); }
  $$('.sound-toggle').forEach((b) => b.addEventListener('click', () => { Sound.muted = !Sound.muted; renderSound(); Sound.play('join'); }));
  $('#volume').value = Sound.volume;
  $('#volume').addEventListener('change', (e) => { Sound.volume = Number(e.target.value); Sound.play('join'); });
  renderSound();

  if (!$('#name').value && matchMedia('(pointer: fine)').matches) $('#name').focus();
  socket.connect();
})();
