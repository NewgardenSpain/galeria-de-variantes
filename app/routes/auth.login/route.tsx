import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";

import { login } from "../../shopify.server";
import { loginErrorMessage } from "./error.server";

// Desde la v2 de la librería, AppProvider carga siempre App Bridge y exige apiKey, y esta
// página se abre fuera del admin: Polaris se carga con su propia etiqueta. Misma URL que
// usa AppProvider por defecto en la v3 (polaris.js, línea 1.x).
const POLARIS_URL = "https://cdn.shopify.com/shopifycloud/polaris.js";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const errors = loginErrorMessage(await login(request));

  return { errors };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const errors = loginErrorMessage(await login(request));

  return {
    errors,
  };
};

export default function Auth() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const [shop, setShop] = useState("");
  const { errors } = actionData || loaderData;

  return (
    <>
      <script src={POLARIS_URL} />
      <s-page>
        <Form method="post">
          <s-section heading="Iniciar sesión">
            <s-text-field
              name="shop"
              label="Dominio de la tienda"
              details="tienda.myshopify.com"
              value={shop}
              onChange={(e) => setShop(e.currentTarget.value)}
              autocomplete="on"
              error={errors.shop}
            ></s-text-field>
            <s-button type="submit">Entrar</s-button>
          </s-section>
        </Form>
      </s-page>
    </>
  );
}
