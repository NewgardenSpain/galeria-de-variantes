import { ApiVersion, AppDistribution } from "@shopify/shopify-app-react-router/server";
import { PrismaSessionStorage } from "@shopify/shopify-app-session-storage-prisma";
import { createMultiTenantShopify } from "@newgarden/shopify-app";
import prisma from "./db.server";

// Una sola app con una identidad de Shopify por organizacion (Europa, MX, USA, UK).
// Las claves se leen de SHOPIFY_API_KEY/SECRET (primary) y SHOPIFY_<ID>_API_KEY/SECRET.
const shopify = createMultiTenantShopify({
  config: {
    apiVersion: ApiVersion.July26,
    scopes: process.env.SCOPES?.split(","),
    appUrl: process.env.SHOPIFY_APP_URL || "",
    authPathPrefix: "/auth",
    sessionStorage: new PrismaSessionStorage(prisma),
    distribution: AppDistribution.AppStore,
    future: {
      expiringOfflineAccessTokens: true,
    },
    ...(process.env.SHOP_CUSTOM_DOMAIN
      ? { customShopDomains: [process.env.SHOP_CUSTOM_DOMAIN] }
      : {}),
  },
});

export default shopify.app;
export const apiVersion = ApiVersion.July26;
export const addDocumentResponseHeaders = shopify.addDocumentResponseHeaders;
export const authenticate = shopify.authenticate;
export const unauthenticated = shopify.unauthenticated;
export const login = shopify.login;
export const registerWebhooks = shopify.registerWebhooks;
export const sessionStorage = shopify.sessionStorage;
export const resolveApiKey = shopify.resolveApiKey;
