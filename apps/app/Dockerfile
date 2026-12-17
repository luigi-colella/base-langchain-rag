# syntax=docker/dockerfile:1
# The app service (docs/architecture.md#services): the NestJS server, which also serves the built
# client. Migrations run when it starts.

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-slim AS build
WORKDIR /app
# Dependencies first, so that a source change does not reinstall them.
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY . .
# dist/server and dist/client, then only the runtime dependencies.
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:${NODE_VERSION}-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# The non-root user of the official Node image.
USER node
EXPOSE 8000
CMD ["node", "dist/server/main.js"]
