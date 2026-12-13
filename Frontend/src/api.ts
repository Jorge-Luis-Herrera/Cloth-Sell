/**
 * Base de la API. Vacia = mismo origen (el despliegue normal en Render, donde
 * la API y el frontend los sirve el mismo contenedor). Se fija en tiempo de
 * build (`VITE_API_BASE_URL`) solo para el despliegue estatico en Hugging
 * Face durante eventos: ahi el frontend vive en HF y la API sigue en Render.
 */
const API_BASE = ((import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '').replace(/\/$/, '');

export type Variant = { id: string; size: string; color: string; sku?: string; price: number; priceOverride?: number | null; isActive: boolean };
export type ProductImage = { id: string; url: string; thumbUrl?: string | null; altText: string; variantId?: string | null };

/**
 * URL para sitios pequeños (tarjeta del catalogo, carrito, tira premium, panel):
 * la miniatura de 600 px si la foto la tiene; si no, la principal —exacto para las
 * fotos subidas antes de guardar miniatura—. La ficha y el zoom usan siempre `url`.
 */
export const urlMiniatura = (imagen: ProductImage): string => imagen.thumbUrl ?? imagen.url;

/** Una fibra de la composicion, con su porcentaje. Suman 100. */
export type PremiumComposition = { fiber: string; percent: number };
/** Un ensayo de laboratorio tal como lo declara el fabricante. `method` es la norma
 *  (por ejemplo "UNE-EN ISO 13934-1") y `result` el valor medido. */
export type PremiumTest = { name: string; method: string; result: string };
/** Ficha tecnica de una prenda de la serie premium. */
export type PremiumSpec = {
  tagline: string; composition: PremiumComposition[]; fabricWeightGsm: number | null; origin: string;
  care: string[]; tests: PremiumTest[]; story: string; limitedUnits: number | null;
};
/** Al escribir solo hace falta mandar lo que se rellena; el backend rellena el resto. */
export type PremiumInput = Partial<PremiumSpec>;

export type CatalogSession = { id: string; slug: string; name: string; description: string; sortOrder: number; visible: boolean; productCount: number; createdAt: string; updatedAt: string; backgroundImage?: string | null };
export type Product = { id: string; slug: string; name: string; description: string; basePrice: number; published: boolean; sessionId?: string | null; isPremium?: boolean; premiumRank?: number | null; premium?: PremiumSpec | null; createdAt: string; updatedAt: string; variants: Variant[]; images: ProductImage[] };
export type CartLine = { variant: Variant; product: Product; quantity: number };

export type OrderItem = { name: string; size: string; color: string; session?: string; unitPrice: number; quantity: number; lineTotal: number };
export type Order = { id: string; status: string; customerName: string; customerPhone: string; deliveryAddress: string; notes: string | null; total: number; createdAt: string; updatedAt: string; items: OrderItem[] };

export type ProductInput = { name: string; description?: string | null; basePrice: number; published: boolean; isPremium?: boolean; premiumRank?: number | null; premium?: PremiumInput | null };
export type VariantInput = { size: string; color: string; sku?: string | null; priceOverride?: number | null; isActive: boolean };
/** Estado del reproceso de fotos antiguas a WebP (segundo plano en el backend). */
export type Reproceso = { enCurso: boolean; procesadas: number; convertidas: number; omitidas: number; bytesAntes: number; bytesDespues: number };

/** Estados que acepta el backend. El orden es el del ciclo de vida del pedido. */
export const ORDER_STATUSES = ['Pending', 'Confirmed', 'Preparing', 'Shipped', 'Delivered', 'Cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const STATUS_LABELS: Record<OrderStatus, string> = {
  Pending: 'Recibido',
  Confirmed: 'Confirmado',
  Preparing: 'En preparación',
  Shipped: 'Enviado',
  Delivered: 'Entregado',
  Cancelled: 'Cancelado',
};

/** Tallas y colores sugeridos al crear un producto de ropa. */
export const SUGGESTED_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Única'];
export const SUGGESTED_COLORS = ['Negro', 'Blanco', 'Beige', 'Gris', 'Azul', 'Rojo', 'Verde', 'Rosa', 'Marrón'];

/**
 * Moneda y locale de la tienda. Viven aqui para que la tienda y el panel no puedan divergir.
 * La tienda muestra USD directamente, sin conversion ni tipo de cambio.
 */
export const STORE_CURRENCY = 'USD';
export const STORE_LOCALE = 'en-US';

export type ProductPage = { items: Product[]; total: number; page: number; pageSize: number; hasMore?: boolean };

/** Filtros del catalogo publico. El backend pagina y filtra en SQL: filtrar en el navegador
 *  solo применaria a los productos de la pagina actual, no al catalogo entero. */
export type CatalogQuery = { search?: string; size?: string; color?: string; session?: string; tier?: 'normal' | 'premium'; page?: number; pageSize?: number };

const catalogQuery = (q: CatalogQuery = {}) => {
  const params = new URLSearchParams();
  if (q.search?.trim()) params.set('search', q.search.trim());
  if (q.size) params.set('size', q.size);
  if (q.color) params.set('color', q.color);
  if (q.session) params.set('session', q.session);
  if (q.tier) params.set('tier', q.tier);
  if (q.page && q.page > 1) params.set('page', String(q.page));
  if (q.pageSize) params.set('page_size', String(q.pageSize));
  const s = params.toString();
  return s ? `/api/products?${s}` : '/api/products';
};

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

/**
 * Saca un mensaje legible de un cuerpo de error del backend.
 *
 * El API devuelve `{ "request": "..." }` en los errores de validacion, `{ "error": "..." }` en el
 * login y texto plano en los rechazos de Axum (415, 422). Antes el panel enseñaba el JSON crudo.
 */
const mensajeDeError = (texto: string, estado: number) => {
  const limpio = texto.trim();
  if (!limpio) return `Error ${estado}`;
  try {
    const datos = JSON.parse(limpio) as { request?: string; error?: string; message?: string };
    return datos.request || datos.error || datos.message || limpio;
  } catch {
    return limpio;
  }
};

/**
 * Lee la respuesta de forma tolerante: 204 o cuerpo vacio -> null, si no, JSON.
 * Axum responde 200 con cuerpo vacio en algunas rutas y con `text/plain` en los errores
 * de deserializacion, asi que leer texto primero evita "Unexpected end of JSON input".
 */
const leer = async (response: Response) => {
  if (response.status === 204) return null;
  const text = await response.text();
  return text ? reescribirImagenes(JSON.parse(text)) : null;
};

/**
 * Base publica de las fotos cuando se sirven desde un CDN externo (dataset
 * publico de Hugging Face en el despliegue del evento). Se fija en tiempo
 * de build (`VITE_IMAGES_BASE_URL`); en el despliegue normal queda vacia y
 * las URLs de la API se usan tal cual (mismo origen). Esta reescritura en
 * el frontend permite mover las imagenes a HF sin tocar el servidor.
 */
const IMAGES_BASE = ((import.meta.env.VITE_IMAGES_BASE_URL as string | undefined) ?? '').replace(/\/$/, '');
const URL_DE_FOTO = /^https?:\/\/[^/]+\/uploads\/(.+)$/;

/** Cambia el origen de las URLs de foto en la respuesta, si hay CDN configurado. */
const reescribirImagenes = <T>(valor: T): T => {
  if (!IMAGES_BASE) return valor;
  if (typeof valor === 'string') {
    const m = URL_DE_FOTO.exec(valor);
    return (m ? `${IMAGES_BASE}/${m[1]}` : valor) as T;
  }
  if (Array.isArray(valor)) return valor.map(reescribirImagenes) as T;
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, reescribirImagenes(v)])) as T;
  }
  return valor;
};

