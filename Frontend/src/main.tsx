import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button, createLightTheme, Field, FluentProvider, Input, Select, Spinner, Tab, TabList, Textarea, Toaster, useId, useToastController, Toast, ToastTitle, type BrandVariants } from '@fluentui/react-components';
import { STORE_CURRENCY, STORE_LOCALE, api, urlMiniatura, CartLine, CatalogSession, Order, Product, ProductImage, Variant } from './api';
import { AdminApp } from './admin/AdminApp';
import { ChristmasDecor } from './ChristmasDecor';
import { XmasOrnament } from './XmasOrnament';
import { PremiumSection } from './PremiumSection';
import { InstagramPromo } from './InstagramPromo';
import './styles.css';

const money = (value: number) => new Intl.NumberFormat(STORE_LOCALE, { style: 'currency', currency: STORE_CURRENCY }).format(value);
const readCart = (): CartLine[] => { try { return JSON.parse(localStorage.getItem('jenny-cart') || '[]'); } catch { return []; } };

/** Datos del cliente para el checkout: se recuerdan entre pedidos para no reescribirlos cada vez. */
type DatosCliente = { name: string; phone: string; address: string; notes: string };
const DATOS_CLIENTE_KEY = 'jenny-datos-cliente';
const readDatosCliente = (): DatosCliente | null => { try { const d = JSON.parse(localStorage.getItem(DATOS_CLIENTE_KEY) || 'null'); return d && typeof d.name === 'string' ? d as DatosCliente : null; } catch { return null; } };

/** WhatsApp de la tienda: al confirmar pedido se manda el resumen por aqui.
 *  Se usa el número de la mamá con código de país (+53 52970724). Para Jeni: 5350722776.
 *  Se puede cambiar por `VITE_WHATSAPP_NUMBER` sin tocar código. */
const WHATSAPP_NUMBER = import.meta.env.VITE_WHATSAPP_NUMBER || '5352970724';

/** Tema Fluent de la marca: rampa carmelita para que los botones y focos de Fluent
 *  dejen de salir azules y usen el chocolate de JEN STUDIO. */
const jennyBrand: BrandVariants = {
  10: '#2a180d',
  20: '#351f13',
  30: '#402619',
  40: '#4a2d1f',
  50: '#563725',
  60: '#5c3b29',
  70: '#5f3e2b',
  80: '#62402D',
  90: '#7a5540',
  100: '#8f6a53',
  110: '#a37e66',
  120: '#b8937b',
  130: '#cba992',
  140: '#ddc2ad',
  150: '#eedccb',
  160: '#faf0e6',
};
const jennyTheme = {
  ...createLightTheme(jennyBrand),
  fontFamilyBase: "'Playfair Display', Georgia, serif",
  fontFamilyMonospace: "'Playfair Display', Georgia, serif",
  fontFamilyNumeric: "'Playfair Display', Georgia, serif",
};

/** Perfil de Instagram de la tienda. Se puede cambiar con VITE_INSTAGRAM_URL
 *  sin tocar el componente; mientras no se confirme el usuario, lleva a Instagram. */
const INSTAGRAM_URL = import.meta.env.VITE_INSTAGRAM_URL || 'https://www.instagram.com/jen_studio_oficial?cnvx=MXVmNjl3MW9iYWFmOQ%3D%3D&utm_source=qr';

/** Texto del mensaje de WhatsApp con el pedido ya creado (lo que le llega a la tienda).
 *  Se protege `items`: en respuestas parciales puede faltar y no debe tumbar la página. */
const mensajeWhatsapp = (order: Order) => {
  const lineas = (order.items ?? []).map(it => `• ${it.quantity} × ${it.name}${it.session ? ` [${it.session}]` : ''} (${it.size} / ${it.color}) — ${money(it.lineTotal)}`).join('\n');
  return `¡Hola Jen-Studio! 🛍️ Confirmo el pedido #${order.id.slice(0, 8)}\n\n${lineas}\n\nTotal: ${money(order.total)}\n\n👤 ${order.customerName}\n📞 ${order.customerPhone}\n📍 ${order.deliveryAddress}${order.notes ? `\n📝 ${order.notes}` : ''}`;
};

/** Versión corta del mensaje: `wa.me` NO acepta URLs muy largas y, si se pasa,
 *  abre el chat VACÍO. En ese caso mandamos este resumen. */
const mensajeCorto = (order: Order) => {
  const n = (order.items ?? []).length;
  const recogida = order.deliveryAddress === 'Recogida en el local' ? ' · Recogida en el local' : '';
  return `¡Hola Jen-Studio! 🛍️ Confirmo el pedido #${order.id.slice(0, 8)} (${n} ${n === 1 ? 'prenda' : 'prendas'}). Total: ${money(order.total)}${recogida}. 👤 ${order.customerName} · 📞 ${order.customerPhone}`;
};

const PAGE_SIZE = 12;

/** Tarjeta del catálogo hecha a mano (sin el <Card> de Fluent, que imponía su
 *  propio border-radius de 4px y dejaba las esquinas puntiagudas). Es puro React +
 *  CSS: esquinas redondeadas, sombra suave, imagen que hace zoom al pasar el ratón
 *  y las imágenes en `loading="lazy"` para no perder velocidad de carga. */
