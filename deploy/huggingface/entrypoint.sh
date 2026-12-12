#!/usr/bin/env bash
# Arranca la API y mantiene SQLite/fotos sincronizados con el dataset de HF.
set -euo pipefail

API_PID=""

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

trap 'stop_api' TERM INT

# Cinturón y tirantes: si una imagen vieja trae el .db en 0444, la API arranca
# igual con la base y las carpetas escribibles.
chmod u+rw /app/data/jenny.db 2>/dev/null || true
chmod u+rwx /app/data /app/uploads 2>/dev/null || true

# 1) Puerto abierto cuanto antes: Render falla el despliegue si el servicio
#    tarda en escuchar, y restaurar el dataset antes podía tardar más que su
#    escaneo de puertos.
start_api

SYNC_ON=0
SYNC_READY=0
if [[ -n "${HF_DATASET_REPO:-}" && -n "${HF_TOKEN:-}" ]]; then
  SYNC_ON=1
fi

if [[ "$SYNC_ON" == "1" ]]; then
  echo "Descargando el dataset mientras la API ya responde…"
  INICIO=$(date +%s)
  # 2) La descarga va a una carpeta aparte: la API sigue usando sus datos.
  if python3 /app/hf_sync.py pull; then
    echo "Dataset descargado en $(( $(date +%s) - INICIO )) s; aplicándolo…"
    # 3) Se aplica con la API parada (se sustituye su base de datos abierta)
    #    y se vuelve a arrancar.
    stop_api
    if python3 /app/hf_sync.py apply; then
      SYNC_READY=1
    else
      echo "No se pudo aplicar la restauración; sigo con los datos locales"
    fi
    start_api
  else
    echo "No se pudo restaurar del dataset; sigo con los datos locales"
  fi
fi

# 4) Sincronización periódica solo si la restauración fue completa: subir sin
#    ella podría pisar el dataset con una base vacía.
if [[ "$SYNC_READY" == "1" ]]; then
  while kill -0 "$API_PID" 2>/dev/null; do
    sleep "${HF_SYNC_INTERVAL:-60}"
    python3 /app/hf_sync.py push || echo "Fallo al sincronizar con el dataset"
  done
fi

wait "$API_PID"
