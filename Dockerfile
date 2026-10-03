FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/package.json
COPY packages/relay/package.json packages/relay/package.json
COPY packages/host/package.json packages/host/package.json
COPY apps/mobile/package.json apps/mobile/package.json
RUN npm ci --workspace @agent-rc/core --workspace @agent-rc/relay --include-workspace-root --no-audit --no-fund
COPY packages/core packages/core
COPY packages/relay packages/relay
RUN npx esbuild packages/relay/src/cli.ts --bundle --platform=node --format=cjs --outfile=relay.cjs

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build --chown=node:node /app/relay.cjs ./relay.cjs
ENV HOST=0.0.0.0 PORT=8787
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node", "relay.cjs"]
