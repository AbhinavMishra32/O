# Our computer image: what every cloud computer boots.
#
#   pnpm --filter @app/computer-program image     builds dist/main.mjs, then this image
#
# The computer program starts with the container and dials the server
# (O_SERVER_URL, O_COMPUTER_TOKEN come from the provider). It runs as root,
# holding the token and the browser's cookies; the agent's commands and
# files run as the `agent` user, which can't read them. The home folder and
# /workspace are volumes, so they outlive the container; everything else comes
# from here and can be replaced by a newer image.
FROM node:26-slim

# Tools agents reach for.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git procps python3 \
  && rm -rf /var/lib/apt/lists/*

# The browser (5.6): Playwright, and the Chromium build it's made for (the
# full browser; it runs in new headless mode, so no headless shell), with
# the system libraries it needs; fonts for the world's scripts and emoji,
# with their cache built now rather than on the browser's first start.
# Chromium goes where Playwright looks by default, root's ~/.cache (the
# program runs as root), so nothing has to point it there: E2B, for one,
# doesn't pass a Dockerfile's ENV to the processes it starts.
# And QuickJS, the sandbox the agent's code runs in (it loads its own .wasm).
RUN npm install --prefix /opt/o --no-save playwright-core@1.63.0 \
     quickjs-emscripten-core@0.32.0 @jitl/quickjs-wasmfile-release-sync@0.32.0 \
  && /opt/o/node_modules/.bin/playwright-core install --with-deps --no-shell chromium \
  && apt-get install -y --no-install-recommends \
     fonts-liberation fonts-dejavu-core fonts-noto-cjk fonts-noto-color-emoji \
  && rm -rf /var/lib/apt/lists/* /root/.npm \
  && fc-cache -f

# The agent's user: its commands and files run as this, never as root.
RUN useradd --create-home --home-dir /home/agent --shell /bin/bash agent \
  && mkdir /workspace \
  && chown agent:agent /workspace

COPY dist/main.mjs /opt/o/computer.mjs

WORKDIR /workspace
CMD ["node", "/opt/o/computer.mjs"]
