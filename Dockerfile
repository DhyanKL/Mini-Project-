FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir /state && chown node:node /state
COPY --chown=node:node backend/ ./backend/
COPY --chown=node:node frontend/ ./frontend/
USER node
ENTRYPOINT ["node"]