function ProductCard({ product, variant, activeVariantId, onOpen, onSelectVariant, onAdd, indice }: {
  product: Product; variant?: Variant; activeVariantId?: string;
  onOpen: () => void; onSelectVariant: (id: string) => void; onAdd: () => void; indice: number;
}) {
  const disponible = Boolean(variant);
  const portada = variant && product.images.find((image) => image.variantId === variant.id)
    || product.images.find((image) => !image.variantId)
    || product.images[0];
  return (
    <article className="pcard">
      <button type="button" className="pcard-media" aria-label={`Ver detalle de ${product.name}`} onClick={onOpen}>
        {portada
          ? <img src={urlMiniatura(portada)} alt={portada.altText} loading="lazy" decoding="async" fetchPriority="low" />
          : <span className="pcard-initial">{product.name.slice(0, 1)}</span>}
        {product.isPremium && <span className="pcard-premium">Premium</span>}
        <XmasOrnament variante={indice} />
        <span className="pcard-hint">Ver detalles</span>
      </button>
      <div className="pcard-body">
        <h3 className="pcard-name">{variant ? `Talla ${variant.size}` : ''}</h3>
        {product.description ? <p className="pcard-desc">{product.description}</p> : null}
        {product.variants.length > 0 && (
          <div className="pcard-variants">
            {product.variants.map(v => (
              <button type="button" key={v.id} className="pcard-chip" data-on={activeVariantId === v.id} onClick={() => onSelectVariant(v.id)}>{v.size} / {v.color}</button>
            ))}
          </div>
        )}
        <div className="pcard-foot">
          <strong className="pcard-price">{money(variant?.price ?? product.basePrice)}</strong>
          <button type="button" className="pcard-add" disabled={!disponible} onClick={onAdd}>Encargar</button>
        </div>
      </div>
    </article>
  );
}

/** Secciones del catálogo: una tarjeta grande por sesión, con la foto de fondo.
 *  En escritorio la primera ocupa todo el ancho y el resto van en dos columnas;
 *  en móvil se apilan una debajo de otra, como pidió la clienta. */
