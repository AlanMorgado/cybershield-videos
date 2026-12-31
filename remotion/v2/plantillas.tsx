import type { FC, ReactNode } from 'react';
import { useCurrentFrame } from 'remotion';
import { AREA, T, TIPO, acentoDe } from './tokens';
import { Chip, Divisor, Entrada, Etiqueta, Panel, Titular } from './Marco';

export type PlantillaId =
  | 'alert_hook'
  | 'stat_block'
  | 'bridge_rings'
  | 'slogan_stack'
  | 'product_card'
  | 'split_compare'
  | 'trust_cards'
  | 'cta_button';

export type CapDatos = {
  plantilla: PlantillaId;
  etiqueta: string;
  pantalla: string[];
  chip: string | null;
  acento: 'orange' | 'cyan';
  cta?: string | null;
  sitio?: string;
};

/** Parte un texto en 2 lineas de maximo 20 caracteres (titular de la seccion 4). */
export function lineasTitular(texto: string): string[] {
  const palabras = String(texto ?? '').trim().split(/\s+/).filter(Boolean);
  if (!palabras.length) return [''];
  const lineas: string[] = [];
  let actual = '';
  for (const palabra of palabras) {
    const candidato = actual ? `${actual} ${palabra}` : palabra;
    if (candidato.length > 20 && actual) {
      lineas.push(actual);
      actual = palabra;
    } else {
      actual = candidato;
    }
  }
  if (actual) lineas.push(actual);
  return lineas.slice(0, 2);
}

/** Separa la cifra inicial ("3.2 GB") de su leyenda ("datos en riesgo"). */
export function partirCifra(texto: string): { cifra: string; leyenda: string } {
  const m = /^([\d.,]+\s?[A-Za-z%]*)\s+(.*)$/.exec(String(texto ?? '').trim());
  if (!m) return { cifra: String(texto ?? ''), leyenda: '' };
  return { cifra: m[1], leyenda: m[2] };
}

const Caja: FC<{ children: ReactNode }> = ({ children }) => (
  <div
    style={{
      position: 'absolute',
      left: AREA.left,
      top: AREA.top,
      width: AREA.width,
      height: AREA.bottom - AREA.top - 120,
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      gap: 34,
    }}
  >
    {children}
  </div>
);

const Apoyo: FC<{ texto: string; color?: string }> = ({ texto, color = T.support }) => (
  <div style={{ ...TIPO.apoyo, color }}>{texto}</div>
);

