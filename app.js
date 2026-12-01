'use strict';
/* Menú Casa — PWA sin servidor. Datos de la casa en localStorage; fotos propias en IndexedDB. */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eur = n => (Math.round(n * 100) / 100).toLocaleString('es-ES', {minimumFractionDigits: 2, maximumFractionDigits: 2}) + ' €';
const num = (n, d = 1) => (Math.round(n * Math.pow(10, d)) / Math.pow(10, d)).toLocaleString('es-ES', {maximumFractionDigits: d});
const KEY = 'menucasa:v1';
const MERCADONA = 'https://tienda.mercadona.es';
const TAG_EMOJI = {carne: '🥩', huevo: '🍳', legumbre: '🫘', pollo: '🍗', pasta: '🍝', pescado: '🐟', verdura: '🥗', casa: '🍽️'};
const PROMPT_MAESTRO = 'Fotografía de comida realista para una app de recetas. Plato casero español servido en un plato o cuenco de cerámica sencillo, ración generosa, sobre una mesa de madera clara. Luz natural suave de ventana, vista en ángulo de 45 grados, fondo de cocina desenfocado, colores naturales, aspecto apetitoso pero real (cocinado en casa, sin emplatado de restaurante). Sin texto, sin manos, sin logotipos, sin marcas. Formato horizontal 4:3.';

let D = null;          // menu.json (solo lectura)
let S = null;          // estado del usuario
const FOTOS = new Map(); // id -> object URL de foto propia

/* ---------- estado ---------- */
function planInicial() {
  return D.semanas.flatMap(w => w.dias.map(d => ({c: d.comida === 'FESTIVO' ? 'LIBRE' : d.comida, d: d.cena === 'FESTIVO' ? 'LIBRE' : d.cena})));
}
function estadoInicial() {
  return {v: 1, plan: planInicial(), cursor: 0, boughtUntil: 0, N: 7, base: true, personas: 4.5,
          pantry: {}, ya: {}, chk: {}, compras: [], custom: {}, undo: null};
}
function cargar() {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (t && t.v === 1) {
      const st = Object.assign(estadoInicial(), t); const ini = planInicial();
      if (!st.mig10) { // menú de 10 semanas: añade S9-S10 y rellena huecos «Libre» que antes eran festivos
        for (let i = 0; i < st.plan.length && i < ini.length; i++) { if (st.plan[i].c === 'LIBRE' && ini[i].c !== 'LIBRE') st.plan[i].c = ini[i].c; if (st.plan[i].d === 'LIBRE' && ini[i].d !== 'LIBRE') st.plan[i].d = ini[i].d; }
        if (st.plan.length < ini.length && st.plan.length % 7 === 0) st.plan = st.plan.concat(ini.slice(st.plan.length));
        st.mig10 = 1;
      }
      return st;
    }
  } catch (e) {}
  const e = estadoInicial(); e.mig10 = 1; return e;
}
function guardar() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { toast('No se pudo guardar: almacenamiento lleno'); } }
const R = id => D.recetas[id] || S.custom[id] || null;
const todasRecetas = () => Object.values(Object.assign({}, D.recetas, S.custom));
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2600); }

/* ---------- fotos propias (IndexedDB) ---------- */
function idb() {
  return new Promise((ok, ko) => {
    if (!window.indexedDB) return ko(new Error('sin IndexedDB'));
    const q = indexedDB.open('menucasa', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('fotos');
    q.onsuccess = () => ok(q.result);
    q.onerror = () => ko(q.error);
  });
}
async function fotosCargar() {
  try {
    const db = await idb();
    await new Promise(ok => {
      const st = db.transaction('fotos').objectStore('fotos'); const rq = st.openCursor();
      rq.onsuccess = () => { const c = rq.result; if (c) { FOTOS.set(c.key, URL.createObjectURL(c.value)); c.continue(); } else ok(); };
      rq.onerror = () => ok();
    });
  } catch (e) {}
}
async function fotoGuardar(id, blob) {
  const db = await idb();
  await new Promise((ok, ko) => { const tx = db.transaction('fotos', 'readwrite'); tx.objectStore('fotos').put(blob, id); tx.oncomplete = ok; tx.onerror = () => ko(tx.error); });
  if (FOTOS.has(id)) URL.revokeObjectURL(FOTOS.get(id));
  FOTOS.set(id, URL.createObjectURL(blob));
}
async function fotoBorrar(id) {
  const db = await idb();
  await new Promise(ok => { const tx = db.transaction('fotos', 'readwrite'); tx.objectStore('fotos').delete(id); tx.oncomplete = ok; });
  if (FOTOS.has(id)) { URL.revokeObjectURL(FOTOS.get(id)); FOTOS.delete(id); }
}
function reducirImagen(file, max = 1100) {
  return new Promise((ok, ko) => {
    const img = new Image(); const u = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u);
      c.toBlob(b => b ? ok(b) : ko(new Error('no se pudo convertir')), 'image/jpeg', 0.84);
    };
    img.onerror = () => { URL.revokeObjectURL(u); ko(new Error('imagen no válida')); };
    img.src = u;
  });
}
function hue(id) { let h = 0; for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; }
function fotoHtml(id, cls = '', etiqueta = true) {
  const r = R(id); const tag = r ? r.tag : 'casa';
  const own = FOTOS.get(id);
  const src = own || ('foto-' + encodeURIComponent(id) + '.jpg');
  return `<div class="foto ${cls}" style="--h:${hue(id)}"><span class="ph">${TAG_EMOJI[tag] || '🍽️'}</span><img src="${esc(src)}" alt="" loading="lazy" onload="this.classList.add('ok')" onerror="this.remove()">${etiqueta && cls !== 'sm' ? '<small>Foto orientativa</small>' : ''}</div>`;
}

/* ---------- cálculo de coste y lista de la compra ---------- */
const cat = k => D.catalogo[k];
function costeReceta(r) {
  let t = 0;
  for (const [k, q] of Object.entries(r.ingredientes || {})) { const c = cat(k); if (c) t += q / c.envase * c.precio; }
  return t;
}
function ventana() {
  const ini = Math.min(Math.max(S.cursor, S.boughtUntil), S.plan.length);
  const fin = Math.min(S.plan.length, ini + S.N);
  return [ini, fin];
}
function necesidad(ini, fin) {
  const need = {};
  for (let i = ini; i < fin; i++) {
    for (const rid of [S.plan[i].c, S.plan[i].d]) {
      const r = rid === 'LIBRE' ? null : R(rid); if (!r) continue;
      for (const [k, q] of Object.entries(r.ingredientes || {})) need[k] = (need[k] || 0) + q;
    }
  }
  if (S.base && fin > ini) for (const [k, q] of Object.entries(D.base_semanal)) need[k] = (need[k] || 0) + q * (fin - ini) / 7;
  return need;
}
function calcLista() {
  const [ini, fin] = ventana(); const need = necesidad(ini, fin); const items = [];
  const orden = ['Fruta y verdura', 'Carne y pescado', 'Charcutería, lácteos y huevos', 'Panadería', 'Congelados', 'Despensa'];
  for (const k of Object.keys(need)) {
    const c = cat(k); if (!c) continue;
    const q = need[k]; const stock = c.perecedero ? 0 : (S.pantry[k] || 0);
    const neto = Math.max(0, q - stock);
    const packs = neto > 0 ? Math.ceil(neto / c.envase - 1e-9) : 0;
    items.push({k, c, need: q, packs, coste: packs * c.precio, ya: !!S.ya[k], sobra: packs ? packs * c.envase - neto : 0});
  }
  items.sort((a, b) => orden.indexOf(a.c.seccion) - orden.indexOf(b.c.seccion) || a.c.corto.localeCompare(b.c.corto, 'es'));
  const activos = items.filter(i => i.packs > 0 && !i.ya);
  return {ini, fin, items, activos, total: activos.reduce((a, i) => a + i.coste, 0)};
}
function qtyTxt(k, n) {
  const c = cat(k); if (!c) return num(n) + ' ' + k;
  const f = n;
  if (c.unidad === 'g') return (f >= 1000 ? num(f / 1000, 2) + ' kg' : Math.round(f) + ' g') + ' de ' + c.corto;
  if (c.unidad === 'ml') return (f >= 1000 ? num(f / 1000, 2) + ' L' : Math.round(f) + ' ml') + ' de ' + c.corto;
  return num(f) + ' ' + c.corto;
}
function packTxt(i) {
  const c = i.c; const tam = c.unidad === 'g' ? (c.envase >= 1000 ? num(c.envase / 1000, 2) + ' kg' : c.envase + ' g')
    : c.unidad === 'ml' ? (c.envase >= 1000 ? num(c.envase / 1000, 2) + ' L' : c.envase + ' ml') : (c.envase > 1 ? c.envase + ' ' + c.unidad : '');
  return (i.packs > 1 ? i.packs + ' × ' : '') + c.nombre;
}
function visperas() {
  const sig = S.plan[S.cursor + 1]; const av = [];
  if (!sig) return av;
  const ings = new Set();
  for (const rid of [sig.c, sig.d]) { const r = rid === 'LIBRE' ? null : R(rid); if (r) Object.keys(r.ingredientes || {}).forEach(k => ings.add(k)); }
  if (ings.has('garbanzo')) av.push('Poner los garbanzos en remojo');
  if (ings.has('alubia')) av.push('Poner las alubias en remojo');
  if (ings.has('merluza')) av.push('Pasar la merluza del congelador a la nevera');
  return av;
}

