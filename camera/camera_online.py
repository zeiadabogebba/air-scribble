# Started by the website when it is hosted online, where the webcam is on the player's computer.
# The website writes the name of a picture, we print what the hand does in it. (hand.py does the work)
import cv2
import hand

count = 0
print("ready")

while True:
    try:
        name = input()
    except EOFError:
        break

    frame = cv2.imread(name)
    if frame is None:
        print("lost")
        continue

    line = hand.track(frame)

    # Every third frame, save a picture for the website (half size: every second row and column)
    count += 1
    if count % 3 == 0:
        cv2.imwrite('preview.jpg', frame[::2, ::2])
        print("preview")
    print(line)
