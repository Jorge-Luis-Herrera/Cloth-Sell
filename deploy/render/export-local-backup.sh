#!/usr/bin/env bash
# Respaldo LOCAL de produccion en BackUp_DB/ (ignorado por git, ver .gitignore).
#
# Que salva:
#   jenny.db             copia exacta del dataset de HF (solo con HF_TOKEN)
#   uploads/             imagenes: del dataset de HF si hay token; si no, por URL de la API
#   catalogo-completo.json  productos/premium/sesiones paginando la API publica
#   MANIFIESTO.md        fecha, conteos, tamanos y SHA-256 de cada pieza
#
# Token: variable de entorno HF_TOKEN o linea HF_TOKEN=... en deploy/render/.env
# (ese .env esta en .gitignore; nunca se sube). Sin token el respaldo es parcial:
# queda el JSON + las imagenes publicadas, pero NO la DB exacta ni lo no publicado.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OUT="$ROOT/BackUp_DB"
REPO="${HF_DATASET_REPO:-JorgeLuisHerrera/jenny-clothing-data}"
BASE_URL="${BASE_URL:-https://jenny-clothing.onrender.com}"

if [[ -z "${HF_TOKEN:-}" && -f "$HERE/.env" ]]; then
  HF_TOKEN="$(grep -E '^HF_TOKEN=' "$HERE/.env" | tail -1 | cut -d= -f2- | tr -d '\r' || true)"
fi

mkdir -p "$OUT/uploads"

# --- 1) Copia exacta desde el dataset de HF (requiere token) ---
if [[ -n "${HF_TOKEN:-}" ]]; then
  PYTHON="${HF_PYTHON:-/tmp/opencode/hf-venv/bin/python}"
  if [[ ! -x "$PYTHON" ]]; then
    python3 -m venv /tmp/opencode/hf-venv
    /tmp/opencode/hf-venv/bin/pip install --quiet huggingface_hub
    PYTHON=/tmp/opencode/hf-venv/bin/python
  fi
  echo "Descargando jenny.db y uploads/ del dataset $REPO ..."
  HF_TOKEN="$HF_TOKEN" HF_DATASET_REPO="$REPO" OUT="$OUT" "$PYTHON" - <<'PY'
import os, shutil
from pathlib import Path
from huggingface_hub import snapshot_download

out = Path(os.environ["OUT"])
snap = Path(snapshot_download(
    os.environ["HF_DATASET_REPO"], repo_type="dataset", token=os.environ["HF_TOKEN"],
    allow_patterns=["data/*", "uploads/*"], max_workers=8))
for remote in sorted(p.relative_to(snap) for p in snap.rglob("*") if p.is_file()):
    destino = out / remote
    if str(remote) == "data/jenny.db":
        destino = out / "jenny.db"
    destino.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(snap / remote, destino)
    print(f"guardado {remote} -> {destino.relative_to(out)}")
print("descarga HF completa")
PY
else
  echo "AVISO: sin HF_TOKEN; respaldo PARCIAL (solo API publica, sin jenny.db exacta)." >&2
fi

# --- 2) Export JSON + imagenes por URL (siempre) ---
OUT="$OUT" BASE_URL="$BASE_URL" python3 - <<'PY'
import json, os, urllib.request
from pathlib import Path

base = os.environ["BASE_URL"].rstrip("/")
out = Path(os.environ["OUT"])
uploads = out / "uploads"

def get(path):
    with urllib.request.urlopen(base + path, timeout=60) as r:
        return json.loads(r.read().decode())

# Catalogo completo: sin tier devuelve todo; paginar page_size=60 hasta hasMore=false.
items, page = [], 1
while True:
    d = get(f"/api/products?page_size=60&page={page}")
    items += d["items"]
    if not d["hasMore"]:
        total = d["total"]
        break
    page += 1
premium = get("/api/premium")["items"]
sessions = get("/api/sessions")

export = {"exportadoDe": base, "totalProductos": total, "products": items,
          "premium": premium, "sessions": sessions}
