FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /state && chown node:node /state
COPY --chown=node:node model.mjs registry.mjs server.mjs ui.mjs style.css demo-checkpoint.json ./
USER node
ENTRYPOINT ["node"]
