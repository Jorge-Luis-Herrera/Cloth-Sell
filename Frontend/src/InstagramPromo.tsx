/** Enlace al Instagram de la tienda en el hero.
 *  "Respira" (zoom suave de acercarse y alejarse), brilla y lleva icono + flecha
 *  para que de a entender que es un enlace que se puede tocar.
 *  Con `prefers-reduced-motion` se queda quieto (lo maneja el CSS). */
export function InstagramPromo({ url }: { url: string }) {
  return (
    <p className="hero-copy hero-copy--promo">
      <a className="ig-promo" href={url} target="_blank" rel="noreferrer" title="Abrir Instagram">
        <span className="ig-promo-badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="5" />
            <circle cx="12" cy="12" r="4.2" />
            <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
          </svg>
        </span>
        <span className="ig-promo-text">
          Muestra tu compra, etiquétanos en las historias y gánate un 5 % de descuento en tu próximo pedido.
        </span>
        <span className="ig-promo-arrow" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M7 17 17 7" />
            <path d="M9 7h8v8" />
          </svg>
        </span>
        <span className="sr-only">(abre Instagram en una pestaña nueva)</span>
      </a>
    </p>
  );
}
