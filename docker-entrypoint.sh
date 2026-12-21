#!/bin/sh
# Los secretos llegan como ficheros (/run/secrets/...). Cada variable VAR_FILE=<ruta> se
# convierte en VAR=<contenido>, sin el salto de línea final. Así el código solo lee process.env.
set -eu

for file_var in $(env | sed -n 's/^\([A-Z0-9_]*\)_FILE=.*/\1/p'); do
  path=$(printenv "${file_var}_FILE")
  if [ ! -r "$path" ]; then
    echo "No se puede leer el secreto de ${file_var} (${path})" >&2
    exit 1
  fi
  export "${file_var}=$(cat "$path")"
  unset "${file_var}_FILE"
done

# Migraciones hacia delante con bloqueo de Prisma; no se revierten con el rollback de imagen.
./node_modules/.bin/prisma migrate deploy

exec "$@"
