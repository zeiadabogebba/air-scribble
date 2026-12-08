# The hosted game: Node runs the website, Python finds the hand in the players' webcam pictures.
FROM node:22-bookworm-slim AS node

FROM python:3.12-slim-bookworm
# What OpenCV and MediaPipe need on Linux
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libegl1 libgles2 libportaudio2 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm

WORKDIR /app
# The versions that were tested
RUN pip install --no-cache-dir mediapipe==1.3.0 opencv-contrib-python==4.14.0.94
COPY package.json package-lock.json ./
RUN node /usr/local/lib/node_modules/npm/bin/npm-cli.js ci --omit=dev --no-audit --no-fund
COPY . .

# Stop the build if the hand tracking can't start
RUN cd camera && python -c "import hand, numpy; print(hand.track(numpy.zeros((360, 480, 3), numpy.uint8)))" && rm -rf __pycache__

RUN useradd --create-home app
USER app
# /dev/shm is memory: webcam pictures never reach a disk
ENV NODE_ENV=production PORT=3000 TRUST_PROXY=1 ONLINE_CAMERAS=1 TMPDIR=/dev/shm MPLCONFIGDIR=/tmp
EXPOSE 3000
CMD ["node", "app.js"]
