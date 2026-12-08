# The same camera in its own window, without the website: python camera_window.py
# Press q to stop.
import cv2
import hand

cap = cv2.VideoCapture(0)
count = 0

while True:
    ret, frame = cap.read()
    if not ret:
        print("error camera")
        break

    line = hand.track(frame)
    print(line)

    # Every third frame, save a picture for the website (half size: every second row and column)
    count += 1
    if count % 3 == 0:
        cv2.imwrite('preview.jpg', frame[::2, ::2])
        print("preview")

    cv2.putText(frame, line, (20, 30), cv2.FONT_HERSHEY_SIMPLEX,
                0.8, (255, 0, 0), 2)
    cv2.imshow('Air Scribble Camera', frame)

    if cv2.waitKey(1) & 0xFF == ord('q'):
        break

cap.release()
cv2.destroyAllWindows()
