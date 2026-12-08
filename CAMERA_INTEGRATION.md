# Camera integration

This file lists every place where the camera (Python, OpenCV, MediaPipe) connects to the website (Node, Socket.IO).

## 1. The idea

```
webcam -> camera/camera.py -> prints a line -> services/camera.js -> sockets/camera.js -> public/js/camera.js -> board.penMove()
          (OpenCV, MediaPipe) "hand 512 300 draw"     (Node)              (Node)              (browser)            (the canvas)
```

1. `camera.py` reads the webcam and prints what it sees, one line for each frame.
2. The website starts `camera.py` and reads those lines.
3. The browser turns each line into pen movements on the canvas.
4. From there it is an ordinary drawing: the existing game sends it to the other players.

The lectures teach no network library for Python, so the Python code only uses `print()`. The website
calls Python and uses its result, the way Kotlin calls a Python file in Lecture 5 (slides 10 to 19).

## 2. Where each piece of Python comes from

| Our code | What it does | Lecture |
|---|---|---|
| `cv2.VideoCapture(0)`, `cap.read()`, `cap.release()` | Read the webcam | 2, slides 5-6 |
| `cv2.imshow`, `cv2.waitKey(1) & 0xFF == ord('q')`, `destroyAllWindows` | Camera window (`camera_window.py`) | 2, slides 5-6 |
| `cv2.rectangle`, `cv2.putText` | Yellow hand box and text | 2, slides 7-8 |
| `cv2.cvtColor` | Change the picture's colors (here to RGB, which MediaPipe needs) | 2, slide 7 |
| `cv2.imwrite` | Picture for the website's camera box | 2, slide 16 |
| `cv2.circle` | Dots on the hand | 2, slide 20 |
| `global` variables that remember the drawing state | Remember the last point and gesture | 3, slides 14-15 |
| Settings block at the top, `time.time()` | Constants to experiment with, time of each frame | `AdvancedVirtualKeyboard.pdf` |
| `blend()`: `a + (b - a) * t` | Smooth the fingertip | `blend()` in `AdvancedVirtualKeyboard.pdf` |
| Hold for 1 second to pick (in the browser) | Pick a word, color or tool | Dwell mode in `AdvancedVirtualKeyboard.pdf` |
| **`mediapipe`** | Find the hand | **Not in the lectures** (section 5 of our Phase 1 report) |

MediaPipe is the only library from outside the lectures (`os`, used to find the model file, is part of
Python). We chose it because it recognizes the hand itself, in any room and in front of any background.

## 3. How the hand is found (`camera/hand.py`)

| Step | Function | How |
|---|---|---|
| Hand | `find_hand()` | MediaPipe finds 21 points on the hand. Point 8 is the tip of the index finger. |
| Gesture | `find_gesture()` | A finger is up when its tip is further from the wrist than its middle joint. It goes up at `FINGER_UP` and down at `FINGER_DOWN`, so it doesn't flicker. |
| Smoothing | `smooth()` | Smooths a slow hand a lot and a fast hand little (the One Euro filter, written with `blend()`). |
| Every frame | `track()` | Places the fingertip in the hand box, flips it like a mirror, smooths it, waits while the fingers change, returns the line to print. |

| Fingers up | Gesture | Effect |
|---|---|---|
| Index only | `draw` | Pen down |
| Index and middle | `move` | Pen up, move the cursor |
| All four | `erase` (open palm) | Eraser |
| None | `pause` (fist) | Pen up |

The thumb is ignored. Any other mix counts as `move` or `pause`, so nothing is drawn by accident.

## 4. The lines Python prints

| Line | Meaning |
|---|---|
| `hand 512.4 300.0 draw` | Fingertip and gesture. x and y go from 0 to 1000. |
| `lost` | No hand in the picture |
| `preview` | A new `preview.jpg` was saved |
| `error camera` | The webcam can't be opened |

## 5. Integration points

### New files

| File | Job |
|---|---|
| `camera/hand.py` | Finds the hand and the gesture |
| `camera/camera.py` | The camera loop the website starts |
| `camera/camera_window.py` | The same loop in an OpenCV window, for testing without the website |
| `camera/hand_landmarker.task` | MediaPipe's trained hand model |
| `camera/helper.js` | `npm run camera`, for a player on another computer |
| `camera/requirements.txt` | The Python libraries to install |
| `services/camera.js` | Starts Python, reads its lines, stops it |
| `sockets/camera.js` | Connects the camera to the right player's page |
| `public/js/camera.js` | Cursor, pen, hold to pick, camera check, hand lost |
| `public/img/icons/hand-ink.svg` | Icon of the Camera buttons |
| `tests/camera.test.js` | Checks the reading of the lines |

### Integration 1: Node starts Python (`services/camera.js`)

```js
const python = spawn(process.env.PYTHON || 'python', ['-u', file], { cwd: temp, windowsHide: true });
readline.createInterface({ input: python.stdout }).on('line', (text) => { ... onLine(line) ... });
```

`-u` makes each `print()` arrive at once. `parse()` turns a line into an object and refuses anything else.

### Integration 2: the server passes it to the page (`sockets/camera.js`)

One line in `sockets/index.js` adds it to every connection:

```js
camera(io, socket, on, () => (seated() ? { room, player } : null));
```

The last part tells the camera which room and player the page belongs to.

