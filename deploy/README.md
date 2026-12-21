# Despliegue de galeria-de-variantes en el VPS

Sigue el protocolo de `/srv/infrastructure/DEPLOYMENT.md` («Migración de aplicaciones reales»).

| | |
|---|---|
| Slug | `galeria-de-variantes` |
| URL | `https://cloud-galeria-de-variantes.newgarden.es` |
| Acceso | **Público** (ruta `/`): Shopify carga la app en un iframe del admin, envía webhooks, y n8n/content-hub llaman a la API. Entra no puede ir delante. La autenticación la hace la app: session token de Shopify, firma HMAC de webhooks y Bearer en la API. |
| Servicios | `app` (Node 22, puerto 3000, `/health`) y `db` (Postgres 17, volumen `pgdata`) |
| Datos | Solo sesiones de Shopify y `ShopInstallation`. Se pueden regenerar abriendo la app en cada tienda. No se migraron desde Neon. |

## Excepción a «Platform es la única fuente de credenciales»

La app guarda sus propios tokens de Shopify (sesiones offline en su Postgres). Platform solo entrega el token de la app genérica de cada organización. En cambio, los metacampos `$app:gallery` y `$app:gallery_videos` pertenecen al namespace reservado de esta app, y solo los puede leer y escribir el token de la propia galería. Decidido el 2026-12-21.

## Secretos (`/etc/newgarden/apps/galeria-de-variantes/`)

| Nombre | Contenido |
|---|---|
| `postgres_password` | Contraseña de Postgres (aleatoria) |
| `app.env` | `DATABASE_URL`, `AUTOMATION_API_KEY` y `SHOPIFY_<ORG>_API_SECRET` ×4 (plantilla en `app.env.example`) |

Se cargan sin mostrar valores y se borra el temporal:

```bash
umask 077
openssl rand -hex 32 | tr -d '\n' > /tmp/pg && ng-config secret set galeria-de-variantes postgres_password < /tmp/pg
# app.env: rellenar a partir de app.env.example con la misma contraseña en DATABASE_URL
ng-config secret set galeria-de-variantes app.env < /tmp/app.env
rm -f /tmp/pg /tmp/app.env
ng-config secret list galeria-de-variantes
```

Cada `client_secret` está en el Dev Dashboard de su app (o se obtiene con `shopify app env show --config <org>`). `AUTOMATION_API_KEY` es la misma clave que `gallery_api_key` en Platform (organización `newgarden`). content-hub la lee de ahí.

## Política (persona, en terminal)

```bash
ng-config policy diff galeria-de-variantes --file deploy/compose-policy.galeria-de-variantes.json
ng-config policy set  galeria-de-variantes --file deploy/compose-policy.galeria-de-variantes.json
```

## Alta

```bash
docker build -t newgarden-galeria-de-variantes:2.0.0 .
ng-deploy galeria-de-variantes --compose deploy/compose.yml --routes deploy/routes.json --local --dry-run
ng-deploy galeria-de-variantes --compose deploy/compose.yml --routes deploy/routes.json --local
ng-check galeria-de-variantes
ng-health galeria-de-variantes --external
curl -fsS https://cloud-galeria-de-variantes.newgarden.es/health
```

Después, `git status` en `/srv/infrastructure`: hay que confirmar con push los cambios de la suite en Traefik.

## Corte, una organización cada vez (empezar por la de menos riesgo)

Mientras no se haga `shopify app deploy`, cada app sigue apuntando a Vercel. El corte de una organización consiste en:

1. `pnpm deploy:<org>`: cambia `application_url`, `redirect_urls` y webhooks a la URL nueva. También borra en sus tiendas las definiciones de ejemplo de la plantilla (`demo_info` y el metaobjeto `example`) y deja el scope solo en `write_products`.
2. Abrir la app en el admin de **cada tienda** de esa organización. Así se crea la sesión y la fila `ShopInstallation`, y la API de n8n empieza a responder para esa tienda.
3. Comprobar: guardar una galería desde el admin, ver la galería en la tienda y hacer un `GET /api/variant-galleries` con la clave.
4. Cuando las cuatro estén cortadas, desplegar content-hub con la URL nueva y cambiar la URL en n8n.

**Rollback de una organización:** ejecutar `shopify app deploy` desde la configuración anterior, que apunta a `galeria-de-variantes[-<org>].vercel.app`: el commit `2dd6216` de `main` para europa, y las ramas `mx`, `uk` y `usa` para el resto. Esas ramas y Vercel se conservan hasta el cierre. **Rollback de imagen:** `ng-update galeria-de-variantes --image newgarden-galeria-de-variantes:<anterior> --local`. Las migraciones de BD no se revierten.

## Actualización

```bash
docker build -t newgarden-galeria-de-variantes:<versión> .
# subir la versión en deploy/compose.yml
ng-update galeria-de-variantes --compose deploy/compose.yml --local --dry-run
ng-update galeria-de-variantes --compose deploy/compose.yml --local
```

## Cierre (paso 7)

Cuando las cuatro organizaciones estén cortadas y verificadas:
- apagar los cuatro proyectos de Vercel y la base de Neon;
- borrar las ramas `mx`, `uk`, `usa` y `feat/shopify-app-3-multitenant`;
- anotar aquí cada versión con su commit.