function SessionShowcase({ sessions, active, onSelect }: {
  sessions: CatalogSession[]; active: string | null; onSelect: (id: string | null) => void;
}) {
  if (sessions.length === 0) return null;
  return (
    <div className="session-showcase">
      <div className="session-showcase-head">
        <p className="session-showcase-label">Explora por sesión</p>
        <button type="button" className="session-showcase-all" aria-pressed={active === null} onClick={() => onSelect(null)}>
          Ver todo
        </button>
      </div>
      <div className="session-cards" role="group" aria-label="Filtrar por sesión">
        {sessions.map((session, index) => {
          const isActive = active === session.id;
          return (
            <button
              type="button"
              key={session.id}
              className={`session-card${index === 0 ? ' session-card--lead' : ''}${isActive ? ' is-active' : ''}`}
              aria-pressed={isActive}
              onClick={() => onSelect(isActive ? null : session.id)}
            >
              {session.backgroundImage
                ? <img className="session-card-photo" src={session.backgroundImage} alt="" loading="lazy" decoding="async" fetchPriority="low" />
                : <span className="session-card-photo session-card-photo--empty" aria-hidden="true" />}
              <span className="session-card-veil" aria-hidden="true" />
              <span className="session-card-body">
                <span className="session-card-name">{session.name}</span>
                <span className="session-card-cta">
                  {isActive ? 'Viendo esta sesión' : 'Ver colección'} <span aria-hidden="true">→</span>
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ProductGallery({ images, alt, onOpen }: { images: ProductImage[]; alt: string; onOpen: (url: string) => void }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const startX = useRef<number | null>(null);
  const current = images[index];
  const move = (delta: number) => setIndex((value) => (value + delta + images.length) % images.length);
  useEffect(() => {
    if (images.length < 2 || paused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => move(1), 3000);
    return () => window.clearInterval(timer);
  }, [images.length, paused]);
  if (!current) return <div className="sheet-photo"><span>{alt.slice(0, 1)}</span></div>;
  return (
    <div className="sheet-gallery" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} onTouchStart={(event) => { setPaused(true); startX.current = event.touches[0].clientX; }} onTouchEnd={(event) => {
      if (startX.current === null) return;
      const distance = event.changedTouches[0].clientX - startX.current;
      if (Math.abs(distance) > 40) move(distance < 0 ? 1 : -1);
      startX.current = null;
    }}>
      <button type="button" className="gallery-photo" title="Toca para verla completa" onClick={() => onOpen(current.url)}>
        <img src={current.url} alt={current.altText || alt} />
      </button>
      {images.length > 1 && <>
        <button type="button" className="gallery-arrow gallery-prev" aria-label="Imagen anterior" onClick={() => move(-1)}>‹</button>
        <button type="button" className="gallery-arrow gallery-next" aria-label="Imagen siguiente" onClick={() => move(1)}>›</button>
        <div className="gallery-dots" aria-label={`Imagen ${index + 1} de ${images.length}`}>
          {images.map((image, imageIndex) => <button type="button" key={image.id} aria-label={`Ver imagen ${imageIndex + 1}`} aria-pressed={imageIndex === index} onClick={() => setIndex(imageIndex)} />)}
        </div>
      </>}
    </div>
  );
}

function Storefront() {
  const [products, setProducts] = useState<Product[]>([]), [loading, setLoading] = useState(true), [loadingMore, setLoadingMore] = useState(false), [query, setQuery] = useState(''), [busqueda, setBusqueda] = useState(''), [total, setTotal] = useState(0), [page, setPage] = useState(1), [hasMore, setHasMore] = useState(false), [cart, setCart] = useState<CartLine[]>(readCart), [selected, setSelected] = useState<Record<string, string>>({}), [checkout, setCheckout] = useState(false), [sent, setSent] = useState(false);
  // El carrito es un panel flotante: se abre al añadir una prenda, se cierra con la cruz
  // (por si no quieres pedir) y se vuelve a abrir con el botón de la bolsa.
  const [cartOpen, setCartOpen] = useState(false);
  // Si el recorte del hero no esta en /public, el marquee sigue viendose solo.
  const [heroFoto, setHeroFoto] = useState(true);
  // Ficha de producto: abrir la imagen del catalogo muestra una hoja flotante con la foto y
  // los detalles delante; dentro de la hoja, tocar la foto abre la imagen completa en pantalla.
  const [detail, setDetail] = useState<Product | null>(null), [foto, setFoto] = useState<string | null>(null);
  // GPS de la entrega: se pide con el boton del checkout, se previsualiza en el mapa
  // (embed de Google Maps) y viaja aparte de la direccion escrita en el pedido.
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null);
  // Plan B de la ubicación: si el equipo no logra ubicar al cliente, se muestran las
  // coordenadas pegadas a mano (de Google Maps) para no perder el punto de entrega.
  const [gpsError, setGpsError] = useState<string | null>(null), [gpsManual, setGpsManual] = useState('');
  // Cartelito de confirmacion: pedido creado (respuesta del backend) resumen + WhatsApp.
  const [recibo, setRecibo] = useState<Order | null>(null);
  // Datos del checkout: `datos` es lo que se escribe ahora; `guardados` es lo del último pedido,
  // que se puede volver a rellenar con un botón.
  const [datos, setDatos] = useState<DatosCliente>({ name: '', phone: '', address: '', notes: '' });
  const [deliveryMethod, setDeliveryMethod] = useState<'delivery' | 'pickup'>('delivery');
  const [guardados, setGuardados] = useState<DatosCliente | null>(readDatosCliente);
  const toasterId = useId('toaster'), { dispatchToast } = useToastController(toasterId);
  const sentinel = useRef<HTMLDivElement>(null);
  // Serie premium: se pide aparte del catalogo para poder ordenarla por curaduria y pintarla
  // antes de la rejilla normal. Si el backend no la tiene, la seccion simplemente no aparece.
  const [premium, setPremium] = useState<Product[]>([]);
  const [sessions, setSessions] = useState<CatalogSession[]>([]);
  const [activeSession, setActiveSession] = useState<string | null>(null);

  /** Carga una pagina del catalogo. `append` la añade a lo ya visible («cargar más»), si no la
   *  reemplaza. El catalogo lo pagina y filtra el backend: antes se pedia una sola vez con un
   *  tope de 24 y los productos siguientes no existian para el navegador. */
  const loadPage = async (buscar: string, numero: number, append: boolean) => {
    const data = await api.products({ search: buscar, session: activeSession ?? undefined, tier: 'normal', page: numero, pageSize: PAGE_SIZE });
    setProducts((current) => append ? [...current, ...data.items] : data.items);
    setTotal(data.total);
    setPage(data.page);
    setHasMore(data.hasMore ?? data.items.length > 0);
    return data;
  };

  useEffect(() => {
    let cancelado = false;
    setLoading(true);
    // Reintentos con espera creciente: al despertar tras estar dormido o al
    // aplicar la restauracion, la API puede estar parada unos segundos y el
    // primer fetch falla; sin reintento la tienda enseñaba el catalogo vacio
    // hasta el siguiente F5 aunque los datos llegaran instantes despues.
    const cargar = async (intento: number): Promise<void> => {
      if (cancelado) return;
      try {
        await loadPage(busqueda, 1, false);
      } catch {
        if (cancelado) return;
        if (intento < 3) {
          await new Promise((resolve) => setTimeout(resolve, [1500, 4000, 8000][intento]));
          return cargar(intento + 1);
        }
        dispatchToast(<Toast><ToastTitle>No pudimos cargar el catálogo.</ToastTitle></Toast>, { intent: 'error' });
      }
      if (!cancelado) setLoading(false);
    };
    void cargar(0);
    return () => { cancelado = true; };
  }, [busqueda, activeSession]);

  // Espera medio segundo tras escribir para no lanzar una peticion por cada tecla.
  useEffect(() => { const t = window.setTimeout(() => setBusqueda(query), 350); return () => window.clearTimeout(t); }, [query]);

  // La serie premium es opcional: si falla, la portada sigue funcionando sin ella.
  useEffect(() => {
    let cancelado = false;
    (api.premium() as Promise<{ items: Product[] }>)
      .then(data => { if (!cancelado) setPremium(data?.items ?? []); })
      .catch(() => { if (!cancelado) setPremium([]); });
    return () => { cancelado = true; };
  }, []);

  useEffect(() => {
    let cancelado = false;
    api.sessions().then(data => { if (!cancelado) setSessions(data); }).catch(() => { if (!cancelado) setSessions([]); });
    return () => { cancelado = true; };
  }, []);

  // Escape cierra por capas: primero la foto completa, luego la ficha.
  useEffect(() => {
    if (!detail) return;
    const onKey = (e: KeyboardEvent) => { if (e.key !== 'Escape') return; if (foto) setFoto(null); else setDetail(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detail, foto]);

  /** Al elegir una sesión bajamos hasta la rejilla: los banners ocupan varias
   *  pantallas y, si no, el filtro parece no haber hecho nada. */
  const selectSession = (id: string | null) => {
    setActiveSession(id);
    window.setTimeout(() => document.getElementById('catalogo-resultados')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  const loadMore = async () => {
    if (loadingMore || !hasMore) return;
    setLoadingMore(true);
    try { await loadPage(busqueda, page + 1, true); } catch { dispatchToast(<Toast><ToastTitle>No pudimos cargar más prendas.</ToastTitle></Toast>, { intent: 'error' }); } finally { setLoadingMore(false); }
  };

  // Carga automática al llegar al final de la lista. El botón sigue ahí por si el navegador
  // no soporta IntersectionObserver o simplemente se prefiere pulsar.
  useEffect(() => {
    const nodo = sentinel.current;
    if (!nodo || typeof IntersectionObserver === 'undefined') return;
    const observador = new IntersectionObserver((entradas) => { if (entradas[0].isIntersecting) void loadMore(); }, { rootMargin: '250px' });
    observador.observe(nodo);
    return () => observador.disconnect();
  });

  useEffect(() => localStorage.setItem('jenny-cart', JSON.stringify(cart)), [cart]);
  // Si el pedido se queda sin prendas, el panel se esconde solo.
  useEffect(() => { if (cart.length === 0 && !checkout) setCartOpen(false); }, [cart.length, checkout]);
  const totalCarrito = cart.reduce((sum, line) => sum + (line.variant.price * line.quantity), 0);
  const add = (product: Product, variant: Variant) => { setCart(current => { const found = current.find(line => line.variant.id === variant.id); return found ? current.map(line => line.variant.id === variant.id ? { ...line, quantity: line.quantity + 1 } : line) : [...current, { product, variant, quantity: 1 }]; }); setCartOpen(true); window.dispatchEvent(new CustomEvent('jenny:cart-add')); };
  /** Sube o baja la cantidad de una línea; si llega a cero, la quita del pedido. */
  const changeQty = (variantId: string, delta: number) => setCart(current => current.flatMap(line => { if (line.variant.id !== variantId) return [line]; const next = Math.max(line.quantity + delta, 0); return next <= 0 ? [] : [{ ...line, quantity: next }]; }));
  /** Quita una prenda entera del pedido. */
  const removeLine = (variantId: string) => setCart(current => current.filter(line => line.variant.id !== variantId));
  /** Ubica al cliente en dos intentos: primero por red (rápido, y sí funciona en laptops sin
   *  GPS), y si falla con alta precisión. Como último recurso, se ofrecen las coordenadas pegadas
   *  a mano: así el punto de entrega no se pierde aunque el equipo no sepa dónde está. */
  const takeGps = async () => {
    if (!('geolocation' in navigator)) { setGpsError('Este navegador no da ubicación. Pega las coordenadas a mano.'); return; }
    setGpsError(null);
    const pedir = (opciones: PositionOptions) => new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, opciones));
    const intentos: PositionOptions[] = [{ enableHighAccuracy: false, timeout: 12000, maximumAge: 300000 }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }];
    let ultimo: GeolocationPositionError | null = null;
    for (const intento of intentos) {
      try { const pos = await pedir(intento); setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude }); return; }
      catch (e) { ultimo = e as GeolocationPositionError; if (ultimo.code === 1) break; }
    }
    const aviso = ultimo?.code === 1
      ? 'Bloqueaste el permiso de ubicación. Actívalo desde el candado de la barra de direcciones, o pega las coordenadas a mano.'
      : 'Tu equipo no pudo ubicarte automáticamente (pasa en laptops sin GPS). Pega las coordenadas de Google Maps a mano.';
    setGpsError(aviso);
    dispatchToast(<Toast><ToastTitle>{aviso}</ToastTitle></Toast>, { intent: 'error' });
  };
  /** Toma coordenadas pegadas a mano: sirve «23.1136, -82.3666» o un enlace de Google Maps. */
  const usarGpsManual = () => {
    const m = gpsManual.match(/(-?\d{1,3}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)/);
    if (!m) { dispatchToast(<Toast><ToastTitle>Pega algo como «23.1136, -82.3666».</ToastTitle></Toast>, { intent: 'error' }); return; }
    setGps({ lat: Number(m[1]), lng: Number(m[2]) });
    setGpsError(null); setGpsManual('');
  };
  /** Enlace de WhatsApp. Misma lógica que la pizzería (que SÍ funciona):
   *  URL `wa.me` con el pedido escrito; si el mensaje completo deja la URL demasiado
   *  larga se manda uno corto, porque `wa.me` abre el chat VACÍO cuando se pasa. */
  const whatsappHref = (order: Order) => {
    const base = `https://wa.me/${WHATSAPP_NUMBER}?text=`;
    const larga = base + encodeURIComponent(mensajeWhatsapp(order));
    if (larga.length <= 1800) return larga;
    return base + encodeURIComponent(mensajeCorto(order));
  };
  /** Plan C: copia el pedido al portapapeles para pegarlo a mano en el chat de la tienda. */
  const copiarPedido = async (texto: string) => {
    try { await navigator.clipboard.writeText(texto); }
    catch { const ta = document.createElement('textarea'); ta.value = texto; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); }
    dispatchToast(<Toast><ToastTitle>Pedido copiado. Ábrelo en WhatsApp y pégalo en el chat de la tienda.</ToastTitle></Toast>, { intent: 'success' });
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const address = deliveryMethod === 'pickup' ? 'Recogida en el local' : String(data.get('address') ?? '').trim();
    // El GPS viaja DENTRO de deliveryAddress (aparte de lo escrito a mano), para que quede
    // registrado en el pedido sin cambiar el schema del backend.
    const gpsLine = deliveryMethod === 'delivery' && gps ? `\n📍 GPS: ${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)} (https://www.google.com/maps?q=${gps.lat},${gps.lng})` : '';
    // Ventana abierta de forma SÍNCRONA, dentro del clic (gesto del usuario). Igual que en la
    // pizzería: si se abriera DESPUÉS del fetch, el navegador la bloquearía y el cliente nunca
    // vería WhatsApp. Después la llevamos al chat con el pedido ya escrito.
    const waWindow = window.open('', '_blank');
    try {
      const pedido = await api.order({ customerName: data.get('name'), customerPhone: data.get('phone'), deliveryAddress: address + gpsLine, notes: data.get('notes'), items: cart.map(line => ({ variantId: line.variant.id, quantity: line.quantity })) }) as Order | null;
      if (!pedido) throw new Error('El servidor no devolvió el pedido creado.');
      // El backend responde SOLO id/status/total/createdAt (sin `items` ni datos del cliente).
      // Antes el recibo y el mensaje de WhatsApp leían `pedido.items` y eso lanzaba un TypeError
      // que dejaba la página en blanco justo al confirmar. Armamos el pedido con el carrito,
      // que es exactamente la misma información que se acaba de enviar.
      const creado: Order = {
        id: pedido.id, status: pedido.status, total: pedido.total,
        createdAt: pedido.createdAt, updatedAt: pedido.createdAt,
        customerName: String(data.get('name') ?? '').trim(),
        customerPhone: String(data.get('phone') ?? '').trim(),
        deliveryAddress: address + gpsLine,
        notes: String(data.get('notes') ?? '').trim() || null,
        items: cart.map(line => ({ name: line.product.name, size: line.variant.size, color: line.variant.color, session: sessions.find((session) => session.id === line.product.sessionId)?.name, unitPrice: line.variant.price, quantity: line.quantity, lineTotal: line.variant.price * line.quantity })),
      };
      setCart([]); setCheckout(false); setSent(false); setGps(null); setRecibo(creado);
      // Llevamos la ventana ya abierta al chat de WhatsApp con el pedido (sin bloqueos).
      // Si por lo que sea fallara, la cerramos y queda el recibo con el botón verde.
      if (waWindow) { try { waWindow.location.href = whatsappHref(creado); } catch { waWindow.close(); } }
      // Recordamos los datos para el próximo pedido (nombre, teléfono, dirección y notas).
      const recuerdo: DatosCliente = { name: String(data.get('name') ?? '').trim(), phone: String(data.get('phone') ?? '').trim(), address: deliveryMethod === 'pickup' ? datos.address : address, notes: String(data.get('notes') ?? '').trim() };
      localStorage.setItem(DATOS_CLIENTE_KEY, JSON.stringify(recuerdo)); setGuardados(recuerdo);
    } catch (error) {
      if (waWindow) waWindow.close();
      const crudo = error instanceof Error ? error.message : '';
      const mensaje = crudo || 'No se pudo crear el pedido.';
      dispatchToast(<Toast><ToastTitle>{mensaje}</ToastTitle></Toast>, { intent: 'error' });
    }
  };
  return <><Toaster toasterId={toasterId} /><header className="topbar"><a className="brand-mark-link" href="#inicio" aria-label="JEN STUDIO · inicio"><img className="brand-mark" src="/media/brand/isotypo.jpg" alt="" /></a><a className="brand" href="#inicio" aria-label="JEN STUDIO · inicio"><span>JEN STUDIO</span></a><nav className="topnav" aria-label="Secciones"><a className="topnav-link" href="#inicio" aria-label="Inicio" title="Inicio"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /></svg><span>Inicio</span></a><a className="topnav-link" href="#premium" aria-label="Productos premium" title="Premium"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.6-5 4.4 1.5 6.5L12 16.6 5.9 20l1.5-6.5-5-4.4 6.6-.6z" /></svg><span>Premium</span></a><a className="topnav-link" href="#catalogo" aria-label="Catálogo" title="Catálogo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg><span>Catálogo</span></a><a className="topnav-link topnav-link--historia" href="#historia" aria-label="La colección" title="La colección"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M12 21s-7-4.5-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.5-9 9-9 9z" /></svg><span>La colección</span></a></nav></header><main><section id="inicio" className="hero">
            <h1 className="sr-only">JEN STUDIO · Ropa deportiva</h1>
            <div className="hero-stage">
              <div className="hero-marquee" aria-hidden="true">
                {[1, 2, 3].map(row => (
                  <div key={row} className={`marquee-row marquee-row-${row}`}>
                    <div className="marquee-track">
                      {[0, 1].map(copia => (
                        <div className="marquee-group" key={copia}>
                          {Array.from({ length: 4 }, (_, i) => <span key={i}>Hecho para moverte<span className="marquee-dot">·</span></span>)}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              {heroFoto && <img className="hero-person" src="/media/hero/jenny-cutout-2.webp" alt="Joven con un top azul y leggings negros" width={631} height={1050} loading="eager" fetchPriority="high" decoding="async" draggable={false} onError={() => setHeroFoto(false)} />}
            </div>
            <div className="hero-content">
              <p className="hero-copy hero-copy--lead">Ropa deportiva pensada para acompañar tu fuerza y estilo en cada movimiento.</p>
              <InstagramPromo url={INSTAGRAM_URL} />
              <Button appearance="primary" size="large" onClick={() => document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' })}>Explorar colección ↓</Button>
            </div>
          </section><PremiumSection items={premium} onOpen={setDetail} /><section id="catalogo" className="catalog"><div className="section-heading"><div><h2>Piezas para quedarte.</h2></div></div><SessionShowcase sessions={sessions} active={activeSession} onSelect={selectSession} /><Input className="catalog-search catalog-search--below-sessions" size="large" contentBefore={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m16.5 16.5 4.5 4.5" /></svg>} aria-label="Buscar productos" placeholder="Buscar en la colección" value={query} onChange={(_, d) => setQuery(d.value)} /><div id="catalogo-resultados" className="catalog-resultados">{activeSession !== null && !loading && <div className="catalog-active-filter"><span>Mostrando «{sessions.find(s => s.id === activeSession)?.name ?? 'esta sesión'}»</span><button type="button" onClick={() => selectSession(null)}>Quitar filtro</button></div>}{loading ? <Spinner label="Cargando colección" /> : products.length === 0 ? (
            activeSession !== null
              ? <div className="catalog-empty-shelf"><p className="catalog-empty">{busqueda ? <>No hay prendas en «{sessions.find(s => s.id === activeSession)?.name ?? 'esta sesión'}» que cuenten con «{busqueda}».</> : <>Aún no hay prendas en «{sessions.find(s => s.id === activeSession)?.name ?? 'esta sesión'}».</>}</p><button type="button" className="adm-pill" onClick={() => { setActiveSession(null); setQuery(''); }}>Ver todas las sesiones</button></div>
              : <p className="catalog-empty">{busqueda ? <>No hay prendas que cuenten con «{busqueda}».</> : 'Todavía no hay prendas publicadas.'}</p>
          ) : <div className="product-grid">{products.map((product, i) => { const variant = product.variants.find(v => v.id === selected[product.id]) || product.variants[0]; return <ProductCard key={product.id} product={product} variant={variant} activeVariantId={variant?.id} indice={i} onOpen={() => setDetail(product)} onSelectVariant={id => setSelected({ ...selected, [product.id]: id })} onAdd={() => { if (variant) add(product, variant); }} />})}</div>}</div>
          <div className="catalog-more" ref={sentinel}>
            {loadingMore ? <Spinner size="tiny" label="Cargando más prendas" /> : hasMore ? <Button appearance="outline" onClick={() => void loadMore()}>Cargar más prendas</Button> : products.length > 0 && <p className="catalog-count">Has visto las {total} {total === 1 ? 'prenda' : 'prendas'} de la temporada.</p>}
          </div></section><section id="historia" className="manifesto" aria-labelledby="manifesto-title">
            <figure className="manifesto-photo">
              <img
                src="/media/footer/foto1-1047.webp"
                srcSet="/media/footer/foto1-720.webp 720w, /media/footer/foto1-1047.webp 1047w"
                sizes="(max-width: 820px) 48vw, 46vw"
                alt="Mujer con conjunto deportivo negro de JEN STUDIO"
                width={1047}
                height={1502}
                loading="eager"
                decoding="async"
              />
            </figure>
            <div className="manifesto-body">
              <h2 id="manifesto-title" className="manifesto-copy">JEN STUDIO representa a mujeres que se mueven con intención, reconocen su fuerza y eligen prendas que acompañan su estilo de vida.</h2>
              <p className="manifesto-instagram">Sé parte de nuestra comunidad de <a href={INSTAGRAM_URL} target="_blank" rel="noreferrer">Instagram ↗</a>.</p>
              <p className="manifesto-instagram manifesto-whatsapp">Escríbenos por <a href={`https://wa.me/${WHATSAPP_NUMBER}`} target="_blank" rel="noreferrer">WhatsApp ↗</a>.</p>
              <img className="manifesto-logo" src="/media/brand/isotypo-jen-studio-dark.png" alt="JEN STUDIO" loading="eager" decoding="async" />
            </div>
          </section></main>{detail && (() => { const sheetVariant = detail.variants.find(v => v.id === selected[detail.id]) || detail.variants[0]; const ficha = detail.isPremium ? detail.premium : null;
  const galeria = detail.variants.length > 0 && sheetVariant
    ? [...detail.images.filter((image) => image.variantId === sheetVariant.id), ...detail.images.filter((image) => !image.variantId)]
    : detail.images;
  return <div className="sheet-veil" onClick={() => setDetail(null)}>
  <section className="sheet" role="dialog" aria-modal="true" aria-label={detail.name} onClick={e => e.stopPropagation()}>
    <button className="sheet-close" aria-label="Cerrar ficha de producto" onClick={() => setDetail(null)}>×</button>
    <ProductGallery key={sheetVariant?.id ?? detail.id} images={galeria} alt={detail.name} onOpen={setFoto} />
    <div className="sheet-info">
      <p className="eyebrow">JEN STUDIO</p>
      <h3>{detail.name}</h3>
      <p>{detail.description}</p>
      <strong className="sheet-price">{money(sheetVariant?.price ?? detail.basePrice)}</strong>
      <div className="sheet-variants">{detail.variants.map(v => <Button key={v.id} size="small" appearance={sheetVariant?.id === v.id ? 'primary' : 'outline'} onClick={() => setSelected({ ...selected, [detail.id]: v.id })}>{v.size} / {v.color}</Button>)}</div>
      <Button appearance="primary" disabled={!sheetVariant} onClick={() => sheetVariant && add(detail, sheetVariant)}>Encargar por WhatsApp</Button>
      <p className="sheet-hint">Toca la foto para verla completa en pantalla.</p>
      {ficha && (
        <div className="sheet-premium">
          <p className="sheet-premium-title">FICHA TÉCNICA · SERIE PREMIUM</p>
          {ficha.tagline && <p className="sheet-premium-tagline">{ficha.tagline}</p>}
          <dl>
            {ficha.composition.length > 0 && <div><dt>Composición</dt><dd>{ficha.composition.map(parte => `${parte.percent} % ${parte.fiber}`).join(' · ')}</dd></div>}
            {ficha.fabricWeightGsm ? <div><dt>Gramaje</dt><dd>{ficha.fabricWeightGsm} g/m²</dd></div> : null}
            {ficha.origin && <div><dt>Origen</dt><dd>{ficha.origin}</dd></div>}
            {ficha.care.length > 0 && <div><dt>Cuidados</dt><dd>{ficha.care.join(' · ')}</dd></div>}
            {ficha.limitedUnits ? <div><dt>Tirada</dt><dd>{ficha.limitedUnits} unidades</dd></div> : null}
          </dl>
          {ficha.tests.length > 0 && <ul className="sheet-premium-tests">{ficha.tests.map((ensayo, i) => <li key={`${ensayo.name}-${i}`}><strong>{ensayo.name}</strong> {ensayo.result}{ensayo.method ? <small> ({ensayo.method})</small> : null}</li>)}</ul>}
          {ficha.story && <p className="sheet-premium-story">{ficha.story}</p>}
        </div>
      )}
    </div>
  </section></div>; })()}
  {foto && <div className="lightbox" onClick={() => setFoto(null)}>
    <button className="lightbox-close" aria-label="Cerrar foto" onClick={() => setFoto(null)}>×</button>
    <img src={foto} alt={detail?.name ?? ''} onClick={e => e.stopPropagation()} />
  </div>}
  {recibo && <div className="sheet-veil" onClick={() => setRecibo(null)}>
  <section className="sheet receipt" role="dialog" aria-modal="true" aria-label="Pedido confirmado" onClick={e => e.stopPropagation()}>
    <button className="sheet-close" aria-label="Cerrar resumen de pedido" onClick={() => setRecibo(null)}>×</button>
    <div className="sheet-info">
      <p className="eyebrow">PEDIDO CONFIRMADO</p>
      <h3>Pedido #{recibo.id.slice(0, 8)}</h3>
      <ul className="recibo-lines">
        {(recibo.items ?? []).map(it => <li key={`${it.name}-${it.size}-${it.color}`}><span>{it.quantity} × {it.name} <small>{it.size} / {it.color}</small></span><strong>{money(it.lineTotal)}</strong></li>)}
      </ul>
      <strong className="sheet-price">Total: {money(recibo.total)}</strong>
      <p className="sheet-hint">👤 {recibo.customerName} · 📞 {recibo.customerPhone}</p>
      <p className="recibo-address">{recibo.deliveryAddress}</p>
      <a className="wa-btn" href={whatsappHref(recibo)} target="_blank" rel="noreferrer">Abrir WhatsApp con el pedido 💬</a>
      <button type="button" className="wa-copy" onClick={() => void copiarPedido(mensajeWhatsapp(recibo))}>Copiar pedido</button>
      <p className="sheet-hint">El botón verde abre WhatsApp (la app) con el pedido ya escrito. Si no abriera, toca «Copiar pedido» y pégalo en el chat de la tienda <strong>{WHATSAPP_NUMBER}</strong>.</p>
    </div>
  </section></div>}
  <aside className={`cart-drawer ${cartOpen ? 'open' : ''}`} aria-label="Carrito">
  <div className="cart-top">
    <div>
      <p className="eyebrow">{checkout ? 'ÚLTIMO PASO' : 'TU PEDIDO'}</p>
      <h2>{checkout ? 'Finalizar pedido' : 'Tu selección'}</h2>
    </div>
    <button type="button" className="cart-close" aria-label="Cerrar carrito" onClick={() => { setCartOpen(false); setCheckout(false); }}>×</button>
  </div>
  {checkout ? <form onSubmit={submit} className="cart-form">
    {guardados && <div className="cart-fill">
      <p className="cart-fill-text">¿Ya pediste antes?</p>
      <button type="button" className="cart-fill-btn" onClick={() => setDatos(guardados)}>↺ Rellenar con mis datos</button>
    </div>}
    <Field label="Nombre" required><Input name="name" value={datos.name} onChange={(_, d) => setDatos(v => ({ ...v, name: d.value }))} required /></Field>
    <Field label="Teléfono" required><Input name="phone" value={datos.phone} onChange={(_, d) => setDatos(v => ({ ...v, phone: d.value }))} required /></Field>
    <fieldset className="cart-delivery-options">
      <legend>¿Cómo quieres recibir tu pedido?</legend>
      <label><input type="radio" name="deliveryMethod" value="delivery" checked={deliveryMethod === 'delivery'} onChange={() => setDeliveryMethod('delivery')} />Entrega a domicilio</label>
      <label><input type="radio" name="deliveryMethod" value="pickup" checked={deliveryMethod === 'pickup'} onChange={() => { setDeliveryMethod('pickup'); setGps(null); setGpsError(null); }} />Recoger en el local</label>
    </fieldset>
    {deliveryMethod === 'delivery' && <>
      <Field label="Dirección de entrega" required><Textarea name="address" value={datos.address} onChange={(_, d) => setDatos(v => ({ ...v, address: d.value }))} required /></Field>
      <div className="gps-block">
      <Button type="button" appearance="outline" onClick={() => void takeGps()}>{gps ? '📍 Repetir ubicación GPS' : '📍 Usar mi ubicación GPS'}</Button>
      {gps && <iframe className="gps-map" title="Punto de entrega en el mapa" src={`https://maps.google.com/maps?q=${gps.lat},${gps.lng}&z=15&output=embed`} loading="lazy" />}
      {gps ? <p className="gps-hint">Punto de entrega adjunto ✓ — <a href={`https://www.google.com/maps?q=${gps.lat},${gps.lng}`} target="_blank" rel="noreferrer">abrir en Google Maps</a></p> : <>
        {gpsError && <p className="gps-hint gps-error">{gpsError}</p>}
        <p className="gps-hint">Opcional: si tu equipo no te ubica, abre <a href="https://www.google.com/maps" target="_blank" rel="noreferrer">Google Maps</a>, mantén pulsado tu punto y pega aquí las coordenadas.</p>
        <div className="gps-manual">
          <Input aria-label="Coordenadas de entrega" placeholder="23.1136, -82.3666" value={gpsManual} onChange={(_, d) => setGpsManual(d.value)} />
          <Button type="button" appearance="outline" onClick={usarGpsManual} disabled={!gpsManual.trim()}>Usar</Button>
        </div>
      </>}
      </div>
    </>}
    <Field label="Notas"><Textarea name="notes" value={datos.notes} onChange={(_, d) => setDatos(v => ({ ...v, notes: d.value }))} /></Field>
    <div className="cart-foot">
      <div className="cart-total"><span>Total</span><strong>{money(totalCarrito)}</strong></div>
      <button type="submit" className="cart-cta">Confirmar pedido · {money(totalCarrito)}</button>
      <button type="button" className="cart-cancel" onClick={() => setCheckout(false)}>← Volver al carrito</button>
    </div>
  </form> : <>
    {cart.length === 0 ? <p className="cart-empty">Tu selección está vacía.<br />Toca una prenda para añadirla.</p> : <ul className="cart-items">
      {cart.map(line => <li className="cart-item" key={line.variant.id}>
        <div className="cart-thumb">{line.product.images[0] ? <img src={urlMiniatura(line.product.images[0])} alt="" loading="lazy" /> : <span>{line.product.name.slice(0, 1)}</span>}</div>
        <div className="cart-item-info">
          <strong>{line.product.name}</strong>
          <small>{line.variant.size} / {line.variant.color}</small>
          <div className="cart-qty">
            <button type="button" aria-label="Quitar una unidad" onClick={() => changeQty(line.variant.id, -1)}>−</button>
            <span>{line.quantity}</span>
            <button type="button" aria-label="Añadir una unidad" onClick={() => changeQty(line.variant.id, 1)}>+</button>
          </div>
        </div>
        <div className="cart-item-price">
          <strong>{money(line.variant.price * line.quantity)}</strong>
          <small>{money(line.variant.price)} c/u</small>
          <button type="button" className="cart-remove" onClick={() => removeLine(line.variant.id)}>Quitar</button>
        </div>
      </li>)}
    </ul>}
    {sent && <p className="success">Pedido recibido. Te contactaremos pronto.</p>}
    {cart.length > 0 && <div className="cart-foot">
      <div className="cart-total"><span>Total</span><strong>{money(totalCarrito)}</strong></div>
      <button type="button" className="cart-cta" onClick={() => setCheckout(true)}>Continuar · {money(totalCarrito)}</button>
    </div>}
  </>}
</aside>
{cart.length > 0 && !cartOpen && <button type="button" className="cart-fab" aria-label={`Abrir carrito (${cart.length})`} onClick={() => setCartOpen(true)}>🛍️<span>{cart.length}</span></button>}<ChristmasDecor /></>;
}

/** El panel ya no tiene boton en la web: se entra por la URL /#admin y se sale cerrando sesion
 *  (o editando la URL). Asi la puerta existe, pero no queda a la vista de cualquier visitante. */
function App() {
  const esRutaAdmin = () => window.location.hash === '#admin';
  const [admin, setAdmin] = useState(esRutaAdmin);
  useEffect(() => {
    const onHash = () => setAdmin(esRutaAdmin());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // Al salir del panel (p. ej. tras cerrar sesion) limpiamos el #admin para que una recarga
  // no devuelva al panel por accidente.
  useEffect(() => { if (!admin && esRutaAdmin()) history.replaceState(null, '', location.pathname + location.search); }, [admin]);
  return admin ? <AdminApp /> : <Storefront />;
}
/**
 * Red de seguridad de la tienda: si un render falla (como pasaba con un pedido sin `items`),
 * React desmontaba toda la app y quedaba la pantalla en blanco, sin explicación. Con esto se
 * muestra un aviso legible y un botón para recargar.
 */
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('Error en la tienda Jenny:', error); }
  render() {
    if (!this.state.error) return this.props.children;
    return <div className="fatal">
      <h1>Algo salió mal 😕</h1>
      <p>{this.state.error.message}</p>
      <button type="button" onClick={() => location.reload()}>Recargar la tienda</button>
    </div>;
  }
}
createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <FluentProvider theme={jennyTheme} style={{ minHeight: '100vh', backgroundColor: 'var(--j-beige)', fontFamily: "'Playfair Display', Georgia, serif" }}>
      <App />
    </FluentProvider>
  </ErrorBoundary>
);
