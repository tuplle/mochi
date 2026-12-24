# The app:        docker build -t mochi .
# The migrations: docker build --target migrate -t mochi-migrate .
# Configuration comes from the environment at run time (see .env.example); nothing secret is built in.

FROM node:26-slim AS base
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# the version pinned in `packageManager`; Node no longer ships corepack
RUN npm install --global "$(node -p "require('./package.json').packageManager")"

FROM base AS deps
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
# lint and type checks are CI's job
RUN pnpm build.client && pnpm build.server

# one-off job, run before a new version starts; needs DATABASE_URL_MIGRATOR
FROM deps AS migrate
COPY drizzle.config.ts ./
COPY drizzle ./drizzle
USER node
CMD ["node_modules/.bin/drizzle-kit", "migrate"]

FROM base AS prod-deps
RUN pnpm install --prod --frozen-lockfile

FROM node:26-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/server ./server
USER node
EXPOSE 3000
CMD ["node", "server/entry.fastify.js"]
