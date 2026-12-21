import prisma from "../db.server";

// Salud para el healthcheck del contenedor y para `ng-health`: comprueba también la base de datos.
export const loader = async () => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return new Response("ok", { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("health: la base de datos no responde", e instanceof Error ? e.message : e);
    return new Response("db unavailable", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
};
