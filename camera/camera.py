import cv2
import hand

cap = cv2.VideoCapture(0)
count = 0

while True:
    ret, frame = cap.read()
    if not ret:
        print("error camera")
        break
    print(hand.track(frame))
    count += 1
    if count % 3 == 0:
        cv2.imwrite('preview.jpg', frame[::2, ::2])
        print("preview")

cap.release()
