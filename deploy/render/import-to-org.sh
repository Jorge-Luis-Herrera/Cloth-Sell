#!/usr/bin/env bash
# Importa TODA la informacion del dataset actual (JorgeLuisHerrera/
# jenny-clothing-data: jenny.db + uploads/) al dataset de la organizacion
# (jenstudio/jenny-clothing-data). El origen queda intacto como respaldo.
#
# Tokens (nunca en git):
#   origen:  HF_TOKEN de deploy/render/.env (lectura basta)
#   destino: HF_TOKEN de deploy/huggingface/.env-org si existe (token de la
#            ORGANIZACION con escritura); si no, el de deploy/huggingface/.env
#            (solo funciona si JorgeLuisHerrera es miembro admin de jenstudio)
#
# OJO: Render sigue escribiendo en el dataset viejo hasta que cambies en su
# dashboard HF_DATASET_REPO=jenstudio/jenny-clothing-data y HF_TOKEN=<token
# de la org>. No edites productos en el panel entre la importacion y ese
# cambio, o esos cambios quedarian solo en el dataset viejo.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
OLD_REPO="${HF_OLD_REPO:-JorgeLuisHerrera/jenny-clothing-data}"
NEW_REPO="${HF_NEW_REPO:-jenstudio/jenny-clothing-data}"

leer_token() { # $1 = fichero .env
  [[ -f "$1" ]] || return 1
  grep -E '^HF_TOKEN=' "$1" | tail -1 | cut -d= -f2- | tr -d '\r' || true
}

OLD_TOKEN="$(leer_token "$HERE/.env" || true)"
if [[ -f "$ROOT/deploy/huggingface/.env-org" ]]; then
  NEW_TOKEN="$(leer_token "$ROOT/deploy/huggingface/.env-org" || true)"
else
  NEW_TOKEN="$(leer_token "$ROOT/deploy/huggingface/.env" || true)"
fi

[[ -n "$OLD_TOKEN" ]] || { echo "Falta HF_TOKEN de origen en deploy/render/.env" >&2; exit 2; }
[[ -n "$NEW_TOKEN" ]] || { echo "Falta HF_TOKEN de destino (deploy/huggingface/.env-org o .env)" >&2; exit 2; }

PYTHON="${HF_PYTHON:-/tmp/opencode/hf-venv/bin/python}"
if [[ ! -x "$PYTHON" ]]; then
  python3 -m venv /tmp/opencode/hf-venv
  /tmp/opencode/hf-venv/bin/pip install --quiet huggingface_hub
  PYTHON=/tmp/opencode/hf-venv/bin/python
fi

OLD_TOKEN="$OLD_TOKEN" NEW_TOKEN="$NEW_TOKEN" OLD_REPO="$OLD_REPO" NEW_REPO="$NEW_REPO" "$PYTHON" - <<'PY'
import hashlib, os, sqlite3, tempfile
from pathlib import Path
from huggingface_hub import HfApi, hf_hub_download, snapshot_download

old_repo, new_repo = os.environ["OLD_REPO"], os.environ["NEW_REPO"]
old_tok, new_tok = os.environ["OLD_TOKEN"], os.environ["NEW_TOKEN"]

def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()

def conteos(db):
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    integ = con.execute("PRAGMA integrity_check").fetchone()[0]
    total = con.execute("SELECT COUNT(*) FROM products").fetchone()[0]
    pub = con.execute("SELECT COUNT(*) FROM products WHERE published=1").fetchone()[0]
    con.close()
    return integ, total, pub

print(f"Descargando snapshot completo de {old_repo} ...")
with tempfile.TemporaryDirectory() as td:
    snap = Path(snapshot_download(old_repo, repo_type="dataset", token=old_tok,
                                  allow_patterns=["data/*", "uploads/*"], max_workers=8))
    ficheros = sorted(p.relative_to(snap) for p in snap.rglob("*") if p.is_file())
    print(f"origen: {len(ficheros)} ficheros")
    db_origen = snap / "data" / "jenny.db"
    integ_a, total_a, pub_a = conteos(db_origen)
    sha_a = sha(db_origen)
    print(f"origen DB: integrity={integ_a} productos={total_a} publicados={pub_a} sha={sha_a[:12]}")

    api = HfApi(token=new_tok)
    api.create_repo(new_repo, repo_type="dataset", private=True, exist_ok=True, token=new_tok)
    print(f"Subiendo a {new_repo} ...")
    api.upload_folder(repo_id=new_repo, repo_type="dataset", folder_path=str(snap),
                      path_in_repo="", token=new_tok,
                      commit_message="Importacion completa desde JorgeLuisHerrera/jenny-clothing-data")

    destino = api.list_repo_files(new_repo, repo_type="dataset", token=new_tok)
    print(f"destino: {len(destino)} ficheros en el repo")
    db_dest = Path(hf_hub_download(new_repo, "data/jenny.db", repo_type="dataset", token=new_tok))
    integ_b, total_b, pub_b = conteos(db_dest)
    sha_b = sha(db_dest)
    print(f"destino DB: integrity={integ_b} productos={total_b} publicados={pub_b} sha={sha_b[:12]}")

    assert integ_b == "ok", "integridad destino NO ok"
    assert (total_a, pub_a) == (total_b, pub_b), "conteos origen != destino"
    assert sha_a == sha_b, "SHA de la DB no coincide"
    assert "data/jenny.db" in destino
    assert sum(1 for f in destino if f.startswith("uploads/")) == sum(1 for f in ficheros if str(f).startswith("uploads"))
    print("IMPORTACION VERIFICADA: conteos, integridad y SHA coinciden.")
PY

echo "Importacion terminada. Siguiente paso (dashboard de Render):"
echo "  HF_DATASET_REPO=$NEW_REPO"
echo "  HF_TOKEN=<token de la organizacion con escritura>"