/** 1. Gancho de alerta: etiqueta + titular de 2 lineas (ultima en acento). */
const AlertaHook: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  return (
    <Caja>
      <Entrada>
        <Etiqueta texto={d.etiqueta || 'ALERTA'} acento={acento} icono="alerta" />
      </Entrada>
      <Entrada delayFrames={6}>
        <Titular lineas={lineasTitular(d.pantalla[0] ?? '')} acento={acento} />
      </Entrada>
      {d.pantalla[1] ? (
        <Entrada delayFrames={12}>
          <Apoyo texto={d.pantalla[1]} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 2. Contador con leyenda y chip obligatorio. La cifra se encoge si es larga para no salir de la zona segura. */
const StatBlock: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const { cifra, leyenda } = partirCifra(d.pantalla[0] ?? '');
  const escala = cifra.length > 7 ? Math.max(0.5, 7 / cifra.length) : 1;
  return (
    <Caja>
      <Entrada>
        <Etiqueta texto={d.etiqueta || 'DATO'} acento={acento} icono="escudo" />
      </Entrada>
      <Entrada delayFrames={5}>
        <div style={{ ...TIPO.cifra, fontSize: TIPO.cifra.fontSize * escala, color: acento, fontVariantNumeric: 'tabular-nums' }}>
          {cifra}
        </div>
      </Entrada>
      <Entrada delayFrames={9}>
        <Divisor acento={acento} />
        <div style={{ ...TIPO.apoyo, color: T.text, marginTop: 22 }}>{leyenda}</div>
      </Entrada>
      {d.pantalla[1] ? (
        <Entrada delayFrames={13}>
          <Apoyo texto={d.pantalla[1]} />
        </Entrada>
      ) : null}
      {d.chip ? (
        <Entrada delayFrames={16}>
          <Chip texto={d.chip} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 3. Frase puente con anillos de radar. */
const BridgeRings: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const frame = useCurrentFrame();
  const giro = frame * 0.6;
  return (
    <Caja>
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <svg width="360" height="360" viewBox="0 0 200 200" aria-hidden="true">
          {[70, 48, 26].map((r, i) => (
            <circle key={r} cx="100" cy="100" r={r} fill="none" stroke={acento} strokeOpacity={0.5 - i * 0.12} strokeWidth="1.5" />
          ))}
          <circle cx="100" cy="100" r="5" fill={acento} />
          <g transform={`rotate(${giro.toFixed(1)} 100 100)`}>
            <line x1="100" y1="100" x2="170" y2="100" stroke={acento} strokeOpacity="0.65" strokeWidth="1.5" />
          </g>
        </svg>
      </div>
      <Entrada delayFrames={4}>
        <Titular lineas={lineasTitular(d.pantalla[0] ?? '')} acento={acento} />
      </Entrada>
      {d.pantalla[1] ? (
        <Entrada delayFrames={10}>
          <Apoyo texto={d.pantalla[1]} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 4. Eslogan apilado con escudo. */
const SloganStack: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  return (
    <Caja>
      <Entrada>
        <svg width="132" height="132" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 2 20 5v7c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V5l8-3Z" stroke={acento} strokeWidth="1.4" />
          <path d="m8.4 12.2 2.6 2.6 4.6-5" stroke={acento} strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </Entrada>
      <Entrada delayFrames={6}>
        <Titular lineas={lineasTitular(d.pantalla[0] ?? '')} acento={acento} />
      </Entrada>
      {d.pantalla[1] ? (
        <Entrada delayFrames={12}>
          <Apoyo texto={d.pantalla[1]} color={T.text} />
        </Entrada>
      ) : null}
    </Caja>
  );
};

/** 5. Ficha de logo (solo Solucion y cierre) con lista de lo que se revisa. */
const ProductCard: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const items = d.pantalla.slice(1);
  return (
    <Caja>
      <Entrada>
        <Panel style={{ display: 'flex', alignItems: 'center', gap: 26 }}>
          <svg width="86" height="86" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M12 2 20 5v7c0 5-3.4 8.4-8 10-4.6-1.6-8-5-8-10V5l8-3Z" stroke={acento} strokeWidth="1.6" />
            <path d="m8.6 12.3 2.5 2.5 4.4-5.2" stroke={acento} strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <div>
            <div style={{ ...TIPO.etiqueta, color: T.support }}>CYBERSHIELD TI</div>
            <div style={{ ...TIPO.apoyo, color: T.text, fontSize: 32 }}>{d.etiqueta || 'SOLUCIÓN'}</div>
          </div>
        </Panel>
      </Entrada>
      <Entrada delayFrames={7}>
        <Titular lineas={lineasTitular(d.pantalla[0] ?? '')} acento={acento} escala={0.86} />
      </Entrada>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 8 }}>
        {items.map((item, i) => (
          <Entrada key={i} delayFrames={12 + i * 6}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="m5 12.5 4.4 4.4L19 7" stroke={acento} strokeWidth="2" strokeLinecap="round" />
              </svg>
              <div style={{ ...TIPO.apoyo, color: T.text }}>{item}</div>
            </div>
          </Entrada>
        ))}
      </div>
    </Caja>
  );
};

/** 6. Pantalla dividida: sin proteccion (#0F1114) contra CyberShield TI (#02131F). */
const SplitCompare: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  const columnas = [
    { fondo: T.compareSin, titulo: 'SIN PROTECCIÓN', texto: d.pantalla[0] ?? '', color: T.support },
    { fondo: T.compareCon, titulo: 'CYBERSHIELD TI', texto: d.pantalla[1] ?? d.pantalla[0] ?? '', color: acento },
  ];
  return (
    <Caja>
      <Entrada>
        <Etiqueta texto={d.etiqueta || 'COMPARATIVA'} acento={acento} icono="escudo" />
      </Entrada>
      <div style={{ display: 'flex', gap: 24 }}>
        {columnas.map((col, i) => (
          <Entrada key={col.titulo} delayFrames={4 + i * 7} style={{ flex: 1 }}>
            <div
              style={{
                backgroundColor: col.fondo,
                border: `1px solid ${i === 1 ? `${acento}66` : T.panelBorder}`,
                borderRadius: T.radius,
                padding: 30,
                minHeight: 460,
                display: 'flex',
                flexDirection: 'column',
                gap: 22,
              }}
            >
              <div style={{ ...TIPO.etiqueta, color: col.color, fontSize: 22 }}>{col.titulo}</div>
              <div style={{ ...TIPO.apoyo, color: i === 1 ? T.text : T.support }}>{col.texto}</div>
            </div>
          </Entrada>
        ))}
      </div>
    </Caja>
  );
};

/** 7. Tarjetas POR QUE CONFIAR escalonadas (maximo 2 capitulos con tarjetas por video). */
const TrustCards: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  return (
    <Caja>
      <Entrada>
        <Etiqueta texto={d.etiqueta || 'POR QUÉ CONFIAR'} acento={acento} icono="escudo" />
      </Entrada>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 26 }}>
        {d.pantalla.slice(0, 3).map((texto, i) => (
          <Entrada key={i} delayFrames={6 + i * 7} style={{ transform: `translateX(${i * 18}px)` }}>
            <Panel style={{ borderLeft: `3px solid ${acento}` }}>
              <div style={{ ...TIPO.apoyo, color: T.text }}>{texto}</div>
            </Panel>
          </Entrada>
        ))}
      </div>
    </Caja>
  );
};

/** 8. Cierre con boton cian grande y la URL. */
const CtaButton: FC<{ d: CapDatos }> = ({ d }) => {
  const acento = acentoDe(d.acento);
  return (
    <Caja>
      <Entrada>
        <Titular lineas={lineasTitular(d.pantalla[0] ?? d.cta ?? '')} acento={acento} />
      </Entrada>
      <Entrada delayFrames={8}>
        <div
          style={{
            marginTop: 18,
            backgroundColor: T.cyan,
            color: '#020A16',
            borderRadius: 999,
            padding: '34px 46px',
            textAlign: 'center',
            fontFamily: 'Space Grotesk, sans-serif',
            fontWeight: 700,
            fontSize: 52,
            lineHeight: 1.05,
          }}
        >
          {d.cta ?? 'Agenda tu diagnóstico gratuito'}
        </div>
      </Entrada>
      <Entrada delayFrames={14}>
        <div style={{ ...TIPO.etiqueta, color: T.support, textAlign: 'center' }}>{d.sitio ?? 'cybershieldti.net'}</div>
      </Entrada>
    </Caja>
  );
};

export const PLANTILLAS: Record<PlantillaId, FC<{ d: CapDatos }>> = {
  alert_hook: AlertaHook,
  stat_block: StatBlock,
  bridge_rings: BridgeRings,
  slogan_stack: SloganStack,
  product_card: ProductCard,
  split_compare: SplitCompare,
  trust_cards: TrustCards,
  cta_button: CtaButton,
};

