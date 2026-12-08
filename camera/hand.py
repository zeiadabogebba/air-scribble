import cv2
import os
import time
import mediapipe as mp
from mediapipe.tasks import python
from mediapipe.tasks.python import vision

# ---------------- Settings (students can experiment with these) ----------------
BOX_SIZE = 0.62              # height of the hand box (1 = the whole picture)
BOX_TOP = 0.08               # empty space above the hand box
BOX_SHAPE = 1.17             # width / height, the same shape as the drawing area
FINGER_UP = 1.15             # a finger goes up when its tip is this much further from the wrist than its middle joint
FINGER_DOWN = 1.03           # and goes down again below this (the gap stops a finger from flickering)
STEADY = 0.8                 # smaller = steadier line for a slow hand, but it lags more
FOLLOW = 0.015               # larger = a fast hand is followed more closely
SHAKE = 60                   # slower than this (per second, the box is 1000 wide) is not a real movement
BLINK = 0.25                 # the hand may disappear for this many seconds without starting over
HOLD_FRAMES = 3              # a new gesture must stay for this many frames

# MediaPipe gives 21 points for the hand. These are the ones we need:
WRIST = 0
INDEX_TIP = 8
TIPS = [8, 12, 16, 20]       # index, middle, ring, little finger
JOINTS = [6, 10, 14, 18]     # the middle joint of the same fingers

# The model file is next to this file
folder = os.path.dirname(os.path.abspath(__file__))
model = open(os.path.join(folder, "hand_landmarker.task"), "rb").read()
options = vision.HandLandmarkerOptions(
    base_options=python.BaseOptions(model_asset_buffer=model),
    running_mode=vision.RunningMode.VIDEO,
    num_hands=1,
    min_hand_detection_confidence=0.6
)
detector = vision.HandLandmarker.create_from_options(options)

# ---------------- Values that change while the program runs ----------------
start_time = time.time()
last_time = -1
px = -1                      # last fingertip position (-1 = no hand yet)
py = -1
raw_x = -1                   # the same, before smoothing
raw_y = -1
speed_x = 0                  # smoothed speed of the fingertip
speed_y = 0
seen_time = 0                # when the hand was last seen
fingers = [False, False, False, False]
gesture = "pause"
new_gesture = "pause"
new_count = 0


# ------------------------------------------------------------------
# Step 1: find the hand (MediaPipe)
# ------------------------------------------------------------------
def find_hand(frame):
    """Returns the 21 points of the hand in pixels (not rounded, for a smooth line), or None if there is no hand."""
    global last_time
    h, w = frame.shape[:2]
    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
    image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)

    # MediaPipe wants the time of each frame, always larger than the one before
    last_time = max(last_time + 1, int((time.time() - start_time) * 1000))
    result = detector.detect_for_video(image, last_time)

    if not result.hand_landmarks:
        return None
    return [(p.x * w, p.y * h) for p in result.hand_landmarks[0]]


# ------------------------------------------------------------------
# Step 2: find the gesture (which fingers are up)
# ------------------------------------------------------------------
def distance(a, b):
    return ((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5


def find_gesture(points):
    for i in range(4):
        ratio = distance(points[TIPS[i]], points[WRIST]) / max(1, distance(points[JOINTS[i]], points[WRIST]))
        if ratio > FINGER_UP:
            fingers[i] = True
        elif ratio < FINGER_DOWN:
            fingers[i] = False
        # between the two: the finger stays as it was
    index, middle, ring, little = fingers

    if index and middle and ring and little:
        return "erase"                  # open palm
    elif index and not middle and not ring:
        return "draw"                   # one finger
    elif index or middle:
        return "move"                   # two fingers (or anything else: never draw by accident)
    else:
        return "pause"                  # closed fist


def steady(found):
    """Ignore a gesture that only appears for a frame or two."""
    global gesture, new_gesture, new_count
    if found != new_gesture:
        new_gesture = found
        new_count = 0
    new_count += 1
    if new_count >= HOLD_FRAMES:
        gesture = new_gesture
    return gesture


# ------------------------------------------------------------------
# Step 3: smooth the fingertip (a hand always shakes a little)
# ------------------------------------------------------------------
def blend(a, b, t):
    return a + (b - a) * t


def amount(cutoff, seconds):
    """How far to move towards the new point, from 0 to 1. It depends on the time, not on the camera's speed."""
    step = 2 * 3.14159 * cutoff * seconds
    return step / (step + 1)


def smooth(x, y):
    """Slow hand: smooth a lot. Fast hand: follow it closely. (This is the "One Euro filter".)"""
    global px, py, raw_x, raw_y, speed_x, speed_y, seen_time
    now = time.time()
    seconds = max(0.005, now - seen_time)
    seen_time = now
    if px == -1 or seconds > BLINK:
        px = x
        py = y
        speed_x = 0
        speed_y = 0
        raw_x = x
        raw_y = y
        return

    t = amount(1, seconds)
    speed_x = blend(speed_x, (x - raw_x) / seconds, t)
    speed_y = blend(speed_y, (y - raw_y) / seconds, t)
    raw_x = x
    raw_y = y
    speed = max(0, distance((speed_x, speed_y), (0, 0)) - SHAKE)
    t = amount(STEADY + FOLLOW * speed, seconds)
    px = blend(px, x, t)
    py = blend(py, y, t)


# ------------------------------------------------------------------
# Step 4: put it all together, called once for every frame
# ------------------------------------------------------------------
def track(frame):
    """Returns one line of text that tells the website what the camera sees."""
    h, w = frame.shape[:2]
    box_h = int(h * BOX_SIZE)
    box_w = int(box_h * BOX_SHAPE)
    box_x = (w - box_w) // 2
    box_y = int(h * BOX_TOP)

    points = find_hand(frame)
    cv2.rectangle(frame, (box_x, box_y), (box_x+box_w, box_y+box_h), (0, 255, 255), 2)

    if points is None:
        steady("pause")
        return "lost"

    for point in points:
        cv2.circle(frame, (int(point[0]), int(point[1])), 4, (0, 255, 0), -1)
    cv2.circle(frame, (int(points[INDEX_TIP][0]), int(points[INDEX_TIP][1])), 10, (255, 0, 0), -1)

    # Fingertip inside the box, from 0 to 1000. A point outside the box stays at its edge.
    x = (points[INDEX_TIP][0] - box_x) * 1000 / box_w
    y = (points[INDEX_TIP][1] - box_y) * 1000 / box_h
    x = 1000 - x                        # the camera is not a mirror, so flip left and right
    x = max(0, min(1000, x))
    y = max(0, min(1000, y))

    # While the fingers are changing (pen going up), wait: the fingertip moves and would leave a hook
    found = find_gesture(points)
    if not (gesture in ("draw", "erase") and found != gesture):
        smooth(x, y)

    return f"hand {px:.1f} {py:.1f} {steady(found)}"
