# Galería de variantes

App embebida de Shopify: minigalería de fotos y vídeos de YouTube por variante. Incluye:
- **Admin**: página `/app/galeria` y bloque en el detalle de variante (`extensions/variant-gallery-admin`).
- **Tienda**: bloque de tema que muestra la galería de la variante elegida (`extensions/variant-gallery-theme`).
- **API de automatización**: `/api/variant-galleries` para n8n y content-hub (`GET` lee y `POST` escribe; usa `Authorization: Bearer <AUTOMATION_API_KEY>`).

Los datos viven en metacampos `$app:gallery` y `$app:gallery_videos` de cada variante. Solo el token de esta app puede escribirlos. La base de datos guarda únicamente las sesiones de Shopify y a qué organización pertenece cada tienda.

## Una rama, cuatro organizaciones

Las tiendas están en cuatro organizaciones de Shopify, y una tienda solo puede instalar apps de su organización. Por eso hay **cuatro apps de Shopify** que comparten código, servidor y URL:

| Organización | Config | Tiendas |
|---|---|---|
| europa | `shopify.app.europa.toml` | ES, FR, IT, DE, B2B, Corporativa, EU |
| mx | `shopify.app.mx.toml` | MX |
| uk | `shopify.app.uk.toml` | UK |
| usa | `shopify.app.usa.toml` | USA |

Los cuatro `.toml` solo difieren en `client_id` y `name`, y el CI lo comprueba. Si cambias algo (metacampos, scopes, webhooks), cámbialo en los cuatro.

El servidor sirve a las cuatro apps (`app/shopify.server.ts`). Cada petición se atribuye a su organización (`app/tenants.server.ts`) por, en este orden:
1. el `aud` del session token del admin;
2. la firma del webhook;
3. la firma `hmac` de la URL;
4. la tienda ya instalada, guardada en la tabla `ShopInstallation`.

Después, la librería de Shopify verifica la petición con el secreto de esa app.

La API de automatización solo recibe `shop`, así que una tienda tiene que haber abierto la app al menos una vez desde su admin. Hasta entonces la API responde 404 para esa tienda.

## Publicar cambios de configuración en Shopify

```bash
pnpm deploy:europa   # = shopify app deploy --config europa
pnpm deploy:mx
pnpm deploy:uk
pnpm deploy:usa
```

Publica extensiones, metacampos, scopes, webhooks y URL de cada app. Hace falta Shopify CLI con una sesión en la organización correspondiente.

## Desarrollo

Para desarrollar, no uses las apps de producción: `shopify app dev` sobre ellas cambiaría su configuración en las tiendas reales. Crea una app de desarrollo propia con `shopify app config link` (genera `shopify.app.<nombre>.toml`, que no se sube al repo) y:

```bash
docker compose -f compose.dev.yml up -d      # Postgres en 127.0.0.1:5432
cp .env.example .env
pnpm install
shopify app dev --config <nombre>
```

Con una sola organización (sin `SHOPIFY_TENANTS`) la app usa `SHOPIFY_API_KEY`/`SHOPIFY_API_SECRET`, que pone el CLI.

Comprobaciones (las mismas que el CI):

```bash
pnpm exec prisma generate && pnpm typecheck && pnpm lint && pnpm test
```

## Producción

Corre en el VPS de Newgarden (`https://cloud-galeria-de-variantes.newgarden.es`) con `ng-deploy`/`ng-update`, una imagen Docker y Postgres propio. Ya no está en Vercel. Procedimiento, secretos, corte y rollback: [`deploy/README.md`](deploy/README.md).

- `server.mjs`: servidor Express con `trust proxy`. Sin él, detrás de Traefik las acciones del admin fallarían por CSRF. Tampoco registra las URL de las peticiones, que llevan `id_token`.
- `docker-entrypoint.sh`: convierte `VAR_FILE` en `VAR` y aplica las migraciones de Prisma al arrancar.
- `/health`: salud con comprobación de la base de datos.
