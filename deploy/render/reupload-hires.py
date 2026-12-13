#!/usr/bin/env python3
"""Re-sube las fotos ORIGINALES del servicio viejo al nuevo para que la foto
principal quede a 1200 px (MAX_LADO). La miniatura de 600 px no cambia: la
ficha y el zoom ganan resolucion, el catalogo sigue igual de ligero.

Por cada producto del servicio NUEVO busca la foto equivalente en el VIEJO
(mismo producto + sortOrder), descarga el archivo original que el viejo aun
sirve y lo vuelve a subir por la API de admin del nuevo. Conserva altText,
variantId y el orden de la galeria.

El servicio VIEJO tiene que seguir vivo mientras corre el script: de ahi
salen los originales. Despues de terminarlo se puede suspender/borrar.

Uso:
  ADMIN_PASSWORD=... python3 deploy/render/reupload-hires.py \
      --old https://jenny-clothing.onrender.com \
      --new https://jenny-clothing-e511.onrender.com [--dry-run]

Es reanudable: guarda el progreso en .reupload-hires.progress.json junto al
script; si se corta, se vuelve a lanzar y continua donde quedo.
"""
import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

AQUI = Path(__file__).resolve().parent
PROGRESS = AQUI / ".reupload-hires.progress.json"
MAGIAS = (b"\xff\xd8\xff", b"\x89PNG", b"RIFF", b"GIF8", b"BM")


