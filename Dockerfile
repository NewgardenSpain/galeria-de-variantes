# Imagen de producción de galeria-de-variantes (una sola para las cuatro organizaciones).
# Construir: docker build -t newgarden-galeria-de-variantes:<versión> .

FROM node:22.24.0-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=1
RUN mkdir -p /pnpm && corepack enable --install-directory /pnpm && corepack prepare pnpm@10.34.10 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY extensions/variant-gallery-admin/package.json extensions/variant-gallery-admin/package.json

# Compilación: todas las dependencias.
FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# Ejecución: solo dependencias de producción y el cliente de Prisma generado.
FROM base AS runtime
ENV NODE_ENV=production
RUN pnpm install --frozen-lockfile --prod --filter galeria-de-variantes \
  && pnpm store prune && rm -rf /root/.cache /root/.local/share/pnpm
COPY prisma ./prisma
RUN ./node_modules/.bin/prisma generate
COPY --from=build /app/build ./build
COPY server.mjs docker-entrypoint.sh ./

ENV PORT=3000 HOME=/tmp CHECKPOINT_DISABLE=1 PRISMA_HIDE_UPDATE_MESSAGE=1
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.mjs"]
