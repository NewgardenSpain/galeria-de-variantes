import "@shopify/shopify-app-react-router/adapters/node";
import {
  ApiVersion,
  AppDistribution,
  shopifyApp,
  type LoginError,
} from "@shopify/shopify-app-react-router/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import prisma from "./db.server";
import {
  readTenantCredentials,
  resolveTenantId,
  type TenantCredentials,
} from "./tenants.server";

export const apiVersion = ApiVersion.July26;

const sessionStorage = new PrismaSessionStorage(prisma);

function createApp(tenant: TenantCredentials) {
  return shopifyApp({
    apiKey: tenant.apiKey,
    apiSecretKey: tenant.apiSecret,
    apiVersion,
    scopes: process.env.SCOPES?.split(","),
    appUrl: process.env.SHOPIFY_APP_URL || "",
    authPathPrefix: "/auth",
    sessionStorage,
    distribution: AppDistribution.AppStore,
    future: {
      expiringOfflineAccessTokens: true,
    },
    hooks: {
      // Tras obtener el token offline: se anota a qué organización pertenece la tienda,
      // para que la API de automatización (que solo recibe `shop`) use la app correcta.
      afterAuth: async ({ session }) => {
        await prisma.shopInstallation.upsert({
          where: { shop: session.shop },
          create: { shop: session.shop, tenant: tenant.id },
          update: { tenant: tenant.id },
        });
      },
    },
    ...(process.env.SHOP_CUSTOM_DOMAIN
      ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
      : {}),
  });
}

type ShopifyApp = ReturnType<typeof createApp>;

interface Tenant {
  id: string;
  apiKey: string;
  app: ShopifyApp;
}

const credentials = readTenantCredentials(process.env);
const tenants: Tenant[] = credentials.map((c) => ({ id: c.id, apiKey: c.apiKey, app: createApp(c) }));
const tenantsById = new Map(tenants.map((t) => [t.id, t]));

export const tenantIds = tenants.map((t) => t.id);

async function lookupShop(shop: string): Promise<string | null> {
  const row = await prisma.shopInstallation.findUnique({ where: { shop: shop.toLowerCase() } });
  return row?.tenant ?? null;
}

/**
 * Organización de una petición. Si no se puede atribuir a ninguna se corta aquí: 401 para
 * webhooks (ninguna app reconoce la firma) y 400 para el resto.
 */
async function tenantFor(request: Request, kind: "admin" | "webhook"): Promise<Tenant> {
  const id = await resolveTenantId(request, credentials, lookupShop);
  const tenant = id ? tenantsById.get(id) : undefined;
  if (!tenant) {
    const url = new URL(request.url);
    console.warn(`No se pudo identificar la app de Shopify de ${request.method} ${url.pathname}`);
    if (kind === "webhook") throw new Response("Unauthorized", { status: 401 });
    throw new Response("No se pudo identificar la app de Shopify de esta petición. Abre la app desde el admin de la tienda.", {
      status: 400,
    });
  }
  return tenant;
}

/** Organización de una tienda ya instalada (para la API de automatización, que no trae session token). */
async function tenantForShop(shop: string): Promise<Tenant | null> {
  if (tenants.length === 1) return tenants[0];
  const id = await lookupShop(shop);
  return (id && tenantsById.get(id)) || null;
}

export const authenticate = {
  admin: async (request: Request) => (await tenantFor(request, "admin")).app.authenticate.admin(request),
  webhook: async (request: Request) => (await tenantFor(request, "webhook")).app.authenticate.webhook(request),
};

/** Como `authenticate.admin`, y además el client_id de la app que necesita App Bridge en el navegador. */
export async function authenticateAdminWithApiKey(request: Request) {
  const tenant = await tenantFor(request, "admin");
  const context = await tenant.app.authenticate.admin(request);
  return { ...context, apiKey: tenant.apiKey };
}

export class ShopNotInstalledError extends Error {
  constructor(shop: string) {
    super(`La app no está instalada en ${shop}`);
  }
}

export const unauthenticated = {
  admin: async (shop: string) => {
    // Las sesiones se guardan con el dominio en minúsculas (offline_<tienda>).
    const domain = shop.toLowerCase();
    const tenant = await tenantForShop(domain);
    if (!tenant) throw new ShopNotInstalledError(domain);
    return tenant.app.unauthenticated.admin(domain);
  },
};

function normalizeShop(input: string): string {
  const shop = input.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  return shop.includes(".") ? shop : `${shop}.myshopify.com`;
}

export type LoginResult = LoginError & { notInstalled?: boolean };

/**
 * Inicio de sesión fuera del admin (formulario con el dominio de la tienda). Con varias
 * organizaciones solo funciona para tiendas que ya abrieron la app alguna vez; la
 * instalación nueva se hace siempre desde el admin de Shopify.
 */
export async function login(request: Request): Promise<LoginResult> {
  if (tenants.length === 1) return tenants[0].app.login(request);

  const url = new URL(request.url);
  const raw =
    request.method === "POST"
      ? String((await request.clone().formData()).get("shop") ?? "")
      : url.searchParams.get("shop") ?? "";
  // Sin tienda, cualquier app devuelve el mismo error de «falta la tienda».
  if (!raw.trim()) return tenants[0].app.login(request);

  const tenant = await tenantForShop(normalizeShop(raw));
  if (!tenant) return { notInstalled: true };
  return tenant.app.login(request);
}

// Las cabeceras de documento (CSP frame-ancestors con la tienda y precarga de Polaris)
// no dependen de la organización: sirve la primera app.
export const addDocumentResponseHeaders = tenants[0].app.addDocumentResponseHeaders;

export { sessionStorage };
