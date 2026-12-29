/**
 * Netlify Function: ical-proxy
 *
 * Recibe ?slug=<propiedad> y resuelve a la URL iCal de Airbnb
 * configurada como variable de entorno: ICAL_URL_<SLUG_EN_MAYUSCULAS_CON_GUION_BAJO>
 *
 * Ej: slug = "casa-heidi" → env var = ICAL_URL_CASA_HEIDI
 *
 * Hace fetch, cachea 5 minutos en memoria y devuelve text/calendar.
 * El feed de Airbnb trae el enlace de cada reservación y los últimos dígitos del
 * teléfono del huésped: aquí solo se publican las fechas ocupadas.
 * Si Airbnb falla, se sirve la última copia buena por un máximo de 6 horas.
 */

const cache = new Map(); // slug → { ts, data }
const TTL_MS = 5 * 60 * 1000;
const STALE_MS = 6 * 60 * 60 * 1000;

/** Deja solo DTSTART/DTEND de cada evento. Lanza error si no es un iCal completo. */
export function soloFechas(ics) {
  if (!/BEGIN:VCALENDAR/.test(ics) || !/END:VCALENDAR/.test(ics)) throw new Error('not an iCal feed');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Estancias Vaguba//ES'];
  // Primero se unen las líneas partidas (RFC 5545)
  for (const line of ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (/^(BEGIN|END):VEVENT\s*$/.test(line)) out.push(line.trim());
    else {
      const m = line.match(/^(DTSTART|DTEND)[^:]*:(\d{8})/);
      if (m) out.push(`${m[1]};VALUE=DATE:${m[2]}`);
    }
  }
  out.push('END:VCALENDAR');
  return out.join('\r\n');
}

function slugToEnvKey(slug) {
  return 'ICAL_URL_' + slug.replace(/-/g, '_').toUpperCase();
}

export default async (request, context) => {
  const url = new URL(request.url);
  const slug = (url.searchParams.get('slug') || '').trim();

  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept'
  };

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: cors });
  }

  if (!slug) {
    return new Response('Missing slug', { status: 400, headers: cors });
  }

  if (!/^[a-z0-9-]+$/i.test(slug)) {
    return new Response('Invalid slug', { status: 400, headers: cors });
  }

  const envKey = slugToEnvKey(slug);
  const icalUrl = process.env[envKey] || Netlify?.env?.get?.(envKey);

  if (!icalUrl) {
    return new Response(
      `# No iCal URL configured for slug ${slug}\n# Set env var ${envKey} in Netlify`,
      { status: 404, headers: { ...cors, 'Content-Type': 'text/calendar' } }
    );
  }

  // Cache
  const now = Date.now();
  const hit = cache.get(slug);
  if (hit && now - hit.ts < TTL_MS) {
    return new Response(hit.data, {
      status: 200,
      headers: { ...cors, 'Content-Type': 'text/calendar', 'X-Cache': 'HIT' }
    });
  }

  try {
    const upstream = await fetch(icalUrl, {
      headers: { 'User-Agent': 'EstanciasVaguba/1.0 (+https://estanciasvaguba.com)' },
      signal: AbortSignal.timeout(8000)
    });
    if (!upstream.ok) throw new Error(`upstream ${upstream.status}`);
    const text = soloFechas(await upstream.text());
    cache.set(slug, { ts: now, data: text });
    return new Response(text, {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': 'text/calendar',
        'Cache-Control': 'public, max-age=300',
        'X-Cache': 'MISS'
      }
    });
  } catch (err) {
    // El mensaje puede incluir el enlace privado: no se devuelve ni se registra completo
    console.error(`ical-proxy ${slug}: ${err.name}`);
    if (hit && now - hit.ts < STALE_MS) {
      return new Response(hit.data, {
        status: 200,
        headers: { ...cors, 'Content-Type': 'text/calendar', 'X-Cache': 'STALE' }
      });
    }
    return new Response('Calendar unavailable', { status: 502, headers: cors });
  }
};

export const config = { path: '/.netlify/functions/ical-proxy' };