/* ---------- Mercadona ---------- */
function payloadMercadona(lista) {
  const l = lista.activos.filter(i => i.c.mercadona_id).map(i => i.c.mercadona_id + ':' + i.packs);
  return 'MENUCASA|' + l.join(',');
}
function bookmarklet() {
  const f = `(async()=>{try{
if(location.hostname.indexOf('tienda.mercadona.es')<0){alert('Abre primero tienda.mercadona.es y vuelve a pulsar este marcador.');return}
var t='';var m=location.hash.match(/menucasa=([^&]+)/);if(m){try{t=decodeURIComponent(m[1])}catch(e){}}
if(t.indexOf('MENUCASA|')!==0&&navigator.clipboard&&navigator.clipboard.readText){try{t=await navigator.clipboard.readText()}catch(e){}}
t=(t||'').trim();
if(t.indexOf('MENUCASA|')!==0){t=(prompt('Pega aquí el código de Menú Casa (botón Ir a Mercadona)')||'').trim()}
if(t.indexOf('MENUCASA|')!==0){alert('No he encontrado un código de Menú Casa. Pulsa antes Ir a Mercadona en la app.');return}
var ls=t.slice(9).split(',').filter(Boolean).map(function(x){var i=x.lastIndexOf(':');return {quantity:+x.slice(i+1),product_id:x.slice(0,i),sources:['+PL']}}).filter(function(l){return l.product_id&&l.quantity>0});
var c=null;try{c=JSON.parse(localStorage.getItem('MO-cart')||'null')}catch(e){}
if(!c||typeof c!=='object')c={};
if(!c.id)c.id=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():'menucasa-'+Date.now();
if(!Array.isArray(c.lines))c.lines=[];
var mp={};c.lines.forEach(function(l){mp[l.product_id]=l});
ls.forEach(function(l){var e=mp[l.product_id];if(e){e.quantity=Math.max(e.quantity,l.quantity)}else{c.lines.push(l);mp[l.product_id]=l}});
localStorage.setItem('MO-cart',JSON.stringify(c));
if(confirm('Añadidos '+ls.length+' productos al carro de Mercadona. No se ha pagado nada. ¿Recargar para verlos?'))location.reload();
}catch(e){alert('Menú Casa: '+e.message)}})()`;
  return 'javascript:' + f.replace(/\n/g, '');
}

/* ---------- vistas ---------- */
const TABS = [['hoy', 'Hoy', '🍽️'], ['plan', 'Plan', '🗓️'], ['compra', 'Compra', '🛒'], ['recetas', 'Recetas', '📖'], ['mas', 'Más', '⚙️']];
const route = () => { const h = (location.hash || '#hoy').slice(1).split('/'); return {v: h[0] || 'hoy', a: decodeURIComponent(h[1] || '')}; };

function nombreComida(rid) { return rid === 'LIBRE' ? 'Libre (comida fuera o sin cocinar)' : (R(rid) ? R(rid).nombre : rid); }

function vHoy() {
  const i = S.cursor; const dia = S.plan[i];
  if (!dia) return `<div class="top"><h1>Hoy</h1></div><div class="card pad stack"><p>El plan ha terminado. Alárgalo una semana más o empieza de nuevo.</p><button class="btn p" data-act="extender">Añadir una semana</button><button class="btn" data-act="reiniciarcursor">Volver al día 1</button></div>`;
  const av = visperas();
  const faltan = S.boughtUntil - S.cursor;
  const bloque = (k, rid, m) => {
    if (rid === 'LIBRE') return `<div class="card pad"><div class="k" style="font-size:12px;font-weight:700;color:var(--muted);letter-spacing:.05em;text-transform:uppercase">${k}</div><h3 style="margin:4px 0">Libre</h3><p class="sub">Sin cocinar, no entra en la compra.</p><button class="btn s" data-act="cambiar" data-i="${i}" data-m="${m}">Poner un plato</button></div>`;
    const r = R(rid); const c = costeReceta(r);
    return `<div class="card meal"><a href="#receta/${encodeURIComponent(rid)}" style="text-decoration:none;color:inherit">${fotoHtml(rid)}<div class="body"><div class="k" style="font-size:12px;font-weight:700;color:var(--muted);letter-spacing:.05em;text-transform:uppercase">${k}</div><h3>${esc(r.nombre)}</h3><div class="meta"><span>⏱ ${r.minutos} min</span><span>≈ ${eur(c / 4.5)} por ración</span>${r.origen === 'tuya' ? '<span class="chip">de casa</span>' : ''}</div></div></a><div class="row wrap" style="padding:0 14px 14px"><a class="btn p" style="text-decoration:none;display:inline-flex;align-items:center" href="#receta/${encodeURIComponent(rid)}">Ver y cocinar</a><button class="btn" data-act="cambiar" data-i="${i}" data-m="${m}">Cambiar</button></div></div>`;
  };
  return `<div class="top"><div><h1>Hoy</h1><p class="sub">Día ${i + 1} de ${S.plan.length} del plan</p></div></div>
  <div class="stack">
    ${av.length ? `<div class="note">🌙 Esta noche: ${av.map(esc).join('; ')}.</div>` : ''}
    ${faltan <= 0 ? `<div class="note">Aún no has comprado para hoy. <a href="#compra">Hacer la lista de la compra</a></div>` : (faltan <= 2 ? `<div class="note">Te quedan ${faltan} día(s) con compra hecha. <a href="#compra">Prepara la siguiente lista</a></div>` : '')}
    ${bloque('Comida', dia.c, 'c')}
    ${bloque('Cena', dia.d, 'd')}
    <div class="row wrap">
      <button class="btn p grow" data-act="hecho">Hecho: pasar al día siguiente</button>
      <button class="btn grow" data-act="saltar">Hoy no cocino: mover al final</button>
    </div>
    ${S.cursor > 0 ? '<button class="btn s" data-act="atras">← Volver al día anterior</button>' : ''}
  </div>`;
}

