//! Optimizacion de fotos al guardarlas.
//!
//! Las fotos originales de movil llegan a 4000 px y varios MB, y se sirven tal cual en
//! cada visita: guardarlas reducidas y recomprimidas es el mayor ahorro de ancho de
//! banda en Render. La foto principal se guarda a 1200 px de lado —suficiente para la
//! ficha (~440 px CSS) y el zoom con nitidez en pantallas retina— y cada producto
//! guarda ademas una miniatura de 600 px para las tarjetas, que es donde se descarga
//! la mayoria de veces; ahi prima el peso, no la resolucion. Las fotos opacas se guardan en el formato que
//! menos pese entre JPEG y WebP con perdida; las que tienen transparencia se quedan
//! en WebP sin perdida. Las fotos de producto guardan ademas una miniatura de
//! 600 px para las tarjetas, que es donde se descarga la mayoria de veces; la
//! ficha y el zoom usan siempre la foto principal.

use image::{codecs::{jpeg::JpegEncoder, webp::WebPEncoder}, imageops::FilterType, ExtendedColorType};
use image_webp::{ColorType as WebpColor, EncoderParams, WebPEncoder as WebpEncoderVP8};

/// Lado maximo y calidades de salida de la foto principal y de su miniatura.
const MAX_LADO: u32 = 1200;
const CALIDAD_JPEG: u8 = 78;
// WebP q70 medido sobre el catalogo real: ~25% mas pequeno que JPEG q78 con
// calidad perceptual equivalente o mejor (WebP codifica mas efficient por bit).
const CALIDAD_WEBP: u8 = 70;
const MAX_LADO_MINIATURA: u32 = 600;
const CALIDAD_MINIATURA_JPEG: u8 = 72;

/// Foto lista para escribir en disco, con su tipo y extension definitivos.
#[derive(Clone)]
pub struct FotoGuardada {
    pub bytes: Vec<u8>,
    pub content_type: &'static str,
    pub extension: &'static str,
}

/// Prepara una foto para guardarla: la reduce a `MAX_LADO` px y la recomprime.
///
/// - Con transparencia (PNG/WebP): WebP sin perdida, para no estropear los bordes.
/// - El resto: el menor entre JPEG calidad 78 y WebP con perdida calidad 70 (aqui
///   esta casi todo el ahorro; las MPO de movil se decodifican como JPEG normal).
///
/// Si no se puede decodificar, o el resultado no pesa menos que el original, devuelve
/// la foto tal cual vino. El trabajo va a un hilo de bloqueo para no parar la API en
/// la instancia gratuita (0,1 CPU) mientras se decodifica una foto grande.
pub async fn preparar(bytes: Vec<u8>, content_type: &'static str) -> FotoGuardada {
    let copia = bytes.clone();
    match tokio::task::spawn_blocking(move || optimizar(&copia, content_type)).await {
        Ok(Some(foto)) => foto,
        _ => FotoGuardada { bytes, content_type, extension: extension_de(content_type) },
    }
}

/// Como `preparar`, pero genera tambien la miniatura de las tarjetas de producto.
/// Devuelve `(principal, Some(miniatura))` solo si la miniatura pesa menos que la
/// principal; en caso contrario `None` y quien llama usa la principal para todo.
pub async fn preparar_con_miniatura(bytes: Vec<u8>, content_type: &'static str) -> (FotoGuardada, Option<FotoGuardada>) {
    let copia = bytes.clone();
    match tokio::task::spawn_blocking(move || hacer_con_miniatura(&copia, content_type)).await {
        Ok(par) => par,
        _ => (FotoGuardada { bytes, content_type, extension: extension_de(content_type) }, None),
    }
}

/// Genera solo la miniatura a partir de la foto principal ya guardada en disco.
/// La usa el backfill del panel para las fotos subidas antes de que la subida
/// creara miniaturas; la miniatura sale en el formato de la principal (ver
/// `formato_miniatura`) para que la extension del fichero coincida con sus bytes.
pub async fn miniatura_de(bytes: Vec<u8>, content_type: String, extension: String) -> Option<FotoGuardada> {
    let formato = formato_de_extension(&extension)?;
    tokio::task::spawn_blocking(move || optimizar_con(&bytes, &content_type, MAX_LADO_MINIATURA, CALIDAD_MINIATURA_JPEG, formato))
        .await
        .ok()
        .flatten()
}

/// Re-codifica una foto ya guardada con las mismas reglas que al subirla (1200 px,
/// formato mas pequeno). La usa el reproceso de fotos antiguas; `None` si no
/// decodifica o el resultado no pesa menos, y la foto se queda como esta.
pub async fn reoptimizar(bytes: Vec<u8>, content_type: String) -> Option<FotoGuardada> {
    tokio::task::spawn_blocking(move || optimizar(&bytes, &content_type)).await.ok().flatten()
}

