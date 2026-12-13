# Despliegue en Render free + dataset de Hugging Face

Render ejecuta el mismo Docker (React + Rust) sin tarjeta en el plan free. Como el
disco de Render es efímero y el servicio duerme, `hf_sync.py` guarda `jenny.db` y
`uploads/` en un dataset privado de HF y los restaura al arrancar.

## Preparado aquí

- `render.yaml` en la raíz: define el servicio Docker, el plan free y los secrets.
- `prepare-render.sh`: genera `deploy/render/Dockerfile` desde el Dockerfile principal
  (puerto 10000, sin HEALTHCHECK interno, con `hf_sync.py` y `entrypoint.sh`).
- `init-hf-dataset.sh`: crea el dataset privado en HF.
- `.env.example`: plantilla con usuario, dataset y secretos.

## Pasos

1. **Revoca el token anterior** en <https://huggingface.co/settings/tokens> y crea uno nuevo **Write**.
2. Genera los secretos (o reutiliza `deploy/huggingface/.admin_password`):

   ```bash
   cd deploy/render
   cp .env.example .env
   # edita .env: pega el token NUEVO, ADMIN_PASSWORD_HASH y AUTH_SIGNING_KEY
   ./init-hf-dataset.sh
   ```

3. Genera el Dockerfile y sube el repo a GitHub:

   ```bash
   ./prepare-render.sh
   cd ../..
   git add render.yaml deploy/render deploy/huggingface/hf_sync.py deploy/huggingface/entrypoint.sh
   git commit -m "deploy: render free con persistencia en HF"
   git push origin recuperacion
   ```

4. En Render: **New → Blueprint** → selecciona el repo y la rama `recuperacion`.
   Render leerá `render.yaml` y te pedirá tres valores:
   - `ADMIN_PASSWORD_HASH`
   - `AUTH_SIGNING_KEY`
   - `HF_TOKEN` (el nuevo)

5. URL final: `https://jenny-clothing.onrender.com`.

## Funcionamiento

- Render define `PORT=10000`; el backend ya lee esa variable.
- `render.yaml` usa `healthCheckPath: /api/health`.
- Al arrancar, `entrypoint.sh` levanta la API de inmediato (Render exige el puerto
  abierto cuanto antes), descarga el dataset a una carpeta aparte, lo aplica con
  la API parada y la reinicia. Cada 60 s se hace `push` al dataset privado.
- Ahorro de ancho de banda (cuota de 5 GB/mes del plan free): la API sirve las
  respuestas de texto (HTML/JS/CSS/JSON) con Brotli (y gzip si el cliente no acepta
  Brotli), y las fotos que se suben desde el panel se guardan ya optimizadas —máx.
  720 px, JPEG q78 o WebP sin pérdida si tienen transparencia
  (`Backend-Rust/src/imagen.rs`)—. Medido en local: el JS pasa de ~432 KB a ~126 KB
  con gzip (algo menos con Brotli) y una foto de movil de ~3,9 MB se guarda en
  ~0,5 MB. Las fotos guardadas antes de este cambio conservan su peso hasta que se
  vuelven a subir desde el panel.

## Mantener el servicio despierto (temporal)

Un servicio free de Render se duerme tras ~15 min sin tráfico HTTP entrante.
Para mantenerlo despierto se hace ping desde fuera cada 10 min:

- **Pinger principal: [cron-job.org](https://cron-job.org)** (gratuito, sin
  tarjeta). Crear un job con:
  - URL: `https://jenny-clothing.onrender.com/api/health`
  - Método: GET (respuesta mínima, sin cuerpo necesario)
  - Programación: cada 10 minutos (`*/10 * * * *`)
  - Notificaciones por email activadas
  - Nota: cron-job.org corta cada ejecución a los 30 s. Si el servicio está
    dormido tardará ~1 min en despertar, así que ese primer ping puede figurar
    como timeout/error en su historial; la petición igualmente lo despierta y
    el siguiente ping (10 min después) ya responde en segundos. Que aparezca
    un timeout aislado en el primer arranque no significa que no funcione.
- **GitHub Actions NO sirve como pinger periódico**: su `schedule` no garantiza
  la hora de arranque y en este repo corrió ~1 vez al día entre el 10 y el
  13-dic-2026 pese al cron `*/10`. El workflow `keepalive.yml` queda solo como
  disparo manual (`workflow_dispatch`, con `curl --max-time 90` para el
  arranque en frío).
- Un ping desde dentro del propio contenedor tampoco vale: al dormirse,
  Render mata el proceso y su temporizador con él.
- **Coste**: un servicio despierto 24/7 consume ~720–744 de las 750 horas free
  mensuales de Render. Es una medida temporal: revisar el consumo a fin de mes
  y decidir entre seguir en free o pasar a un plan de pago (sin *spin-down*).

Verificación: el historial de cron-job.org no debe tener huecos > 15 min y en
los logs de Render no debe aparecer ningún *spin-down* entre peticiones.

## Avisos

- Plan free: el servicio se duerme tras ~15 min sin tráfico; la primera visita tarda.
- El dataset de HF es privado; el token viaja como *secret* de Render, no al repo.
- Si cambias el código, ejecuta `./prepare-render.sh`, haz commit y push; Render reconstruye.
- No se usa Azure ni Oracle.
