FROM node:22-alpine AS runtime
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

COPY app.js server.js ./
COPY config ./config
COPY http_callers ./http_callers
COPY lib ./lib
COPY middleware ./middleware
COPY models ./models
COPY routes ./routes

ENV NODE_ENV=production \
    PORT=3008

EXPOSE 3008
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/health >/dev/null 2>&1 || exit 1

CMD ["node", "server.js"]