| Event | Direction | Data |
|---|---|---|
| `camera:start` | page to server | Turn on. The answer has a `code` if the page is on another computer. |
| `camera:stop` | page to server | Turn off |
| `camera` | server to page | `{ type: 'hand', x, y, gesture }`, `{ type: 'lost' }` or `{ type: 'off', message }` |
| `camera:preview` | server to page | The webcam picture (jpg) |
| `camera:pair` | helper to server | The code from the page |
| `camera:line` | helper to server | One printed line |
| `camera:share` | server to helper | Start or stop sending the picture |
| `camera:picture` | helper to server | The webcam picture (jpg) |
| `artist:camera` | server to the other players | The artist's webcam picture (jpg) |
| `camera:ok` | page to server | The player pressed OK on the camera notice |

`isLocal()` only lets a page that is open on the website's own computer turn on that computer's webcam.

### Integration 3: the page creates the camera (`public/js/app.js`)

```js
const camera = new AirCamera({ socket, board, toast });
```

and `goHome()` turns it off, and clears the artist's video, when the player leaves the room:

```js
if (camera.on) camera.stop();
camera.noArtist();
```

### Integration 4: the hand becomes the pen (`public/js/camera.js` and `public/js/board.js`)

`board.js` already had three pen calls for the mouse. The camera uses the same three, so the drawing code
did not change:

```js
board.penDown(x, y);   // one finger or open palm, over the canvas
board.penMove(x, y);   // the hand moves
board.penUp();         // two fingers, fist, or hand lost
```

`curve()` joins the camera's points with a curve, because a webcam gives far fewer points than a mouse.

The yellow hand box covers the canvas and the toolbar together, or the three word cards:

```js
px = area.left + (x / 1000) * area.width;
py = area.top + (y / 1000) * area.height;
```

Only the artist can draw: the camera checks `board.enabled`, and the server still checks every `draw`.

### Integration 5: hold to pick (`public/js/camera.js`)

`dwell()` finds the button under the finger. After 1 second it calls that button's own `click()`, so words,
colors, sizes, undo and clear need no extra code.

### Integration 6: screens

| File | What was added | Figma screen |
|---|---|---|
| `views/partials/dialogs.ejs` | `#dlg-camera`: camera picture, instructions, four poses | 03 Camera & gesture check |
| `views/partials/webcam.ejs` | The camera box. Always visible: it shows the picture, or why there is none | 02 Lobby, 05 Drawer, 06 Guesser |
| `public/js/app.js` | `myCamera()` and `cameraStatus()`: the reason shown in the box | |
| `views/screens/lobby.ejs` | Camera button, camera box under the players | 02 Lobby |
| `views/screens/game.ejs` | Camera button, camera box above the chat | 05 Drawer, 06 Guesser |
| `views/screens/game.ejs` | `#hand-lost`: "Where did your hand go?" | 05b Hand lost |
| `views/game.ejs` | `camera.js` script, `#air-cursor` | 05 Drawer |
| `public/css/app.css` | The "camera" section | all of the above |
| `package.json` | `npm run camera`; `socket.io-client` moved to `dependencies` | |

### Integration 7: show the artist's camera to everyone

The host's "Show the artist's camera" switch in the lobby, off by default.

| Where | What |
|---|---|
| `config/game.js` | The `showCamera` setting |
| `services/Room.js` | `showsCamera(player)`: true only if the setting is on, this player is drawing now, and they pressed OK on the notice |
| `sockets/camera.js` | `showOthers()` sends the picture to the others, after asking `showsCamera()` for every picture |
| `services/Room.js` | `cameraOn`, `cameraOk` of each player: why the artist's picture is missing (only sent in rooms that show cameras) |
| `views/partials/dialogs.ejs` | `#dlg-notice`, the notice for everyone who joins |
| `public/js/app.js` | `renderCamera()` opens the notice; `artist:camera` fills the camera box |

Pictures are passed on and never saved by the website. A helper on another computer only sends its picture
while `showsCamera()` is true.

### Integration 8: the hosted game

Online, the webcam is on the player's computer and Python is on the server. `hand.py` is the same.

```
browser webcam -> camera:frame (jpg) -> services/onlineCamera.js -> camera/camera_online.py -> the same lines as before
```

| Where | What |
|---|---|
| `public/js/camera.js` | `openWebcam()`, `sendPicture()`: 15 pictures a second, only during the player's turn or the camera check |
| `sockets/camera.js` | `camera:frame`: checks the picture and passes it on |
| `services/onlineCamera.js` | Keeps `ONLINE_CAMERAS` Python programs running and lends them to players; the artist goes first |
| `camera/camera_online.py` | `input()` gives the name of a picture, `cv2.imread` opens it, `hand.track()` finds the hand |

It is off unless `ONLINE_CAMERAS` is set, as in the `Dockerfile`.

## 6. Run it

Once, in this folder, on each computer that draws with a camera:

```bash
pip install -r camera/requirements.txt
```

If `opencv-python` is already installed, run `pip uninstall opencv-python` first: MediaPipe brings its own
OpenCV (`opencv-contrib-python`), and the two overwrite each other.

**On the computer that runs the website:** `npm run dev`, open `http://localhost:3000` (not the IP address),
join a room, press Camera, then Turn on camera.

**On another computer:** it needs this folder, Node (`npm install`) and Python. Press Camera, then Turn on
camera. The page shows a command to run on that computer. Phones draw with touch.

**Without the website:** `python camera/camera_window.py`, q to stop.

### For good tracking

- If the line still shakes, lower `STEADY` at the top of `hand.py`. If it lags behind the hand, raise `FOLLOW`.
- Keep the whole hand in the picture, with light on it.
- If a raised finger is not noticed, lower `FINGER_UP` at the top of `hand.py`. If a bent finger counts as
  raised, increase it.

## 7. Known limits

- It follows one hand. If two are in view, it may switch between them.
- Refreshing the page turns the camera off.
- The webcam picture stays on the computer (unless the room shows the artist's camera), but MediaPipe
  contains code that can send usage statistics to Google.