const SECCIONES = ['Fruta y verdura', 'Carne y pescado', 'Charcutería, lácteos y huevos', 'Panadería', 'Congelados', 'Despensa'];
function qtySolo(k, n) {
  const c = cat(k); if (!c) return num(n);
  if (c.unidad === 'g') return n >= 1000 ? num(n / 1000, 2) + ' kg' : Math.round(n) + ' g';
  if (c.unidad === 'ml') return n >= 1000 ? num(n / 1000, 2) + ' L' : Math.round(n) + ' ml';
  return num(n, 1) + ' ud';
}
function materialesSemana(w) {
  const ini = w * 7, fin = Math.min(S.plan.length, ini + 7);
  const rec = {}, base = {};
  for (let i = ini; i < fin; i++) for (const rid of [S.plan[i].c, S.plan[i].d]) {
    const r = rid === 'LIBRE' ? null : R(rid); if (!r) continue;
    for (const [k, q] of Object.entries(r.ingredientes || {})) rec[k] = (rec[k] || 0) + q;
  }
  for (const [k, q] of Object.entries(D.base_semanal || {})) base[k] = q * (fin - ini) / 7;
  return {rec, base};
}
function listaMateriales(m) {
  const coste = Object.entries(m).reduce((a, [k, q]) => a + (cat(k) ? q / cat(k).envase * cat(k).precio : 0), 0);
  let h = '';
  for (const sec of SECCIONES) {
    const ks = Object.keys(m).filter(k => cat(k) && cat(k).seccion === sec && m[k] > 0).sort((a, b) => cat(a).corto.localeCompare(cat(b).corto, 'es'));
    if (!ks.length) continue;
    h += `<div class="msec"><b>${esc(sec)}</b>` + ks.map(k => `<div class="row" style="justify-content:space-between;padding:3px 0;border-bottom:1px solid var(--line)"><span>${esc(cat(k).corto.charAt(0).toUpperCase() + cat(k).corto.slice(1))}</span><span class="sub">${esc(qtySolo(k, m[k]))}</span></div>`).join('') + '</div>';
  }
  return {h, coste};
}
function vPlan() {
  const semanas = Math.ceil(S.plan.length / 7);
  const r = route(); const pedida = r.a !== '' && !isNaN(+r.a) ? +r.a : Math.floor(Math.min(S.cursor, S.plan.length - 1) / 7);
  const w = Math.max(0, Math.min(semanas - 1, pedida));
  let h = `<div class="top"><div><h1>Plan</h1><p class="sub">Sin fechas. Toca un plato para cambiarlo. Debajo, todo lo que usarás esa semana.</p></div></div>
    <div class="chips">${Array.from({length: semanas}, (_, k) => `<button data-act="irsemana" data-w="${k}" aria-pressed="${k === w}">S${k + 1}</button>`).join('')}</div><div class="stack">`;
  h += `<div class="card"><h3 style="padding:12px 14px">Semana ${w + 1}</h3>`;
  for (let i = w * 7; i < Math.min(S.plan.length, w * 7 + 7); i++) {
    const d = S.plan[i];
    const lbl = rid => rid === 'LIBRE' ? 'Libre' : esc(R(rid) ? R(rid).nombre : rid);
    h += `<div class="dia ${i === S.cursor ? 'hoy' : ''} ${i < S.cursor ? 'hecho' : ''}"><div class="dn">Día ${i + 1}${i === S.cursor ? ' · hoy' : ''}${i < S.boughtUntil ? ' · comprado' : ''}</div>
      <button class="slot ${d.c === 'LIBRE' ? 'libre' : ''}" data-act="slot" data-i="${i}" data-m="c"><i>Comida</i>${lbl(d.c)}</button>
      <button class="slot ${d.d === 'LIBRE' ? 'libre' : ''}" data-act="slot" data-i="${i}" data-m="d"><i>Cena</i>${lbl(d.d)}</button></div>`;
  }
  h += '</div>';
  const m = materialesSemana(w); const A = listaMateriales(m.rec), B = listaMateriales(m.base);
  h += `<div class="card pad stack"><h3 style="margin:0">🧺 Materiales de la semana ${w + 1}</h3>
    <p class="sub">Todo lo que se usa en las recetas de arriba · ingredientes ≈ ${eur(A.coste)}</p>${A.h || '<p class="sub">Sin recetas esta semana.</p>'}</div>
    <div class="card pad stack"><h3 style="margin:0">☕ Cesta base de la semana</h3>
    <p class="sub">Desayunos, meriendas, fruta y café (no dependen de las recetas) · ≈ ${eur(B.coste)}</p>${B.h}</div>`;
  return h + `<div class="row wrap"><button class="btn p grow" data-act="extender">Añadir una semana</button></div></div>`;
}
function vCompra() {
  const L = calcLista(); const cabecera = `<div class="top"><div><h1>Compra</h1><p class="sub">Días ${L.ini + 1} a ${L.fin} del plan${L.fin <= L.ini ? ' (nada que comprar)' : ''}</p></div></div>`;
  if (L.fin <= L.ini) return cabecera + `<div class="card pad stack"><p>No quedan días sin comprar en el plan.</p><button class="btn p" data-act="extender">Añadir una semana</button></div>`;
  const mer = L.items.filter(i => i.packs > 0 && i.c.mercadona_id);
  const otras = L.items.filter(i => i.packs > 0 && !i.c.mercadona_id);
  const nYa = L.items.filter(i => i.ya).length;
  const bySec = {}; mer.forEach(i => (bySec[i.c.seccion] = bySec[i.c.seccion] || []).push(i));
  const fila = i => `<div class="it"><input type="checkbox" id="c_${i.k}" data-chk="${i.k}" ${S.chk[i.k] ? 'checked' : ''} aria-label="${esc(i.c.corto)}"><div class="grow"><span class="nm">${esc(packTxt(i))}${i.c.tienda === 'T' ? ' <span class="chip w">Tifer</span>' : ''}</span><span class="mt">${i.c.mercadona_id ? `<a href="${MERCADONA}/product/${esc(i.c.mercadona_id)}" target="_blank" rel="noopener">ver en Mercadona</a> · ` : ''}necesitas ${esc(qtyTxt(i.k, i.need))}${i.ya ? '' : ''}</span></div><div style="text-align:right"><div class="pr">${eur(i.ya ? 0 : i.coste)}</div><button class="btn s" data-act="ya" data-k="${i.k}" style="margin-top:4px">${i.ya ? 'Quitar «ya tengo»' : 'Ya lo tengo'}</button></div></div>`;
  let h = cabecera + `<div class="stack">
  <div class="card pad stack">
    <div class="row"><div class="grow"><div class="sub">Total estimado</div><div class="tot">${eur(L.total)}</div></div><div class="sub" style="text-align:right">${num(L.total / (L.fin - L.ini) / 4, 2)} € por persona y día<br>${L.activos.length} productos</div></div>
    <div class="cols2"><label class="f">Días a comprar<select data-set="N">${[3, 5, 7, 10, 14].map(n => `<option value="${n}" ${n === S.N ? 'selected' : ''}>${n} días</option>`).join('')}</select></label>
    <label class="f">Cesta básica<select data-set="base"><option value="1" ${S.base ? 'selected' : ''}>Incluir (leche, yogures, fruta…)</option><option value="0" ${!S.base ? 'selected' : ''}>No incluir</option></select></label></div>
    <button class="btn p block" data-act="mercadona">🛒 Ir a Mercadona a comprar</button>
    <div class="row wrap"><button class="btn grow" data-act="comprahecha">✓ Compra hecha</button>${S.undo ? '<button class="btn grow" data-act="deshacer">Deshacer última compra</button>' : ''}</div>
    <p class="sub">Descuenta lo que hay en <a href="#despensa">tu despensa</a>${nYa ? ` y ${nYa} producto(s) marcados «ya lo tengo»` : ''}. Los precios son del ${esc(D.meta.fuente_precios.split(',').pop().trim())}: pueden haber cambiado.</p>
  </div>`;
  for (const [sec, its] of Object.entries(bySec)) h += `<div class="card sec"><h3>${esc(sec)}<span>${eur(its.filter(i => !i.ya).reduce((a, i) => a + i.coste, 0))}</span></h3>${its.map(fila).join('')}</div>`;
  if (otras.length) h += `<div class="card sec"><h3>Otra tienda (Tifer, Lidl…)<span>${eur(otras.reduce((a, i) => a + (i.ya ? 0 : i.coste), 0))}</span></h3>${otras.map(i => `<div class="it"><input type="checkbox" data-chk="${i.k}" ${S.chk[i.k] ? 'checked' : ''} aria-label="${esc(i.c.corto)}"><div class="grow"><span class="nm">${esc(i.c.corto)}</span><span class="mt">necesitas ${esc(qtyTxt(i.k, i.need))} · precio estimado, no está en Mercadona</span></div><div class="pr">${eur(i.ya ? 0 : i.coste)}</div></div>`).join('')}</div>`;
  return h + '</div>';
}

