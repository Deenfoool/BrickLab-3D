FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends imagemagick ca-certificates fonts-dejavu-core unzip && rm -rf /var/lib/apt/lists/*

WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080

COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY src/editor/workbench-options.js ./src/editor/workbench-options.js
COPY scripts/fetch-workbench-panorama.mjs ./scripts/fetch-workbench-panorama.mjs
RUN node ./scripts/fetch-workbench-panorama.mjs /app/assets/environments && rm ./scripts/fetch-workbench-panorama.mjs
COPY scripts/fetch-workbench-models.mjs ./scripts/fetch-workbench-models.mjs
RUN node ./scripts/fetch-workbench-models.mjs /app/assets/workbench && rm ./scripts/fetch-workbench-models.mjs
COPY --chown=node:node index.html ./
COPY --chown=node:node server ./server
COPY --chown=node:node src ./src
COPY --chown=node:node assets ./assets
COPY --chown=node:node catalog ./catalog
COPY --chown=node:node examples ./examples
COPY --chown=node:node vendor ./vendor
COPY scripts/build-auth-vehicle.mjs scripts/render-auth-vehicle.mjs ./scripts/
RUN node ./scripts/build-auth-vehicle.mjs && rm ./scripts/build-auth-vehicle.mjs ./scripts/render-auth-vehicle.mjs
COPY scripts/render-seo-banners.sh /tmp/render-seo-banners.sh
RUN sh /tmp/render-seo-banners.sh /app && rm /tmp/render-seo-banners.sh

USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "server/index.js"]
