# Our computer image: what every cloud computer boots.
#
#   pnpm --filter @app/computer-program image     builds dist/main.mjs, then this image
#
# The computer program starts with the container and dials the server
# (O_SERVER_URL, O_COMPUTER_TOKEN come from the provider). The home folder and
# /workspace are volumes, so they outlive the container; everything else comes
# from here and can be replaced by a newer image.
FROM node:26-slim

# Tools agents reach for. The desktop and browser for screens come in 5.6.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git procps python3 \
  && rm -rf /var/lib/apt/lists/*

# Agents work as a normal user, not root.
RUN useradd --create-home --home-dir /home/agent --shell /bin/bash agent \
  && mkdir /workspace \
  && chown agent:agent /workspace

COPY dist/main.mjs /opt/o/computer.mjs

USER agent
WORKDIR /workspace
CMD ["node", "/opt/o/computer.mjs"]
