# Air Scribble

Draw-and-guess party game (skribbl.io rules, our Figma design). MIU HCI project, Team 11.
The artist draws in the air with a webcam, or with a mouse, pen or touch.

## Run it

```bash
npm install
npm run dev     # http://localhost:3000
npm test        # the game rules
```

To play with people on the same Wi-Fi, they open `http://<your computer's IP>:3000`.
To try it alone, open a normal window and a private window (two players are needed to start).

## Show it to people (public link)

The game and the Python camera run on your computer; a free Cloudflare tunnel gives it a public https link.
Once, then open a new terminal:

```bash
winget install --id Cloudflare.cloudflared
```

Every time:

```bash
npm run demo
```

Play on `http://localhost:3000` yourself, so your camera works. Copy invite gives the others the public link;
they need nothing but a browser and draw with a mouse or touch. The link is new every time and works while
the window stays open.

## Host it (Northflank)

The `Dockerfile` installs Node and Python. Players need only a browser: it sends webcam pictures to the
server, and the same `hand.py` finds the hand there. Use port 3000 (HTTP), the health check `/healthz`, and
one instance only, because rooms live in memory. `ONLINE_CAMERAS` (1 in the Dockerfile) is how many people can
draw with their hand at the same time on the whole site; each needs about 300 MB of memory.

## Stack

Same structure as `dots`, `adrenaline` and `teachers website demo`: Node 20+, Express 5, EJS,
hand-written CSS and JavaScript, helmet, express-rate-limit. Socket.IO is added for the live game.
There is no database: like skribbl, a room only exists while people are in it.

| Where | What |
|---|---|
| `app.js` | Entry point |
| `config/game.js` | Every number in the game: times, points, allowed settings |
| `config/words.*.json` | The words, English and Arabic, by difficulty |
| `services/Room.js` | The rules: turns, guessing, scoring, kicking |
| `services/rooms.js` | Open rooms, codes, quick-play matching |
| `sockets/index.js` | Checks what browsers send and calls the room |
| `public/js/drawing.js` | The drawing format, used by both the server and the browser |
| `public/js/board.js` | The canvas |
| `public/js/app.js` | Screens, chat, buttons |
| `camera/hand.py` | Finds the hand and the gesture (MediaPipe) |
| `camera/camera.py` | Reads the webcam (OpenCV) |
| `services/camera.js`, `sockets/camera.js` | Connect Python to the player's page |
| `public/js/camera.js` | Turns the hand into the pen |
| `views/screens/` | Home, lobby, game, podium |

## Rules

- A room holds 2 to 15 players.
- The host sets the rounds, times, hints, language and word difficulty: easy, medium, hard, or a mix of all three.
  Difficulty is how hard a word is to draw.
- A round is over when everyone has drawn once.
- The artist picks 1 of 3 words. If time runs out, one is picked at random.
- A correct guess earns the word's points (easy 100, medium 200, hard 300) plus up to 200 for speed.
  The artist earns the average of what the guessers earned.
- Letters are revealed as hints over time. A guess one letter off is marked "close", only for the guesser.
- Players who know the word only chat with each other until the turn ends.
- A player who loses connection or refreshes keeps their seat for 20 seconds.
- The host of a private room can kick. Everywhere else it takes a majority vote.

## Camera

Air drawing needs Python, OpenCV and MediaPipe on the artist's computer:

```bash
pip install -r camera/requirements.txt
```

Open the site at `http://localhost:3000` and press Camera in the lobby.

| Hand | Action |
|---|---|
| One finger | Draw |
| Two fingers | Move without drawing |
| Open palm | Erase |
| Fist | Pause |

Hold a finger over a word, color or tool for a second to pick it. The host can also let everyone see the
artist's camera (off by default; every player is told first).

How it works, and how to use it from another computer: [CAMERA_INTEGRATION.md](CAMERA_INTEGRATION.md).
