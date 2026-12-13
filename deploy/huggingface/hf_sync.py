#!/usr/bin/env python3
"""Sincroniza la base SQLite y las fotos con un dataset privado de Hugging Face.

Pasos separados a propósito: `pull` descarga el dataset a una carpeta
temporal, `apply` lo copia encima de los datos reales (con la API parada) y
`push` sube los cambios. El arranque rápido usa la variante por piezas:
`pull-db` + `apply-db` (solo la DB, segundos) y después `pull-uploads` +
`apply-uploads` (las fotos, con la API ya sirviendo el catálogo). Así el
arranque del servicio no depende de cuánto tarde la descarga de las fotos.
"""
import hashlib
import json
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path

from huggingface_hub import HfApi, hf_hub_download, snapshot_download

REPO = os.environ.get("HF_DATASET_REPO", "")
TOKEN = os.environ.get("HF_TOKEN", "")
# Dataset PUBLICO opcional donde publicar tambien las fotos (CDN de HF):
# permite servir las imagenes desde HF (egreso gratis) y reservar el
# ancho de banda de Render para la API. Vacio = no publicar copia publica.
# `HF_IMAGES_TOKEN` es el token con escritura en ESE dataset (puede ser de
# la organizacion propietaria, distinto del token de la DB): si se omite
# se usa TOKEN, el de siempre.
PUBLIC_IMAGES_REPO = os.environ.get("HF_IMAGES_PUBLIC_REPO", "")
PUBLIC_IMAGES_TOKEN = os.environ.get("HF_IMAGES_TOKEN", "") or TOKEN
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


def _leer_state() -> dict:
    if not STATE.exists():
        return {}
    try:
        return json.loads(STATE.read_text())
    except (json.JSONDecodeError, OSError):
        return {}


def _guardar_state(state: dict) -> None:
    STATE.write_text(json.dumps(state))


def _contar_productos(db: Path):
    """Productos que hay en una copia de la DB; None si no se puede leer."""
    try:
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
        n = con.execute("SELECT COUNT(*) FROM products").fetchone()[0]
        con.close()
        return n
    except sqlite3.Error as e:
        print(f"no se pudo contar productos en {db}: {e}", flush=True)
        return None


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


def pull_db() -> None:
    """Descarga SOLO data/jenny.db a RESTORE y la anota en el estado.

    Es el arranque rápido: la DB es un fichero pequeño, mientras que las
    fotos (cientos) tardan minutos con la caché fría y no deben retrasar
    que el catálogo vuelva a existir. Si el dataset todavía no tiene DB
    (primer arranque), no es un error: el estado queda sin esa clave y
    `apply_db` no toca nada; el primer `push` hará el bootstrap.
    """
    if "data/jenny.db" not in _remotos():
        state = _leer_state()
        state.pop("data/jenny.db", None)
        _guardar_state(state)
        print("el dataset aun no tiene data/jenny.db (bootstrap)", flush=True)
        return
    destino = RESTORE / "data" / "jenny.db"
    origen = Path(hf_hub_download(REPO, "data/jenny.db", repo_type="dataset", token=TOKEN))
    _copiar(origen, destino)
    state = _leer_state()
    state["data/jenny.db"] = digest(destino)
    _guardar_state(state)
    print("descargada solo la DB (data/jenny.db)", flush=True)


def pull_uploads() -> None:
    """Descarga uploads/* a RESTORE sin tocar la entrada de la DB en el estado."""
    remotos = [r for r in _remotos() if r.startswith("uploads/")]
    state = _leer_state()
    if remotos:
        snapshot = Path(snapshot_download(
            REPO, repo_type="dataset", token=TOKEN,
            allow_patterns=remotos, max_workers=8,
        ))
        for remote in remotos:
            origen = snapshot / remote
            if not origen.is_file():
                continue
            destino = RESTORE / remote
            _copiar(origen, destino)
            state[remote] = digest(destino)
        print(f"descargadas {len(remotos)} fotos a la carpeta de restauracion", flush=True)
    _guardar_state(state)


def apply(solo_db: bool = False) -> None:
    """Copia lo descargado encima de /app/data y /app/uploads. La API debe
    estar parada: aquí se sustituye la base de datos abierta. Con
    solo_db=True aplica únicamente data/jenny.db (arranque rápido)."""
    if not STATE.exists():
        raise SystemExit("No hay restauración descargada que aplicar")
    state = json.loads(STATE.read_text())
    if solo_db:
        state = {k: v for k, v in state.items() if k == "data/jenny.db"}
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
    if not solo_db:
        shutil.rmtree(RESTORE, ignore_errors=True)


def apply_uploads() -> None:
    """Copia las fotos descargadas a /app/uploads SIN parar la API: cada
    fichero se sustituye de forma atómica (renombrado), así que un lector
    concurrente ve el fichero viejo o el nuevo, nunca uno a medias. Las
    fotos no se referencian desde la DB abierta, no hay journal en juego."""
    state = _leer_state()
    UPLOADS.mkdir(parents=True, exist_ok=True)
    UPLOADS.chmod(0o775)
    n = 0
    for remote in state:
        if not remote.startswith("uploads/"):
            continue
        origen = RESTORE / remote
        if not origen.is_file():
            continue
        _copiar(origen, APP / remote)
        n += 1
    shutil.rmtree(RESTORE / "uploads", ignore_errors=True)
    print(f"aplicadas {n} fotos (API en marcha)", flush=True)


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
            # Guarda anti-borrado: si el dataset ya tenía una DB buena
            # (consta en el estado de la restauración) y la copia local
            # tiene 0 productos (o no se puede leer), subirla borraría el
            # catálogo entero. Se salta la DB; las fotos sí se sincronizan.
            # En el bootstrap (el dataset no tenía DB) sí se sube tal cual.
            # Caso legitimo raro: vaciar la tienda borrando TODOS los
            # productos no se sincroniza; habria que hacerlo a mano.
            n_productos = _contar_productos(backup)
            if state.get("data/jenny.db") is not None and not n_productos:
                print("GUARDA: la DB local tiene 0 productos y el dataset ya "
                      "tenia copia; NO se sube jenny.db", flush=True)
                changed = []
            else:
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
        if PUBLIC_IMAGES_REPO and remote.startswith("uploads/"):
            try:
                api.upload_file(
                    path_or_fileobj=str(local),
                    path_in_repo=remote.removeprefix("uploads/"),
                    repo_id=PUBLIC_IMAGES_REPO,
                    repo_type="dataset",
                    token=PUBLIC_IMAGES_TOKEN,
                )
            except Exception as e:
                print(f"AVISO: no se pudo publicar {remote} en el dataset "
                      f"publico de imagenes: {e}", flush=True)
    return changed


if __name__ == "__main__":
    import sys

    if not REPO or not TOKEN:
        raise SystemExit("HF_DATASET_REPO y HF_TOKEN son obligatorios")
    action = sys.argv[1] if len(sys.argv) > 1 else "push"
    acciones = {
        "pull": pull, "apply": apply, "push": push,
        "pull-db": pull_db, "pull-uploads": pull_uploads,
        "apply-db": lambda: apply(solo_db=True), "apply-uploads": apply_uploads,
    }
    if action not in acciones:
        raise SystemExit(f"Acción desconocida: {action} (usa pull, apply o push)")
    acciones[action]()
