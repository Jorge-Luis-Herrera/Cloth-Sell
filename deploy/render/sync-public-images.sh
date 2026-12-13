#!/usr/bin/env bash
# Sincroniza las fotos que falten en el dataset PUBLICO de imagenes
# (jenstudio/jenny-imagenes) comparando contra la DB actual del dataset
# privado (product_images + fondos de sesion). Sube solo las que faltan,
# comprimidas a 1200 px como las demas copias publicas.
#
# Uso: ./sync-public-images.sh
# Tokens (nunca en git):
#   origen:  HF_TOKEN de deploy/render/.env
#   destino: HF_TOKEN de deploy/huggingface/.env-org si existe y no esta
#            vacio (token de la organizacion); si no, deploy/huggingface/.env
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OLD_REPO="${HF_OLD_REPO:-JorgeLuisHerrera/jenny-clothing-data}"
PUBLIC_REPO="${HF_IMAGES_PUBLIC_REPO:-jenstudio/jenny-imagenes}"

leer_token() { [[ -f "$1" ]] && grep -E '^HF_TOKEN=' "$1" | tail -1 | cut -d= -f2- | tr -d '\r' || true; }

OLD_TOKEN="$(leer_token "$HERE/.env")"
NEW_TOKEN=""
[[ -f "$ROOT/deploy/huggingface/.env-org" ]] && NEW_TOKEN="$(leer_token "$ROOT/deploy/huggingface/.env-org")"
[[ -n "$NEW_TOKEN" ]] || NEW_TOKEN="$(leer_token "$ROOT/deploy/huggingface/.env")"

[[ -n "$OLD_TOKEN" ]] || { echo "Falta HF_TOKEN de origen en deploy/render/.env" >&2; exit 2; }
[[ -n "$NEW_TOKEN" ]] || { echo "Falta token de destino (.env-org o .env de huggingface)" >&2; exit 2; }

PYTHON="${HF_PYTHON:-/tmp/opencode/hf-venv/bin/python}"
if [[ ! -x "$PYTHON" ]]; then
  python3 -m venv /tmp/opencode/hf-venv
  /tmp/opencode/hf-venv/bin/pip install --quiet huggingface_hub pillow
  PYTHON=/tmp/opencode/hf-venv/bin/python
fi

OLD_TOKEN="$OLD_TOKEN" NEW_TOKEN="$NEW_TOKEN" OLD_REPO="$OLD_REPO" PUBLIC_REPO="$PUBLIC_REPO" "$PYTHON" - <<'PY'
import os, sqlite3, tempfile
from pathlib import Path
from PIL import Image
from huggingface_hub import HfApi, hf_hub_download

old_repo, pub_repo = os.environ["OLD_REPO"], os.environ["PUBLIC_REPO"]
old_tok, new_tok = os.environ["OLD_TOKEN"], os.environ["NEW_TOKEN"]
api = HfApi(token=new_tok)

db = Path(hf_hub_download(old_repo, "data/jenny.db", repo_type="dataset", token=old_tok))
con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
necesarias = {r[0] for r in con.execute("SELECT blob_key FROM product_images")}
necesarias |= {r[0] for r in con.execute(
    "SELECT background_image FROM catalog_sessions WHERE background_image IS NOT NULL")}
con.close()

publicas = set(api.list_repo_files(pub_repo, repo_type="dataset", token=new_tok))
faltan = sorted(necesarias - publicas)
print(f"necesarias en DB: {len(necesarias)} | ya en publico: {len(necesarias & publicas)} | faltan: {len(faltan)}")
if not faltan:
    print("Nada que subir: el dataset publico esta al dia.")
    raise SystemExit

MAX_LADO = 1200
with tempfile.TemporaryDirectory() as td:
    for nombre in faltan:
        origen = Path(hf_hub_download(old_repo, f"uploads/{nombre}", repo_type="dataset", token=old_tok))
        im = Image.open(origen); im.load()
        fmt = (im.format or "").upper()
        w, h = im.size
        if max(w, h) > MAX_LADO:
            s = MAX_LADO / max(w, h)
            im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
        destino = Path(td) / nombre
        if fmt == "JPEG": im.convert("RGB").save(destino, "JPEG", quality=74, optimize=True)
        elif fmt == "WEBP": im.save(destino, "WEBP", quality=72, method=6)
        elif fmt == "PNG": im.save(destino, "PNG", optimize=True)
        else: destino = origen
        api.upload_file(path_or_fileobj=str(destino), path_in_repo=nombre,
                        repo_id=pub_repo, repo_type="dataset", token=new_tok)
        print(f"OK {nombre} ({destino.stat().st_size} bytes)")

publicas = set(api.list_repo_files(pub_repo, repo_type="dataset", token=new_tok))
quedan = necesarias - publicas
print(f"resultado: {len(necesarias) - len(quedan)}/{len(necesarias)} en el publico; faltan: {sorted(quedan) or 'ninguna'}")
PY