/**
 * Envuelve fetch para las llamadas con cuerpo JSON.
 *
 * El `...init` va ANTES de `headers` a proposito: si fuera despues, el objeto `headers` que se construye
 * en la llamada se descartaria entero y solo llegaria `init.headers` (Authorization), sin Content-Type.
 * El navegador pondria entonces `text/plain` y el backend responderia 415 a todas las escrituras del panel.
 * Solo se anade Content-Type si hay cuerpo: en un GET o un DELETE sin cuerpo sobra y evita ruido.
 */
const json = async (path: string, init?: RequestInit) => {
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}), ...init?.headers } });
  if (!response.ok) throw new Error(mensajeDeError(await response.text(), response.status));
  return leer(response);
};

/** Avanza de la subida: porcentaje 0-100, o null si el navegador no sabe el total. */
export type ProgressHandler = (percent: number | null, loaded: number, total: number) => void;

/**
 * Subida de imagen con progreso real.
 *
 * Usa XMLHttpRequest y no fetch porque `fetch` no expone el progreso de subida: solo avisa al
 * terminar. Con XHR se puede pintar una barra con el porcentaje, que es justo lo que se pierde
 * con una foto de 3 MB en un movil.
 *
 * NO se fija Content-Type a proposito: si se pusiera, el `multipart/form-data` sin boundary
 * pisaria el que genera el navegador y el backend no reconoceria el fichero.
 */
