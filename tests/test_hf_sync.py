#!/usr/bin/env python3
"""Tests locales de hf_sync.py: guarda anti-DB-vacia en push y pull-db.

Sin red: la API de HF se sustituye por una grabadora de subidas y las
descargas por funciones falsas. Ejecutar con el venv de huggingface_hub:

    /tmp/opencode/hf-venv/bin/python tests/test_hf_sync.py
"""
import importlib.util
import json
import os
import sqlite3
import sys
import tempfile
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="hf-sync-test-"))
APP = TMP / "app"
for sub in ("data", "uploads"):
    (APP / sub).mkdir(parents=True)
os.environ.update({
    "HF_DATASET_REPO": "dummy/jenny-clothing-data",
    "HF_TOKEN": "hf_fake_solo_para_tests",
    "APP_DIR": str(APP),
    "DATABASE_SYNC_DIR": str(APP / "data"),
    "UPLOADS_DIR": str(APP / "uploads"),
    "HF_RESTORE_DIR": str(APP / ".restore"),
    "HF_SYNC_STATE": str(APP / ".hf_sync_state.json"),
})

spec = importlib.util.spec_from_file_location(
    "hf_sync", Path(__file__).resolve().parent.parent / "deploy/huggingface/hf_sync.py")
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

subidas = []
mod.api.upload_file = lambda **kw: subidas.append(kw["path_in_repo"])


def crear_db(n_productos):
    db = APP / "data" / "jenny.db"
    if db.exists():
        db.unlink()
    con = sqlite3.connect(db)
    con.execute("CREATE TABLE products (id TEXT)")
    con.executemany("INSERT INTO products VALUES (?)", [(str(i),) for i in range(n_productos)])
    con.commit()
    con.close()
    return db


def fijar_state(state):
    mod.STATE.parent.mkdir(parents=True, exist_ok=True)
    mod.STATE.write_text(json.dumps(state))


fallos = []


def check(nombre, cond):
    print(("PASS " if cond else "FAIL ") + nombre)
    if not cond:
        fallos.append(nombre)


# 1) Guarda: el dataset tenia DB y la local tiene 0 productos -> NO sube la DB.
fijar_state({"data/jenny.db": "hash-remoto"})
crear_db(0)
subidas.clear()
mod.push()
check("guarda: DB vacia no pisa la copia buena del dataset", "data/jenny.db" not in subidas)

# 2) Con productos: si sube y actualiza el estado.
crear_db(3)
subidas.clear()
mod.push()
state = json.loads(mod.STATE.read_text())
check("con productos: la DB se sube", subidas == ["data/jenny.db"])
check("con productos: el estado guarda el hash nuevo", state.get("data/jenny.db") not in (None, "hash-remoto"))

# 3) Bootstrap: el dataset no tenia DB (estado sin esa clave) -> sube aunque tenga 0.
fijar_state({})
crear_db(0)
subidas.clear()
mod.push()
check("bootstrap: sin copia remota previa la DB si se sube", subidas == ["data/jenny.db"])

# 4) pull-db en bootstrap (dataset sin jenny.db): no falla y no inventa estado.
fijar_state({"uploads/foto1.jpg": "hash-foto"})
mod._remotos = lambda: ["uploads/foto1.jpg"]
mod.pull_db()
state = json.loads(mod.STATE.read_text())
check("pull-db bootstrap: estado conservado y sin clave de DB",
      state == {"uploads/foto1.jpg": "hash-foto"})

# 5) pull-db normal: descarga solo la DB y fusiona el estado sin borrar fotos.
origen = TMP / "remoto.db"
con = sqlite3.connect(origen)
con.execute("CREATE TABLE products (id TEXT)")
con.execute("INSERT INTO products VALUES ('x')")
con.commit()
con.close()
mod._remotos = lambda: ["data/jenny.db", "uploads/foto1.jpg"]
mod.hf_hub_download = lambda *a, **kw: str(origen)
mod.pull_db()
state = json.loads(mod.STATE.read_text())
check("pull-db: la DB queda en la carpeta de restauracion",
      (mod.RESTORE / "data" / "jenny.db").exists())
check("pull-db: estado fusionado (DB nueva + foto intacta)",
      "data/jenny.db" in state and state.get("uploads/foto1.jpg") == "hash-foto")
check("pull-db: la copia restaurada cuenta 1 producto",
      mod._contar_productos(mod.RESTORE / "data" / "jenny.db") == 1)

print()
if fallos:
    print(f"FALLOS ({len(fallos)}): {fallos}")
    sys.exit(1)
print("Todos los tests de hf_sync pasan.")
