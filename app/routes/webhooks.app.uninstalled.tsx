import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // El webhook puede llegar varias veces y después de desinstalar: borrar es idempotente.
  await db.session.deleteMany({ where: { shop } });
  await db.shopInstallation.deleteMany({ where: { shop } });

  return new Response();
};