const upload = (path: string, token: string, form: FormData, onProgress?: ProgressHandler) =>
  new Promise<unknown>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    if (onProgress) xhr.upload.onprogress = (e) => onProgress(e.lengthComputable ? Math.round((e.loaded / e.total) * 100) : null, e.loaded, e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(xhr.responseText ? JSON.parse(xhr.responseText) : null);
        } catch {
          resolve(null);
        }
      } else {
        reject(new Error(mensajeDeError(xhr.responseText, xhr.status)));
      }
    };
    xhr.onerror = () => reject(new Error('No se pudo conectar con el servidor.'));
    xhr.onabort = () => reject(new Error('Subida cancelada.'));
    xhr.send(form);
  });

export const api = {
  /** Filtros del catalogo publico. El backend pagina y filtra en SQL: filtrar en el navegador
   *  solo aplicaria a los productos de la pagina actual, no al catalogo entero. */
  products: (query: CatalogQuery = {}) => json(catalogQuery(query)),
  sessions: () => json('/api/sessions') as Promise<CatalogSession[]>,
  /** Serie premium, ya ordenada por curaduria. Va aparte del catalogo porque la portada la
   *  pinta antes y sin paginar. */
  premium: () => json('/api/premium'),
  login: (password: string) => json('/api/auth/login', { method: 'POST', body: JSON.stringify({ password }) }),
  order: (data: unknown) => json('/api/orders', { method: 'POST', body: JSON.stringify(data) }),

  adminProducts: (token: string) => json('/api/admin/products', { headers: auth(token) }),
  adminSessions: (token: string) => json('/api/admin/sessions', { headers: auth(token) }) as Promise<CatalogSession[]>,
  createSession: (token: string, data: { name: string; description?: string; slug?: string; sortOrder?: number; visible?: boolean }) => json('/api/admin/sessions', { method: 'POST', headers: auth(token), body: JSON.stringify(data) }),
  updateSession: (token: string, id: string, data: { name: string; description?: string; slug?: string; sortOrder?: number; visible?: boolean }) => json(`/api/admin/sessions/${id}`, { method: 'PUT', headers: auth(token), body: JSON.stringify(data) }),
  deleteSession: (token: string, id: string) => json(`/api/admin/sessions/${id}`, { method: 'DELETE', headers: auth(token) }),
  setProductSession: (token: string, productId: string, sessionId: string | null) => json(`/api/admin/products/${productId}/session`, { method: 'PATCH', headers: auth(token), body: JSON.stringify({ sessionId }) }),

  /** Foto de fondo de un boton de sesion. Sube la imagen y el backend la guarda en /uploads. */
  uploadSessionBackground: (token: string, sessionId: string, file: File, onProgress?: ProgressHandler) => {
    const form = new FormData();
    form.append('file', file);
    return upload(`/api/admin/sessions/${sessionId}/background`, token, form, onProgress);
  },
  deleteSessionBackground: (token: string, sessionId: string) => json(`/api/admin/sessions/${sessionId}/background`, { method: 'DELETE', headers: auth(token) }),
  createProduct: (token: string, data: ProductInput) => json('/api/admin/products', { method: 'POST', headers: auth(token), body: JSON.stringify(data) }),
  updateProduct: (token: string, id: string, data: ProductInput) => json(`/api/admin/products/${id}`, { method: 'PUT', headers: auth(token), body: JSON.stringify(data) }),
  deleteProduct: (token: string, id: string) => json(`/api/admin/products/${id}`, { method: 'DELETE', headers: auth(token) }),

  saveVariant: (token: string, productId: string, data: VariantInput) => json(`/api/admin/products/${productId}/variants`, { method: 'POST', headers: auth(token), body: JSON.stringify(data) }),
  updateVariant: (token: string, productId: string, variantId: string, data: VariantInput) => json(`/api/admin/products/${productId}/variants/${variantId}`, { method: 'PUT', headers: auth(token), body: JSON.stringify(data) }),
  deleteVariant: (token: string, productId: string, variantId: string) => json(`/api/admin/products/${productId}/variants/${variantId}`, { method: 'DELETE', headers: auth(token) }),

  uploadImage: (token: string, productId: string, file: File, altText = '', onProgress?: ProgressHandler, variantId?: string | null) => {
    const form = new FormData();
    form.append('file', file);
    if (altText) form.append('altText', altText);
    if (variantId) form.append('variantId', variantId);
    return upload(`/api/admin/products/${productId}/images`, token, form, onProgress);
  },
  deleteImage: (token: string, productId: string, imageId: string) => json(`/api/admin/products/${productId}/images/${imageId}`, { method: 'DELETE', headers: auth(token) }),
  /** Guarda el orden de la galeria. La primera foto de la lista es la portada. */
  reorderImages: (token: string, productId: string, ids: string[]) => json(`/api/admin/products/${productId}/images`, { method: 'PATCH', headers: auth(token), body: JSON.stringify({ ids }) }),
  /** Cambia el texto alternativo de una foto sin volver a subirla. */
  setImageAlt: (token: string, productId: string, imageId: string, altText: string) => json(`/api/admin/products/${productId}/images/${imageId}`, { method: 'PATCH', headers: auth(token), body: JSON.stringify({ altText }) }),
  /** Backfill: genera las miniaturas de 600 px que falten en las fotos ya subidas. */
  generateThumbs: (token: string) => json('/api/admin/images/generate-thumbs', { method: 'POST', headers: auth(token) }) as Promise<{ generadas: number; existentes: number; omitidas: number }>,
  /** Lanza el reproceso de las fotos ya subidas al formato mas pequeno (WebP), en segundo plano. */
  reprocessImages: (token: string) => json('/api/admin/images/reprocess', { method: 'POST', headers: auth(token) }) as Promise<Reproceso>,
  /** Estado del reproceso en curso (o del ultimo terminado). */
  reprocessStatus: (token: string) => json('/api/admin/images/reprocess', { headers: auth(token) }) as Promise<Reproceso>,

  adminOrders: (token: string) => json('/api/admin/orders', { headers: auth(token) }),
  setStatus: (token: string, id: string, status: string) => json(`/api/admin/orders/${id}/status`, { method: 'PATCH', headers: auth(token), body: JSON.stringify({ status }) }),
  deleteOrder: (token: string, id: string) => json(`/api/admin/orders/${id}`, { method: 'DELETE', headers: auth(token) }),
};