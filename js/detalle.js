/* ═══════════════════════════════════════════════════════
   DETALLE DE PROPIEDAD — detalle.js
   - Lee ?slug= de la URL
   - Hidrata data-bind, data-bind-img, data-bind-href, data-bind-val
   - Galería con thumbnails clicables
   - Calendario sincronizado con Airbnb (vía Netlify Function)
   - Relacionadas: misma ciudad, excluyendo la actual
   - Formulario de reserva → POST a /api/reservation
   - JSON-LD Schema.org Accommodation
═══════════════════════════════════════════════════════ */

(function () {
  'use strict';

  // ── Utilidades ────────────────────────────────────
  function qs(sel, root = document) { return root.querySelector(sel); }
  function qsa(sel, root = document) { return Array.from(root.querySelectorAll(sel)); }

  function getSlug() {
    const params = new URLSearchParams(location.search);
    return params.get('slug');
  }

  function pluralize(n, sing, plur) { return n === 1 ? sing : plur; }

  function tr(key) {
    if (typeof I18N === 'undefined' || !I18N.t) return key;
    return I18N.t(key);
  }

  function formatPrecio(estudio) {
    if (estudio.precio == null) {
      return {
        html: `<span class="prop-hero__price-na">${tr('estudio.precio_consultar')}</span>`,
        note: tr('prop.precio_nota_consulta')
      };
    }
    const fmt = (n) => new Intl.NumberFormat('es-MX', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n);
    const unidad = estudio.unidad === 'noche'
      ? tr('estudio.precio_noche')
      : tr('estudio.precio_mes');
    const en = (typeof I18N !== 'undefined' && I18N.currentLang === 'en');
    const desde = estudio.desde ? `<small>${en ? 'From' : 'Desde'}</small> ` : '';
    const html = `${desde}$${fmt(estudio.precio)} <small>MXN</small> <span class="prop-hero__price-unit">${unidad}</span>`;
    return {
      html,
      note: estudio.nota_precio
        ? (en ? estudio.nota_precio.en : estudio.nota_precio.es)
        : tr('prop.precio_nota_' + (estudio.desde ? 'desde' : estudio.unidad === 'noche' ? 'noche' : 'mes'))
    };
  }

  function formatCondicion(estudio) {
    const c = estudio.condiciones || {};
    const parts = [];
    if (c.min_meses) parts.push(tr('estudio.min_meses').replace('{n}', c.min_meses));
    if (c.max_meses) parts.push(tr('estudio.max_meses').replace('{n}', c.max_meses));
    if (c.min_noches) parts.push(tr('estudio.min_noches').replace('{n}', c.min_noches));
    return parts.length ? parts.join(' · ') : tr('estudio.disponible');
  }

  // ── Fotos: portada primero, luego el resto en su orden ──
  function coverFor(estudio) {
    return CARDS.fallbackImg(estudio, CARDS.coverIndex(estudio.slug));
  }

  function fotosDe(estudio) {
    const total = CARDS.hasRealPhotos[estudio.slug] || 1;
    const cover = CARDS.coverIndex(estudio.slug);
    const orden = [cover];
    for (let i = 1; i <= total; i++) if (i !== cover) orden.push(i);
    return orden.map(i => ({
      src: CARDS.fallbackImg(estudio, i),
      caption: CARDS.captionFor(estudio.slug, i)
    }));
  }

  // ── Galería: mosaico + visor con todas las fotos ──
  function renderGallery(estudio) {
    const box = qs('[data-gallery]');
    if (!box) return;
    const fotos = fotosDe(estudio);
    const alt = (f, i) => f.caption || `${estudio.nombre}, foto ${i + 1}`;

    box.innerHTML = `
      <div class="gallery__grid">
        ${fotos.map((f, i) => `
          <button type="button" class="gallery__item" data-foto="${i}">
            <img src="${f.src}" alt="${alt(f, i)}" ${i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'}>
          </button>`).join('')}
      </div>
      <button type="button" class="btn btn--ghost gallery__all" data-foto="0">${tr('prop.ver_fotos').replace('{n}', fotos.length)}</button>
      <dialog class="lightbox" aria-label="${estudio.nombre}">
        <div class="lightbox__bar">
          <span>${estudio.nombre}</span>
          <button type="button" class="btn btn--ghost" data-close>${tr('prop.cerrar')}</button>
        </div>
        <div class="lightbox__list">
          ${fotos.map((f, i) => `
            <figure>
              <img src="${f.src}" alt="${alt(f, i)}" loading="lazy">
              ${f.caption ? `<figcaption>${f.caption}</figcaption>` : ''}
            </figure>`).join('')}
        </div>
      </dialog>`;

    const dialog = qs('dialog', box);
    const figuras = qsa('figure', dialog);
    qsa('[data-foto]', box).forEach(btn => {
      btn.addEventListener('click', () => {
        dialog.showModal();
        document.documentElement.style.overflow = 'hidden';
        const i = Number(btn.dataset.foto);
        if (i === 0) { dialog.scrollTop = 0; return; }
        // Las fotos previas cargan en diferido: se espera la elegida antes de saltar a ella
        const previas = figuras.slice(0, i + 1).map(f => { const im = qs('img', f); im.loading = 'eager'; return im.decode().catch(() => {}); });
        Promise.all(previas).then(() => figuras[i].scrollIntoView({ block: 'center', behavior: 'instant' }));
      });
    });
    qs('[data-close]', dialog).addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { document.documentElement.style.overflow = ''; });
  }

  // ── Render principal ──────────────────────────────
  function renderPropiedad(estudio, allEstudios) {
    if (!estudio) return;

    // Título de pestaña + meta
    document.title = `${estudio.nombre} — Estancias Vaguba`;
    setMeta('description', `${estudio.nombre} en ${estudio.zona}. Estancia amueblada lista para entrar.`);
    setOg('og:title', `${estudio.nombre} — Estancias Vaguba`);
    setOg('og:description', `${estudio.nombre} en ${estudio.zona}. Estancia amueblada lista para entrar.`);



    const precio = formatPrecio(estudio);
    const cond = estudio.condiciones || {};

    // Mapeo data-bind → valor
    const data = {
      'nombre':       estudio.nombre,
      'zona':         estudio.zona,
      'precio_html':  precio.html,
      'precio_nota':  precio.note,
      'huespedes':    cond.huespedes || '—',
      'habitaciones': cond.habitaciones || '—',
      'banos':        cond.banos || '—',
      'huespedes_lbl': cond.huespedes === 1 ? tr('estudio.huesped') : tr('estudio.huespedes'),
      'habitaciones_lbl': pluralize(cond.habitaciones, tr('estudio.habitaciones'), tr('estudio.habitaciones_pl')),
      'banos_lbl':    pluralize(cond.banos, tr('estudio.banos'), tr('estudio.banos_pl')),
      'condicion_text': formatCondicion(estudio),
      'slug':         estudio.slug,
      // "Reserva esta casa", pero "este estudio" / "este departamento"
      'res_title_a':  estudio.tipo === 'casa' ? tr('prop.res_title_a') : tr('prop.res_title_a').replace('esta', 'este'),
      'res_title_b':  estudio.nombre.split(' ')[0].toLowerCase(),
      'rel_ciudad':   ciudadNombre(estudio.ciudad)
    };

    // Aplicar bindings de texto
    qsa('[data-bind]').forEach(el => {
      const key = el.dataset.bind;
      if (data[key] === undefined) return;
      if (key === 'precio_html') {
        el.innerHTML = data[key];
      } else {
        el.textContent = data[key];
      }
    });

    // data-bind-href
    qsa('[data-bind-href]').forEach(el => {
      const key = el.dataset.bindHref;
      if (key === 'airbnb' && estudio.airbnb) {
        el.href = estudio.airbnb;
      }
    });

    // data-bind-val (hidden inputs del form)
    qsa('[data-bind-val]').forEach(el => {
      const key = el.dataset.bindVal;
      if (data[key] !== undefined) el.value = data[key];
    });

    // data-show-if: muestra elementos condicionalmente según campo del estudio
    qsa('[data-show-if]').forEach(el => {
      const key = el.dataset.showIf;
      if (estudio[key]) el.hidden = false;
    });

    // ── Precio: re-aplicar al cambiar idioma (unidad y nota) ──
    {
      const priceEl = qs('[data-bind="precio_html"]');
      const noteEl = qs('[data-bind="precio_nota"]');
      const applyPrice = () => {
        const p = formatPrecio(estudio);
        if (priceEl) priceEl.innerHTML = p.html;
        if (noteEl) noteEl.textContent = p.note;
      };
      if (!window._priceLangBound) {
        window._priceLangBound = true;
        window.addEventListener('ev:langchange', applyPrice);
      }
    }

    // ── Disponibilidad: aviso "Ocupada por el momento" ──
    if (estudio.disponible === false) {
      const actions = qs('.prop-hero__actions');
      let aviso = qs('.prop-hero__ocupada');
      if (!aviso && actions) {
        aviso = document.createElement('div');
        aviso.className = 'prop-hero__ocupada';
        aviso.setAttribute('role', 'status');
        actions.parentNode.insertBefore(aviso, actions);
      }
      const cta = actions ? actions.querySelector('.btn--primary') : null;
      if (cta) cta.removeAttribute('data-i18n');
      const applyOcupada = () => {
        const en = (typeof I18N !== 'undefined' && I18N.currentLang === 'en');
        if (aviso) {
          // Si el estudio tiene descripcion personalizada, usarla como subtítulo
          const subtitulo = estudio.descripcion
            ? (en ? (estudio.descripcion.en || estudio.descripcion.es) : estudio.descripcion.es)
            : (en ? 'Message us about future availability.' : 'Escríbenos para conocer disponibilidad futura.');
          aviso.innerHTML =
            '<strong>' +
            (en ? 'Currently booked' : 'Este estudio se encuentra actualmente rentado') + '</strong>' +
            '<span>' +
            subtitulo +
            '</span>';
        }
        if (cta) cta.textContent = en ? 'Check availability' : 'Consultar disponibilidad';
      };
      applyOcupada();
      if (!window._ocupadaLangBound) {
        window._ocupadaLangBound = true;
        window.addEventListener('ev:langchange', applyOcupada);
      }
    }

    // ── Reserva directa: WhatsApp en la ficha y, si también está en Airbnb, aviso de descuento ──
    {
      const actions = qs('.prop-hero__actions');
      if (actions && !qs('.prop-hero__wa')) {
        if (estudio.airbnb) {
          const aviso = document.createElement('p');
          aviso.className = 'prop-hero__directo';
          aviso.dataset.i18n = 'prop.directo';
          actions.parentNode.insertBefore(aviso, actions);
        }
        const wa = document.createElement('a');
        wa.className = 'btn btn--ghost prop-hero__wa';
        wa.target = '_blank';
        wa.rel = 'noopener';
        wa.href = `https://wa.me/${WHATSAPP.numero}`;
        wa.dataset.i18n = 'prop.cta_whatsapp';
        actions.insertBefore(wa, actions.children[1] || null);
        I18N.apply(I18N.currentLang);
        WHATSAPP.actualizar();
      }
    }

    // ── Renta mensual: aviso opcional ──
    if (estudio.renta_mensual) {
      const priceBlock = qs('.prop-hero__price-block');
      let nota = qs('.prop-hero__mensual');
      if (!nota && priceBlock) {
        nota = document.createElement('p');
        nota.className = 'prop-hero__mensual';
        priceBlock.appendChild(nota);
      }
      const applyMensual = () => {
        const en = (typeof I18N !== 'undefined' && I18N.currentLang === 'en');
        if (!nota) return;
        const rm = estudio.renta_mensual;
        if (rm && typeof rm === 'object' && rm.precio) {
          const fmt = new Intl.NumberFormat('es-MX').format(rm.precio);
          const luz = rm.luz ? (en ? (' · + ' + rm.luz + '% of the electricity bill') : (' · + ' + rm.luz + '% del recibo de luz')) : '';
          nota.innerHTML = (en ? '<strong>Also monthly:</strong> $' : '<strong>También por mes:</strong> $') + fmt + (en ? ' MXN/month' : ' MXN/mes') + luz;
        } else {
          nota.textContent = en
            ? 'Also available monthly — ask us about the monthly rate.'
            : 'También se renta por mes — pregunta por la tarifa mensual.';
        }
      };
      applyMensual();
      if (!window._mensualLangBound) {
        window._mensualLangBound = true;
        window.addEventListener('ev:langchange', applyMensual);
      }
    }

    // ── Descripción (debajo de las fotos, estilo Airbnb) ──
    if (estudio.descripcion) {
      const anchorAmen = qs('.prop-amenidades');
      let sec = qs('.prop-descripcion');
      if (!sec && anchorAmen && anchorAmen.parentNode) {
        sec = document.createElement('section');
        sec.className = 'prop-descripcion';
        sec.innerHTML = '<h2 class="prop-section__title prop-descripcion__title"></h2>'
          + '<p class="prop-descripcion__text"></p>';
        anchorAmen.parentNode.insertBefore(sec, anchorAmen);
      }
      const applyDesc = () => {
        const en = (typeof I18N !== 'undefined' && I18N.currentLang === 'en');
        const dd = estudio.descripcion;
        const txt = (dd && typeof dd === 'object') ? (en ? dd.en : dd.es) : dd;
        const s = qs('.prop-descripcion');
        if (s) {
          s.querySelector('.prop-descripcion__title').textContent = en ? 'Description' : 'Descripción';
          s.querySelector('.prop-descripcion__text').textContent = txt || '';
        }
      };
      applyDesc();
      if (!window._descLangBound) {
        window._descLangBound = true;
        window.addEventListener('ev:langchange', applyDesc);
      }
    }

    // ── Amenidades ────────────────────────────────
    const amenList = qs('[data-bind="amenidades_list"]');
    if (amenList && Array.isArray(estudio.amenidades)) {
      amenList.innerHTML = estudio.amenidades.map(a => `<li>${a}</li>`).join('');
    }

    // ── Galería ───────────────────────────────────
    renderGallery(estudio);

    // ── Calendario ────────────────────────────────
    if (estudio.airbnb && typeof CALENDAR !== 'undefined') {
      CALENDAR.mount(qs('[data-calendar]'), estudio);
    }

    // ── Relacionadas ─────────────────────────────
    const relGrid = qs('[data-related-grid]');
    if (relGrid && typeof CARDS !== 'undefined') {
      const related = allEstudios
        .filter(e => e.ciudad === estudio.ciudad && e.slug !== estudio.slug)
        .slice(0, 3);
      relGrid.innerHTML = CARDS.ordenar(related).map(e => CARDS.renderCard(e)).join('');
      if (typeof I18N !== 'undefined') I18N.apply(I18N.currentLang);
    }

    // ── JSON-LD Schema ───────────────────────────
    injectSchema(estudio);

    // ── Formulario ───────────────────────────────
    setupForm(estudio);
  }

  function ciudadNombre(c) {
    return { gdl: 'en Guadalajara', pv: 'en Puerto Vallarta', bahia: 'en Bahía' }[c] || '';
  }

  function setMeta(name, value) {
    let m = qs(`meta[name="${name}"]`);
    if (!m) { m = document.createElement('meta'); m.name = name; document.head.appendChild(m); }
    m.content = value;
  }
  function setOg(prop, value) {
    let m = qs(`meta[property="${prop}"]`);
    if (!m) { m = document.createElement('meta'); m.setAttribute('property', prop); document.head.appendChild(m); }
    m.content = value;
  }

  function injectSchema(estudio) {
    const tag = qs('#prop-schema');
    if (!tag) return;
    const cond = estudio.condiciones || {};
    const schema = {
      "@context": "https://schema.org",
      "@type": "Accommodation",
      "name": estudio.nombre,
      "description": `${estudio.nombre} en ${estudio.zona}, estancia amueblada lista para entrar.`,
      "url": location.href,
      "image": coverFor(estudio),
      "numberOfRooms": cond.habitaciones || undefined,
      "occupancy": cond.huespedes ? { "@type": "QuantitativeValue", "value": cond.huespedes } : undefined,
      "amenityFeature": (estudio.amenidades || []).map(a => ({ "@type": "LocationFeatureSpecification", "name": a })),
      "address": {
        "@type": "PostalAddress",
        "addressLocality": estudio.zona,
        "addressCountry": "MX"
      }
    };
    if (estudio.precio != null) {
      schema.offers = {
        "@type": "Offer",
        "price": estudio.precio,
        "priceCurrency": "MXN"
      };
    }
    // Remove undefined keys
    Object.keys(schema).forEach(k => schema[k] === undefined && delete schema[k]);
    tag.textContent = JSON.stringify(schema, null, 2);
  }

  function setupForm(estudio) {
    const form = qs('#reserva-form');
    // renderPropiedad corre de nuevo al cambiar idioma: enlazar el envío una sola vez
    if (!form || form.dataset.bound) return;
    form.dataset.bound = '1';

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const status = qs('[data-form-status]');
      const btn = form.querySelector('button[type="submit"]');
      const data = Object.fromEntries(new FormData(form).entries());

      // Validación simple
      if (!data.nombre || !data.email || !data.checkin || !data.checkout) {
        status.textContent = tr('form.requerido');
        status.className = 'reserva-form__status reserva-form__status--err';
        return;
      }
      if (new Date(data.checkout) <= new Date(data.checkin)) {
        status.textContent = tr('prop.form_fechas_invalidas');
        status.className = 'reserva-form__status reserva-form__status--err';
        return;
      }

      btn.disabled = true;
      const originalLabel = btn.textContent;
      btn.textContent = tr('form.enviando');
      status.textContent = '';
      status.className = 'reserva-form__status';

      try {
        const res = await fetch('/.netlify/functions/reservation', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...data,
            propiedad_slug: estudio.slug,
            propiedad_nombre: estudio.nombre,
            propiedad_url: location.href,
            lang: (I18N && I18N.currentLang) || 'es'
          })
        });
        if (!res.ok) throw new Error('http ' + res.status);
        status.textContent = tr('prop.form_ok');
        status.className = 'reserva-form__status reserva-form__status--ok';
        form.reset();
      } catch (err) {
        status.textContent = tr('form.error') + ' — ' + tr('prop.form_fallback');
        status.className = 'reserva-form__status reserva-form__status--err';
      } finally {
        btn.disabled = false;
        btn.textContent = originalLabel;
      }
    });
  }

  // ── Bootstrap ─────────────────────────────────────
  function init() {
    if (typeof ESTUDIOS === 'undefined') return;

    const slug = getSlug();
    if (!slug) {
      // Sin slug → redirigir al catálogo
      location.href = '../propiedades.html';
      return;
    }

    const estudio = ESTUDIOS.find(e => e.slug === slug);
    if (!estudio) {
      // Slug inválido → 404 inline
      const main = qs('.prop-hero');
      if (main) {
        main.innerHTML = `<div style="text-align:center; padding: 6rem 1rem;">
          <h1 class="prop-hero__title">${tr('prop.404_title')}</h1>
          <p class="prop-section__lead" style="margin: 1.5rem auto;">${tr('prop.404_lead')}</p>
          <a href="../propiedades.html" class="btn btn--primary">${tr('prop.404_cta')}</a>
        </div>`;
      }
      return;
    }

    renderPropiedad(estudio, ESTUDIOS);

    // Re-render al cambiar idioma
    window.addEventListener('ev:langchange', () => {
      renderPropiedad(estudio, ESTUDIOS);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