(out / "catalogo-completo.json").write_text(json.dumps(export, ensure_ascii=False, indent=1))
print(f"catalogo-completo.json: {len(items)} productos (total API={total}), "
      f"{len(premium)} premium, {len(sessions)} sesiones")

# Imagenes que aun no esten en disco (las de HF ya bajaron arriba).
urls = []
for p in items:
    urls += [im["url"] for im in p.get("images", [])]
urls += [s["backgroundImage"] for s in sessions if s.get("backgroundImage")]
bajadas = ya = 0
for url in sorted(set(urls)):
    destino = uploads / Path(url).name
    if destino.exists() and destino.stat().st_size > 0:
        ya += 1
        continue
    try:
        with urllib.request.urlopen(url, timeout=60) as r, destino.open("wb") as f:
            f.write(r.read())
        bajadas += 1
    except Exception as e:
        print(f"AVISO: no se pudo bajar {url}: {e}")
print(f"imagenes: {bajadas} bajadas por URL, {ya} ya estaban en uploads/")
PY

# --- 3) Manifiesto con verificacion ---
OUT="$OUT" BASE_URL="$BASE_URL" python3 - <<'PY'
import hashlib, json, sqlite3
from datetime import datetime, timezone
from pathlib import Path

out = Path("BackUp_DB") if Path("BackUp_DB").exists() else None
import os
out = Path(os.environ["OUT"])
ahora = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

def sha(p):
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

lineas = [f"# Manifiesto del respaldo en BackUp_DB/", "",
          f"- Fecha (UTC): {ahora}",
          f"- Origen: {os.environ['BASE_URL']} + dataset HF JorgeLuisHerrera/jenny-clothing-data", ""]

db = out / "jenny.db"
if db.exists():
    lineas.append("## jenny.db (copia exacta de produccion)")
    lineas.append(f"- Tamano: {db.stat().st_size} bytes")
    lineas.append(f"- SHA-256: `{sha(db)}`")
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    lineas.append(f"- integrity_check: {con.execute('PRAGMA integrity_check').fetchone()[0]}")
    for tabla, extra in [("products", "published=1"), ("catalog_sessions", None),
                         ("product_images", None), ("product_variants", None),
                         ("orders", None)]:
        n = con.execute(f"SELECT COUNT(*) FROM {tabla}").fetchone()[0]
        detalle = ""
        if extra:
            detalle = f" ({con.execute(f'SELECT COUNT(*) FROM {tabla} WHERE {extra}').fetchone()[0]} con {extra})"
        lineas.append(f"- `{tabla}`: {n} filas{detalle}")
    fondos = con.execute("SELECT COUNT(*) FROM catalog_sessions WHERE background_image IS NOT NULL").fetchone()[0]
    imgs_db = con.execute("SELECT COUNT(*) FROM product_images").fetchone()[0]
    con.close()
    lineas.append(f"- Imagenes esperadas en disco: {imgs_db} de productos + {fondos} fondos de sesion = {imgs_db + fondos}")
else:
    lineas.append("## jenny.db: NO incluida (sin HF_TOKEN en esta ejecucion)")

catalogo = out / "catalogo-completo.json"
if catalogo.exists():
    d = json.loads(catalogo.read_text())
    lineas += ["", "## catalogo-completo.json (export API publica)",
               f"- Productos: {len(d['products'])} (total API: {d['totalProductos']})",
               f"- Premium: {len(d['premium'])}; Sesiones: {len(d['sessions'])}",
               f"- SHA-256: `{sha(catalogo)}`"]

ficheros = sorted(p for p in (out / "uploads").rglob("*") if p.is_file())
lineas += ["", f"## uploads/: {len(ficheros)} ficheros, "
           f"{sum(p.stat().st_size for p in ficheros) / 1e6:.1f} MB"]
for p in ficheros:
    lineas.append(f"- `uploads/{p.relative_to(out / 'uploads')}` ({p.stat().st_size} B)")

(out / "MANIFIESTO.md").write_text("\n".join(lineas) + "\n")
print(f"MANIFIESTO.md escrito ({len(lineas)} lineas)")
PY

echo "Respaldo en $OUT"