def pedir(base, ruta, token=None, datos=None, ctype="application/json", timeout=120, metodo=None):
    req = urllib.request.Request(base.rstrip("/") + ruta, data=datos, method=metodo)
    req.add_header("Accept", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    if datos is not None:
        req.add_header("Content-Type", ctype)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            cuerpo = r.read()
            return r.status, (json.loads(cuerpo) if cuerpo else None)
    except urllib.error.HTTPError as e:
        detalle = e.read()[:300]
        raise RuntimeError(f"HTTP {e.code} en {ruta}: {detalle!r}") from e


def login(base, password):
    status, data = pedir(base, "/api/auth/login",
                         datos=json.dumps({"password": password}).encode())
    if status != 200 or not data or "token" not in data:
        raise RuntimeError(f"Login fallido en {base}: {data}")
    return data["token"]


def admin_products(base, token):
    status, data = pedir(base, "/api/admin/products", token=token)
    if status != 200 or not isinstance(data, list):
        raise RuntimeError(f"No se pudo listar productos en {base}: {data}")
    return data


def descargar(url, timeout=180):
    with urllib.request.urlopen(urllib.request.Request(url), timeout=timeout) as r:
        return r.read()


def multipart(fields, filename, data):
    b = f"----jh{uuid.uuid4().hex}"
    cuerpo = b""
    for nombre, valor in fields:
        cuerpo += f'--{b}\r\nContent-Disposition: form-data; name="{nombre}"\r\n\r\n{valor}\r\n'.encode()
    cuerpo += (f'--{b}\r\nContent-Disposition: form-data; name="file"; '
               f'filename="{filename}"\r\nContent-Type: application/octet-stream\r\n\r\n').encode()
    cuerpo += data + f"\r\n--{b}--\r\n".encode()
    return cuerpo, f"multipart/form-data; boundary={b}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--old", default="https://jenny-clothing.onrender.com")
    ap.add_argument("--new", default="https://jenny-clothing-e511.onrender.com")
    ap.add_argument("--dry-run", action="store_true", help="solo empareja y reporta, sin tocar nada")
    args = ap.parse_args()

    password = os.environ.get("ADMIN_PASSWORD", "")
    if not password:
        sys.exit("Falta ADMIN_PASSWORD (la contrasena del panel admin).")

    progreso = json.loads(PROGRESS.read_text()) if PROGRESS.exists() else {"hechos": []}
    hechos = set(progreso["hechos"])

    print("Entrando al admin de ambos servicios...")
    token_new = login(args.new, password)
    token_old = login(args.old, password)

    nuevos = admin_products(args.new, token_new)
    viejos = {(p["id"], i["sortOrder"]): i["url"]
              for p in admin_products(args.old, token_old) for i in p.get("images", [])}

    emparejadas = sum(1 for p in nuevos for i in p.get("images", [])
                      if (p["id"], i["sortOrder"]) in viejos)
    print(f"{emparejadas} fotos con original disponible en el servicio viejo "
          f"({len(hechos)} ya hechas en pasadas anteriores)")

    if args.dry_run:
        n = 0
        for p in nuevos:
            for i in sorted(p.get("images", []), key=lambda x: x["sortOrder"]):
                if (p["id"], i["sortOrder"]) in viejos:
                    print(f"  {p['name'][:42]:44} sort={i['sortOrder']} <- {viejos[(p['id'], i['sortOrder'])].rsplit('/', 1)[-1]}")
                    n += 1
                    if n >= 15:
                        return
        return

    ok = fallos = 0
    for p in nuevos:
        slots = sorted(p.get("images", []), key=lambda i: i["sortOrder"])
        # slots -> (img actual, url vieja o None, bytes originales o None)
        plan = []
        for img in slots:
            url_vieja = viejos.get((p["id"], img["sortOrder"]))
            marca = f"{p['id']}:{img['sortOrder']}:{url_vieja}" if url_vieja else ""
            if not url_vieja or marca in hechos:
                plan.append((img, None, None, marca))
                continue
            try:
                datos = descargar(url_vieja)
                if len(datos) < 1000 or not any(datos.startswith(m) for m in MAGIAS):
                    raise RuntimeError(f"no parece imagen valida ({len(datos)} B)")
                plan.append((img, url_vieja, datos, marca))
            except Exception as e:
                print(f"  AVISO {p['name'][:35]} foto {img['sortOrder']}: sin original: {e}")
                fallos += 1
                plan.append((img, None, None, marca))

        pendientes = [x for x in plan if x[2] is not None]
        if not pendientes:
            continue

        # Borra las que se van a resubir y sube los originales en orden.
        for img, _, _, _ in pendientes:
            try:
                pedir(args.new, f"/api/admin/products/{p['id']}/images/{img['id']}",
                      token=token_new, metodo="DELETE", timeout=60)
            except Exception as e:
                print(f"  AVISO no se pudo borrar foto vieja de {p['name'][:30]}: {e}")
            time.sleep(0.2)

        ids_por_slot = {}   # indice en `slots` -> id nuevo
        for pos, (img, url_vieja, datos, marca) in enumerate(plan):
            if datos is None:
                continue
            nombre = url_vieja.rsplit("/", 1)[-1]
            campos = [("altText", img.get("altText") or "")]
            if img.get("variantId"):
                campos.append(("variantId", img["variantId"]))
            cuerpo, ctype = multipart(campos, nombre, datos)
            try:
                status, resp = pedir(args.new, f"/api/admin/products/{p['id']}/images",
                                     token=token_new, datos=cuerpo, ctype=ctype, timeout=600)
            except RuntimeError as e:
                print(f"  FALLO subida {p['name'][:35]} foto {img['sortOrder']}: {e}")
                fallos += 1
                continue
            if status == 201 and resp and "id" in resp:
                ids_por_slot[pos] = resp["id"]
                hechos.add(marca)
                ok += 1
                print(f"  OK {p['name'][:38]:40} foto {img['sortOrder']} ({len(datos)//1024} KB)")
            else:
                fallos += 1
                print(f"  FALLO subida {p['name'][:35]} foto {img['sortOrder']}: {resp}")
            time.sleep(0.5)

        # Recoloca la galeria: cada slot conserva su imagen actual salvo las
        # recien subidas, que ocupan la misma posicion.
        try:
            _, actual = pedir(args.new, "/api/admin/products", token=token_new)
            prod = next((x for x in actual if x["id"] == p["id"]), None)
            if prod:
                ids_actuales = {i["id"] for i in prod["images"]}
                orden = []
                for pos, (img, _, _, _) in enumerate(plan):
                    if pos in ids_por_slot:
                        orden.append(ids_por_slot[pos])
                    elif img["id"] in ids_actuales:
                        orden.append(img["id"])
                if orden and set(orden) == ids_actuales:
                    pedir(args.new, f"/api/admin/products/{p['id']}/images",
                          token=token_new, datos=json.dumps({"ids": orden}).encode(),
                          metodo="PATCH", timeout=60)
                elif orden:
                    print(f"  AVISO orden de {p['name'][:30]} no cuadra ({len(orden)} vs {len(ids_actuales)} fotos); revisar a mano")
        except Exception as e:
            print(f"  AVISO no se pudo recolocar la galeria de {p['name'][:30]}: {e}")

    progreso["hechos"] = sorted(hechos)
    PROGRESS.write_text(json.dumps(progreso, indent=1))
    print(f"\nListo: {ok} fotos resubidas, {fallos} fallos/skips. Progreso en {PROGRESS}")


if __name__ == "__main__":
    main()
