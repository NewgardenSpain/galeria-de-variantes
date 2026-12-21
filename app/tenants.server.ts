import { createHmac, timingSafeEqual } from "node:crypto";

// Una app de Shopify por organización (europa, mx, uk, usa): una tienda solo puede
// instalar apps de su organización. Todas comparten este servidor y esta URL, así que
// cada petición hay que atribuirla a una de ellas antes de autenticarla.

export interface TenantCredentials {
  id: string;
  apiKey: string;
  apiSecret: string;
}

/**
 * Lee las organizaciones de las variables de entorno.
 * - Producción: `SHOPIFY_TENANTS=europa,mx,uk,usa` y, por cada una,
 *   `SHOPIFY_<ID>_API_KEY` (client_id) y `SHOPIFY_<ID>_API_SECRET`.
 * - Desarrollo (`shopify app dev --config <org>`): el CLI pone `SHOPIFY_API_KEY`
 *   y `SHOPIFY_API_SECRET`, que se usan como organización única `default`.
 */
export function readTenantCredentials(env: NodeJS.ProcessEnv): TenantCredentials[] {
  const ids = (env.SHOPIFY_TENANTS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  if (ids.length === 0) {
    return [{ id: "default", apiKey: env.SHOPIFY_API_KEY ?? "", apiSecret: env.SHOPIFY_API_SECRET ?? "" }];
  }

  const tenants = ids.map((id) => {
    const prefix = `SHOPIFY_${id.toUpperCase()}_`;
    const apiKey = env[`${prefix}API_KEY`]?.trim() ?? "";
    const apiSecret = env[`${prefix}API_SECRET`]?.trim() ?? "";
    if (!apiKey || !apiSecret) {
      throw new Error(`Falta ${prefix}API_KEY o ${prefix}API_SECRET para la organización «${id}»`);
    }
    return { id, apiKey, apiSecret };
  });

  if (new Set(tenants.map((t) => t.apiKey)).size !== tenants.length) {
    throw new Error("Dos organizaciones comparten el mismo SHOPIFY_<ID>_API_KEY");
  }
  return tenants;
}

/** `aud` de un session token de Shopify (JWT) sin verificar: solo sirve para elegir la app que lo verificará. */
export function sessionTokenAudience(token: string): string | null {
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const aud = Array.isArray(claims?.aud) ? claims.aud[0] : claims?.aud;
    return typeof aud === "string" ? aud : null;
  } catch {
    return null;
  }
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Firma de los parámetros de consulta que Shopify añade al instalar y en el callback de OAuth. */
export function queryHmacMatches(params: URLSearchParams, secret: string): boolean {
  const hmac = params.get("hmac");
  if (!hmac) return false;
  const message = [...params.entries()]
    .filter(([k]) => k !== "hmac" && k !== "signature")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
  return safeEqual(createHmac("sha256", secret).update(message).digest("hex"), hmac);
}

/** Firma de un webhook (`X-Shopify-Hmac-Sha256`) sobre el cuerpo en bruto. */
export function webhookHmacMatches(rawBody: string, header: string, secret: string): boolean {
  return safeEqual(createHmac("sha256", secret).update(rawBody, "utf8").digest("base64"), header);
}

export type ShopLookup = (shop: string) => Promise<string | null>;

/**
 * Atribuye la petición a una organización, de la señal más fuerte a la más débil:
 * 1. `aud` del session token (`id_token` o `Authorization: Bearer`): peticiones del admin embebido.
 * 2. Firma del webhook con el secreto de cada app.
 * 3. Firma `hmac` de la URL (instalación y OAuth).
 * 4. La tienda (`shop`) ya instalada, según `ShopInstallation`.
 * 5. Si solo hay una organización, esa.
 * Las señales 1 y 4 solo eligen la app: la verificación la hace después la librería de Shopify con el secreto de esa app.
 */
export async function resolveTenantId(
  request: Request,
  tenants: TenantCredentials[],
  lookupShop: ShopLookup,
): Promise<string | null> {
  if (tenants.length === 1) return tenants[0].id;

  const url = new URL(request.url);
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const token = url.searchParams.get("id_token") ?? bearer;
  if (token) {
    const aud = sessionTokenAudience(token);
    const byAud = tenants.find((t) => t.apiKey === aud);
    if (byAud) return byAud.id;
  }

  const webhookHmac = request.headers.get("x-shopify-hmac-sha256");
  if (webhookHmac) {
    const body = await request.clone().text();
    const bySignature = tenants.find((t) => webhookHmacMatches(body, webhookHmac, t.apiSecret));
    return bySignature?.id ?? null;
  }

  if (url.searchParams.has("hmac")) {
    const bySignature = tenants.find((t) => queryHmacMatches(url.searchParams, t.apiSecret));
    if (bySignature) return bySignature.id;
  }

  const shop = url.searchParams.get("shop");
  if (shop) {
    const id = await lookupShop(shop);
    if (id && tenants.some((t) => t.id === id)) return id;
  }

  return null;
}
