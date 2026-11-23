FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# su-exec lets the entrypoint drop from root to the unprivileged "node" user.
RUN apk upgrade --no-cache && apk add --no-cache su-exec
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY . .
RUN mkdir -p /app/uploads && chown node:node /app/uploads \
  && chmod 755 /app/docker-entrypoint.sh /app/start.sh
EXPOSE 4000
ENTRYPOINT ["/app/docker-entrypoint.sh"]
# Migrations, then the API (start.sh `exec`s Node so it receives SIGTERM directly).
CMD ["/app/start.sh"]
