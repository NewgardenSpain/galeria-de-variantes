import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  queryHmacMatches,
  readTenantCredentials,
  resolveTenantId,
  sessionTokenAudience,
  webhookHmacMatches,
  type TenantCredentials,
} from "./tenants.server";

const TENANTS: TenantCredentials[] = [
  { id: "europa", apiKey: "key-europa", apiSecret: "secret-europa" },
  { id: "mx", apiKey: "key-mx", apiSecret: "secret-mx" },
  { id: "usa", apiKey: "key-usa", apiSecret: "secret-usa" },
];

const noShop = async () => null;

function jwt(claims: object): string {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "HS256", typ: "JWT" })}.${enc(claims)}.firma`;
}

function signQuery(params: Record<string, string>, secret: string): URLSearchParams {
  const message = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  const search = new URLSearchParams(params);
  search.set("hmac", createHmac("sha256", secret).update(message).digest("hex"));
  return search;
}

describe("readTenantCredentials", () => {
  it("usa SHOPIFY_API_KEY/SECRET como organización única sin SHOPIFY_TENANTS (desarrollo)", () => {
    expect(readTenantCredentials({ SHOPIFY_API_KEY: "k", SHOPIFY_API_SECRET: "s" })).toEqual([
      { id: "default", apiKey: "k", apiSecret: "s" },
    ]);
  });

  it("lee cada organización de SHOPIFY_<ID>_API_KEY/SECRET", () => {
    const env = {
      SHOPIFY_TENANTS: " europa , MX ",
      SHOPIFY_EUROPA_API_KEY: "ke",
      SHOPIFY_EUROPA_API_SECRET: "se",
      SHOPIFY_MX_API_KEY: "km",
      SHOPIFY_MX_API_SECRET: "sm\n",
    };
    expect(readTenantCredentials(env)).toEqual([
      { id: "europa", apiKey: "ke", apiSecret: "se" },
      { id: "mx", apiKey: "km", apiSecret: "sm" },
    ]);
  });

  it("falla al arrancar si falta el secreto de una organización", () => {
    expect(() => readTenantCredentials({ SHOPIFY_TENANTS: "uk", SHOPIFY_UK_API_KEY: "k" })).toThrow(/SHOPIFY_UK_API_SECRET/);
  });

  it("falla si dos organizaciones comparten client_id", () => {
    const env = {
      SHOPIFY_TENANTS: "a,b",
      SHOPIFY_A_API_KEY: "k",
      SHOPIFY_A_API_SECRET: "s1",
      SHOPIFY_B_API_KEY: "k",
      SHOPIFY_B_API_SECRET: "s2",
    };
    expect(() => readTenantCredentials(env)).toThrow(/mismo/);
  });
});

describe("sessionTokenAudience", () => {
  it("lee aud como texto o como lista", () => {
    expect(sessionTokenAudience(jwt({ aud: "key-mx" }))).toBe("key-mx");
    expect(sessionTokenAudience(jwt({ aud: ["key-usa"] }))).toBe("key-usa");
  });

  it("devuelve null con un token mal formado", () => {
    expect(sessionTokenAudience("no-es-un-jwt")).toBeNull();
    expect(sessionTokenAudience("a.%%%.c")).toBeNull();
  });
});

describe("firmas", () => {
  it("valida la firma de la URL con el secreto correcto y la rechaza con otro", () => {
    const params = signQuery({ shop: "t.myshopify.com", timestamp: "1", code: "abc" }, "secret-mx");
    expect(queryHmacMatches(params, "secret-mx")).toBe(true);
    expect(queryHmacMatches(params, "secret-europa")).toBe(false);
  });

  it("valida la firma del webhook sobre el cuerpo en bruto", () => {
    const body = '{"id":1}';
    const header = createHmac("sha256", "secret-usa").update(body).digest("base64");
    expect(webhookHmacMatches(body, header, "secret-usa")).toBe(true);
    expect(webhookHmacMatches(body, header, "secret-mx")).toBe(false);
    expect(webhookHmacMatches(body, "corta", "secret-usa")).toBe(false);
  });
});

describe("resolveTenantId", () => {
  it("con una sola organización la devuelve siempre", async () => {
    expect(await resolveTenantId(new Request("https://app/x"), [TENANTS[0]], noShop)).toBe("europa");
  });

  it("elige por el aud del id_token de la URL", async () => {
    const req = new Request(`https://app/app?shop=t.myshopify.com&id_token=${jwt({ aud: "key-mx" })}`);
    expect(await resolveTenantId(req, TENANTS, noShop)).toBe("mx");
  });

  it("elige por el aud del Authorization Bearer (fetch del admin embebido)", async () => {
    const req = new Request("https://app/app/galeria", { headers: { Authorization: `Bearer ${jwt({ aud: "key-usa" })}` } });
    expect(await resolveTenantId(req, TENANTS, noShop)).toBe("usa");
  });

  it("elige el webhook por la app cuya firma coincide, sin consumir el cuerpo", async () => {
    const body = '{"shop_domain":"t.myshopify.com"}';
    const req = new Request("https://app/webhooks/app/uninstalled", {
      method: "POST",
      body,
      headers: { "X-Shopify-Hmac-Sha256": createHmac("sha256", "secret-usa").update(body).digest("base64") },
    });
    expect(await resolveTenantId(req, TENANTS, noShop)).toBe("usa");
    expect(await req.text()).toBe(body);
  });

  it("no atribuye un webhook con firma falsa aunque la tienda esté instalada", async () => {
    const req = new Request("https://app/webhooks/app/uninstalled?shop=t.myshopify.com", {
      method: "POST",
      body: "{}",
      headers: { "X-Shopify-Hmac-Sha256": "falsa" },
    });
    expect(await resolveTenantId(req, TENANTS, async () => "europa")).toBeNull();
  });

  it("elige por la firma hmac de la URL (instalación / OAuth)", async () => {
    const params = signQuery({ shop: "nueva.myshopify.com", timestamp: "1" }, "secret-europa");
    const req = new Request(`https://app/auth/callback?${params}`);
    expect(await resolveTenantId(req, TENANTS, noShop)).toBe("europa");
  });

  it("si no hay firma válida ni token, usa la tienda instalada", async () => {
    const lookup = vi.fn(async (shop: string) => (shop === "t.myshopify.com" ? "mx" : null));
    const req = new Request("https://app/auth/session-token?shop=t.myshopify.com");
    expect(await resolveTenantId(req, TENANTS, lookup)).toBe("mx");
    expect(lookup).toHaveBeenCalledWith("t.myshopify.com");
  });

  it("ignora una organización guardada que ya no está configurada", async () => {
    const req = new Request("https://app/app?shop=t.myshopify.com");
    expect(await resolveTenantId(req, TENANTS, async () => "uk")).toBeNull();
  });

  it("devuelve null si no hay ninguna señal", async () => {
    expect(await resolveTenantId(new Request("https://app/app"), TENANTS, noShop)).toBeNull();
  });

  it("un aud desconocido no decide, pero sigue probando la tienda", async () => {
    const req = new Request(`https://app/app?shop=t.myshopify.com&id_token=${jwt({ aud: "otra-app" })}`);
    expect(await resolveTenantId(req, TENANTS, async () => "europa")).toBe("europa");
  });
});
