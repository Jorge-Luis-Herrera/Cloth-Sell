#!/usr/bin/env bash
# Arranca la API restaurando primero SOLO la base de datos (un fichero,
# segundos) y despues sincroniza las fotos con la API ya sirviendo.
# Antes la API arrancaba con una DB vacia mientras se descargaban tambien
# las fotos (~50 MB, cientos de ficheros): en cada despertar el catalogo
# aparecia vacio durante minutos. Si la DB no se puede descargar tras los
# reintentos, la API arranca igual con la DB local (health "restored":false)
# y se reintenta en el bucle de supervision; sin restaurar NO hay push.
set -euo pipefail

API_PID=""
SYNC_READY=0
MARCA="${RESTORED_FILE:-/app/.restored}"

start_api() {
  /app/jenny-api &
  API_PID=$!
}

stop_api() {
  if [[ -n "$API_PID" ]] && kill -0 "$API_PID" 2>/dev/null; then
    kill "$API_PID" 2>/dev/null || true
    wait "$API_PID" 2>/dev/null || true
  fi
}

# Al parar el servicio (Render envia TERM al dormir/re-desplegar): ultimo
# intento de subida con timeout acotado antes de matar la API, para no
# perder lo tocado en el ultimo intervalo.
on_term() {
  if [[ "$SYNC_READY" == "1" ]]; then
    timeout 20 python3 /app/hf_sync.py push || echo "push final fallo al apagar"
  fi
  stop_api
  exit 0
}

trap on_term TERM INT

# Cinturon y tirantes: si una imagen vieja trae el .db en 0444, la API arranca
# igual con la base y las carpetas escribibles.
chmod u+rw /app/data/jenny.db 2>/dev/null || true
chmod u+rwx /app/data /app/uploads 2>/dev/null || true
rm -f "$MARCA"

SYNC_ON=0
if [[ -n "${HF_DATASET_REPO:-}" && -n "${HF_TOKEN:-}" ]]; then
  SYNC_ON=1
fi

espera() {
  # sleep interrumpible por la senal: con `wait` la trampa salta al momento
  # en vez de esperar a que termine el sleep entero.
  sleep "$1" & local p=$!
  wait "$p" 2>/dev/null || true
}

# Descarga la DB con reintentos acotados (el puerto debe abrirse pronto:
# Render falla el despliegue si tarda demasiado en escuchar).
descargar_db() {
  local intento
  for intento in 1 2 3; do
    if timeout 45 python3 /app/hf_sync.py pull-db; then
      return 0
    fi
    echo "pull-db: intento $intento fallo"
    espera $((intento * 5))
  done
  return 1
}

aplicar_db() {
  if python3 /app/hf_sync.py apply-db; then
    touch "$MARCA"
    SYNC_READY=1
    return 0
  fi
  echo "apply-db fallo"
  return 1
}

sincronizar_fotos() {
  # Las fotos llegan despues: el catalogo ya sirve sin ellas y su ausencia
  # solo afecta a las miniaturas durante unos segundos/minutos.
  if python3 /app/hf_sync.py pull-uploads && python3 /app/hf_sync.py apply-uploads; then
    echo "fotos sincronizadas"
  else
    echo "AVISO: no se pudieron sincronizar las fotos (se reintentara al reiniciar)"
  fi
}

if [[ "$SYNC_ON" == "1" ]]; then
  echo "Restaurando solo la DB (las fotos van despues)..."
  INICIO=$(date +%s)
  if descargar_db && aplicar_db; then
    echo "DB restaurada en $(( $(date +%s) - INICIO )) s; arrancando la API con datos"
  else
    echo "AVISO: DB no restaurada tras los reintentos; arranco con la local (health restored:false) y reintentare en el bucle"
  fi
fi

start_api

if [[ "$SYNC_READY" == "1" ]]; then
  sincronizar_fotos
fi

# Bucle de supervision: push periodico si hay restauracion; si no la hay,
# reintento de descarga+aplicacion (con la API parada solo para el apply).
while kill -0 "$API_PID" 2>/dev/null; do
  espera "${HF_SYNC_INTERVAL:-60}"
  kill -0 "$API_PID" 2>/dev/null || break
  if [[ "$SYNC_READY" == "1" ]]; then
    python3 /app/hf_sync.py push || echo "Fallo al sincronizar con el dataset"
  elif [[ "$SYNC_ON" == "1" ]]; then
    echo "Reintentando restaurar la DB..."
    if descargar_db; then
      stop_api
      if aplicar_db; then
        start_api
        sincronizar_fotos
      else
        start_api
      fi
    fi
  fi
done

wait "$API_PID"