function vRecetas() {
  const q = (vRecetas.q || '').toLowerCase(); const f = vRecetas.f || 'todas';
  let rs = todasRecetas();
  if (f === 'L' || f === 'C') rs = rs.filter(r => r.comida === f); else if (f !== 'todas') rs = rs.filter(r => r.tag === f);
  if (q) rs = rs.filter(r => r.nombre.toLowerCase().includes(q));
  rs.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const chip = (k, t) => `<button data-act="filtro" data-f="${k}" aria-pressed="${f === k}">${t}</button>`;
  return `<div class="top"><div><h1>Recetas</h1><p class="sub">${todasRecetas().length} recetas</p></div><button class="btn s p" data-act="nuevareceta">+ Nueva</button></div>
  <input type="search" placeholder="Buscar receta" value="${esc(vRecetas.q || '')}" data-q aria-label="Buscar receta" style="margin-bottom:10px">
  <div class="chips">${chip('todas', 'Todas')}${chip('L', 'Comidas')}${chip('C', 'Cenas')}${['legumbre', 'pasta', 'carne', 'pollo', 'pescado', 'huevo', 'verdura'].map(t => chip(t, TAG_EMOJI[t] + ' ' + t)).join('')}</div>
  <div class="card">${rs.map(r => `<a class="list-btn" href="#receta/${encodeURIComponent(r.id)}" style="text-decoration:none;color:inherit">${fotoHtml(r.id, 'sm')}<div class="grow"><div style="font-weight:600">${esc(r.nombre)}</div><div class="sub">${r.comida === 'L' ? 'Comida' : 'Cena'} · ${r.minutos} min · ≈ ${eur(costeReceta(r) / 4.5)} por ración</div></div></a>`).join('') || '<div class="empty">Nada con ese filtro.</div>'}</div>`;
}

