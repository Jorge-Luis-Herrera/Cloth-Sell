import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import './christmas.css';

/**
 * Capa decorativa de Navidad: SOLO frontend. Nieve, estrellas, luces y guirnaldas
 * hechas con CSS/SVG, sin imágenes nuevas ni llamadas al backend. Todo vive bajo
 * la clase `.xmas-on` en <html>, así se apaga entera con el botón 🎄.
 *
 * Rendimiento: se animan únicamente `transform` y `opacity`, la nieve usa
 * posiciones deterministas (no cambian entre renders) y `prefers-reduced-motion`
 * desactiva todo. Accesibilidad: la decoración es `aria-hidden` y no captura clics.
 */

const CLAVE = 'jenny-navidad';

/** Generador pseudoaleatorio con semilla: la nieve queda igual en cada visita. */
function mulberry32(semilla: number) {
  return () => {
    semilla |= 0;
    semilla = (semilla + 0x6d2b79f5) | 0;
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Por defecto la decoración aparece en diciembre y hasta el 6 de enero. */
function esTemporada() {
  const hoy = new Date();
  return hoy.getMonth() === 11 || (hoy.getMonth() === 0 && hoy.getDate() <= 6);
}

/** Prioridad: ?navidad=1/0 > elección guardada > fecha de temporada. */
function estadoInicial() {
  const parametro = new URLSearchParams(window.location.search).get('navidad');
  if (parametro === '1') return true;
  if (parametro === '0') return false;
  try {
    const guardado = localStorage.getItem(CLAVE);
    if (guardado === '1') return true;
    if (guardado === '0') return false;
  } catch { /* almacenamiento no disponible */ }
  return esTemporada();
}

type Copa = { id: number; izquierda: number; tamano: number; duracion: number; retraso: number; deriva: number; giro: number; opacidad: number; glifo: boolean };
type Estrella = { id: number; izquierda: number; arriba: number; tamano: number; duracion: number; retraso: number };
type Confeti = { id: number; x: number; y: number; dx: number; dy: number; rot: number; color: string; emoji: string; retraso: number };
type EstiloConVariables = CSSProperties & Record<`--${string}`, string | number>;

function crearCopos(): Copa[] {
  const azar = mulberry32(20261225);
  return Array.from({ length: 46 }, (_, id) => ({
    id,
    izquierda: azar() * 100,
    tamano: 5 + azar() * 9,
    duracion: 10 + azar() * 16,
    retraso: -azar() * 24,
    deriva: (azar() - 0.5) * 90,
    giro: 180 + azar() * 360,
    opacidad: 0.3 + azar() * 0.45,
    glifo: id % 3 === 0,
  }));
}

function crearEstrellas(): Estrella[] {
  const azar = mulberry32(1225);
  return Array.from({ length: 16 }, (_, id) => ({
    id,
    izquierda: 4 + azar() * 92,
    arriba: 4 + azar() * 88,
    tamano: 6 + azar() * 8,
    duracion: 3 + azar() * 4,
    retraso: -azar() * 6,
  }));
}

const COPOS = crearCopos();
const ESTRELLAS = crearEstrellas();
const COLORES = ['#c94f4f', '#e8b04b', '#3e7d5a', '#f2e8d8', '#b98a5c'];
const EMOJIS = ['', '', '❄', '🎁', '✦'];

export function ChristmasDecor() {
  const [activa, setActiva] = useState(estadoInicial);
  const [confeti, setConfeti] = useState<Confeti[]>([]);
  const siguienteId = useRef(0);

  useEffect(() => {
    document.documentElement.classList.toggle('xmas-on', activa);
    return () => document.documentElement.classList.remove('xmas-on');
  }, [activa]);

  // Confeti al añadir una prenda al carrito (evento lanzado desde main.tsx).
  useEffect(() => {
    if (!activa) return;
    const alAnadir = () => {
      const piezas: Confeti[] = Array.from({ length: 16 }, () => ({
        id: siguienteId.current++,
        x: window.innerWidth - 72,
        y: window.innerHeight - 96,
        dx: (Math.random() - 0.5) * 320,
        dy: -(Math.random() * 200 + 60),
        rot: (Math.random() - 0.5) * 720,
        color: COLORES[Math.floor(Math.random() * COLORES.length)],
        emoji: EMOJIS[Math.floor(Math.random() * EMOJIS.length)],
        retraso: Math.random() * 0.08,
      }));
      setConfeti(previo => [...previo, ...piezas]);
      const ids = new Set(piezas.map(pieza => pieza.id));
      window.setTimeout(() => setConfeti(previo => previo.filter(pieza => !ids.has(pieza.id))), 2200);
    };
    window.addEventListener('jenny:cart-add', alAnadir);
    return () => window.removeEventListener('jenny:cart-add', alAnadir);
  }, [activa]);

  const alternar = () => {
    setActiva(actual => {
      try { localStorage.setItem(CLAVE, actual ? '0' : '1'); } catch { /* sin almacenamiento */ }
      return !actual;
    });
  };

  return <>
    {activa && <div className="xmas-layer" aria-hidden="true">
      <div className="xmas-frost xmas-frost--top" />
      <div className="xmas-frost xmas-frost--bottom" />
      <span className="xmas-shooting" />
      {ESTRELLAS.map(estrella => <span
        key={estrella.id}
        className="xmas-star"
        style={{
          left: `${estrella.izquierda}%`,
          top: `${estrella.arriba}%`,
          '--x-size': `${estrella.tamano}px`,
          '--x-dur': `${estrella.duracion}s`,
          '--x-delay': `${estrella.retraso}s`,
        } as EstiloConVariables}
      />)}
      {COPOS.map(copo => <span
        key={copo.id}
        className={copo.glifo ? 'xmas-snowflake xmas-snowflake--glyph' : 'xmas-snowflake'}
        style={{
          left: `${copo.izquierda}%`,
          width: copo.tamano,
          height: copo.tamano,
          fontSize: copo.tamano,
          '--x-dur': `${copo.duracion}s`,
          '--x-delay': `${copo.retraso}s`,
          '--x-drift': `${copo.deriva}px`,
          '--x-spin': `${copo.giro}deg`,
          '--x-op': copo.opacidad,
        } as EstiloConVariables}
      >{copo.glifo ? '❄' : ''}</span>)}
    </div>}
    {confeti.length > 0 && <div className="xmas-confetti" aria-hidden="true">
      {confeti.map(pieza => <span
        key={pieza.id}
        className={`xmas-confetti-piece ${pieza.emoji ? 'xmas-confetti-piece--emoji' : 'xmas-confetti-piece--dot'}`}
        style={{
          left: pieza.x,
          top: pieza.y,
          '--c-dx': `${pieza.dx}px`,
          '--c-dy': `${pieza.dy}px`,
          '--c-rot': `${pieza.rot}deg`,
          '--c-delay': `${pieza.retraso}s`,
          '--c-color': pieza.color,
        } as EstiloConVariables}
      >{pieza.emoji}</span>)}
    </div>}
    <button
      type="button"
      className="xmas-toggle"
      data-on={activa}
      aria-pressed={activa}
      aria-label={activa ? 'Desactivar decoración navideña' : 'Activar decoración navideña'}
      title="Decoración navideña"
      onClick={alternar}
    >🎄</button>
  </>;
}
