//! Optimizacion de fotos al guardarlas.
//!
//! Las fotos originales de movil llegan a 4000 px y varios MB, y se sirven tal cual en
//! cada visita: guardarlas reducidas y recomprimidas es el mayor ahorro de ancho de
//! banda en Render. En la tienda la foto mas grande se ve a ~440 px CSS (la ficha) y
//! las tarjetas a ~350-400 px, asi que 720 px de lado dan ~1,6-2x (retina) en ambos
//! sitios sin que se note la bajada. Las fotos opacas se guardan en el formato que
//! menos pese entre JPEG q78 y WebP con perdida q70 (el WebP suele ganar ~25%
//! en fotos reales); las que tienen transparencia se quedan en WebP sin perdida.

use image::{codecs::{jpeg::JpegEncoder, webp::WebPEncoder}, imageops::FilterType, ExtendedColorType};
use image_webp::{ColorType as WebpColor, EncoderParams, WebPEncoder as WebpEncoderVP8};

/// Lado maximo de las fotos guardadas y calidades de salida.
const MAX_LADO: u32 = 720;
const CALIDAD_JPEG: u8 = 78;
// WebP q70 medido sobre el catalogo real: ~25% mas pequeno que JPEG q78 con
// calidad perceptual equivalente o mejor (WebP codifica mas efficient por bit).
const CALIDAD_WEBP: u8 = 70;

/// Foto lista para escribir en disco, con su tipo y extension definitivos.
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

fn extension_de(content_type: &str) -> &'static str {
    match content_type { "image/jpeg" => "jpg", "image/png" => "png", _ => "webp" }
}

/// Reduce y recomprime; `None` si no merece la pena (ver `preparar`).
fn optimizar(original: &[u8], content_type: &str) -> Option<FotoGuardada> {
    let imagen = image::load_from_memory(original).ok()?;
    let imagen = reducir(imagen);
    let (bytes, tipo) = if imagen.color().has_alpha() && matches!(content_type, "image/png" | "image/webp") {
        let rgba = imagen.to_rgba8();
        let mut buf = Vec::new();
        WebPEncoder::new_lossless(&mut buf)
            .encode(rgba.as_raw(), rgba.width(), rgba.height(), ExtendedColorType::Rgba8)
            .ok()?;
        (buf, "image/webp")
    } else {
        let rgb = imagen.to_rgb8();
        let mut jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut jpeg, CALIDAD_JPEG)
            .encode(&rgb, rgb.width(), rgb.height(), ExtendedColorType::Rgb8)
            .ok()?;
        // WebP con perdida via `image-webp` (la fachada `image` solo expone WebP sin
        // perdida). Se compara con el JPEG y gana el que pese menos.
        let webp = webp_lossy(&rgb, CALIDAD_WEBP);
        match webp {
            Some(w) if w.len() < jpeg.len() => (w, "image/webp"),
            _ => (jpeg, "image/jpeg"),
        }
    };
    if bytes.len() >= original.len() { return None; }
    Some(FotoGuardada { bytes, content_type: tipo, extension: extension_de(tipo) })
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

/// Baja el lado mayor hasta `MAX_LADO` conservando el aspecto; si ya cabe, no toca nada.
fn reducir(imagen: image::DynamicImage) -> image::DynamicImage {
    let (ancho, alto) = (imagen.width(), imagen.height());
    if ancho.max(alto) <= MAX_LADO { return imagen; }
    let escala = MAX_LADO as f32 / ancho.max(alto) as f32;
    let nuevo_ancho = (ancho as f32 * escala).round().max(1.0) as u32;
    let nuevo_alto = (alto as f32 * escala).round().max(1.0) as u32;
    imagen.resize(nuevo_ancho, nuevo_alto, FilterType::Lanczos3)
}

#[cfg(test)]
mod tests {
    use super::{optimizar, FotoGuardada, MAX_LADO};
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
