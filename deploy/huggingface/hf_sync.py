#!/usr/bin/env python3
"""Sincroniza la base SQLite y las fotos con un dataset privado de Hugging Face.

Tres pasos separados a propósito: `pull` descarga el dataset a una carpeta
temporal, `apply` lo copia encima de los datos reales (con la API parada) y
`push` sube los cambios. Así el arranque del servicio no depende de cuánto
tarde la descarga.
"""
import hashlib
import json
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path

from huggingface_hub import HfApi, snapshot_download

REPO = os.environ.get("HF_DATASET_REPO", "")
TOKEN = os.environ.get("HF_TOKEN", "")
APP = Path(os.environ.get("APP_DIR", "/app"))
DATA = Path(os.environ.get("DATABASE_SYNC_DIR", APP / "data"))
UPLOADS = Path(os.environ.get("UPLOADS_DIR", APP / "uploads"))
RESTORE = Path(os.environ.get("HF_RESTORE_DIR", APP / ".restore"))
STATE = Path(os.environ.get("HF_SYNC_STATE", APP / ".hf_sync_state.json"))
api = HfApi(token=TOKEN)


def digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _remotos() -> list[str]:
    return [
        remote
        for remote in api.list_repo_files(REPO, repo_type="dataset", token=TOKEN)
        if remote.startswith("data/") or remote.startswith("uploads/")
    ]


def _copiar(origen: Path, destino: Path) -> None:
    """Copia atómica: copyfile (no copy2, que conserva el 0444 de la caché de
    HF y deja el destino en solo lectura) a un temporal y renombrado."""
    destino.parent.mkdir(parents=True, exist_ok=True)
    tmp = destino.with_name(f".{destino.name}.restore")
    try:
        shutil.copyfile(origen, tmp)
        tmp.chmod(0o664)
        os.replace(tmp, destino)
    finally:
        if tmp.exists():
            tmp.unlink()
    destino.chmod(0o664)


def pull() -> None:
    """Descarga el dataset a RESTORE sin tocar los datos que usa la API."""
    if RESTORE.exists():
        shutil.rmtree(RESTORE)
    RESTORE.mkdir(parents=True, exist_ok=True)
    remotos = _remotos()
    state = {}
    if remotos:
        # snapshot_download baja los ficheros en paralelo: con la caché fría de
        # Render, ir uno a uno podía tardar minutos.
        snapshot = Path(snapshot_download(
            REPO,
            repo_type="dataset",
            token=TOKEN,
            allow_patterns=remotos,
            max_workers=8,
        ))
        for remote in remotos:
            origen = snapshot / remote
            if not origen.is_file():
                continue
            destino = RESTORE / remote
            _copiar(origen, destino)
            state[remote] = digest(destino)
            print(f"descargado {remote}", flush=True)
    STATE.write_text(json.dumps(state))


def apply() -> None:
    """Copia lo descargado encima de /app/data y /app/uploads. La API debe
    estar parada: aquí se sustituye la base de datos abierta."""
    if not STATE.exists():
        raise SystemExit("No hay restauración descargada que aplicar")
    state = json.loads(STATE.read_text())
    DATA.mkdir(parents=True, exist_ok=True)
    UPLOADS.mkdir(parents=True, exist_ok=True)
    # El proceso corre como `jenny`; sin permiso de escritura en el directorio,
    # SQLite no puede crear el journal y responde "attempt to write a readonly
    # database" aunque el fichero .db sí sea escribible.
    for folder in (DATA, UPLOADS):
        folder.chmod(0o775)
    for remote in state:
        origen = RESTORE / remote
        if not origen.is_file():
            continue
        destino = APP / remote
        # Un -wal/-shm viejo junto a una base recién restaurada puede bloquear
        # SQLite o aplicarle transacciones que no corresponden.
        for suffix in ("-wal", "-shm", "-journal"):
            stale = Path(f"{destino}{suffix}")
            if stale.exists():
                stale.unlink()
        _copiar(origen, destino)
        print(f"aplicado {remote}", flush=True)
    shutil.rmtree(RESTORE, ignore_errors=True)


def push() -> None:
    if not STATE.exists():
        # Sin una restauración previa no sabemos qué hay en el dataset: subir
        # ahora podría pisar la copia buena con una base vacía.
        print("Sin restauración previa: no se sube nada al dataset")
        return
    state = json.loads(STATE.read_text())
    files = []

    db = DATA / "jenny.db"
    if db.exists():
        with tempfile.TemporaryDirectory(dir=DATA) as td:
            backup = Path(td) / "jenny.db"
            src = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
            dst = sqlite3.connect(backup)
            src.backup(dst)
            dst.close()
            src.close()
            files.append(("data/jenny.db", backup))
            changed = _upload(files, state)
    else:
        changed = []

    files = []
    for p in UPLOADS.rglob("*"):
        if p.is_file():
            files.append((f"uploads/{p.relative_to(UPLOADS)}", p))
    changed += _upload(files, state)

    STATE.write_text(json.dumps(state))
    for remote in changed:
        print(f"sincronizado {remote}")


def _upload(files, state):
    changed = []
    for remote, local in files:
        sig = digest(local)
        if state.get(remote) == sig:
            continue
        api.upload_file(
            path_or_fileobj=str(local),
            path_in_repo=remote,
            repo_id=REPO,
            repo_type="dataset",
            token=TOKEN,
        )
        state[remote] = sig
        changed.append(remote)
    return changed


if __name__ == "__main__":
    import sys

    if not REPO or not TOKEN:
        raise SystemExit("HF_DATASET_REPO y HF_TOKEN son obligatorios")
    action = sys.argv[1] if len(sys.argv) > 1 else "push"
    acciones = {"pull": pull, "apply": apply, "push": push}
    if action not in acciones:
        raise SystemExit(f"Acción desconocida: {action} (usa pull, apply o push)")
    acciones[action]()
