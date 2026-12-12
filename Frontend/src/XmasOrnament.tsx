/**
 * Adornos navideños para la esquina de las tarjetas de producto.
 *
 * Son SVG en línea (sin ficheros ni peticiones extra): 20 variantes que se
 * reparten por turnos entre las tarjetas. Solo se ven con `.xmas-on` y son
 * decorativos (`aria-hidden`), así que nunca interfieren con el botón de la foto.
 */
import type { ReactNode } from 'react';

const ADORNOS: { nombre: string; icono: ReactNode }[] = [
  {
    nombre: 'bola roja',
    icono: <>
      <circle cx="12" cy="14" r="7" fill="#C94F4F" />
      <ellipse cx="9.5" cy="11.5" rx="2.2" ry="1.5" fill="#fff" opacity=".55" />
      <rect x="10" y="4" width="4" height="3" rx="1" fill="#E8B04B" />
    </>,
  },
  {
    nombre: 'bola dorada',
    icono: <>
      <circle cx="12" cy="14" r="7" fill="#E8B04B" />
      <ellipse cx="9.5" cy="11.5" rx="2.2" ry="1.5" fill="#fff" opacity=".65" />
      <rect x="10" y="4" width="4" height="3" rx="1" fill="#C9A227" />
    </>,
  },
  {
    nombre: 'bola verde',
    icono: <>
      <circle cx="12" cy="14" r="7" fill="#3E7D5A" />
      <ellipse cx="9.5" cy="11.5" rx="2.2" ry="1.5" fill="#fff" opacity=".45" />
      <rect x="10" y="4" width="4" height="3" rx="1" fill="#E8B04B" />
    </>,
  },
  {
    nombre: 'bola azul',
    icono: <>
      <circle cx="12" cy="14" r="7" fill="#5B7C99" />
      <ellipse cx="9.5" cy="11.5" rx="2.2" ry="1.5" fill="#fff" opacity=".5" />
      <rect x="10" y="4" width="4" height="3" rx="1" fill="#E8B04B" />
    </>,
  },
  {
    nombre: 'campana',
    icono: <>
      <path d="M12 4c-3 0-5 2.3-5 5.2V15l-2 3h14l-2-3V9.2C17 6.3 15 4 12 4z" fill="#E8B04B" />
      <circle cx="12" cy="19.6" r="1.8" fill="#C9A227" />
      <rect x="10.4" y="2.6" width="3.2" height="2.2" rx="1.1" fill="#C9A227" />
    </>,
  },
  {
    nombre: 'estrella',
    icono: <path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6-5.4-3-5.4 3 1.2-6L3.3 9.3l6.1-.7L12 3z" fill="#E8B04B" />,
  },
  {
    nombre: 'copo de nieve',
    icono: <g stroke="#8FB3C9" strokeWidth="1.6" strokeLinecap="round">
      <path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" />
    </g>,
  },
  {
    nombre: 'bastón de caramelo',
    icono: <>
      <path d="M14.2 3.2c-3.2 0-5.2 2-5.2 5v12" fill="none" stroke="#C94F4F" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M14.2 3.2c-3.2 0-5.2 2-5.2 5v12" fill="none" stroke="#fff" strokeWidth="1.2" strokeDasharray="2 2.6" />
    </>,
  },
  {
    nombre: 'regalo',
    icono: <>
      <rect x="4" y="9" width="16" height="11" rx="1.5" fill="#C94F4F" />
      <rect x="3" y="6" width="18" height="4" rx="1.5" fill="#D96161" />
      <rect x="10.8" y="6" width="2.4" height="14" fill="#E8B04B" />
      <path d="M12 6C9 2 5 4 8 6h4zm0 0c3-4 7-2 4 0h-4z" fill="#E8B04B" />
    </>,
  },
  {
    nombre: 'árbol',
    icono: <>
      <path d="M12 4l4 6h-2.5l4 6H6.5l4-6H8l4-6z" fill="#3E7D5A" />
      <rect x="11" y="16" width="2" height="4" fill="#62402D" />
      <circle cx="12" cy="4" r="1.6" fill="#E8B04B" />
    </>,
  },
  {
    nombre: 'acebo',
    icono: <>
      <g fill="#3E7D5A">
        <ellipse cx="7" cy="10" rx="5" ry="2.3" transform="rotate(-30 7 10)" />
        <ellipse cx="17" cy="10" rx="5" ry="2.3" transform="rotate(30 17 10)" />
      </g>
      <circle cx="9.5" cy="15" r="1.7" fill="#C94F4F" />
      <circle cx="12" cy="17" r="1.7" fill="#C94F4F" />
      <circle cx="14.5" cy="15" r="1.7" fill="#C94F4F" />
    </>,
  },
  {
    nombre: 'calcetín',
    icono: <>
      <path d="M8 4h6v8c0 3-2 5-5 6-3 1-5-1-4-4 1-2 3-3 3-5V4z" fill="#C94F4F" />
      <rect x="7" y="3" width="8" height="3.5" rx="1.5" fill="#fff" />
    </>,
  },
  {
    nombre: 'reno',
    icono: <>
      <path d="M8 9C7 7 5 6 3 7M8 9c-1-3 0-5 2-6M16 9c1-2 3-3 5-2M16 9c1-3 0-5-2-6" stroke="#62402D" strokeWidth="1.6" fill="none" strokeLinecap="round" />
      <ellipse cx="12" cy="14" rx="5" ry="5.5" fill="#A77E5D" />
      <circle cx="10" cy="13" r=".9" fill="#3a2416" />
      <circle cx="14" cy="13" r=".9" fill="#3a2416" />
      <circle cx="12" cy="17" r="1.8" fill="#C94F4F" />
    </>,
  },
  {
    nombre: 'gorro de Santa',
    icono: <>
      <path d="M4 17c2-8 6-12 12-12 2 0 3 1 3 3 0 3-3 5-7 6" fill="#C94F4F" />
      <rect x="3" y="16" width="18" height="4" rx="2" fill="#fff" />
      <circle cx="19.5" cy="7" r="2.4" fill="#fff" />
    </>,
  },
  {
    nombre: 'vela',
    icono: <>
      <rect x="8" y="10" width="8" height="11" rx="2" fill="#F4E7D3" />
      <rect x="7.5" y="9" width="9" height="2.5" rx="1.2" fill="#E8B04B" />
      <path d="M12 4c1.6 1.6 2.4 3 2.4 4.2A2.4 2.4 0 0 1 12 10.5a2.4 2.4 0 0 1-2.4-2.3C9.6 7 10.4 5.6 12 4z" fill="#E8B04B" />
      <path d="M12 6.2c.7.8 1 1.4 1 2a1 1 0 0 1-1 .8 1 1 0 0 1-1-.8c0-.6.3-1.2 1-2z" fill="#C94F4F" />
    </>,
  },
  {
    nombre: 'lazo',
    icono: <>
      <path d="M12 12c-2-3-5-5-7-3.6C3 10 5 14 12 12zm0 0c2-3 5-5 7-3.6C21 10 19 14 12 12z" fill="#E8B04B" />
      <circle cx="12" cy="12.5" r="2" fill="#C9A227" />
      <path d="M11 14l-2 6M13 14l2 6" stroke="#C9A227" strokeWidth="1.4" />
    </>,
  },
  {
    nombre: 'piña',
    icono: <>
      <ellipse cx="12" cy="14" rx="5.5" ry="7" fill="#8A5A3B" />
      <path d="M7 12h10M7.5 15h9M9 9.5h6M9.5 18h5" stroke="#6B4128" strokeWidth=".9" />
      <path d="M12 7c-1-2-1-3 0-4 1 1 1 2 0 4z" fill="#3E7D5A" />
    </>,
  },
  {
    nombre: 'muñeco de nieve',
    icono: <>
      <circle cx="12" cy="15" r="5" fill="#fff" />
      <circle cx="12" cy="9" r="3.4" fill="#fff" />
      <rect x="8.5" y="3.5" width="7" height="3" rx="1" fill="#62402D" />
      <rect x="7.5" y="5" width="9" height="1.6" rx=".8" fill="#62402D" />
      <circle cx="10.8" cy="8.6" r=".7" fill="#3a2416" />
      <circle cx="13.2" cy="8.6" r=".7" fill="#3a2416" />
      <path d="M12 9.5l2 1-2 1z" fill="#E8B04B" />
      <circle cx="12" cy="13" r=".8" fill="#3a2416" />
      <circle cx="12" cy="16" r=".8" fill="#3a2416" />
      <path d="M9 12.5l-3-1M15 12.5l3-1" stroke="#62402D" strokeWidth="1" />
    </>,
  },
  {
    nombre: 'mitón',
    icono: <>
      <path d="M7 20V9a2.5 2.5 0 0 1 5 0V4.5a2.5 2.5 0 0 1 5 0V15c0 3-2 5-5 5H7z" fill="#3E7D5A" />
      <rect x="6" y="17" width="12" height="4" rx="2" fill="#fff" />
    </>,
  },
  {
    nombre: 'muérdago',
    icono: <>
      <g fill="#3E7D5A">
        <ellipse cx="8" cy="9" rx="4.5" ry="2" transform="rotate(-25 8 9)" />
        <ellipse cx="16" cy="9" rx="4.5" ry="2" transform="rotate(25 16 9)" />
        <ellipse cx="12" cy="14" rx="4.5" ry="2" transform="rotate(90 12 14)" />
      </g>
      <circle cx="12" cy="7" r="1.5" fill="#F4E7D3" />
      <circle cx="16.5" cy="12" r="1.5" fill="#F4E7D3" />
      <circle cx="7.5" cy="12" r="1.5" fill="#F4E7D3" />
    </>,
  },
];

/** Adorno que cuelga de la esquina de la foto; rota entre las 20 variantes. */
export function XmasOrnament({ variante }: { variante: number }) {
  const adorno = ADORNOS[((variante % ADORNOS.length) + ADORNOS.length) % ADORNOS.length];
  return <span className="xmas-ornament" aria-hidden="true" title={adorno.nombre}>
    <svg viewBox="0 0 24 24" width="26" height="26" focusable="false">{adorno.icono}</svg>
  </span>;
}
