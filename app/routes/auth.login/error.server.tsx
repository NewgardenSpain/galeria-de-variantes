import { LoginErrorType } from "@shopify/shopify-app-react-router/server";
import type { LoginResult } from "../../shopify.server";

interface LoginErrorMessage {
  shop?: string;
}

export function loginErrorMessage(loginErrors: LoginResult): LoginErrorMessage {
  if (loginErrors?.notInstalled) {
    return { shop: "Esta tienda aún no ha abierto la app. Ábrela desde el admin de Shopify de la tienda." };
  } else if (loginErrors?.shop === LoginErrorType.MissingShop) {
    return { shop: "Indica el dominio de la tienda" };
  } else if (loginErrors?.shop === LoginErrorType.InvalidShop) {
    return { shop: "El dominio de la tienda no es válido" };
  }

  return {};
}