fn hacer_con_miniatura(original: &[u8], content_type: &'static str) -> (FotoGuardada, Option<FotoGuardada>) {
    let principal = optimizar(original, content_type)
        .unwrap_or_else(|| FotoGuardada { bytes: original.to_vec(), content_type, extension: extension_de(content_type) });
    // La miniatura se guarda como `<uuid>_thumb.<extension de la principal>`, asi que
    // se codifica forzada a ese formato: si la principal quedo sin optimizar en un
    // formato sin miniatura (un PNG ya pequeno), no hay miniatura y las tarjetas
    // usan la principal.
    let miniatura = formato_de_extension(principal.extension)
        .and_then(|f| optimizar_con(&principal.bytes, principal.content_type, MAX_LADO_MINIATURA, CALIDAD_MINIATURA_JPEG, f))
        .filter(|mini| mini.bytes.len() < principal.bytes.len());
    (principal, miniatura)
}

/// Formato de salida forzado por la extension del fichero; `None` si no tiene
/// miniatura (la extension y los bytes servidos tienen que coincidir).
fn formato_de_extension(extension: &str) -> Option<Formato> {
    match extension { "jpg" => Some(Formato::Jpeg), "webp" => Some(Formato::Webp), _ => None }
}

fn extension_de(content_type: &str) -> &'static str {
    match content_type { "image/jpeg" => "jpg", "image/png" => "png", _ => "webp" }
}

/// Reduce y recomprime a la foto principal; `None` si no merece la pena (ver `preparar`).
fn optimizar(original: &[u8], content_type: &str) -> Option<FotoGuardada> {
    optimizar_con(original, content_type, MAX_LADO, CALIDAD_JPEG, Formato::Auto)
}

/// Formato de salida: `Auto` elige el que menos pese entre JPEG y WebP con perdida
/// (foto principal); `Jpeg`/`Webp` lo fuerzan (miniatura, que debe coincidir con
/// la extension del fichero).
#[derive(Clone, Copy)]
enum Formato { Auto, Jpeg, Webp }

/// Como `optimizar` pero con lado, calidad JPEG y formato dados.
fn optimizar_con(original: &[u8], content_type: &str, max_lado: u32, calidad_jpeg: u8, formato: Formato) -> Option<FotoGuardada> {
    let imagen = image::load_from_memory(original).ok()?;
    let imagen = reducir(imagen, max_lado);
    let (bytes, tipo) = if imagen.color().has_alpha() && matches!(content_type, "image/png" | "image/webp") {
        let rgba = imagen.to_rgba8();
        let mut buf = Vec::new();
        WebPEncoder::new_lossless(&mut buf)
            .encode(rgba.as_raw(), rgba.width(), rgba.height(), ExtendedColorType::Rgba8)
            .ok()?;
        (buf, "image/webp")
    } else {
        let rgb = imagen.to_rgb8();
        let par = match formato {
            Formato::Jpeg => jpeg_codificado(&rgb, calidad_jpeg).map(|b| (b, "image/jpeg")),
            // WebP con perdida via `image-webp` (la fachada `image` solo expone WebP
            // sin perdida).
            Formato::Webp => webp_lossy(&rgb, CALIDAD_WEBP).map(|b| (b, "image/webp")),
            Formato::Auto => match (jpeg_codificado(&rgb, calidad_jpeg), webp_lossy(&rgb, CALIDAD_WEBP)) {
                (Some(j), Some(w)) if w.len() < j.len() => Some((w, "image/webp")),
                (Some(j), _) => Some((j, "image/jpeg")),
                (None, w) => w.map(|b| (b, "image/webp")),
            },
        };
        par?
    };
    if bytes.len() >= original.len() { return None; }
    Some(FotoGuardada { bytes, content_type: tipo, extension: extension_de(tipo) })
}

/// JPEG a la calidad dada; `None` si el encoder falla.
fn jpeg_codificado(rgb: &image::RgbImage, calidad: u8) -> Option<Vec<u8>> {
    let mut buf = Vec::new();
    JpegEncoder::new_with_quality(&mut buf, calidad)
        .encode(rgb.as_raw(), rgb.width(), rgb.height(), ExtendedColorType::Rgb8).ok()?;
    Some(buf)
}

/// WebP con perdida (VP8) a la calidad dada; `None` si el encoder falla.
fn webp_lossy(rgb: &image::RgbImage, calidad: u8) -> Option<Vec<u8>> {
    let mut buf = Vec::new();
    let mut params = EncoderParams::default();
    params.use_lossy = true;
    params.lossy_quality = calidad;
    let mut encoder = WebpEncoderVP8::new(&mut buf);
    encoder.set_params(params);
    encoder.encode(rgb.as_raw(), rgb.width(), rgb.height(), WebpColor::Rgb8).ok()?;
    Some(buf)
}