function vReceta(id) {
  const r = R(id); if (!r) return '<div class="empty">Receta no encontrada. <a href="#recetas">Volver</a></div>';
  const fac = (S.personas || 4.5) / 4.5;
  const usos = S.plan.map((d, i) => (d.c === id || d.d === id) ? i + 1 : 0).filter(Boolean).slice(0, 6);
  return `<div class="top"><a href="#recetas" class="btn s" style="text-decoration:none">← Recetas</a><button class="btn s" data-act="subirfoto" data-id="${esc(id)}">📷 Mi foto</button></div>
  <div class="card">${fotoHtml(id)}<div class="pad stack">
    <h1 style="font-size:24px">${esc(r.nombre)}</h1>
    <div class="meta"><span>${r.comida === 'L' ? 'Comida' : 'Cena'}</span><span>⏱ ${r.minutos} min</span><span>≈ ${eur(costeReceta(r) * fac)} en total</span>${r.origen === 'tuya' ? '<span class="chip">de casa</span>' : ''}</div>
    <label class="f">Raciones<select data-set="personas">${[2, 3, 4, 4.5, 5, 6, 8].map(n => `<option value="${n}" ${n === S.personas ? 'selected' : ''}>${n === 4.5 ? '4 personas (4,5 raciones)' : n + ' raciones'}</option>`).join('')}</select></label>
    <button class="btn p block" data-act="cocinar" data-id="${esc(id)}">👩‍🍳 Cocinar paso a paso</button>
    <div><h2 style="margin-bottom:6px">Ingredientes</h2>${Object.entries(r.ingredientes || {}).map(([k, q]) => `<label class="it" style="padding:8px 0;border-top:1px solid var(--line)"><input type="checkbox" aria-label="${esc(k)}"><span class="grow">${esc(qtyTxt(k, q * fac))}</span></label>`).join('') || '<p class="sub">Sin ingredientes registrados.</p>'}</div>
    <div><h2 style="margin-bottom:6px">Pasos</h2><ol>${(r.pasos || []).map(p => `<li>${esc(p)}</li>`).join('') || '<li>Sin pasos todavía.</li>'}</ol></div>
    ${(r.chef && r.chef.length) ? `<div class="card pad stack"><h2 style="margin:0">👨‍🍳 Trucos de chef</h2><ul>${r.chef.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
    ${r.tip ? `<div class="ok">💡 ${esc(r.tip)}</div>` : ''}
    ${usos.length ? `<p class="sub">Aparece en el plan los días ${usos.join(', ')}.</p>` : ''}
    ${S.custom[id] ? `<button class="btn w" data-act="borrarreceta" data-id="${esc(id)}">Borrar esta receta</button>` : ''}
  </div></div>`;
}

function vMas() {
  const item = (href, ico, t, s) => `<a class="list-btn" href="${href}" style="text-decoration:none;color:inherit"><span style="font-size:22px">${ico}</span><span class="grow"><b>${t}</b><div class="sub">${s}</div></span><span>›</span></a>`;
  return `<div class="top"><h1>Más</h1></div><div class="stack">
  <div class="card">${item('#conectar', '🔗', 'Conectar con Mercadona', 'Instalar el marcador que rellena el carro (una sola vez)')}${item('#fotos', '📷', 'Fotos de las recetas', 'Prompts para Gemini y subida de imágenes')}${item('#despensa', '🥫', 'Despensa', 'Lo que ya tienes en casa')}${item('#compras', '🧾', 'Registro de compras', 'Lo que has gastado de verdad')}</div>
  <div class="card pad stack"><h3>Copia de seguridad</h3><p class="sub">Guarda plan, despensa, compras y recetas nuevas. Las fotos propias no van en la copia.</p>
    <div class="row wrap"><button class="btn grow" data-act="exportar">Exportar copia</button><label class="btn grow" style="text-align:center">Importar copia<input type="file" accept="application/json" data-importar hidden></label></div></div>
  <div class="card pad stack"><h3>Plan</h3><button class="btn" data-act="restablecer">Restablecer el plan de ejemplo</button><p class="sub">Vuelve a la rotación de 10 semanas original y borra lo comprado. No toca recetas nuevas, compras ni despensa.</p></div>
  <div class="card pad"><h3>Acerca de</h3><p class="sub">Menú Casa. Precios de Mercadona León (24005) tomados el 14/11/2026 desde tienda.mercadona.es; los lomos de cerdo fresco, el salmón y el orégano son estimados. Las fotos son orientativas.</p></div></div>`;
}

function vConectar() {
  const bm = bookmarklet();
  return `<div class="top"><a href="#mas" class="btn s" style="text-decoration:none">← Más</a></div><h1 style="margin-bottom:8px">Conectar con Mercadona</h1>
  <div class="stack">
  <div class="note">Esto solo <b>rellena el carro</b>. No paga nada ni toca tu cuenta: el pedido lo confirmas tú en Mercadona.</div>
  <div class="card pad stack"><h3>Cómo funciona</h3><ol><li>En <b>Compra</b> pulsas «Ir a Mercadona a comprar». La app copia un código con los productos y las cantidades y abre Mercadona.</li><li>En Mercadona pulsas el marcador <b>Rellenar carro Menú Casa</b>.</li><li>Recarga y revisa el carro. Ahí inicias sesión y pagas como siempre.</li></ol>
  <p class="sub">Mercadona no ofrece una conexión oficial. El marcador escribe las líneas en el carro del navegador, que es como lo guarda la web. Si Mercadona cambia su web, puede dejar de funcionar: en ese caso, cada producto tiene un enlace «ver en Mercadona» en la lista.</p></div>
  <div class="card pad stack"><h3>Instalar el marcador (una sola vez)</h3>
    <p><b>Mac o PC (Chrome, Safari, Edge):</b></p><ol><li>Muestra la barra de marcadores (Chrome: ⌘⇧B; Safari: Visualización → Mostrar barra de favoritos).</li><li>Arrastra este botón a la barra:</li></ol>
    <p><a class="btn p" style="display:inline-block;text-decoration:none" href="${esc(bm)}" onclick="event.preventDefault();return false">Rellenar carro Menú Casa</a></p>
    <p><b>iPhone (Safari, no la app instalada):</b></p><ol><li>Pulsa «Copiar código del marcador».</li><li>En Safari, marca cualquier página como favorito (Compartir → Añadir a favoritos) y llámalo «Rellenar carro Menú Casa».</li><li>Edita ese favorito y pega el código en la dirección.</li><li>En tienda.mercadona.es, abre Favoritos y pulsa ese favorito.</li></ol>
    <button class="btn block" data-act="copiarbm">Copiar código del marcador</button>
    <p class="sub">En la app instalada del iPhone los enlaces externos se abren en un visor sin marcadores. Para comprar desde el móvil abre Mercadona en Safari. En el ordenador va mejor.</p></div></div>`;
}

function vFotos() {
  const rs = todasRecetas().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const tengo = rs.filter(r => FOTOS.has(r.id)).length;
  return `<div class="top"><a href="#mas" class="btn s" style="text-decoration:none">← Más</a></div><h1 style="margin-bottom:6px">Fotos de las recetas</h1><p class="sub">${tengo} de ${rs.length} con foto subida desde aquí.</p>
  <div class="stack" style="margin-top:12px">
  <div class="card pad stack"><h3>1. Prompt maestro (estilo común)</h3><pre>${esc(PROMPT_MAESTRO)}</pre><button class="btn" data-act="copiartexto" data-t="maestro">Copiar prompt maestro</button>
    <p class="sub">Pégalo una vez en Gemini y luego dale el plato de cada receta con su botón «Copiar prompt». Descarga cada imagen y súbela aquí.</p></div>
  <div class="card pad stack"><h3>2. Para que las vea toda la familia</h3><p class="sub">Las fotos subidas aquí solo se quedan en este móvil. Para compartirlas, guarda cada una como <code>foto-&lt;id&gt;.jpg</code> en la carpeta de la app y súbela a GitHub. El botón «Descargar» ya la baja con ese nombre.</p></div>
  <div class="card">${rs.map(r => `<div class="list-btn">${fotoHtml(r.id, 'sm')}<div class="grow"><div style="font-weight:600">${esc(r.nombre)}</div><div class="sub"><code>${esc(r.id)}.jpg</code></div><div class="row wrap" style="margin-top:6px"><button class="btn s" data-act="copiartexto" data-t="${esc(r.id)}">Copiar prompt</button><button class="btn s" data-act="subirfoto" data-id="${esc(r.id)}">Subir</button>${FOTOS.has(r.id) ? `<button class="btn s" data-act="descargarfoto" data-id="${esc(r.id)}">Descargar</button><button class="btn s w" data-act="quitarfoto" data-id="${esc(r.id)}">Quitar</button>` : ''}</div></div></div>`).join('')}</div></div>`;
}
function promptReceta(id) {
  const r = R(id); const f = r && r.foto;
  const vis = f && f.visibles ? ` Ingredientes visibles: ${f.visibles}.` : '';
  return `${PROMPT_MAESTRO}\n\nPlato: ${r ? r.nombre : id}.${vis}`;
}

function vDespensa() {
  const ks = Object.keys(S.pantry).filter(k => cat(k) && S.pantry[k] > 0.5).sort((a, b) => cat(a).corto.localeCompare(cat(b).corto, 'es'));
  const todos = Object.keys(D.catalogo).filter(k => !D.catalogo[k].perecedero).sort((a, b) => cat(a).corto.localeCompare(cat(b).corto, 'es'));
  return `<div class="top"><a href="#mas" class="btn s" style="text-decoration:none">← Más</a></div><h1 style="margin-bottom:6px">Despensa</h1><p class="sub">Lo que no caduca pronto y ya tienes. La lista de la compra lo descuenta. Se actualiza sola al pulsar «Compra hecha». Edítalo si te equivocas.</p>
  <div class="stack" style="margin-top:12px"><div class="card">${ks.map(k => `<div class="it"><div class="grow"><span class="nm">${esc(cat(k).corto)}</span><span class="mt">${esc(cat(k).unidad === 'g' ? 'gramos' : cat(k).unidad === 'ml' ? 'mililitros' : cat(k).unidad)}</span></div><input type="number" inputmode="decimal" style="width:110px" value="${Math.round(S.pantry[k])}" data-pantry="${k}" aria-label="Cantidad de ${esc(cat(k).corto)}"></div>`).join('') || '<div class="empty">La despensa está vacía.</div>'}</div>
  <div class="card pad stack"><h3>Añadir</h3><div class="cols2"><select id="pAdd">${todos.map(k => `<option value="${k}">${esc(cat(k).corto)}</option>`).join('')}</select><input type="number" id="pQty" inputmode="decimal" placeholder="Cantidad"></div><button class="btn" data-act="pantryadd">Añadir a la despensa</button></div></div>`;
}

function vCompras() {
  const tot = S.compras.reduce((a, c) => a + c.importe, 0);
  const hoy = new Date().toISOString().slice(0, 10);
  return `<div class="top"><a href="#mas" class="btn s" style="text-decoration:none">← Más</a></div><h1 style="margin-bottom:6px">Registro de compras</h1><p class="sub">Total anotado: <b>${eur(tot)}</b> en ${S.compras.length} compra(s).</p>
  <div class="stack" style="margin-top:12px"><div class="card pad stack"><div class="cols2"><label class="f">Fecha<input type="date" id="cFecha" value="${hoy}"></label><label class="f">Tienda<select id="cTienda"><option>Mercadona</option><option>Tifer</option><option>Lidl</option><option>Carrefour</option><option>Otra</option></select></label></div>
  <div class="cols2"><label class="f">Importe (€)<input type="number" id="cImp" inputmode="decimal" step="0.01" placeholder="0,00"></label><label class="f">Nota<input type="text" id="cNota" placeholder="Opcional"></label></div><button class="btn p" data-act="anotarcompra">Anotar compra</button></div>
  <div class="card">${S.compras.slice().reverse().map((c, ri) => `<div class="it"><div class="grow"><span class="nm">${esc(c.tienda)} · ${esc(c.fecha)}</span><span class="mt">${esc(c.nota || '')}</span></div><div style="text-align:right"><div class="pr">${eur(c.importe)}</div><button class="btn s" data-act="borrarcompra" data-i="${S.compras.length - 1 - ri}" style="margin-top:4px">Borrar</button></div></div>`).join('') || '<div class="empty">Aún no hay compras anotadas.</div>'}</div></div>`;
}

function render() {
  const r = route();
  const vistas = {hoy: vHoy, plan: vPlan, compra: vCompra, recetas: vRecetas, mas: vMas, conectar: vConectar, fotos: vFotos, despensa: vDespensa, compras: vCompras};
  let html = r.v === 'receta' ? vReceta(r.a) : (vistas[r.v] || vHoy)();
  const activa = ['conectar', 'fotos', 'despensa', 'compras'].includes(r.v) ? 'mas' : (r.v === 'receta' ? 'recetas' : r.v);
  const m = $('#main'); const y = window.scrollY;
  m.innerHTML = html;
  $('#tabs').innerHTML = '<div class="in">' + TABS.map(([k, t, ico]) => `<a href="#${k}" ${k === activa ? 'aria-current="page"' : ''}><b>${ico}</b>${t}</a>`).join('') + '</div>';
  if (render.last === location.hash) window.scrollTo(0, y); else window.scrollTo(0, 0);
  render.last = location.hash;
}

/* ---------- modal ---------- */
function modal(html) { const d = $('#dlg'); d.innerHTML = `<div class="in">${html}</div>`; if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); } }
function cerrar() { const d = $('#dlg'); if (d.open) { if (d.close) d.close(); else d.removeAttribute('open'); } }
async function copiar(texto, ok = 'Copiado') {
  try { await navigator.clipboard.writeText(texto); toast(ok); return true; } catch (e) {}
  try { const t = document.createElement('textarea'); t.value = texto; t.style.position = 'fixed'; t.style.opacity = '0'; document.body.appendChild(t); t.select(); const r = document.execCommand('copy'); t.remove(); if (r) { toast(ok); return true; } } catch (e) {}
  toast('No se pudo copiar: selecciona el texto a mano'); return false;
}

/* ---------- selector de plato ---------- */
function selectorPlato(i, m, q = '', todas = false) {
  const tipoOk = m === 'c' ? 'L' : 'C';
  const actual = S.plan[i][m]; const tagAct = R(actual) ? R(actual).tag : null;
  let rs = todasRecetas().filter(r => (todas || r.comida === tipoOk) && (!q || r.nombre.toLowerCase().includes(q.toLowerCase())));
  rs.sort((a, b) => ((b.tag === tagAct) - (a.tag === tagAct)) || a.nombre.localeCompare(b.nombre, 'es'));
  modal(`<h3>Día ${i + 1} · ${m === 'c' ? 'Comida' : 'Cena'}</h3>
    <input type="search" id="selQ" placeholder="Buscar" value="${esc(q)}" aria-label="Buscar plato">
    <label class="row"><input type="checkbox" id="selTodas" ${todas ? 'checked' : ''}> <span>Mostrar también ${m === 'c' ? 'cenas' : 'comidas'}</span></label>
    <div class="card" style="max-height:48vh;overflow:auto">${rs.map(r => `<button class="list-btn" data-act="poner" data-i="${i}" data-m="${m}" data-id="${esc(r.id)}">${fotoHtml(r.id, 'sm')}<span class="grow"><b>${esc(r.nombre)}</b><div class="sub">${r.minutos} min · ≈ ${eur(costeReceta(r) / 4.5)} por ración${r.id === actual ? ' · actual' : ''}</div></span></button>`).join('') || '<div class="empty">Nada con esa búsqueda.</div>'}</div>
    <button class="btn" data-act="cerrar">Cancelar</button>`);
  const inp = $('#selQ'); inp.oninput = () => { const pos = inp.selectionStart; selectorPlato(i, m, inp.value, $('#selTodas').checked); const n = $('#selQ'); n.focus(); n.setSelectionRange(pos, pos); };
  $('#selTodas').onchange = () => selectorPlato(i, m, inp.value, $('#selTodas').checked);
}

/* ---------- cocinar paso a paso ---------- */
let wake = null, timer = null;
async function pantallaEncendida(on) { try { if (on && navigator.wakeLock) wake = await navigator.wakeLock.request('screen'); else if (wake) { await wake.release(); wake = null; } } catch (e) {} }
function minutosDe(txt) { const m = txt.match(/(\d+)(?:\s*[-–]\s*\d+)?\s*(min|minutos|h|horas?)\b/i); if (!m) return 0; let n = +m[1]; if (/^h/i.test(m[2])) n *= 60; return n; }
function cocinar(id, paso = 0) {
  const r = R(id); const pasos = (r.pasos && r.pasos.length) ? r.pasos : ['Esta receta no tiene pasos todavía.'];
  const c = $('#cook'); c.hidden = false; pantallaEncendida(true);
  const mins = minutosDe(pasos[paso]);
  c.innerHTML = `<div class="row"><div class="grow"><b>${esc(r.nombre)}</b><div class="sub">Paso ${paso + 1} de ${pasos.length}</div></div><button class="btn s" data-act="cerrarcocina">Salir</button></div>
    <div class="step"><div>${esc(pasos[paso])}</div>${mins ? `<div class="card pad stack"><div class="tot" id="tm">${String(mins).padStart(2, '0')}:00</div><div class="row"><button class="btn p grow" data-act="timer" data-m="${mins}">▶ Temporizador ${mins} min</button><button class="btn" data-act="timerstop">Parar</button></div></div>` : ''}</div>
    ${(paso === pasos.length - 1 && r.chef && r.chef.length) ? `<div class="card pad stack"><b>👨‍🍳 Trucos de chef</b><ul>${r.chef.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
    <div class="row"><button class="btn grow" data-act="paso" data-id="${esc(id)}" data-p="${paso - 1}" ${paso === 0 ? 'disabled' : ''}>← Anterior</button><button class="btn p grow" data-act="paso" data-id="${esc(id)}" data-p="${paso + 1}">${paso === pasos.length - 1 ? '✓ Terminar' : 'Siguiente →'}</button></div>`;
}
function iniciarTimer(min) {
  clearInterval(timer); let resto = min * 60; const el = $('#tm');
  const pinta = () => { if (el) el.textContent = String(Math.floor(resto / 60)).padStart(2, '0') + ':' + String(resto % 60).padStart(2, '0'); };
  pinta();
  timer = setInterval(() => { resto--; pinta(); if (resto <= 0) { clearInterval(timer); toast('⏰ Tiempo cumplido'); try { navigator.vibrate && navigator.vibrate([300, 150, 300]); } catch (e) {} try { const a = new (window.AudioContext || window.webkitAudioContext)(); const o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); setTimeout(() => o.stop(), 600); } catch (e) {} } }, 1000);
}
function salirCocina() { clearInterval(timer); $('#cook').hidden = true; pantallaEncendida(false); }

/* ---------- acciones ---------- */
const ACT = {
  cerrar: () => cerrar(),
  hecho() { if (S.cursor < S.plan.length) S.cursor++; guardar(); render(); toast('Día completado'); },
  atras() { if (S.cursor > 0) S.cursor--; guardar(); render(); },
  reiniciarcursor() { S.cursor = 0; guardar(); render(); },
  saltar() {
    const d = S.plan.splice(S.cursor, 1)[0]; S.plan.push(d); if (S.boughtUntil > S.cursor) S.boughtUntil--;
    guardar(); render(); toast('Movido al final del plan');
  },
  irsemana(el) { location.hash = '#plan/' + el.dataset.w; },
  extender() {
    const w = Math.floor(S.plan.length / 7) % D.semanas.length;
    D.semanas[w].dias.forEach(d => S.plan.push({c: d.comida === 'FESTIVO' ? 'LIBRE' : d.comida, d: d.cena === 'FESTIVO' ? 'LIBRE' : d.cena}));
    guardar(); render(); toast('Semana añadida');
  },
  slot(el) {
    const i = +el.dataset.i, m = el.dataset.m; const rid = S.plan[i][m];
    modal(`<h3>Día ${i + 1} · ${m === 'c' ? 'Comida' : 'Cena'}</h3><p>${esc(nombreComida(rid))}</p>
      ${rid !== 'LIBRE' ? `<a class="btn" style="text-decoration:none;text-align:center" href="#receta/${encodeURIComponent(rid)}" data-act="cerrar">Ver receta</a>` : ''}
      <button class="btn p" data-act="cambiar" data-i="${i}" data-m="${m}">Cambiar plato</button>
      <button class="btn" data-act="libre" data-i="${i}" data-m="${m}">Dejar libre</button>
      <button class="btn" data-act="intercambiar" data-i="${i}" data-m="${m}">Intercambiar con otro día</button>
      <button class="btn" data-act="comoHoy" data-i="${i}">Marcar este día como hoy</button>
      <div class="row wrap"><button class="btn grow" data-act="insertar" data-i="${i}">Insertar día libre antes</button><button class="btn w grow" data-act="quitardia" data-i="${i}">Quitar el día</button></div>
      <button class="btn" data-act="cerrar">Cerrar</button>`);
  },
  cambiar(el) { selectorPlato(+el.dataset.i, el.dataset.m); },
  poner(el) { S.plan[+el.dataset.i][el.dataset.m] = el.dataset.id; guardar(); cerrar(); render(); toast('Plato cambiado'); },
  libre(el) { S.plan[+el.dataset.i][el.dataset.m] = 'LIBRE'; guardar(); cerrar(); render(); },
  comoHoy(el) { S.cursor = +el.dataset.i; guardar(); cerrar(); render(); },
  insertar(el) { const i = +el.dataset.i; S.plan.splice(i, 0, {c: 'LIBRE', d: 'LIBRE'}); if (i < S.cursor) S.cursor++; if (i < S.boughtUntil) S.boughtUntil++; guardar(); cerrar(); render(); },
  quitardia(el) { const i = +el.dataset.i; S.plan.splice(i, 1); if (i < S.cursor) S.cursor--; if (i < S.boughtUntil) S.boughtUntil--; guardar(); cerrar(); render(); },
  intercambiar(el) {
    const i = +el.dataset.i, m = el.dataset.m; const desde = Math.max(0, i - 10), hasta = Math.min(S.plan.length, i + 11);
    let h = `<h3>Intercambiar con…</h3><p class="sub">Elige el plato con el que quieres cambiar «${esc(nombreComida(S.plan[i][m]))}».</p><div class="card" style="max-height:50vh;overflow:auto">`;
    for (let j = desde; j < hasta; j++) for (const mm of ['c', 'd']) { if (j === i && mm === m) continue; h += `<button class="list-btn" data-act="swap" data-i="${i}" data-m="${m}" data-j="${j}" data-mm="${mm}"><span class="grow"><b>Día ${j + 1} · ${mm === 'c' ? 'Comida' : 'Cena'}</b><div class="sub">${esc(nombreComida(S.plan[j][mm]))}</div></span></button>`; }
    modal(h + '</div><button class="btn" data-act="cerrar">Cancelar</button>');
  },
  swap(el) { const i = +el.dataset.i, m = el.dataset.m, j = +el.dataset.j, mm = el.dataset.mm; const t = S.plan[i][m]; S.plan[i][m] = S.plan[j][mm]; S.plan[j][mm] = t; guardar(); cerrar(); render(); toast('Intercambiados'); },
  filtro(el) { vRecetas.f = el.dataset.f; render(); },
  ya(el) { const k = el.dataset.k; if (S.ya[k]) delete S.ya[k]; else S.ya[k] = true; guardar(); render(); },
  mercadona() {
    const L = calcLista(); const p = payloadMercadona(L); const sin = L.activos.filter(i => !i.c.mercadona_id);
    copiar(p, 'Código copiado');
    modal(`<h3>Ir a Mercadona a comprar</h3>
      <div class="ok">✓ He copiado el código con ${L.activos.filter(i => i.c.mercadona_id).length} productos (${eur(L.activos.filter(i => i.c.mercadona_id).reduce((a, i) => a + i.coste, 0))}).</div>
      <ol><li>Abre Mercadona con el botón de abajo (código postal 24005).</li><li>Pulsa tu marcador <b>Rellenar carro Menú Casa</b>.</li><li>Acepta recargar y revisa el carro. Después inicias sesión y pagas tú.</li></ol>
      <a class="btn p" style="text-decoration:none;text-align:center" href="${MERCADONA}/#menucasa=${encodeURIComponent(p)}" target="_blank" rel="noopener">Abrir tienda.mercadona.es</a>
      <p class="sub">¿Aún no tienes el marcador? <a href="#conectar" data-act="cerrar">Instálalo aquí</a> (una sola vez). Sin marcador, usa «ver en Mercadona» en cada producto.</p>
      ${sin.length ? `<div class="note">No están en Mercadona: ${sin.map(i => esc(i.c.corto)).join(', ')}.</div>` : ''}
      <button class="btn" data-act="copiartexto" data-t="payload">Copiar el código otra vez</button><button class="btn" data-act="cerrar">Cerrar</button>`);
  },
  comprahecha() {
    const L = calcLista(); if (!L.activos.length) { toast('No hay nada que comprar'); return; }
    modal(`<h3>Compra hecha</h3><p>Se marca como comprado el tramo de los días ${L.ini + 1} a ${L.fin}. Lo que sobre de productos que no caducan pasa a tu despensa.</p>
      <label class="f">Importe real (opcional)<input type="number" id="impReal" inputmode="decimal" step="0.01" placeholder="${(Math.round(L.total * 100) / 100).toString().replace('.', ',')}"></label>
      <button class="btn p" data-act="confirmarcompra">Confirmar</button><button class="btn" data-act="cerrar">Cancelar</button>`);
  },
  confirmarcompra() {
    const L = calcLista(); const need = necesidad(L.ini, L.fin);
    S.undo = JSON.stringify({pantry: S.pantry, boughtUntil: S.boughtUntil, ya: S.ya, chk: S.chk, compras: S.compras});
    const pantry = Object.assign({}, S.pantry);
    for (const it of L.items) {
      const c = it.c; if (c.perecedero) { pantry[it.k] = 0; continue; }
      const prev = pantry[it.k] || 0; const q = need[it.k] || 0;
      pantry[it.k] = Math.max(0, it.ya ? prev - q : prev + it.packs * c.envase - q);
    }
    S.pantry = pantry; S.boughtUntil = L.fin; S.ya = {}; S.chk = {};
    const v = parseFloat(String(($('#impReal') || {}).value || '').replace(',', '.'));
    if (v > 0) S.compras.push({fecha: new Date().toISOString().slice(0, 10), tienda: 'Mercadona', importe: v, nota: 'Plan: días ' + (L.ini + 1) + ' a ' + L.fin});
    guardar(); cerrar(); render(); toast('Compra registrada');
  },
  deshacer() { if (!S.undo) return; const u = JSON.parse(S.undo); S.pantry = u.pantry; S.boughtUntil = u.boughtUntil; S.ya = u.ya; S.chk = u.chk; S.compras = u.compras; S.undo = null; guardar(); render(); toast('Compra deshecha'); },
  copiarbm() { copiar(bookmarklet(), 'Código del marcador copiado'); },
  copiartexto(el) {
    const t = el.dataset.t;
    if (t === 'maestro') copiar(PROMPT_MAESTRO, 'Prompt maestro copiado');
    else if (t === 'payload') copiar(payloadMercadona(calcLista()), 'Código copiado');
    else copiar(promptReceta(t), 'Prompt copiado');
  },
  subirfoto(el) {
    const id = el.dataset.id; const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
    inp.onchange = async () => { const f = inp.files[0]; if (!f) return; try { const b = await reducirImagen(f); await fotoGuardar(id, b); render(); toast('Foto guardada en este móvil'); } catch (e) { toast('No se pudo guardar la foto: ' + e.message); } };
    inp.click();
  },
  async quitarfoto(el) { await fotoBorrar(el.dataset.id); render(); },
  descargarfoto(el) { const id = el.dataset.id; const u = FOTOS.get(id); if (!u) return; const a = document.createElement('a'); a.href = u; a.download = id + '.jpg'; document.body.appendChild(a); a.click(); a.remove(); },
  cocinar(el) { cocinar(el.dataset.id, 0); },
  paso(el) { const id = el.dataset.id; const p = +el.dataset.p; const r = R(id); if (p >= r.pasos.length) { salirCocina(); toast('¡Buen provecho!'); return; } clearInterval(timer); cocinar(id, p); },
  cerrarcocina: () => salirCocina(),
  timer(el) { iniciarTimer(+el.dataset.m); },
  timerstop() { clearInterval(timer); },
  pantryadd() { const k = $('#pAdd').value; const q = parseFloat(String($('#pQty').value).replace(',', '.')); if (!(q > 0)) { toast('Pon una cantidad'); return; } S.pantry[k] = (S.pantry[k] || 0) + q; guardar(); render(); },
  anotarcompra() {
    const imp = parseFloat(String($('#cImp').value).replace(',', '.')); if (!(imp > 0)) { toast('Pon el importe'); return; }
    S.compras.push({fecha: $('#cFecha').value, tienda: $('#cTienda').value, importe: imp, nota: $('#cNota').value}); S.compras.sort((a, b) => a.fecha.localeCompare(b.fecha)); guardar(); render();
  },
  borrarcompra(el) { S.compras.splice(+el.dataset.i, 1); guardar(); render(); },
  exportar() {
    const blob = new Blob([JSON.stringify(S, null, 1)], {type: 'application/json'}); const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'menu-casa-copia-' + new Date().toISOString().slice(0, 10) + '.json'; document.body.appendChild(a); a.click(); a.remove();
  },
  restablecer() { if (!confirm('¿Volver al plan de ejemplo? Se pierden tus cambios en el plan.')) return; S.plan = planInicial(); S.cursor = 0; S.boughtUntil = 0; S.ya = {}; S.chk = {}; S.undo = null; guardar(); render(); toast('Plan restablecido'); },
  nuevareceta() { formReceta(); },
  async guardarreceta() {
    const nombre = $('#nrNombre').value.trim(); if (!nombre) { toast('Pon un nombre'); return; }
    const ing = {}; document.querySelectorAll('.nrIng').forEach(row => { const k = row.querySelector('select').value; const q = parseFloat(String(row.querySelector('input').value).replace(',', '.')); if (k && q > 0) ing[k] = (ing[k] || 0) + q; });
    const id = 'x_' + Date.now().toString(36);
    S.custom[id] = {id, nombre, comida: $('#nrComida').value, minutos: parseInt($('#nrMin').value, 10) || 30, tag: 'casa', ingredientes: ing,
      pasos: $('#nrPasos').value.split('\n').map(s => s.trim()).filter(Boolean), tip: $('#nrTip').value.trim(), origen: 'tuya', foto: {archivo: 'foto-' + id + '.jpg', descripcion: nombre, visibles: ''}};
    guardar(); cerrar(); location.hash = '#receta/' + id;
  },
  addingrediente() {
    const cont = $('#nrLista'); const div = document.createElement('div'); div.className = 'row nrIng';
    div.innerHTML = `<select class="grow">${Object.keys(D.catalogo).sort((a, b) => cat(a).corto.localeCompare(cat(b).corto, 'es')).map(k => `<option value="${k}">${esc(cat(k).corto)} (${cat(k).unidad})</option>`).join('')}</select><input type="number" inputmode="decimal" placeholder="Cant." style="width:90px" aria-label="Cantidad">`;
    cont.appendChild(div);
  },
  borrarreceta(el) { if (!confirm('¿Borrar esta receta? Se quitará también de los días del plan.')) return; const id = el.dataset.id; delete S.custom[id]; S.plan.forEach(d => { if (d.c === id) d.c = 'LIBRE'; if (d.d === id) d.d = 'LIBRE'; }); guardar(); location.hash = '#recetas'; },
};
function formReceta() {
  modal(`<h3>Nueva receta</h3>
    <label class="f">Nombre<input type="text" id="nrNombre"></label>
    <div class="cols2"><label class="f">Tipo<select id="nrComida"><option value="L">Comida</option><option value="C">Cena</option></select></label><label class="f">Minutos<input type="number" id="nrMin" inputmode="numeric" value="30"></label></div>
    <div><b>Ingredientes</b> <span class="sub">(para 4 personas; entran en la lista de la compra)</span><div id="nrLista" class="stack" style="margin:8px 0"></div><button class="btn s" data-act="addingrediente">+ Ingrediente</button></div>
    <label class="f">Pasos (uno por línea)<textarea id="nrPasos"></textarea></label>
    <label class="f">Consejo (opcional)<input type="text" id="nrTip"></label>
    <button class="btn p" data-act="guardarreceta">Guardar receta</button><button class="btn" data-act="cerrar">Cancelar</button>`);
}

/* ---------- eventos ---------- */
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const f = ACT[el.dataset.act]; if (!f) return;
  if (el.tagName === 'A' && el.getAttribute('href') && el.getAttribute('href').startsWith('#') && el.dataset.act === 'cerrar') { cerrar(); return; }
  ev.preventDefault(); f(el);
});
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.dataset.chk) { if (t.checked) S.chk[t.dataset.chk] = true; else delete S.chk[t.dataset.chk]; guardar(); return; }
  if (t.dataset.set === 'N') { S.N = +t.value; guardar(); render(); }
  else if (t.dataset.set === 'base') { S.base = t.value === '1'; guardar(); render(); }
  else if (t.dataset.set === 'personas') { S.personas = parseFloat(t.value); guardar(); render(); }
  else if (t.dataset.pantry) { const v = parseFloat(String(t.value).replace(',', '.')); S.pantry[t.dataset.pantry] = v > 0 ? v : 0; guardar(); if (!(v > 0)) render(); }
  else if (t.dataset.importar !== undefined && t.files) {
    const f = t.files[0]; if (!f) return;
    f.text().then(txt => { const o = JSON.parse(txt); if (!o || o.v !== 1 || !Array.isArray(o.plan)) throw new Error('archivo no válido'); S = Object.assign(estadoInicial(), o); guardar(); render(); toast('Copia importada'); }).catch(e => toast('No se pudo importar: ' + e.message));
  }
});
document.addEventListener('input', ev => {
  if (ev.target.dataset && ev.target.dataset.q !== undefined) { vRecetas.q = ev.target.value; const pos = ev.target.selectionStart; render(); const n = $('[data-q]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
});
window.addEventListener('hashchange', () => { cerrar(); render(); });

/* ---------- arranque ---------- */
async function iniciar() {
  try { const r = await fetch('menu.json', {cache: 'no-cache'}); if (!r.ok) throw new Error(r.status); D = await r.json(); }
  catch (e) { $('#main').innerHTML = '<div class="empty">No se pudieron cargar los datos del menú. Comprueba la conexión y recarga.</div>'; return; }
  S = cargar(); await fotosCargar(); render();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
}
if (typeof window !== 'undefined') { window.__MC = {ACT, calcLista, payloadMercadona, bookmarklet, ventana, necesidad, get S() { return S; }, get D() { return D; }}; }
iniciar();
