// Servidor de producción. Sustituye a `react-router-serve` por dos motivos:
// 1. Detrás de Traefik la app recibe HTTP: sin `trust proxy`, request.url sería http:// y
//    React Router rechazaría las acciones del admin (Origin https:// distinto del de la petición).
// 2. react-router-serve registra cada URL, y las del admin llevan `id_token` y `hmac`: aquí no se registran peticiones.
import express from "express";
import { createRequestHandler } from "@react-router/express";

const port = Number(process.env.PORT || 3000);
const build = await import("./build/server/index.js");

const app = express();
app.disable("x-powered-by");
// Solo se confía en X-Forwarded-* de proxies de red privada (Traefik en la red de la app).
app.set("trust proxy", "loopback, uniquelocal");

app.use("/assets", express.static("build/client/assets", { immutable: true, maxAge: "1y" }));
app.use(express.static("build/client", { maxAge: "1h" }));
app.use(createRequestHandler({ build, mode: process.env.NODE_ENV }));

const server = app.listen(port, () => console.log(`galeria-de-variantes escuchando en el puerto ${port}`));

// Parada ordenada: Compose envía SIGTERM al recrear el contenedor.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
