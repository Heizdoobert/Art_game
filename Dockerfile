FROM node:24-slim

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server server
COPY shared shared
COPY web web
COPY data/*.json data/
COPY scripts/moderate.js scripts/
# Quyền file trên máy build có thể là 0700; user node phải đọc được. /data là chỗ duy nhất nó ghi được.
RUN chmod -R u=rwX,go=rX /app && mkdir /data && chown node:node /data

ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DB_PATH=/data/game.sqlite
VOLUME /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server/index.js"]