/// Baja el lado mayor hasta `max_lado` conservando el aspecto; si ya cabe, no toca nada.
fn reducir(imagen: image::DynamicImage, max_lado: u32) -> image::DynamicImage {
    let (ancho, alto) = (imagen.width(), imagen.height());
    if ancho.max(alto) <= max_lado { return imagen; }
    let escala = max_lado as f32 / ancho.max(alto) as f32;
    let nuevo_ancho = (ancho as f32 * escala).round().max(1.0) as u32;
    let nuevo_alto = (alto as f32 * escala).round().max(1.0) as u32;
    imagen.resize(nuevo_ancho, nuevo_alto, FilterType::Lanczos3)
}

#[cfg(test)]
mod tests {
    use super::{hacer_con_miniatura, optimizar, FotoGuardada, MAX_LADO, MAX_LADO_MINIATURA};
    use image::{codecs::jpeg::JpegEncoder, DynamicImage, GenericImageView};

    /// JPEG grande y ruidoso (como una foto de movil sin comprimir): debe salir mucho
    /// mas pequeno y con el lado mayor dentro del limite.
    #[test]
    fn reduce_una_foto_grande() {
        let imagen = DynamicImage::ImageRgb8(image::ImageBuffer::from_fn(1800, 1200, |x, y| {
            let v = ((x * 37 + y * 91 + ((x ^ y) % 251)) % 256) as u8;
            image::Rgb([v, (v ^ 0x5a) as u8, (255 - v) as u8])
        }));
        let mut original = Vec::new();
        JpegEncoder::new_with_quality(&mut original, 92).encode_image(&imagen).expect("codificar JPEG de prueba");

        let foto: FotoGuardada = optimizar(&original, "image/jpeg").expect("debe optimizar una foto grande");
        assert!(matches!(foto.content_type, "image/jpeg" | "image/webp"), "formato inesperado: {}", foto.content_type);
        assert!(foto.bytes.len() < original.len() / 2, "debe pesar menos de la mitad: {} vs {}", foto.bytes.len(), original.len());
        let reducida = image::load_from_memory(&foto.bytes).expect("el resultado debe ser una imagen valida");
        assert!(reducida.dimensions().0.max(reducida.dimensions().1) <= MAX_LADO);
    }

    /// La miniatura de una foto grande cabe en 600 px y pesa menos que la principal.
    #[test]
    fn genera_miniatura_para_tarjetas() {
        let imagen = DynamicImage::ImageRgb8(image::ImageBuffer::from_fn(1800, 1200, |x, y| {
            let v = ((x * 37 + y * 91 + ((x ^ y) % 251)) % 256) as u8;
            image::Rgb([v, (v ^ 0x5a) as u8, (255 - v) as u8])
        }));
        let mut original = Vec::new();
        JpegEncoder::new_with_quality(&mut original, 92).encode_image(&imagen).expect("codificar JPEG de prueba");

        let (principal, miniatura) = hacer_con_miniatura(&original, "image/jpeg");
        let miniatura = miniatura.expect("una foto grande debe tener miniatura");
        assert!(miniatura.bytes.len() < principal.bytes.len(), "la miniatura debe pesar menos que la principal");
        let mini = image::load_from_memory(&miniatura.bytes).expect("la miniatura debe ser una imagen valida");
        assert!(mini.dimensions().0.max(mini.dimensions().1) <= MAX_LADO_MINIATURA);
        let principal_img = image::load_from_memory(&principal.bytes).expect("la principal debe ser valida");
        assert!(principal_img.dimensions().0.max(principal_img.dimensions().1) <= MAX_LADO);
    }

    /// Una imagen con alfa se queda en WebP (o intacta si no ahorra); nunca debe romperse.
    #[test]
    fn respeta_imagenes_con_alfa() {
        let imagen = DynamicImage::new_rgba8(120, 90);
        let mut original = Vec::new();
        imagen.write_to(&mut std::io::Cursor::new(&mut original), image::ImageFormat::Png).expect("codificar PNG de prueba");

        if let Some(foto) = optimizar(&original, "image/png") {
            assert_eq!(foto.content_type, "image/webp");
            assert!(foto.bytes.len() < original.len());
            let salida = image::load_from_memory(&foto.bytes).expect("el WebP debe ser valido");
            assert_eq!(salida.dimensions(), (120, 90));
        }
    }

    #[test]
    fn ignora_bytes_que_no_son_imagen() {
        assert!(optimizar(b"esto no es una imagen", "image/jpeg").is_none());
    }
}
