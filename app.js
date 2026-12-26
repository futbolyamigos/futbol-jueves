{
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pesos = (n) => '$' + Math.round(+n || 0).toLocaleString('es-AR');
const pad = (n) => String(n).padStart(2, '0');
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const dObj = (f) => new Date(f + 'T12:00:00');
const isoD = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const fechaLarga = (f) => { const d = dObj(f); return cap(DIAS[d.getDay()]) + ' ' + d.getDate() + ' de ' + MESES[d.getMonth()]; };
const fechaCorta = (f) => { const d = dObj(f); return d.getDate() + '/' + (d.getMonth() + 1); };
// Próximo partido: el mismo día de la semana que el último (martes, jueves, sábado... el que juegue cada grupo).
// Si todavía no hubo ninguno, propone hoy y el organizador elige.
const proxPartido = (ultimo) => {
  const hoy = window.hoyAR();
  if (!ultimo) return hoy;
  let desde = hoy;
  if (ultimo >= desde) { const x = dObj(ultimo); x.setDate(x.getDate() + 1); desde = isoD(x); }
  const d = dObj(desde); d.setDate(d.getDate() + ((dObj(ultimo).getDay() - d.getDay() + 7) % 7)); return isoD(d);
};
// 21:00 -> "21 hs"; 21:30 -> "21:30 hs"
const hs = (h) => { const [a, b] = String(h || '21:00').split(':'); return (+a) + (b && b !== '00' ? ':' + b : '') + ' hs'; };
// Cuentas redondeadas (a los $100 de arriba) o exactas (al peso), según elija el organizador en Ajustes
// Cada cuenta tiene su propio ajuste: la cancha (config.redondear) y el tercer tiempo (config.redondear_tercer)
const redondeo = (cual) => !(D && D.config && D.config[cual === 'tercer' ? 'redondear_tercer' : 'redondear'] === false);
const dividir = (total, n, cual) => (n && total ? (redondeo(cual) ? Math.ceil(total / n / 100) * 100 : Math.ceil(total / n)) : 0);
const cadaUno = (precio, n) => dividir(precio, n, 'cancha');
// Selector "Redondeado / Exacto" al lado de cada cuenta (solo lo ve el organizador)
const selRedondeo = (cual) => `<div class="redo"><span>Cuentas</span><div class="modos" role="group" aria-label="Redondeo de ${cual === 'tercer' ? 'el tercer tiempo' : 'la cancha'}">${[[true, 'Redondeado'], [false, 'Exacto']].map(([v, n]) => `<button type="button" data-act="redondear" data-c="${cual}" data-v="${v}" aria-pressed="${redondeo(cual) === v}">${n}</button>`).join('')}</div></div>`;
// Link del grupo para los jugadores: siempre con ?g= (aunque el organizador haya entrado por la dirección sola)
const urlPublica = () => {
  const base = location.href.split('#')[0], slug = typeof D !== 'undefined' && D && D.grupo && D.grupo.slug;
  if (!slug || /[?&]g=/.test(base) || location.protocol === 'file:') return base;
  return location.origin + location.pathname + '?g=' + encodeURIComponent(slug);
};
const urlSegura = (u) => (/^https:\/\//i.test(u || '') ? u : '');
const imgSegura = (u) => (/^(https:\/\/|data:image\/(jpeg|png|webp);base64,)/i.test(u || '') ? u : '');

let API = null, D = null, ocupado = false;
const S = { sesion: null, tab: 'partido', error: null, confirmar: null, amigoForm: false, editCel: null, editNom: null };

/* ---------- Identidad del celular ---------- */
// El grupo de este link (?g=los-del-martes). Sin nada: el grupo de siempre.
const GRUPO = (new URLSearchParams(location.search).get('g') || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);
const SUF = GRUPO ? ':' + GRUPO : '';
// Vuelta desde Mercado Pago (?g=grupo&pago=1&payment_id=...&status=...)
const QS = new URLSearchParams(location.search);
const VOLVIO_PAGO = QS.has('pago') ? { pago: (QS.get('payment_id') || QS.get('collection_id') || '').replace(/\D/g, ''), fallo: QS.has('fallo') || /rejected|failure/.test(QS.get('status') || QS.get('collection_status') || '') } : null;
if (VOLVIO_PAGO) history.replaceState(null, '', location.pathname + (GRUPO ? '?g=' + GRUPO : '') + '#admin');
S.pago = VOLVIO_PAGO;
if (QS.has('crear')) S.registro = true;   // viene de la página informativa: abre "Creá tu cuenta"
const slugDe = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const linkGrupo = (slug) => location.origin + location.pathname + '?g=' + slug;
// Colores de la app (cada organizador elige en Ajustes)
// c1 claro, c2 medio, c3 oscuro; g = degradado del recuadro principal; b = botones; on = texto sobre el degradado
// Apariencia: modo (oscuro o claro) + color de botones y detalles. Se guarda como "color" o "color.claro".
// c1 claro, c2 medio, c3 oscuro; g = degradado del recuadro principal (modo claro); b = botones
const TEMAS = {
  verde: { n: 'Verde', c1: '#03bfb5', c2: '#018076', c3: '#004146', g: ['#03bfb5', '#018076', '#004146'], mut: '#437277' },
  rojo: { n: 'Rojo', c1: '#ff5a5f', c2: '#d7263d', c3: '#5c0b16', g: ['#ff5a5f', '#d7263d', '#7a0f1d'], mut: '#7a5458' },
  azul: { n: 'Azul', c1: '#4f9dff', c2: '#1f62d6', c3: '#0b2e5e', g: ['#4f9dff', '#1f62d6', '#0b2e5e'], mut: '#4a6680' },
  dorado: { n: 'Dorado', c1: '#f6c344', c2: '#c9921a', c3: '#5a4100', g: ['#f6c344', '#c9921a', '#6e5000'], mut: '#7a6a45' },
  celeste: { n: 'Celeste', c1: '#4fc3f7', c2: '#0288d1', c3: '#06324d', g: ['#4fc3f7', '#0288d1', '#01579b'], mut: '#4b6b7d' },
  rosa: { n: 'Rosa y violeta', c1: '#ff6fae', c2: '#b23ad6', c3: '#4a1580', g: ['#ff6fae', '#c147e9', '#6a1fb8'], mut: '#6e5584' }
};
const trip = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(' ');
const lin = (cs, st) => 'linear-gradient(135deg,' + cs.map((x, i) => x + ' ' + Math.round((st ? st[i] : [0, 0.52, 1][i]) * 100) + '%').join(',') + ')';
// El organizador elige el color del grupo; cada uno puede cambiarlo en su celular (Apariencia), igual que el modo oscuro/claro
const MODO = 'futbol-modo', COLOR = 'futbol-color' + SUF;
// Link del mail "elegí tu contraseña nueva" (se mira antes de que la conexión limpie la dirección)
const VIENE_RECUP = /type=recovery/.test(location.hash + location.search);
// Recuadros: con el fondo de siempre (de entrada) o con color de punta a punta. Lo elige cada uno en su celular
const SECC = 'futbol-secciones';
const seccColor = () => { try { return localStorage.getItem(SECC) !== 'simple'; } catch (e) { return true; } };
document.documentElement.classList.toggle('secc-color', seccColor());
const modoLocal = () => { try { return localStorage.getItem(MODO) === 'claro' ? 'claro' : 'oscuro'; } catch (e) { return 'oscuro'; } };
const colorLocal = () => { try { const c = localStorage.getItem(COLOR); return TEMAS[c] ? c : ''; } catch (e) { return ''; } };
const colorGrupo = (v) => { const c = String(v || '').split('.')[0]; return TEMAS[c] ? c : 'verde'; };
const leerTema = (v) => ({ color: colorLocal() || colorGrupo(v), modo: modoLocal() });
let TEMA = Object.assign({ id: 'verde', modo: 'oscuro', b: TEMAS.verde.g }, TEMAS.verde);
function aplicarTema(valor) {
  const { color, modo } = leerTema(valor), t = TEMAS[color], r = document.documentElement, clave = color + '|' + modo;
  TEMA = Object.assign({ id: color, modo, b: t.g }, t);
  if (r.dataset.tema === clave) return;
  const p = { '--c1': trip(t.c1), '--c2': trip(t.c2), '--c3': trip(t.c3), '--grad': lin(t.g), '--gradB': lin(t.g), '--on': '#ffffff', '--onr': '255 255 255', '--mutL': t.mut, '--dk1': '#121214', '--dk2': '#0b0b0c' };
  Object.entries(p).forEach(([a, v]) => r.style.setProperty(a, v));
  r.dataset.tema = clave;
  r.dataset.theme = modo === 'claro' ? 'light' : 'dark';
  delete r.dataset.claro;
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => { m.content = modo === 'claro' ? '#eff5f9' : '#121214'; });
  try { localStorage.setItem('futbol-tema' + SUF, color); } catch (e) {}
}
try { aplicarTema(localStorage.getItem('futbol-tema' + SUF)); } catch (e) {}
// ---------- Perfil de cada uno (solo en su celular): nombre, club del que es hincha y fecha de nacimiento ----------
// Insignia propia con los colores de cada club (no son los escudos oficiales).
// estilo: l=liso, r=rayas verticales, b=banda horizontal, d=banda diagonal, m=mitades, v=V
const CLUBES = [
  ['aldosivi', 'Aldosivi', 'r', '#0f7a3b', '#f6c400'], ['argentinos', 'Argentinos Juniors', 'l', '#d7263d', '#fff'],
  ['atl-tucuman', 'Atlético Tucumán', 'r', '#4fc3f7', '#fff'], ['banfield', 'Banfield', 'r', '#0f7a3b', '#fff'], ['barracas', 'Barracas Central', 'r', '#d7263d', '#fff'],
  ['belgrano', 'Belgrano', 'l', '#4fc3f7', '#fff'], ['boca', 'Boca Juniors', 'b', '#0a3d91', '#f6c400'], ['central-cba', 'Central Córdoba (SdE)', 'r', '#111', '#fff'],
  ['colon', 'Colón', 'm', '#d7263d', '#111'], ['defensa', 'Defensa y Justicia', 'm', '#f6c400', '#0f7a3b'],
  ['riestra', 'Deportivo Riestra', 'l', '#111', '#fff'], ['estudiantes', 'Estudiantes (LP)', 'r', '#d7263d', '#fff'], ['estudiantes-rc', 'Estudiantes (Río Cuarto)', 'r', '#4fc3f7', '#fff'],
  ['gimnasia', 'Gimnasia (LP)', 'b', '#fff', '#0a3d91'], ['gimnasia-mza', 'Gimnasia (Mendoza)', 'r', '#fff', '#111'],
  ['godoy-cruz', 'Godoy Cruz', 'r', '#0a3d91', '#fff'], ['huracan', 'Huracán', 'l', '#fff', '#d7263d'], ['independiente', 'Independiente', 'l', '#d7263d', '#fff'],
  ['ind-rivadavia', 'Independiente Rivadavia', 'l', '#0a3d91', '#fff'], ['instituto', 'Instituto', 'r', '#d7263d', '#fff'], ['lanus', 'Lanús', 'l', '#7a1f2b', '#fff'],
  ['newells', "Newell's Old Boys", 'm', '#d7263d', '#111'], ['platense', 'Platense', 'b', '#fff', '#5a3a1a'],
  ['racing', 'Racing Club', 'r', '#4fc3f7', '#fff'], ['racing-cba', 'Racing de Córdoba', 'r', '#4fc3f7', '#fff'], ['river', 'River Plate', 'd', '#fff', '#d7263d'],
  ['rosario-central', 'Rosario Central', 'r', '#0a3d91', '#f6c400'], ['san-lorenzo', 'San Lorenzo', 'r', '#0a3d91', '#d7263d'],
  ['sarmiento', 'Sarmiento', 'l', '#0f7a3b', '#fff'], ['talleres', 'Talleres', 'r', '#0a3d91', '#fff'], ['tigre', 'Tigre', 'b', '#0a3d91', '#d7263d'],
  ['union', 'Unión', 'r', '#d7263d', '#fff'], ['velez', 'Vélez Sarsfield', 'v', '#fff', '#0a3d91'],
  ['sportivo-belgrano', 'Sportivo Belgrano (San Francisco)', 'l', '#0f7a3b', '#fff']
].sort((x, y) => x[1].localeCompare(y[1], 'es'));
const CLUBES_MUNDO = [
  ['real-madrid', 'Real Madrid', 'l', '#fff', '#d4af37'], ['barcelona', 'Barcelona', 'r', '#a50044', '#004d98'], ['atletico-madrid', 'Atlético de Madrid', 'r', '#d7263d', '#fff'],
  ['juventus', 'Juventus', 'r', '#111', '#fff'], ['milan', 'Milan', 'r', '#d7263d', '#111'], ['inter', 'Inter de Milán', 'r', '#0a3d91', '#111'],
  ['roma', 'Roma', 'l', '#8e1f2f', '#f6c400'], ['bayern', 'Bayern Múnich', 'l', '#d7263d', '#fff'], ['dortmund', 'Borussia Dortmund', 'b', '#f6c400', '#111'],
  ['man-united', 'Manchester United', 'l', '#d7263d', '#111'], ['man-city', 'Manchester City', 'l', '#6cabdd', '#fff'], ['liverpool', 'Liverpool', 'l', '#c8102e', '#fff'],
  ['chelsea', 'Chelsea', 'l', '#034694', '#fff'], ['arsenal-fc', 'Arsenal (Inglaterra)', 'c', '#fff', '#d7263d'], ['tottenham', 'Tottenham', 'l', '#fff', '#132257'],
  ['psg', 'Paris Saint-Germain', 'c', '#0b1f4d', '#d7263d'], ['ajax', 'Ajax', 'c', '#fff', '#d7263d'],
  ['inter-miami', 'Inter Miami', 'l', '#f7b5cd', '#111'], ['al-nassr', 'Al Nassr', 'l', '#f6c400', '#0a3d91'],
  ['lyon', 'Olympique de Lyon', 'l', '#fff', '#0a3d91'], ['psv', 'PSV Eindhoven', 'r', '#d7263d', '#fff'], ['feyenoord', 'Feyenoord', 'm', '#d7263d', '#fff'],
  ['universitario', 'Universitario (Perú)', 'l', '#f3e9d2', '#8e1f2f'], ['alianza-lima', 'Alianza Lima', 'r', '#0b1f4d', '#fff'], ['sporting-cristal', 'Sporting Cristal', 'l', '#4fc3f7', '#fff']
].sort((x, y) => x[1].localeCompare(y[1], 'es'));
const CLUBES_SEL = [['seleccion-argentina', 'Selección Argentina', 'r', '#75aadb', '#fff'], ['seleccion-brasil', 'Selección de Brasil', 'l', '#f6c400', '#0f7a3b'], ['seleccion-peru', 'Selección de Perú', 'd', '#fff', '#d7263d']];
const N_AR = CLUBES.length;
CLUBES.push(...CLUBES_MUNDO, ...CLUBES_SEL);
const GRUPOS_CLUB = [['Argentina', CLUBES.slice(0, N_AR)], ['Del mundo', CLUBES_MUNDO], ['Selecciones', CLUBES_SEL]];
// Escudos cargados en la carpeta escudos/ (los que no están se muestran con los colores del club)
const ESCUDOS = new Set('ajax,al-nassr,aldosivi,alianza-lima,argentinos,arsenal-fc,atl-tucuman,atletico-madrid,banfield,barcelona,barracas,bayern,belgrano,boca,central-cba,chelsea,colon,defensa,dortmund,estudiantes,estudiantes-rc,feyenoord,gimnasia,gimnasia-mza,godoy-cruz,huracan,ind-rivadavia,independiente,instituto,inter,inter-miami,juventus,lanus,liverpool,lyon,man-city,man-united,milan,newells,platense,psg,psv,racing,racing-cba,real-madrid,riestra,river,roma,rosario-central,san-lorenzo,sarmiento,seleccion-argentina,seleccion-brasil,seleccion-peru,sporting-cristal,sportivo-belgrano,talleres,tigre,tottenham,union,universitario,velez'.split(','));
const clubDe = (id) => CLUBES.find((c) => c[0] === id) || null;
// Equipos que ya no se ofrecen (no tienen escudo). Si alguien los había elegido, quedan como "otro" con su nombre.
const QUITADOS = { 'arsenal': 'Arsenal de Sarandí', 'chacarita': 'Chacarita', 'ferro': 'Ferro Carril Oeste', 'quilmes': 'Quilmes', 'san-martin-sj': 'San Martín (San Juan)', 'all-boys': 'All Boys', 'almirante-brown': 'Almirante Brown', 'atlanta': 'Atlanta', 'atl-rafaela': 'Atlético Rafaela', 'chaco-for-ever': 'Chaco For Ever', 'defensores-belgrano': 'Defensores de Belgrano', 'los-andes': 'Los Andes', 'mitre': 'Mitre (Santiago del Estero)', 'nueva-chicago': 'Nueva Chicago', 'olimpo': 'Olimpo', 'patronato': 'Patronato', 'san-martin-tuc': 'San Martín (Tucumán)', 'temperley': 'Temperley', 'sevilla': 'Sevilla', 'napoli': 'Napoli', 'marsella': 'Olympique de Marsella', 'benfica': 'Benfica', 'porto': 'Porto', 'sporting': 'Sporting de Lisboa', 'celtic': 'Celtic', 'flamengo': 'Flamengo', 'palmeiras': 'Palmeiras', 'santos': 'Santos', 'corinthians': 'Corinthians', 'penarol': 'Peñarol', 'nacional-uy': 'Nacional (Uruguay)', 'colo-colo': 'Colo-Colo', 'america': 'Club América', 'chivas': 'Chivas' };
// Un solo equipo por jugador (para que no se repitan escudos): [{ c: id del club o 'otro', o: nombre si es otro }]. Si alguien tenía más, queda el primero
const misClubes = (pf) => {
  pf = pf || getPerfil();
  const L = Array.isArray(pf.clubes) ? pf.clubes : (pf.club ? [{ c: pf.club, o: pf.otro || '' }] : []);
  return L.map((x) => (x && QUITADOS[x.c] ? { c: 'otro', o: x.o || QUITADOS[x.c] } : x)).filter((x) => x && (clubDe(x.c) || x.c === 'otro')).slice(0, 1);
};
function insignia(id, tam, otro) {
  const t0 = tam || 22;
  if (id === 'otro') return `<span class="ins ins-otro" style="width:${t0}px;height:${t0}px;font-size:${Math.round(t0 * 0.62)}px" role="img" aria-label="${esc(otro || 'Otro equipo')}">⚽</span>`;
  const c = clubDe(id); if (!c) return '';
  if (ESCUDOS.has(id)) return `<img class="ins esc" src="escudos/${id}.webp" width="${t0}" height="${t0}" alt="${esc(c[1])}" loading="lazy" decoding="async">`;
  const [id0, n, e, a, b] = c, t = tam || 22, k = 'ins-' + id0 + '-' + t;
  const fig = { l: '', r: [6, 18, 30].map((x) => `<rect x="${x}" y="0" width="6" height="42" fill="${b}"/>`).join(''), b: `<rect x="0" y="15" width="42" height="12" fill="${b}"/>`,
    d: `<path d="M-4 30 L30 -4 L42 4 L6 42 Z" fill="${b}"/>`, m: `<rect x="21" y="0" width="21" height="42" fill="${b}"/>`, c: `<rect x="15" y="0" width="12" height="42" fill="${b}"/>`,
    h: [6, 18, 30].map((y) => `<rect x="0" y="${y}" width="42" height="6" fill="${b}"/>`).join(''), v: `<path d="M6 6 L21 26 L36 6 L36 14 L21 34 L6 14 Z" fill="${b}"/>` }[e];
  return `<svg class="ins" width="${t}" height="${t}" viewBox="0 0 42 42" role="img" aria-label="${esc(n)}"><clipPath id="${k}"><circle cx="21" cy="21" r="20"/></clipPath><g clip-path="url(#${k})"><rect width="42" height="42" fill="${a}"/>${fig}</g><circle cx="21" cy="21" r="20" fill="none" stroke="rgb(0 0 0/.25)" stroke-width="1.5"/></svg>`;
}
const PERFIL = 'futbol-perfil';
const getPerfil = () => { try { return JSON.parse(localStorage.getItem(PERFIL)) || {}; } catch (e) { return {}; } };
const setPerfil = (x) => { try { localStorage.setItem(PERFIL, JSON.stringify(Object.assign(getPerfil(), x))); } catch (e) {} };
const nombrePerfil = () => (getPerfil().nombre || getYo().nombre || '').trim();
// Para anotarse hace falta el perfil: al menos un equipo y la fecha de nacimiento
const perfilCompleto = () => { const pf = getPerfil(); return misClubes(pf).length > 0 && /^\d{4}-\d\d-\d\d$/.test(pf.nac || ''); };
// Si falta el perfil, lo abre y guarda la anotación para seguir apenas lo complete
function pedirPerfil(pend) {
  if (perfilCompleto()) return false;
  if (pend && pend.nombre && !getPerfil().nombre) setPerfil({ nombre: pend.nombre });
  S.perfPide = pend || null; S.perfAbierto = true; S.apAbierta = false; S.perfErr = '';
  render(); window.scrollTo({ top: 0, behavior: 'smooth' });
  return true;
}
function edadDe(f) {
  if (!/^\d{4}-\d\d-\d\d$/.test(f || '')) return null;
  const h = window.hoyAR(); let e = +h.slice(0, 4) - +f.slice(0, 4);
  if (h.slice(5) < f.slice(5)) e--;
  return e >= 0 && e < 120 ? e : null;
}
const botonPerfil = () => { const n = nombrePerfil(), L = misClubes(); if (!n && !L.length) return ''; return `<button class="yo-btn" data-act="perfil" aria-expanded="${!!S.perfAbierto}"><span>${n ? esc(n.split(/\s+/)[0].toUpperCase()) : 'Mi perfil'}</span>${L.length ? `<i class="yo-ins">${L.map((x) => insignia(x.c, 22, x.o)).join('')}</i>` : ''}</button>`; };
// Perfil compartido (actualización 18): edad y equipos de cada uno los ve todo el grupo
const perfilDe = (jid) => ((D && D.perfiles) || []).find((x) => x.jugador_id === jid) || null;
const miJugadorId = () => { const n = getYo().nombre; const j = n && D && (D.jugadores || []).find((x) => igualNom(x.nombre, n)); return j ? j.id : null; };
// Solo los escudos (sin la edad), para tablas angostas como las estadísticas
function escuditos(jid, tam) {
  const pr = perfilDe(jid); if (!pr) return '';
  const L = misClubes({ clubes: pr.clubes || [] });
  return L.length ? `<span class="escs">${L.map((x) => insignia(x.c, tam || 16, x.o)).join('')}</span>` : '';
}
function chipPerfil(jid) {
  const pr = perfilDe(jid); if (!pr) return '';
  const L = misClubes({ clubes: pr.clubes || [] }), e = edadPr(pr);
  if (!L.length && e === null) return '';
  return `<span class="chip-pf">${L.map((x) => insignia(x.c, 17, x.o)).join('')}${e !== null ? `<small>${e} años</small>` : ''}</span>`;
}
let tSinc = null;
function sincPerfil(ya) {
  clearTimeout(tSinc);
  const ir = async () => {
    const yo = getYo(), pf = getPerfil();
    if (!yo.nombre || !API.perfil) return;
    try {
      await API.perfil(yo.nombre, yo.clave || claveDe(yo.nombre), pf.nac || null, misClubes(pf), miDispositivo());
      S.perfErr = null;
      const jid = miJugadorId();
      if (jid && D) { D.perfiles = (D.perfiles || []).filter((x) => x.jugador_id !== jid).concat({ jugador_id: jid, nacimiento: pf.nac || null, clubes: misClubes(pf), actualizado: new Date().toISOString() }); }
    } catch (e) { S.perfErr = e.message || 'No se pudo guardar el perfil'; }
    render();
  };
  if (ya) return ir();
  tSinc = setTimeout(ir, 500);
}
// Al abrir: si este celular no tiene perfil pero la base sí (celular nuevo), lo trae; si difieren, sube el del celular
function arrancarPerfil(soloTraer) {
  if (soloTraer && S.perfEditado) return;   // ya cambió algo en este celular: manda lo suyo, no se pisa
  // Quién es: el jugador de este celular o, si todavía no se anotó desde acá, el nombre que puso en su perfil
  let jid = miJugadorId();
  if (!jid && nombrePerfil() && D) { const j = (D.jugadores || []).find((x) => igualNom(x.nombre, nombrePerfil())); jid = j ? j.id : null; soloTraer = true; }
  const pr = jid && perfilDe(jid), pf = getPerfil(), L = misClubes(pf);
  if (!jid) return;
  const remotoL = pr ? misClubes({ clubes: pr.clubes || [] }) : [], tRem = pr && pr.actualizado ? Date.parse(pr.actualizado) : 0;
  const sinFecha = !!pr && !pr.nacimiento && !!mdPr(pr);   // la base tiene fecha pero no la manda a este celular
  const distinto = !pr || (!sinFecha && (pr.nacimiento || '') !== (pf.nac || '')) || JSON.stringify(remotoL) !== JSON.stringify(L);
  if (!distinto) return;
  // El de la base es más nuevo (o el celular no tiene nada): lo trae, por ejemplo si el organizador lo cambió
  if (pr && (tRem > (pf.t || 0) || (!pf.nac && !L.length))) { setPerfil({ nac: sinFecha ? (pf.nac || '') : (pr.nacimiento || ''), clubes: remotoL, t: tRem || Date.now() }); render(); return; }
  // El del celular es más nuevo: lo sube (solo al abrir la app)
  if (!soloTraer && (pf.nac || L.length)) sincPerfil(true);
}
// ---------- Cumpleaños ----------
const esBisiesto = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
// Desde el link la base manda la edad y el día del cumple (MM-DD), no la fecha completa
const mdPr = (pr) => (pr && (pr.cumple || (/^\d{4}-\d\d-\d\d$/.test(pr.nacimiento || '') ? pr.nacimiento.slice(5) : null))) || null;
const edadPr = (pr) => (!pr ? null : pr.nacimiento ? edadDe(pr.nacimiento) : Number.isInteger(pr.edad) ? pr.edad : null);
function cumpleHoyMD(md) {
  if (!/^\d\d-\d\d$/.test(md || '')) return false;
  const h = window.hoyAR();
  return md === h.slice(5) || (md === '02-29' && h.slice(5) === '02-28' && !esBisiesto(+h.slice(0, 4)));
}
function cumpleHoy(nac) { return /^\d{4}-\d\d-\d\d$/.test(nac || '') && cumpleHoyMD(nac.slice(5)); }
// En la pestaña Partido: quién cumple en los próximos 7 días (el de hoy ya tiene su aviso grande)
function cumplesSemana() {
  if (!D || !D.perfiles) return '';
  const h = window.hoyAR(), L = [];
  for (let k = 1; k <= 7; k++) {
    const f = sumaDia(h, k), md = f.slice(5);
    D.perfiles.forEach((x) => { const j = (D.jugadores || []).find((y) => y.id === x.jugador_id && !y.archivado);
      if (j && mdPr(x) === md && !cumplesOcultos().includes(x.jugador_id)) L.push({ n: j.nombre, d: k === 1 ? 'mañana' : `el ${DIAS[dObj(f).getDay()]} ${+f.slice(8, 10)}` }); });
  }
  if (!L.length) return '';
  const t = L.length === 1 ? `Esta semana cumple <b>${esc(L[0].n)}</b> (${L[0].d})` : `Esta semana cumplen ${L.map((x) => `<b>${esc(x.n)}</b> (${x.d})`).join(', ').replace(/, ([^,]*)$/, ' y $1')}`;
  return `<p class="cu-semana">🎂 ${t}</p>`;
}
function avisoCumple() {
  if (S.cumpleOculto || !D || D.sinGrupo) return '';
  const pf = getPerfil(), mio = cumpleHoy(pf.nac), yoId = miJugadorId(), primer = (n) => String(n || '').trim().split(/\s+/)[0];
  const otros = ((D && D.perfiles) || []).filter((x) => x.jugador_id !== yoId && cumpleHoyMD(mdPr(x)) && !cumplesOcultos().includes(x.jugador_id))
    .map((x) => { const j = (D.jugadores || []).find((y) => y.id === x.jugador_id && !y.archivado); return j ? { n: j.nombre, e: edadPr(x) } : null; }).filter(Boolean);
  if (!mio && !otros.length) return '';
  const lista = (L) => L.map((x) => esc(x.n) + (x.e !== null ? ` (${x.e})` : '')).join(L.length > 2 ? ', ' : ' y ').replace(/, ([^,]*)$/, ' y $1');
  const tit = mio ? `¡Feliz cumpleaños${nombrePerfil() ? ', ' + esc(primer(nombrePerfil())) : ''}!` : (otros.length === 1 ? `¡Es el cumple de ${esc(otros[0].n)}!` : `¡Hoy cumplen ${lista(otros)}!`);
  const sub = mio ? (edadDe(pf.nac) !== null ? `Que los ${edadDe(pf.nac)} vengan con muchos goles 🎉` : 'Que vengan muchos goles 🎉') + (otros.length ? ` · También cumple${otros.length > 1 ? 'n' : ''} ${lista(otros)}` : '')
    : (otros.length === 1 && otros[0].e !== null ? `Cumple ${otros[0].e} años. ¡Saludalo en el grupo! 🎉` : '¡Saludalos en el grupo! 🎉');
  return `<div class="wrap top"><div class="aviso-enc aviso-cumple"><div class="ae-ir" role="status"><span class="ae-ico" aria-hidden="true">🎂</span><span class="ae-tx"><b>${tit}</b><small>${sub}</small></span></div>
    <button class="ae-x" data-act="cumpleOcultar" aria-label="Cerrar aviso">✕</button></div></div>`;
}
function selClub(i, x) {
  const v = x ? x.c : '';
  return `<div class="pf-club">${v ? insignia(v, 34, x.o) : '<span class="pf-vacio">⚽</span>'}<select class="perfClub" data-i="${i}" aria-label="Equipo ${i + 1}"><option value="">${i ? 'Ninguno' : 'Elegí tu equipo'}</option>${GRUPOS_CLUB.map(([g, L]) => `<optgroup label="${g}">${L.map(([k, n]) => `<option value="${k}"${k === v ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('')}<option value="otro"${v === 'otro' ? ' selected' : ''}>Otro equipo…</option></select></div>
    ${v === 'otro' ? `<input class="perfOtro pf-otro" data-i="${i}" maxlength="40" value="${esc(x.o || '')}" placeholder="Escribí el nombre del equipo" aria-label="Nombre del equipo ${i + 1}">` : ''}`;
}
function equiposPerfil(pf) {
  const L = misClubes(pf);
  return `<div class="pf-l"><span>Soy hincha de</span>${selClub(0, L[0])}</div>`;
}
function panelPerfil() {
  if (!S.perfAbierto) return '';
  const pf = getPerfil(), e = edadDe(pf.nac);
  const pide = S.perfPide || S.perfBienvenida, falta = [misClubes(pf).length ? '' : 'tu equipo', /^\d{4}-\d\d-\d\d$/.test(pf.nac || '') ? '' : 'tu fecha de nacimiento'].filter(Boolean);
  return `<div class="wrap top"><div class="ap-panel perfil"><p>Mi perfil</p>
    ${pide ? `<div class="pf-pide"><b>${S.perfPide ? '✋ Antes de anotarte' : '👋 ¡Bienvenido!'}</b><span>Completá tu perfil: elegí tu equipo y tu fecha de nacimiento. Es obligatorio para anotarse.</span></div>` : ''}
    <label class="pf-l">Nombre<input id="perfNom" maxlength="20" value="${esc(nombrePerfil())}" placeholder="Ej: Nacho" autocomplete="nickname"></label>
    ${equiposPerfil(pf)}
    <label class="pf-l">Fecha de nacimiento<input id="perfNac" type="date" value="${esc(pf.nac || '')}" max="${window.hoyAR()}"></label>
    ${e !== null ? `<p class="pf-edad"><b>${e} años</b> · Año ${esc(pf.nac.slice(0, 4))}</p>` : ''}
    <p class="hint" style="margin:6px 0 0">${S.perfErr ? '⚠️ ' + esc(S.perfErr) : getYo().nombre ? 'Tu edad y tus equipos los ven los del grupo.' : 'Cuando te anotes a un partido, el grupo va a ver tu edad y tus equipos.'} Si tu equipo todavía no tiene escudo cargado, aparece con sus colores.</p>
    ${pide ? `<button class="btn full pf-listo" data-act="perfListo">${S.perfPide ? (S.perfPide.r === 'voy' ? '✅ Listo, anotarme' : '✅ Listo') : '✅ Listo'}</button>${falta.length ? `<p class="hint pf-falta">Falta ${falta.join(' y ')}.</p>` : ''}` : ''}
    ${miTarjetaPerfil()}
    ${controlesApariencia()}
    <p class="pf-org"><a href="#admin">Soy el organizador ›</a></p></div></div>`;
}
// Cumpleaños del grupo: una fila simple que se abre para ver la lista (va junto a las encuestas)
function cumpleanosLista() {
  const c = cumpleanos(false); if (!c) return '';
  return `<details class="card cu-det" id="cumplesDet"${S.cuAbierto ? ' open' : ''}><summary><span class="cu-ico" aria-hidden="true">🎂</span><span><b>Cumpleaños del grupo</b><small>Tocá para ver la lista</small></span><i aria-hidden="true">›</i></summary>${c.replace('<section class="card cu-ver" id="cumples">', '<div id="cumples">').replace(/<\/section>$/, '</div>')}</details>`;
}
document.addEventListener('toggle', (e) => { if (e.target && e.target.id === 'cumplesDet') S.cuAbierto = e.target.open; }, true);
// ================= Charla del partido =================
// Antes del partido: "agitá el partido". Después: "comentá el partido". Comentan los del grupo.
const haceCuanto = (iso) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'recién'; if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60); if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24); return d === 1 ? 'ayer' : `hace ${d} días`;
};
const fotoJug = (jid) => { const j = jid && (D.jugadores || []).find((x) => x.id === jid); return j ? imgSegura(j.foto || '') : ''; };
const urlCharla = () => { const u = urlPublica(); return u + (u.includes('?') ? '&' : '?') + 'ir=charla'; };
const charlaAntes = (p) => !window.terminado(p) && !p.resultado;
const charlaVencida = (p) => window.ahoraAR() > window.inicioPartido(p) + (2 + 7 * 24) * 3600000;
const mensajeCharla = (p) => charlaAntes(p)
  ? `🔥 *${nombreVista()}*: ¡agitá el partido desde antes! Comentá acá quién lleva la pelota, quién llega tarde y las cargadas 👉 ${urlCharla()}`
  : `💬 *${nombreVista()}*: comentá sobre el partido. ¿Cómo estuvo? 👉 ${urlCharla()}`;
function comentarioHtml(c, admin, borrar) {
  const f = fotoJug(c.jugador_id);
  return `<li class="ch-c${c.mio ? ' mio' : ''}"><span class="ch-av" aria-hidden="true">${f ? `<img src="${esc(f)}" alt="">` : iniciales(c.nombre)}</span>
    <div class="ch-cu"><p class="ch-h"><b>${esc(c.nombre)}</b>${c.organizador && c.nombre !== 'Organizador' ? '<span class="ch-org">Organizador</span>' : ''}<small>${esc(haceCuanto(c.creado))}</small></p><p class="ch-t">${esc(c.texto)}</p></div>
    ${borrar && (c.mio || admin) ? `<button class="ch-x" data-act="borrarCom" data-id="${c.id}" aria-label="Borrar comentario">✕</button>` : ''}</li>`;
}
function charlaCard(admin) {
  const p = D.partido; if (!p || p.estado === 'cancelado') return '';
  const antes = charlaAntes(p), L = D.charla || [], cerrada = !!p.charla_cerrada, vencida = !antes && charlaVencida(p);
  if (vencida && !L.length && !admin) return '';
  const ver = S.charlaTodo ? L : L.slice(-3), yoN = getYo().nombre;
  let h = `<section class="card charla" id="charla"><div class="ttop"><h2>${antes ? '🔥 Agitá el partido' : '💬 Comentá el partido'}</h2>${L.length ? `<span class="ch-n">${L.length}</span>` : ''}</div>
    <p class="hint ch-sub">${antes ? 'Agitá el partido desde antes comentando: quién lleva la pelota, quién llega tarde, las cargadas…' : '¿Cómo estuvo? Comentá sobre el partido: jugadas, goles y cargadas.'}</p>`;
  if (L.length > ver.length) h += `<button class="ch-mas" data-act="charlaTodo">Ver los ${L.length} comentarios</button>`;
  h += L.length ? `<ul class="ch-l">${ver.map((c) => comentarioHtml(c, admin, true)).join('')}</ul>`
    : `<p class="ch-vacio">${antes ? 'Todavía nadie comentó. ¡Arrancá vos!' : 'Nadie comentó todavía. ¿Cómo estuvo?'}</p>`;
  if (S.charlaTodo && L.length > 3) h += `<button class="ch-mas" data-act="charlaTodo">Ver menos</button>`;
  if (cerrada && !admin) h += '<p class="ch-cerr">🔒 El organizador cerró la charla</p>';
  else if (vencida && !admin) h += '<p class="ch-cerr">La charla de este partido ya cerró</p>';
  else h += `<form class="ch-f" id="fCharla">${!admin && !yoN ? `<input id="chNom" data-keep maxlength="30" autocomplete="off" list="jlcC" placeholder="Tu nombre" aria-label="Tu nombre"><datalist id="jlcC">${activos().map((j) => `<option value="${esc(j.nombre)}">`).join('')}</datalist>` : ''}
      <div class="ch-in"><input id="chTxt" data-keep maxlength="200" autocomplete="off" enterkeyhint="send" aria-label="Tu comentario" placeholder="${antes ? 'Escribí algo para agitar…' : 'Escribí tu comentario…'}"><button class="btn sm">Mandar</button></div></form>`;
  h += `<div class="ch-pie"><a class="btn sm ghost" href="${esc(wa(mensajeCharla(p)))}" target="_blank" rel="noopener">📲 Compartir la charla</a>${admin ? `<button class="btn sm ghost" data-act="charlaCerrar" data-c="${cerrada ? 0 : 1}">${cerrada ? '🔓 Reabrir la charla' : '🔒 Cerrar la charla'}</button>` : avisoCharlaBtn()}</div></section>`;
  return h;
}
// En el historial: la charla de cada partido se trae al abrirla
function charlaHist(p) {
  const n = +((D.charlaCuenta || {})[p.id] || 0); if (!n) return '';
  const L = (S.charlaH || {})[p.id];
  if (!L) return `<button class="ch-mas" data-act="verCharla" data-p="${p.id}">💬 Ver la charla (${n})</button>`;
  return `<div class="ch-hist"><p class="lbl">💬 Charla del partido</p><ul class="ch-l">${L.map((c) => comentarioHtml(c, false, false)).join('')}</ul></div>`;
}
// Avisos de la charla para los jugadores (cada celular por separado)
function avisoCharlaBtn() {
  if (!S.avJ) { S.avJ = 'cargando'; setTimeout(revisarAvJ, 0); return ''; }
  if (S.avJ === 'on') return '<button class="btn sm ghost" data-act="avJ" data-s="0">🔕 No avisarme</button>';
  if (S.avJ === 'off') return '<button class="btn sm ghost" data-act="avJ" data-s="1">🔔 Avisarme cuando comenten</button>';
  return '';
}
async function revisarAvJ() {
  const s = soporteAvisos();
  if (s !== 'ok') S.avJ = s;
  else { try { const sub = await miSuscripcion(); S.avJ = sub && (await API.jugAvisos.estado(sub.endpoint)) ? 'on' : 'off'; } catch (e) { S.avJ = 'off'; } }
  if (document.getElementById('charla') && !editando()) render();
}
async function activarAvJ() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Bloqueaste los avisos. Habilitalos en los ajustes del navegador para esta página.' : 'Tocá «Permitir» para recibir los avisos.');
  if (API.demo) return API.jugAvisos.activar(epDemo());
  const key = await API.avisos.clave(), reg = await regSW();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(key) });
  const j = sub.toJSON();
  return API.jugAvisos.activar(j.endpoint, j.keys.p256dh, j.keys.auth);
}
async function mandarComentario(f) {
  const txt = f.querySelector('#chTxt'), nom = f.querySelector('#chNom'), texto = txt.value.trim();
  if (!texto) { txt.focus(); return; }
  const nombreC = esAdminVista() ? '' : getYo().nombre || (nom ? nom.value.trim() : '');
  if (!esAdminVista() && !nombreC) { toast('Poné tu nombre para comentar'); if (nom) nom.focus(); return; }
  if (ocupado) return; ocupado = true;
  const btn = f.querySelector('button'); if (btn) btn.disabled = true;
  try {
    await API.comentar(D.partido.id, nombreC, texto);
    txt.value = ''; delete txt.dataset.dirty;
    S.charlaTodo = false; await recargar(); toast('Comentario enviado 💬');
  } catch (e) { toast(e.message || 'No se pudo mandar el comentario'); }
  finally { ocupado = false; if (btn) btn.disabled = false; }
}
function irCharla() {
  S.tab = 'partido'; render();
  setTimeout(() => { const c = document.getElementById('charla'); if (c) abrirPadres(c), c.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 60);
}

// ================= Tarjetas del grupo =================
const TIPOS_T = [
  { k: 'bronce', n: 'Bronce', r: 'Común', u: 0, p: 33, c: '#e0a676' },
  { k: 'plata', n: 'Plata', r: 'Común', u: 5, p: 27, c: '#e6ecf5' },
  { k: 'oro', n: 'Oro', r: 'Rara', u: 10, p: 22, c: '#ffd54a' },
  { k: 'fuego', n: 'Fuego', r: 'Muy rara', u: 20, p: 9, c: '#ff9a2a' },
  { k: 'noche', n: 'Noche de estadio', tag: 'Noche', r: 'Muy rara', u: 30, p: 6, c: '#9fbcff' },
  { k: 'leyenda', n: 'Leyenda', r: 'Única', u: 50, p: 3, c: '#e3b8ff' }];
const TIPO_T = Object.fromEntries(TIPOS_T.map((t) => [t.k, t]));
const POS_T = { arquero: ['ARQ', 'Arquero'], defensor: ['DEF', 'Defensor'], medio: ['MED', 'Mediocampista'], delantero: ['DEL', 'Delantero'] };
const SILUETA_T = `<svg viewBox="0 0 200 200" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><linearGradient id="tjSk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e9c39e"/><stop offset="1" stop-color="#b98458"/></linearGradient><linearGradient id="tjCm" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a7bd5"/><stop offset="1" stop-color="#173b78"/></linearGradient></defs><path d="M28 200 C30 160 52 142 78 136 L122 136 C148 142 170 160 172 200 Z" fill="url(#tjCm)"/><path d="M82 136 L100 160 L118 136" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"/><rect x="88" y="112" width="24" height="28" rx="8" fill="url(#tjSk)"/><ellipse cx="100" cy="86" rx="30" ry="36" fill="url(#tjSk)"/><path d="M70 82 C68 52 86 44 100 44 C120 44 134 54 131 82 C126 66 112 62 100 62 C88 62 76 66 70 82 Z" fill="#2b1a10"/><ellipse cx="88" cy="70" rx="9" ry="5" fill="#fff" opacity=".25"/></svg>`;
const miJid = () => (D.miTarjeta && D.miTarjeta.jugador_id) || null;
const libresT = (pj) => TIPOS_T.filter((t) => pj >= t.u);
// Racha: partidos seguidos que jugó, contando del último para atrás (según los equipos armados)
function rachaDe(jid) {
  let n = 0;
  for (const p of [...(D.historial || [])].filter((x) => x.estado !== 'cancelado' && (x.resultado || window.terminado(x))).sort((a, b) => (a.fecha < b.fecha ? 1 : -1))) {
    const e = p.equipos; if (!e || !(e.a || []).length) break;
    if ([...(e.a || []), ...(e.b || [])].includes(jid)) n++; else break;
  }
  return n;
}
function datosCarta(jid) {
  const j = (D.jugadores || []).find((x) => x.id === jid) || { nombre: '' }, st = (D.stats || []).find((s) => s.id === jid) || {};
  const pr = (D.perfiles || []).find((x) => x.jugador_id === jid), mt = D.miTarjeta && D.miTarjeta.jugador_id === jid ? D.miTarjeta : null;
  const tp = (D.tarjetas || []).find((t) => t.jugador_id === jid), ps = (D.posiciones || []).find((x) => x.jugador_id === jid);
  const pj = mt ? +mt.pj : +st.jugados || 0, pg = +st.ganados || 0, mvp = mvpPorJugador()[jid] || 0;
  const asi = +st.posibles ? Math.min(100, Math.round((100 * +st.jugados) / +st.posibles)) : 0;
  const pos = (mt && mt.pos) || (tp && tp.pos) || (ps && ps.pos && ps.pos[0]) || null;
  const partes = { asi: asi * 0.2, gan: (pj ? pg / pj : 0) * 15, mvp: mvp * 3, pj: Math.min(pj, 50) * 0.25 };
  const media = Math.max(40, Math.min(99, Math.round(52 + partes.asi + partes.gan + partes.mvp + partes.pj)));
  const nac = pr && /^\d{4}-\d\d-\d\d$/.test(pr.nacimiento || '') ? pr.nacimiento : null, md = mdPr(pr);
  const fecha = nac ? `${nac.slice(8, 10)}/${nac.slice(5, 7)}/${nac.slice(0, 4)}` : md ? `${md.slice(3, 5)}/${md.slice(0, 2)}` : '';
  return { j, pj, pg, mvp, asi, edad: edadPr(pr), fecha, club: pr && (pr.clubes || [])[0], racha: rachaDe(jid), media, pos, partes };
}
function tarjetaHTML(jid, tipoK) {
  const t = TIPO_T[tipoK] || TIPO_T.bronce, d = datosCarta(jid), foto = imgSegura(d.j.foto || ''), P = POS_T[d.pos] || ['JUG', 'Jugador'];
  const nom = d.j.nombre || '', fs = Math.min(10, 104 / Math.max(1, nom.length));   // que el nombre entero entre en la tarjeta
  const club = d.club && d.club.c ? `<span class="tj-esc">${insignia(d.club.c, 64, d.club.o)}</span>` : '';
  return `<div class="tj"><div class="tj-dorso"><div class="tj-bola">${I3D.pelota}</div></div>
    <div class="tj-cara t-${t.k}"><div class="tj-in"></div><div class="tj-dib"></div>
      <div class="tj-foto">${foto ? `<img src="${esc(foto)}" alt="">` : SILUETA_T}</div>
      <div class="tj-izq"><div class="tj-media">${d.media}</div><div class="tj-pos">${P[0]}</div><div class="tj-linea"></div>${club}<span class="tj-rare">${esc((t.tag || t.n).toUpperCase())}</span></div>
      <div class="tj-nom" style="font-size:${fs.toFixed(2)}cqw">${esc(nom)}</div>
      <div class="tj-st"><ul><li><b>${d.pj}</b><span>PJ</span></li><li><b>${d.pg}</b><span>PG</span></li><li><b>${d.mvp}</b><span>MVP</span></li></ul><i class="tj-sep"></i>
        <ul><li><b>${d.asi}</b><span>ASI</span></li><li><b>${d.edad ?? '–'}</b><span>EDAD</span></li><li><b>${d.racha}</b><span>RACHA</span></li></ul></div>
      <div class="tj-pie">${d.fecha ? '🎂 ' + esc(d.fecha) + ' · ' : ''}${esc(P[1].toUpperCase())}</div>
      <div class="tj-holo"></div><div class="tj-brilla"></div></div></div>`;
}
// Cómo se calcula la media, con los números de cada uno
function mediaExplicada(jid, abierta) {
  const d = datosCarta(jid), P = d.partes, n1 = (x) => String(Math.round(x * 10) / 10).replace('.', ','), mia = jid === miJid();
  const fila = (q, det, v) => `<li><span>${q}<small>${det}</small></span><b>+${n1(v)}</b></li>`;
  return `<details class="tj-med"${abierta ? ' open' : ''}><summary>${mia ? `¿Por qué tengo ${d.media}?` : `¿Por qué ${d.media}?`} <span>Cómo se calcula la media</span></summary>
    <ul><li><span>Base<small>Todos arrancan con 52</small></span><b>52</b></li>
      ${fila('Asistencia', `Vino al ${d.asi}% de los partidos desde que se sumó (hasta 20)`, P.asi)}
      ${fila('Victorias', `Ganó ${d.pg} de ${d.pj} partidos (hasta 15)`, P.gan)}
      ${fila('MVP', `${d.mvp} ${d.mvp === 1 ? 'vez' : 'veces'} MVP × 3 puntos`, P.mvp)}
      ${fila('Partidos jugados', `${d.pj} × 0,25 (hasta 50 partidos)`, P.pj)}
      <li class="tot"><span>Media</span><b>${d.media}</b></li></ul>
    <p>Se redondea y queda entre 40 y 99. Cuanto más venís, ganás y sos MVP, más sube.</p></details>`;
}
// Holograma: la tarjeta sigue al dedo o se mueve sola
function holoVivo(zona, carta, vivo) {
  let toca = false; const t0 = performance.now();
  const mover = (px, py) => { const s = carta.style;
    s.setProperty('--ry', ((px - 0.5) * 30).toFixed(2) + 'deg'); s.setProperty('--rx', ((0.5 - py) * 26).toFixed(2) + 'deg');
    s.setProperty('--hx', (px * 100).toFixed(1) + '%'); s.setProperty('--hy', (py * 100).toFixed(1) + '%');
    s.setProperty('--gx', (px * 100).toFixed(1) + '%'); s.setProperty('--gy', (py * 100).toFixed(1) + '%'); };
  const desde = (e) => { const r = zona.getBoundingClientRect(), p = e.touches ? e.touches[0] : e; return [Math.min(1, Math.max(0, (p.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (p.clientY - r.top) / r.height))]; };
  zona.addEventListener('pointermove', (e) => { if (vivo()) { toca = true; mover(...desde(e)); } });
  zona.addEventListener('pointerleave', () => { toca = false; });
  zona.addEventListener('touchmove', (e) => { if (vivo()) { toca = true; mover(...desde(e)); e.preventDefault(); } }, { passive: false });
  zona.addEventListener('touchend', () => { toca = false; });
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches;
  (function loop(t) {
    if (!zona.isConnected) return;
    if (vivo() && !toca && !quieto) { const k = (t - t0) / 1000; mover(0.5 + Math.sin(k * 0.9) * 0.32, 0.45 + Math.cos(k * 0.7) * 0.22); }
    requestAnimationFrame(loop);
  })(t0);
}
function capaT(html, cls) {
  document.querySelectorAll('.tjx').forEach((x) => x.remove());
  const f = document.createElement('div'); f.className = 'tjx ' + (cls || ''); f.setAttribute('role', 'dialog'); f.setAttribute('aria-modal', 'true');
  f.innerHTML = `<button class="tjx-x" data-tj="cerrar" aria-label="Cerrar">✕</button>${html}`;
  document.body.appendChild(f); document.body.classList.add('rc-abierto');
  const tecla = (e) => { if (e.key === 'Escape') cerrarT(); };
  document.addEventListener('keydown', tecla); f._tecla = tecla;
  return f;
}
function cerrarT() {
  document.querySelectorAll('.tjx').forEach((x) => { if (x._tecla) document.removeEventListener('keydown', x._tecla); x.remove(); });
  document.body.classList.remove('rc-abierto');
}
// Ver una tarjeta en grande
function verTarjeta(jid, tipoK) {
  const t = TIPO_T[tipoK] || TIPO_T.bronce, mia = jid === miJid(), admin = esAdminVista(), d = (D.tarjetas || []).find((x) => x.jugador_id === jid);
  const f = capaT(`<div class="tjx-esc" id="tjEsc"><div class="tjx-pos quieta"><div class="tjx-carta" id="tjCarta">${tarjetaHTML(jid, t.k)}</div></div><div class="tjx-sombra"></div></div>
    <div class="tjx-info">${d || mia ? `<b style="color:${t.c}">${esc(t.n)}</b><span>${esc(t.r)}${d && d.cantidad > 1 && mia ? ` · tenés ${d.cantidad} tarjetas` : ''}</span>` : `<b>${esc(nombre(jid))}</b><span>Todavía no abrió su sobre</span>`}</div>
    <div class="tjx-bot">${mia ? `<label class="btn full">📸 ${fotoJug(jid) ? 'Cambiar mi foto' : 'Poner mi foto'}<input type="file" accept="image/*" data-tfoto="yo" hidden></label><button class="btn ghost full" data-tj="coleccion">🃏 Ver mi colección</button>` : ''}
      ${admin && !mia ? `<label class="btn full">📸 ${fotoJug(jid) ? 'Cambiarle la foto' : 'Ponerle foto'}<input type="file" accept="image/*" data-tfoto="${jid}" hidden></label>` : ''}
      ${d || mia ? `<button class="btn ghost full" data-tj="compartir" data-j="${jid}" data-t="${t.k}">📤 Compartir la tarjeta</button>` : ''}
      ${mediaExplicada(jid)}
      <p class="tjx-tip">Mové la tarjeta con el dedo para ver el holograma</p></div>`);
  holoVivo(f.querySelector('#tjEsc'), f.querySelector('#tjCarta'), () => true);
}
// Mi colección: las 6 tarjetas, las que tengo, las que me pueden tocar y las bloqueadas
function verColeccion() {
  const mt = D.miTarjeta; if (!mt) return;
  const pj = +mt.pj, jid = mt.jugador_id, tengo = {}; (mt.tarjetas || []).forEach((x) => (tengo[x.tipo] = (tengo[x.tipo] || 0) + 1));
  const L = libresT(pj), tot = L.reduce((a, x) => a + x.p, 0), n = TIPOS_T.length, pos = (i) => (i + 0.5) / n;
  let fr = 1; for (let i = 0; i < n - 1; i++) if (pj < TIPOS_T[i + 1].u) { fr = pos(i) + ((pj - TIPOS_T[i].u) / (TIPOS_T[i + 1].u - TIPOS_T[i].u)) * (pos(i + 1) - pos(i)); break; }
  const sig = TIPOS_T.find((t) => pj < t.u);
  capaT(`<div class="tjc"><h2>Mi colección</h2>
    <p class="tjc-sub"><b>${pj}</b> ${pj === 1 ? 'partido jugado' : 'partidos jugados'} · ${(mt.tarjetas || []).length} ${(mt.tarjetas || []).length === 1 ? 'tarjeta' : 'tarjetas'}</p>
    <div class="tjc-barra"><i style="width:${(fr * 100).toFixed(1)}%"></i>${TIPOS_T.map((t, i) => `<span class="${pj >= t.u ? 'ok' : ''}" style="left:${pos(i) * 100}%"></span>`).join('')}</div>
    <div class="tjc-hitos">${TIPOS_T.map((t) => `<span><b>${t.u}</b>${esc(t.tag || t.n)}</span>`).join('')}</div>
    <p class="tjc-sig">${sig ? `La próxima, <b>${esc(sig.n)}</b>, se abre a los ${sig.u} partidos.` : '¡Ya abriste todas! Te puede tocar hasta la Leyenda.'} Te llega un sobre cada 5 partidos${mt.pendientes ? '' : ` (el próximo, a los ${mt.proximo})`}.</p>
    ${mt.pendientes ? `<button class="btn full" data-tj="sobre">🎁 Abrir ${mt.pendientes === 1 ? 'tu sobre' : `tus ${mt.pendientes} sobres`}</button>` : ''}
    ${mediaExplicada(jid)}
    <div class="tjc-g">${TIPOS_T.map((t) => {
      const bloq = pj < t.u, tiene = tengo[t.k] || 0;
      return `<div class="tjc-i${bloq ? ' bloq' : tiene ? '' : ' falta'}"${tiene ? ` role="button" tabindex="0" data-tj="ver" data-t="${t.k}"` : ''}><div class="tjc-m">${tarjetaHTML(jid, t.k)}${bloq ? `<span class="tjc-lock">🔒<br>A los ${t.u} partidos</span>` : !tiene ? '<span class="tjc-lock">Todavía no<br>te tocó</span>' : ''}${tiene > 1 ? `<span class="tjc-x">×${tiene}</span>` : ''}</div>
        <b>${esc(t.n)}</b><small>${bloq ? `Te faltan ${t.u - pj} partidos` : `${esc(t.r)} · ${Math.round((t.p / tot) * 100)}%`}</small></div>`;
    }).join('')}</div></div>`, 'tjx-col');
}
// Abrir el sobre: tiembla, se corta, sale la luz del color de la tarjeta y la tarjeta sale girando
function abrirSobreUI() {
  const mt = D.miTarjeta; if (!mt || !mt.pendientes) return;
  const f = capaT(`<p class="tjx-tit" id="tjTit">¡Te llegó un sobre! ¿Qué tarjeta te tocará?</p>
    <div class="tjx-esc" id="tjEsc"><div class="tjs-luz" id="tjLuz"></div>
      <div class="tjs-sobre" id="tjSobre" role="button" tabindex="0" aria-label="Abrir el sobre">
        <div class="tjs-cuerpo"><div class="tjs-rayas"></div><div class="tjs-brillo"></div><div class="tjs-marca"><div class="tjs-bola">${I3D.pelota}</div><b>SOBRE DEL GRUPO</b><small>${esc(nombreVista())}</small><span>1 TARJETA</span></div></div>
        <div class="tjs-tapa"><div class="tjs-rayas"></div><div class="tjs-brillo"></div></div></div>
      <div class="tjx-pos" id="tjPos"><div class="tjx-carta" id="tjCarta"></div></div><div class="tjx-sombra" id="tjSom"></div><div class="tjs-chispas" id="tjCh"></div></div>
    <p class="tjx-toca" id="tjToca">Tocá el sobre para abrirlo</p>
    <div class="tjx-info" id="tjInfo" hidden></div><div class="tjx-bot" id="tjBot" hidden></div><div class="tjs-flash" id="tjFlash"></div>`, 'tjx-sob');
  const $f = (id) => f.querySelector('#' + id), sobre = $f('tjSobre'); let yendo = false;
  holoVivo($f('tjEsc'), $f('tjCarta'), () => $f('tjPos').classList.contains('quieta'));
  const abrir = async () => {
    if (yendo) return; yendo = true; $f('tjToca').hidden = true;
    sobre.classList.add('tiembla');
    let r; try { r = await API.abrirSobre(); } catch (e) { sobre.classList.remove('tiembla'); $f('tjToca').hidden = false; $f('tjToca').textContent = e.message || 'No se pudo abrir el sobre'; yendo = false; return; }
    const t = TIPO_T[r.tipo] || TIPO_T.bronce, rara = t.r === 'Muy rara' || t.r === 'Única';
    D.miTarjeta = r.tarjeta || D.miTarjeta;
    $f('tjCarta').innerHTML = tarjetaHTML(miJid() || mt.jugador_id, t.k);
    $f('tjLuz').style.setProperty('--lz', t.c); $f('tjFlash').style.setProperty('--fl', rara ? t.c : '#fff'); $f('tjCh').style.setProperty('--ch', t.c);
    if (rara) sobre.classList.add('fuerte');
    const espera = rara ? 960 : 560;
    setTimeout(() => { sobre.classList.remove('tiembla', 'fuerte'); sobre.classList.add('corta'); $f('tjLuz').classList.add('ya'); }, espera);
    setTimeout(() => sobre.classList.add('cae'), espera + 140);
    setTimeout(() => {
      $f('tjFlash').classList.add('ya'); $f('tjPos').classList.add('sale'); $f('tjSom').classList.add('ya');
      const ch = $f('tjCh'); for (let i = 0; i < 26; i++) { const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 150, el = document.createElement('i');
        el.style.setProperty('--dx', Math.cos(a) * d + 'px'); el.style.setProperty('--dy', Math.sin(a) * d + 'px'); el.style.animationDelay = Math.random() * 0.15 + 's'; ch.appendChild(el); }
    }, espera + 340);
    setTimeout(() => {
      $f('tjPos').classList.add('quieta'); $f('tjTit').textContent = 'Tu tarjeta del grupo';
      const pend = (D.miTarjeta && D.miTarjeta.pendientes) || 0, sinFoto = !fotoJug(miJid());
      $f('tjInfo').innerHTML = `<b style="color:${t.c}">¡Te tocó ${esc(t.n)}!</b><span>${esc(t.r)}</span>`; $f('tjInfo').hidden = false;
      $f('tjBot').innerHTML = (sinFoto ? `<p class="tjx-preg">📸 ¿Le ponés tu foto?</p><div class="dos"><label class="btn">Subir foto<input type="file" accept="image/*" data-tfoto="yo" hidden></label><button class="btn ghost" data-tj="listo">Más tarde</button></div>` : '')
        + (pend ? `<button class="btn${sinFoto ? ' ghost' : ''} full" data-tj="sobre">🎁 Abrir el siguiente (${pend})</button>` : '')
        + `<button class="btn ghost full" data-tj="compartir" data-j="${miJid() || mt.jugador_id}" data-t="${t.k}">📤 Compartir mi tarjeta</button>`
        + mediaExplicada(miJid() || mt.jugador_id)
        + (sinFoto ? '' : `<button class="btn${pend ? ' ghost' : ''} full" data-tj="listo">Listo</button>`);
      $f('tjBot').hidden = false;
    }, espera + 2100);
  };
  sobre.addEventListener('click', abrir);
  sobre.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
}
// ---- Compartir la tarjeta: la misma tarjeta dibujada en una imagen de 1080×1350 ----
const PAL_T = {
  bronce: { m: ['#f6d2b0', '#c0814d', '#7c4421', '#e0a676', '#8a4c25'], f: ['#4a2a18', '#24140b'], t0: '#fff', t1: '#f3cfb1', acc: '#d9955f', tg: ['#fff3e6', '#e2a673'], tag: ['#e0a676', '#e0a676'], tt: '#3a1e0e', glow: '#e0a676' },
  plata: { m: ['#ffffff', '#c8d0da', '#7f8b9c', '#eef2f7', '#8d99aa'], f: ['#3a414d', '#191c22'], t0: '#fff', t1: '#dfe6ef', acc: '#c8d0da', tg: ['#ffffff', '#b9c4d2'], tag: ['#dfe6ef', '#dfe6ef'], tt: '#20252d', glow: '#c8d0da' },
  oro: { m: ['#fff1b8', '#f5c542', '#d99a1a', '#f7d778', '#b8860b'], f: ['#2b1c04', '#130c02'], t0: '#fff', t1: '#f5d27a', acc: '#f5c542', tg: ['#fffbe8', '#f5c542', '#c8930f'], tag: ['#fff1b8', '#f5c542'], tt: '#3b2600', glow: '#ffd54a' },
  fuego: { m: ['#ffe9a0', '#ff9a2a', '#d6281f', '#ffb347', '#8f1410'], f: ['#3a0703', '#1c0302'], t0: '#fff', t1: '#ffe2b0', acc: '#ffb347', tg: ['#fff6d6', '#ffb347', '#ff7a1a'], tag: ['#ffe08a', '#ff7a1a'], tt: '#3a0703', glow: '#ff7a1a' },
  noche: { m: ['#e6f0ff', '#8fb0f0', '#2c3f8f', '#b9cdf7', '#1b2a66'], f: ['#0c1638', '#070c22'], t0: '#fff', t1: '#cfe0ff', acc: '#8fb0f0', tg: ['#ffffff', '#a9c3ff'], tag: ['#cfe3ff', '#7d9cf0'], tt: '#0c1638', glow: '#7d9cf0' },
  leyenda: { m: ['#ffd6f2', '#c8f7ff', '#fff4c2', '#d9ccff', '#c9ffe6'], f: ['#ffffff', '#f1ecff', '#e2f4ff'], t0: '#25124f', t1: '#4a3480', acc: '#a98cff', tg: ['#5b2bd1', '#25124f'], tag: ['#ff6ad5', '#6ad6ff'], tt: '#ffffff', glow: '#c774e8', claro: true }
};
const FORMA_T = [[50, 0], [62, 2.6], [78, 1.6], [92, 4.2], [100, 9], [100, 83], [94, 89], [50, 100], [6, 89], [0, 83], [0, 9], [8, 4.2], [22, 1.6], [38, 2.6]];
const cargarImg = (src) => new Promise((ok) => { if (!src) return ok(null); const im = new Image();
  try { if (/^https?:/i.test(src) && new URL(src, location.href).origin !== location.origin) im.crossOrigin = 'anonymous'; } catch (e) {} im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
// ¿Se puede dibujar sin "ensuciar" la imagen? (si no, no se podría compartir)
const limpiaImg = (im) => { if (!im) return null; try { const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(im, 0, 0, 1, 1); x.getImageData(0, 0, 1, 1); return im; } catch (e) { return null; } };
const svgImg = (svg) => { let x = String(svg || '').trim(); if (!x.startsWith('<svg')) return Promise.resolve(null);
  if (!/xmlns=/.test(x)) x = x.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/<svg[^>]*\swidth=/.test(x)) x = x.replace('<svg', '<svg width="400" height="400"');
  return cargarImg('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(x)); };
async function imagenTarjeta(jid, tipoK) {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const t = TIPO_T[tipoK] || TIPO_T.bronce, P = PAL_T[t.k], d = datosCarta(jid), POS = POS_T[d.pos] || ['JUG', 'Jugador'];
  const F = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif', W = 1080, H = 1350;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  // Fondo oscuro con el brillo del color de la tarjeta
  let gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#1d1640'); gr.addColorStop(0.6, '#0a0b17'); gr.addColorStop(1, '#05060c'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  gr = g.createRadialGradient(W / 2, 600, 40, W / 2, 600, 620); gr.addColorStop(0, P.glow + '88'); gr.addColorStop(1, P.glow + '00'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.save(); g.translate(W / 2, 600); g.globalAlpha = 0.16; g.fillStyle = P.glow;
  for (let i = 0; i < 18; i++) { g.rotate(Math.PI / 9); g.beginPath(); g.moveTo(0, 0); g.lineTo(-26, -900); g.lineTo(26, -900); g.closePath(); g.fill(); }
  g.restore();
  // La tarjeta
  const cw = 620, ch = Math.round(cw * 1.475), cx = (W - cw) / 2, cy = 150;
  const camino = (ins) => { g.beginPath(); FORMA_T.forEach(([px, py], i) => { const x = cx + cw * (ins + (px / 100) * (1 - 2 * ins)), y = cy + ch * (ins + (py / 100) * (1 - 2 * ins)); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); };
  const lin = (x0, y0, x1, y1, L) => { const q = g.createLinearGradient(x0, y0, x1, y1); L.forEach((c, i) => q.addColorStop(i / Math.max(1, L.length - 1), c)); return q; };
  g.save(); g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = 60; g.shadowOffsetY = 26;
  camino(0); g.fillStyle = lin(cx, cy, cx + cw, cy + ch, P.m); g.fill(); g.restore();
  const IN = 0.028, ix = cx + cw * IN, iy = cy + ch * IN, iw = cw * (1 - 2 * IN), ih = ch * (1 - 2 * IN);
  g.save(); camino(IN); g.clip();
  g.fillStyle = lin(ix, iy, ix + iw * 0.4, iy + ih, P.f); g.fillRect(ix, iy, iw, ih);
  // Dibujo de fondo de cada tarjeta
  if (t.k === 'bronce') { g.strokeStyle = 'rgba(224,166,118,0.09)'; g.lineWidth = 3; for (let x = -ih; x < iw; x += 16) { g.beginPath(); g.moveTo(ix + x, iy + ih); g.lineTo(ix + x + ih, iy); g.stroke(); } }
  if (t.k === 'plata') { g.fillStyle = 'rgba(255,255,255,0.05)'; for (let x = 0; x < iw; x += 11) g.fillRect(ix + x, iy, 1.5, ih); }
  if (t.k === 'oro') { g.fillStyle = 'rgba(245,197,66,0.2)'; for (let y = 8; y < ih; y += 22) for (let x = 8; x < iw; x += 22) { g.beginPath(); g.arc(ix + x, iy + y, 2, 0, 7); g.fill(); } }
  if (t.k === 'fuego') { [[0.22, 0.9, 0.3], [0.52, 0.95, 0.36], [0.8, 0.88, 0.3], [0.5, 1.05, 0.7]].forEach(([fx, fy, r]) => { const q = g.createRadialGradient(ix + iw * fx, iy + ih * fy, 0, ix + iw * fx, iy + ih * fy, iw * r); q.addColorStop(0, 'rgba(255,160,40,0.75)'); q.addColorStop(1, 'rgba(255,90,20,0)'); g.fillStyle = q; g.fillRect(ix, iy, iw, ih); }); }
  if (t.k === 'noche') {
    [[0.08, 1], [0.92, -1]].forEach(([fx, s]) => { g.save(); g.globalAlpha = 0.22; g.fillStyle = '#cfe3ff'; g.beginPath(); g.moveTo(ix + iw * fx, iy); g.lineTo(ix + iw * (fx + s * 0.55), iy + ih * 0.75); g.lineTo(ix + iw * (fx + s * 0.75), iy + ih * 0.7); g.closePath(); g.fill(); g.restore(); });
    g.fillStyle = '#fff'; [[0.3, 0.18], [0.62, 0.12], [0.82, 0.36], [0.16, 0.46], [0.45, 0.08], [0.72, 0.5]].forEach(([fx, fy]) => { g.beginPath(); g.arc(ix + iw * fx, iy + ih * fy, 2.2, 0, 7); g.fill(); });
  }
  if (t.k === 'leyenda') { const q = g.createLinearGradient(ix, iy, ix + iw, iy + ih); ['rgba(255,154,213,0.25)', 'rgba(154,232,255,0.25)', 'rgba(255,240,154,0.25)', 'rgba(196,154,255,0.25)'].forEach((c, i) => q.addColorStop(i / 3, c)); g.fillStyle = q; g.fillRect(ix, iy, iw, ih); }
  // La foto (o la silueta), desvanecida hacia los bordes como en la app
  const fw = iw * 0.699, fh = ih * 0.551, fx = ix + iw * (1 - 0.013) - fw, fy = iy + ih * 0.066;
  const foto = limpiaImg(await cargarImg(imgSegura(d.j.foto || ''))) || await svgImg(SILUETA_T);
  if (foto) {
    const o = document.createElement('canvas'); o.width = Math.round(fw); o.height = Math.round(fh); const og = o.getContext('2d');
    const nw = foto.naturalWidth || foto.width || 200, nh = foto.naturalHeight || foto.height || 200, k = Math.max(o.width / nw, o.height / nh), sw = o.width / k, sh = o.height / k;
    og.drawImage(foto, (nw - sw) / 2, (nh - sh) * 0.22, sw, sh, 0, 0, o.width, o.height);
    og.globalCompositeOperation = 'destination-in';
    if (d.j.foto) {   // la foto se difumina en los cuatro bordes: arriba, abajo y a los costados
      const h = og.createLinearGradient(0, 0, o.width, 0); h.addColorStop(0, 'rgba(0,0,0,0)'); h.addColorStop(0.06, 'rgba(0,0,0,0.35)'); h.addColorStop(0.2, '#000'); h.addColorStop(0.8, '#000'); h.addColorStop(0.94, 'rgba(0,0,0,0.35)'); h.addColorStop(1, 'rgba(0,0,0,0)');
      og.fillStyle = h; og.fillRect(0, 0, o.width, o.height);
    }
    const b = og.createLinearGradient(0, 0, 0, o.height);
    if (d.j.foto) { b.addColorStop(0, 'rgba(0,0,0,0)'); b.addColorStop(0.07, 'rgba(0,0,0,0.35)'); b.addColorStop(0.22, '#000'); b.addColorStop(0.6, '#000'); b.addColorStop(0.97, 'rgba(0,0,0,0)'); }   // los cuatro bordes difuminados
    else { b.addColorStop(0, '#000'); b.addColorStop(0.7, '#000'); b.addColorStop(0.98, 'rgba(0,0,0,0)'); }
    og.fillStyle = b; og.fillRect(0, 0, o.width, o.height);
    g.drawImage(o, fx, fy);
  }
  g.restore();
  // Textos
  const u = cw / 100, sombra = (on) => { g.shadowColor = on && !P.claro ? 'rgba(0,0,0,0.6)' : 'transparent'; g.shadowBlur = on ? 8 : 0; g.shadowOffsetY = on ? 3 : 0; };
  const colX = cx + cw * 0.205; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  sombra(true); g.font = `900 ${17 * u}px ${F}`; g.fillStyle = lin(0, cy + ch * 0.11, 0, cy + ch * 0.11 + 15 * u, P.tg); g.fillText(String(d.media), colX, cy + ch * 0.11 + 14.5 * u);
  g.font = `900 ${6 * u}px ${F}`; g.fillStyle = P.t1; g.fillText(POS[0], colX, cy + ch * 0.11 + 21.5 * u);
  sombra(false); g.fillStyle = lin(colX - 9 * u, 0, colX + 9 * u, 0, [P.acc + '00', P.acc, P.acc + '00']); g.fillRect(colX - 9 * u, cy + ch * 0.11 + 23.5 * u, 18 * u, 0.5 * u);
  let yEsc = cy + ch * 0.11 + 25.5 * u;
  if (d.club && d.club.c) {
    const esc0 = ESCUDOS.has(d.club.c) ? await cargarImg('escudos/' + d.club.c + '.webp') : await svgImg(insignia(d.club.c, 64, d.club.o).replace(/^<span[^>]*>|<\/span>$/g, ''));
    if (limpiaImg(esc0)) { const s = 18 * u; sombra(true); g.drawImage(esc0, colX - s / 2, yEsc, s, s); sombra(false); yEsc += s + 1.5 * u; }
  }
  const tag = (t.tag || t.n).toUpperCase(); g.font = `900 ${2.7 * u}px ${F}`;
  const tw = g.measureText(tag).width + 4.4 * u, th = 4.6 * u; rrect(g, colX - tw / 2, yEsc, tw, th, th / 2); g.fillStyle = lin(colX - tw / 2, 0, colX + tw / 2, 0, P.tag); g.fill();
  g.fillStyle = P.tt; g.fillText(tag, colX, yEsc + th * 0.7);
  const nom = (d.j.nombre || '').toUpperCase(), fsN = Math.min(10, 135 / Math.max(1, nom.length)) * u, yN = cy + ch * 0.605 + fsN;
  sombra(true); g.font = `900 ${fsN}px ${F}`; g.fillStyle = lin(0, yN - fsN, 0, yN, P.tg); g.fillText(nom, cx + cw / 2, yN); sombra(false);
  g.fillStyle = lin(cx + cw * 0.12, 0, cx + cw * 0.88, 0, [P.acc + '00', P.acc, P.acc + '00']); g.fillRect(cx + cw * 0.12, yN + 1.6 * u, cw * 0.76, 0.5 * u);
  const filas = [[d.pj, 'PJ', d.asi, 'ASI'], [d.pg, 'PG', d.edad ?? '–', 'EDAD'], [d.mvp, 'MVP', d.racha, 'RACHA']], fs = 4.7 * u, yS = cy + ch * 0.71;
  filas.forEach(([a, la, b, lb], i) => {
    const y = yS + fs * (1 + i * 1.26);
    [[cx + cw * 0.11, a, la], [cx + cw * 0.545, b, lb]].forEach(([x0, v, l]) => {
      g.textAlign = 'right'; g.font = `900 ${fs}px ${F}`; g.fillStyle = P.t0; g.fillText(String(v), x0 + 2.4 * fs * 0.62, y);
      g.textAlign = 'left'; g.font = `700 ${fs}px ${F}`; g.fillStyle = P.t1; g.fillText(l, x0 + 2.4 * fs * 0.62 + 2 * u, y);
    });
  });
  g.fillStyle = lin(0, yS, 0, yS + fs * 3.6, [P.acc + '00', P.acc, P.acc + '00']); g.fillRect(cx + cw / 2 - 0.2 * u, yS, 0.4 * u, fs * 3.6);
  g.textAlign = 'center'; g.font = `800 ${3.6 * u}px ${F}`; g.fillStyle = P.t1;
  g.fillText(cortar(g, (d.fecha ? '🎂 ' + d.fecha.slice(0, 5) + ' · ' : '') + POS[1].toUpperCase(), cw * 0.8), cx + cw / 2, cy + ch * 0.86 + 3.6 * u);
  // Brillo holográfico
  g.save(); camino(0); g.clip(); g.globalCompositeOperation = 'screen'; g.globalAlpha = t.k === 'leyenda' ? 0.22 : 0.1;
  const h = g.createLinearGradient(cx, cy, cx + cw, cy + ch); [[0.36, 'rgba(0,0,0,0)'], [0.42, '#ff7ad9'], [0.46, '#ffe27a'], [0.5, '#7affd0'], [0.54, '#7ac4ff'], [0.58, '#cf8bff'], [0.64, 'rgba(0,0,0,0)']].forEach(([s, c]) => h.addColorStop(s, c));
  g.fillStyle = h; g.fillRect(cx, cy, cw, ch); g.restore();
  // Arriba y abajo
  g.textAlign = 'center'; g.fillStyle = '#d9d2ff'; g.font = `800 34px ${F}`; g.fillText(cortar(g, nombreVista(), W - 160), W / 2, 92);
  g.fillStyle = t.c; g.font = `900 58px ${F}`; g.fillText(t.n, W / 2, cy + ch + 96);
  g.fillStyle = 'rgba(255,255,255,0.7)'; g.font = `700 30px ${F}`; g.fillText(`${t.r} · Tarjetas de Fútbol con amigos`, W / 2, cy + ch + 144);
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo armar la imagen'))), 'image/png'));
}
function compartirTarjeta(jid, tipoK) {
  const t = TIPO_T[tipoK] || TIPO_T.bronce, mia = jid === miJid();
  const texto = mia ? `🃏 ¡Me tocó la tarjeta ${t.n} en ${nombreVista()}! ${urlPublica()}` : `🃏 La tarjeta ${t.n} de ${nombre(jid)} en ${nombreVista()} ${urlPublica()}`;
  compartirImagen(() => imagenTarjeta(jid, t.k), texto, `tarjeta-${String(nombre(jid)).toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`);
}
// Aviso arriba de Partido cuando hay sobres sin abrir
function avisoSobre() {
  const mt = D.miTarjeta; if (!mt || !mt.pendientes) return '';
  const primera = !(mt.tarjetas || []).length;
  return `<button class="tj-aviso" data-tj="sobre"><span class="tj-aviso-i" aria-hidden="true">🎁</span><span><b>${primera ? '¡Te llegó tu primer sobre!' : mt.pendientes === 1 ? '¡Tenés un sobre para abrir!' : `¡Tenés ${mt.pendientes} sobres para abrir!`}</b><small>Abrilo y mirá qué tarjeta te toca</small></span><i aria-hidden="true">›</i></button>`;
}
// En Perfil: mi tarjeta
function miTarjetaPerfil() {
  const mt = D && D.miTarjeta, tit = '<p class="lbl" style="margin:16px 0 8px">🃏 Mi tarjeta</p>';
  if (!mt) return getYo().nombre ? `${tit}<p class="hint" style="margin:0">Anotate a un partido desde este celular y te llega tu primer sobre 🎁</p>` : '';
  const best = (D.tarjetas || []).find((t) => t.jugador_id === mt.jugador_id), n = (mt.tarjetas || []).length;
  if (!n) return `${tit}${mt.pendientes ? `<button class="btn full" data-tj="sobre">🎁 Abrir mi primer sobre</button>` : '<p class="hint" style="margin:0">Jugá tu primer partido y te llega tu primer sobre 🎁</p>'}`;
  const tipo = best ? best.tipo : mt.tarjetas[mt.tarjetas.length - 1].tipo;
  return `${tit}<div class="tj-perf"><button class="tj-mini" data-tj="ver" data-j="${mt.jugador_id}" data-t="${tipo}" aria-label="Ver mi tarjeta en grande"><div class="tj-box">${tarjetaHTML(mt.jugador_id, tipo)}</div></button>
    <div class="tj-perf-d"><b>${esc((TIPO_T[tipo] || TIPO_T.bronce).n)}</b><small>${n} ${n === 1 ? 'tarjeta' : 'tarjetas'} · ${mt.pj} ${+mt.pj === 1 ? 'partido' : 'partidos'}</small>
      ${mt.pendientes ? `<button class="btn sm" data-tj="sobre">🎁 Abrir sobre (${mt.pendientes})</button>` : `<small>Próximo sobre a los ${mt.proximo} partidos</small>`}
      <button class="btn sm ghost" data-tj="coleccion">Ver mi colección</button>
      <label class="btn sm ghost">📸 ${fotoJug(mt.jugador_id) ? 'Cambiar foto' : 'Poner foto'}<input type="file" accept="image/*" data-tfoto="yo" hidden></label></div></div>`;
}
// En Estadísticas: las tarjetas de todos (el organizador ve también a los que todavía no tienen, para ponerles foto)
function tarjetasGrupo(admin) {
  const T = D.tarjetas || [], L = admin ? activos().map((j) => ({ jugador_id: j.id, tipo: (T.find((t) => t.jugador_id === j.id) || {}).tipo || null }))
    : T.filter((t) => activos().some((j) => j.id === t.jugador_id));
  if (!L.length) return '';
  L.sort((a, b) => (TIPOS_T.findIndex((t) => t.k === b.tipo) - TIPOS_T.findIndex((t) => t.k === a.tipo)) || nombre(a.jugador_id).localeCompare(nombre(b.jugador_id), 'es'));
  const abierta = !!S.tjGrupo;
  return `<details class="card tj-grupo" id="tjGrupo"${abierta ? ' open' : ''}><summary><span aria-hidden="true">🃏</span><span><b>Tarjetas del grupo</b><small>${T.length} ${T.length === 1 ? 'jugador ya abrió su sobre' : 'jugadores ya abrieron su sobre'}${admin ? ' · tocá una para ponerle foto' : ''}</small></span><i aria-hidden="true">›</i></summary>
    ${abierta ? `<div class="tj-grilla">${L.map((x) => `<button class="tj-gi" data-tj="ver" data-j="${x.jugador_id}" data-t="${x.tipo || 'bronce'}"><div class="tj-box${x.tipo ? '' : ' sin'}">${tarjetaHTML(x.jugador_id, x.tipo || 'bronce')}</div><b>${esc(nombre(x.jugador_id))}</b><small>${x.tipo ? esc(TIPO_T[x.tipo].n) : 'Sin sobre todavía'}</small></button>`).join('')}</div>` : ''}</details>`;
}
document.addEventListener('toggle', (e) => { if (e.target && e.target.id === 'tjGrupo' && !!S.tjGrupo !== e.target.open) { S.tjGrupo = e.target.open; if (S.tjGrupo) render(); } }, true);
// Foto de la tarjeta: se acomoda con el mismo editor del MVP y se sube chica
async function fotoTarjeta(blob) {
  const im = await createImageBitmap(blob), cv = document.createElement('canvas'); cv.width = 540; cv.height = 675;
  cv.getContext('2d').drawImage(im, 0, 0, 540, 675); if (im.close) im.close();
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo preparar la foto'))), 'image/jpeg', 0.85));
}
// Organizador: que se anoten solos (sí/no) y el escudo del equipo
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'convAb') { const si = t.checked; hacer(() => API.admin.config({ conv_abierta: si }), si ? 'Listo: los jugadores se pueden anotar solos 🙋' : 'Listo: solo vos convocás'); return; }
  if (!t.dataset || t.dataset.escudo === undefined || !t.files || !t.files[0]) return;
  const file = t.files[0]; t.value = '';
  try {
    toast('Subiendo el escudo…');
    const im = await createImageBitmap(file), L = 512, k = Math.min(L / im.width, L / im.height), cv = document.createElement('canvas');
    cv.width = Math.round(im.width * k); cv.height = Math.round(im.height * k); cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); if (im.close) im.close();
    const blob = await new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo leer la imagen'))), 'image/png'));
    const url = await API.subirEscudo(blob);
    await API.admin.config({ escudo: url }); await recargar(); toast('Escudo guardado 🛡️');
  } catch (err) { toast(err.message || 'No se pudo subir el escudo'); }
});
document.addEventListener('change', async (e) => {
  const inp = e.target; if (!inp.dataset || !inp.dataset.tfoto || !inp.files || !inp.files[0]) return;
  const quien = inp.dataset.tfoto, file = inp.files[0]; inp.value = '';
  let img; try { img = await abrirImagen(file); } catch (err) { toast(err.message || 'Ese archivo no parece una foto'); return; }
  cerrarT();
  editorFoto(img, async (blob) => {
    toast('Subiendo la foto…');
    try {
      const url = await API.subirFotoTarjeta(await fotoTarjeta(blob), (D.grupo && D.grupo.slug) || 'grupo');
      if (quien === 'yo') await API.ponerFoto(url); else await API.admin.fotoJugador(+quien, url);
      await recargar();
      toast('Foto de la tarjeta guardada 📸');
      const jid = quien === 'yo' ? miJid() : +quien, t = (D.tarjetas || []).find((x) => x.jugador_id === jid);
      if (jid) verTarjeta(jid, t ? t.tipo : 'bronce');
    } catch (err) { toast(err.message || 'No se pudo subir la foto'); }
  });
});
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tj]'); if (!b) return;
  const a = b.dataset.tj;
  if (a === 'cerrar' || a === 'listo') { cerrarT(); if (a === 'listo') recargar(); return; }
  if (a === 'sobre') { abrirSobreUI(); return; }
  if (a === 'coleccion') { verColeccion(); return; }
  if (a === 'compartir') { compartirTarjeta(+b.dataset.j, b.dataset.t); return; }
  if (a === 'ver') verTarjeta(+(b.dataset.j || miJid()), b.dataset.t);
});

// ---------- Feriados (nacionales, Ley 27.399 + decretos) ----------
// Respaldo fijo; cuando responde api.argentinadatos.com se suman los decretos nuevos (puentes, traslados) sin tocar la app.
const FERIADOS_BASE = {
  '2026-12-07': ['puente', 'Día no laborable con fines turísticos'], '2026-12-08': ['inamovible', 'Inmaculada Concepción de María'],
  '2026-12-24': ['especial', 'Nochebuena'], '2026-12-25': ['inamovible', 'Navidad'], '2026-12-31': ['especial', 'Fin de año'],
  '2027-01-01': ['inamovible', 'Año Nuevo'], '2027-02-08': ['inamovible', 'Carnaval'], '2027-02-09': ['inamovible', 'Carnaval'],
  '2027-03-24': ['inamovible', 'Día de la Memoria'], '2027-03-25': ['no laborable', 'Jueves Santo'], '2027-03-26': ['inamovible', 'Viernes Santo'],
  '2027-04-02': ['inamovible', 'Día de Malvinas'], '2027-05-01': ['inamovible', 'Día del Trabajador'], '2027-05-25': ['inamovible', 'Revolución de Mayo'],
  '2027-06-20': ['inamovible', 'Día de la Bandera'], '2027-07-09': ['inamovible', 'Día de la Independencia'], '2027-12-08': ['inamovible', 'Inmaculada Concepción de María'],
  '2027-12-24': ['especial', 'Nochebuena'], '2027-12-25': ['inamovible', 'Navidad'], '2027-12-31': ['especial', 'Fin de año']
};
let FERIADOS = Object.assign({}, FERIADOS_BASE);
const FER_TIPOS = ['inamovible', 'trasladable', 'puente', 'no laborable'];
function sumarFeriados(lista) {
  (lista || []).forEach((x) => { if (x && /^\d{4}-\d\d-\d\d$/.test(x.fecha) && FER_TIPOS.includes(String(x.tipo).toLowerCase())) FERIADOS[x.fecha] = [String(x.tipo).toLowerCase(), String(x.nombre || 'Feriado').slice(0, 60)]; });
}
async function cargarFeriados() {
  const y = +window.hoyAR().slice(0, 4);
  let cambio = false;
  for (const a of [y, y + 1]) {
    const k = 'futbol-feriados-' + a;
    let c = null; try { c = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) {}
    if (c && c.lista) sumarFeriados(c.lista);
    if (c && Date.now() - c.t < 3 * 864e5) continue;
    try {
      const r = await fetch('https://api.argentinadatos.com/v1/feriados/' + a);
      if (!r.ok) continue;
      const lista = await r.json();
      if (!Array.isArray(lista)) continue;
      sumarFeriados(lista); cambio = true;
      try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), lista })); } catch (e) {}
    } catch (e) {}
  }
  if (cambio && D) render();
}
const feriadoDe = (f) => FERIADOS[f] || null;
const textoFeriado = (fe) => (fe[0] === 'especial' ? fe[1] + ' (no es feriado, pero muchos tienen planes)' : fe[0] === 'puente' || fe[0] === 'no laborable' ? fe[1] + ' (día no laborable)' : 'Feriado: ' + fe[1]);
// Línea dentro del recuadro del partido (la ven todos)
// Si el partido no cae en el día de siempre, un cartelito lo explica (y si fue por un feriado, cuál)
function diaHabitual() {
  const H = (D.historial || []).filter((x) => x.estado !== 'cancelado' && !(D.partido && x.id === D.partido.id)).slice(0, 8);
  if (H.length < 2) return null;
  const c = {}; H.forEach((x) => { const d = dObj(x.fecha).getDay(); c[d] = (c[d] || 0) + 1; });
  const [d, n] = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
  return n >= 2 ? +d : null;
}
function cambioDia(p) {
  if (!p || !D.esActual) return '';
  const u = diaHabitual(), d = dObj(p.fecha).getDay(); if (u === null || u === d) return '';
  let dif = u - d; if (dif > 3) dif -= 7; if (dif < -3) dif += 7;
  const orig = sumaDia(p.fecha, dif), fe = feriadoDe(orig), dia = `${DIAS[d]} ${+p.fecha.slice(8, 10)}`;
  const mov = dif > 0 ? 'Adelantado' : 'Pasado';
  return `<p class="wferi wcambio">📌 ${fe ? `${mov} por ${esc(fe[1])}: esta` : 'Esta'} semana jugamos el <b>${dia}</b>${fe ? '' : ` (no el ${DIAS[u]})`}</p>`;
}
function feriadoWidget(p) {
  const fe = p && D.esActual && feriadoDe(p.fecha);
  if (!fe) return '';
  return `<p class="wferi">${fe[0] === 'especial' ? '🎄' : '📅'} ${esc(textoFeriado(fe))} · fijate si se juega</p>`;
}
// Aviso con tiempo para el organizador: próximos 60 días que caen en el día del partido
function avisoFeriados() {
  const p = D.partido, dia = p ? dObj(p.fecha).getDay() : 4, hoy = window.hoyAR(), L = [];
  for (let k = 0; k <= 60; k++) {
    const f = sumaDia(hoy, k);
    if (dObj(f).getDay() !== dia) continue;
    const fe = feriadoDe(f);
    if (fe) L.push([f, fe]);
  }
  if (!L.length) return '';
  return `<section class="card aviso-fer"><h2>📅 Feriados en día de partido</h2><p class="hint" style="margin:0 0 10px">Para avisar con tiempo al grupo y confirmar si la cancha abre.</p><ul>${L.map(([f, fe]) => `<li><b>${esc(fechaLarga(f))}</b><span>${esc(textoFeriado(fe))}</span></li>`).join('')}</ul></section>`;
}
// ---------- Adornos de las fiestas: solo del 1/12 al 6/1, después desaparecen solos ----------
// Guirnalda: del 1/12 al 1/1. Gorro: del 1/12 al 25/12. Después la app queda como siempre.
const mdHoy = () => window.hoyAR().slice(5);
const forzar = (k) => new RegExp('[?&]' + k + '=1').test(location.search);
const esNavidad = () => forzar('navidad') || mdHoy() >= '12-01' || mdHoy() <= '01-01';
const conGorro = () => forzar('navidad') || (mdHoy() >= '12-01' && mdHoy() <= '12-25');
function guirnalda() {
  const W = Math.max(320, document.documentElement.clientWidth || 390), yR = Math.round(Math.min(50, W * 0.12)), H = yR + 44;
  const A = [W + 12, yR], B = [-12, 2], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy), n = Math.max(4, Math.round(L / 78));
  const cols = ['#f6d55c', '#27a9e1', '#f5402c', '#7ac143', '#f7941d'];
  let cable = `M${A[0]} ${A[1]}`, luces = '', m = 0;
  for (let i = 0; i < n; i++) {
    const p0 = [A[0] + dx * i / n, A[1] + dy * i / n], p2 = [A[0] + dx * (i + 1) / n, A[1] + dy * (i + 1) / n];
    const c = [(p0[0] + p2[0]) / 2, (p0[1] + p2[1]) / 2 + 16];
    cable += ` Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    for (const t of [0.22, 0.5, 0.78]) {
      const u = 1 - t, x = u * u * p0[0] + 2 * u * t * c[0] + t * t * p2[0], y = u * u * p0[1] + 2 * u * t * c[1] + t * t * p2[1], col = cols[m % cols.length];
      luces += `<g class="luz g${m % 2}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${(m % 3 - 1) * 9})"><rect x="-3.2" y="-1" width="6.4" height="5" rx="1" fill="#6b6b6b"/><path d="M-3.6 4 C-9.5 9 -9.5 22 0 24 C9.5 22 9.5 9 3.6 4 Z" fill="${col}" style="--c:${col}"/><path d="M-3 9 C-5 12 -5 16 -3.5 19" stroke="rgb(255 255 255/.55)" stroke-width="1.6" fill="none" stroke-linecap="round"/></g>`;
      m++;
    }
  }
  return `<div class="guirnalda" aria-hidden="true" style="height:${H}px"><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><path d="${cable}" fill="none" stroke="#5f5f5f" stroke-width="1.8"/>${luces}</svg></div>`;
}
addEventListener('resize', () => { const g = document.querySelector('.guirnalda'); if (g) g.outerHTML = guirnalda(); });
const gorro = () => `<svg class="gorro" viewBox="0 0 132 96" aria-hidden="true"><g stroke="#2b0d0d" stroke-width="3.2" stroke-linejoin="round" stroke-linecap="round">
  <path d="M14 70 C16 40 38 14 68 11 C94 9 112 26 116 54 C110 46 102 41 95 43 C92 52 91 61 92 68 Z" fill="#c8162a"/>
  <path d="M40 30 C52 19 70 15 86 19 C74 20 60 26 52 36 Z" fill="#ef4b4f" stroke="none"/>
  <path d="M95 43 C100 41 108 46 112 52" fill="none" stroke-width="2.4"/>
  <path d="M6 64 C30 54 64 55 96 61 C101 67 99 79 92 84 C64 77 34 77 10 87 C3 81 2 71 6 64 Z" fill="#fff"/>
  <path d="M12 82 C36 74 64 73 90 79" fill="none" stroke="#c9bfdc" stroke-width="4"/>
  <path d="M116 46 C108 46 103 53 104 60 C100 65 103 73 110 74 C114 80 123 79 126 73 C132 70 132 61 127 58 C126 50 120 46 116 46 Z" fill="#fff"/>
  <path d="M108 66 C112 69 118 69 122 66" fill="none" stroke="#c9bfdc" stroke-width="3"/></g></svg>`;
// Posiciones de juego (las ve solo el organizador; sirven para sortear equipos parejos)
const POS = [['arquero', '🧤', 'Arquero'], ['defensor', '🛡️', 'Defensor'], ['medio', '⚙️', 'Mediocampista'], ['delantero', '⚡', 'Delantero']];
const MIS_POS = 'futbol-pos' + SUF;
const misPos = () => { if (!S.misPos) { try { S.misPos = JSON.parse(localStorage.getItem(MIS_POS)) || []; } catch (e) { S.misPos = []; } } return S.misPos; };
const setMisPos = (v) => { S.misPos = v; try { localStorage.setItem(MIS_POS, JSON.stringify(v)); } catch (e) {} };
const posDe = (jid) => (((D && D.posiciones) || []).find((x) => x.jugador_id === jid) || {}).pos || [];
const posIco = (ps) => POS.filter(([k]) => ps.includes(k)).map(([, e]) => e).join('');
const posNombres = (ps) => POS.filter(([k]) => ps.includes(k)).map(([, , n]) => n).join(', ');
const elegirPos = (sel, act, extra = '') => `<div class="posel" role="group" aria-label="Posiciones">${POS.map(([k, e, n]) => `<button type="button" class="pchip" data-act="${act}" data-p="${k}"${extra} aria-pressed="${sel.includes(k)}">${e} ${n}</button>`).join('')}</div>`;
const pedirPos = () => `<p class="pos-t">¿De qué jugás? <small>Podés elegir más de una</small></p>${elegirPos(misPos(), 'posSel')}<p class="pos-h">🔒 Solo lo ve el organizador, para armar equipos parejos.</p>`;
const YO = 'futbol-yo-v2' + SUF;
const getYo = () => { try { return JSON.parse(localStorage.getItem(YO)) || {}; } catch (e) { return {}; } };
// Las claves de cada nombre quedan guardadas en el celular aunque toquen "No soy..."
const CLAVES = 'futbol-claves' + SUF;
const getClaves = () => { try { return JSON.parse(localStorage.getItem(CLAVES)) || {}; } catch (e) { return {}; } };
// Los nombres se guardan como en la base: sin espacios de más
const normNom = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const igualNom = (a, b) => normNom(a).toLowerCase() === normNom(b).toLowerCase();
const claveDe = (nombre) => getClaves()[normNom(nombre).toLowerCase()] || null;
const setYo = (nombre, clave) => {
  nombre = normNom(nombre);
  const prev = getYo();
  const mismo = prev.nombre && igualNom(prev.nombre, nombre);
  const v = { nombre, clave: clave || (mismo ? prev.clave : null) || claveDe(nombre) };
  try {
    localStorage.setItem(YO, JSON.stringify(v));
    if (v.clave) { const c = getClaves(); c[nombre.toLowerCase()] = v.clave; localStorage.setItem(CLAVES, JSON.stringify(c)); }
  } catch (e) {}
};
const olvidarYo = () => { try { localStorage.removeItem(YO); } catch (e) {} };

/* ---------- Qué celular se anotó (lo ve solo el organizador) ---------- */
const DISP = 'futbol-dispositivo';
function miDispositivo() {
  try {
    let d = localStorage.getItem(DISP);
    if (!d) { d = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)); localStorage.setItem(DISP, d); }
    return d;
  } catch (e) { return 'sin-guardar-' + Math.random().toString(36).slice(2, 8); }
}
let equipoCache = null;
async function miEquipo() {
  if (equipoCache) return equipoCache;
  const ua = navigator.userAgent || '';
  let disp = 'Celular';
  if (/iPhone/.test(ua)) disp = 'iPhone';
  else if (/iPad/.test(ua)) disp = 'iPad';
  else if (/Android/.test(ua)) { disp = 'Android'; const m = ua.match(/Android [\d.]+; ([^;)]+)/); if (m && m[1].trim() !== 'K') disp += ' ' + m[1].trim(); }
  else if (/Windows/.test(ua)) disp = 'Compu Windows';
  else if (/Macintosh/.test(ua)) disp = 'Mac';
  try {
    if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      const h = await navigator.userAgentData.getHighEntropyValues(['model']);
      if (h && h.model) disp = (/Android/.test(ua) ? 'Android ' : '') + h.model;
    }
  } catch (e) {}
  const nav = /Edg/.test(ua) ? 'Edge' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /FxiOS|Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : '';
  equipoCache = (disp + (nav ? ' · ' + nav : '')).slice(0, 80);
  return equipoCache;
}
const registrar = async (nombreJ, accion) => { try { await API.registrar(nombreJ, accion, miDispositivo(), await miEquipo()); } catch (e) {} };
const codigoCel = (d) => String(d || '').replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase();

const esAdminVista = () => location.hash === '#admin';
const nombre = (id) => (D.jugadores.find((j) => j.id === id) || {}).nombre || 'Jugador borrado';
const existe = (id) => D.jugadores.some((j) => j.id === id);
// Los archivados no aparecen en las listas, pero sus nombres siguen en el historial y las estadísticas
const activos = () => (D.jugadores || []).filter((j) => !j.archivado);
const grupos = () => {
  const I = D.inscripciones || [];
  const f = (e) => I.filter((i) => i.estado === e);
  return { tit: f('anotado'), sup: f('suplente'), baj: f('bajado'), nov: f('no_va') };
};
const miJugador = () => { const n = getYo().nombre; return n ? D.jugadores.find((j) => igualNom(j.nombre, n)) : null; };
const equipoDe = (id) => { const e = D.partido && D.partido.equipos; if (!e) return ''; return e.a.includes(id) ? 'Pecheras' : e.b.includes(id) ? 'Sin pechera' : ''; };
// Estado para mostrar en grande
const estadoJuego = (p) => (!p ? '' : p.estado === 'cancelado' ? 'suspendido' : (!D.esActual ? 'jugado' : (p.juego || 'se_juega')));
const ESTADOS = { se_juega: ['SE JUEGA'], consultando: ['CONSULTANDO', 'A LA CANCHA', 'SI SE JUEGA'], suspendido: ['SUSPENDIDO'], jugado: ['SE JUGÓ'] };
const abierto = () => D.partido && D.esActual && D.partido.estado === 'abierto';
const limpio = () => !D.partido || (!D.esActual && !D.reciente);
// Cómo se divide la cancha: entre el cupo (o entre N a mano si falta alguno), o monto fijo.
// Redondeado hacia arriba a la centena (6785 -> 6800) o exacto al peso (6786), según Ajustes.
const division = () => {
  const p = D.partido, n = grupos().tit.length;
  const entre = p.dividir_entre || p.cupo;
  const fijo = p.monto_cada !== null && p.monto_cada !== undefined;
  return { n, entre, fijo, auto: !p.dividir_entre && !fijo, cu: fijo ? +p.monto_cada : cadaUno(p.precio, entre) };
};
const amigoDe = (r) => (r.invitado_por ? ` <small class="amigo">amigo de ${esc(nombre(r.invitado_por))}</small>` : '');

/* ---------- Clima del día del partido, a la hora del partido (Open-Meteo, sin clave) ---------- */
const CBA = [-31.4167, -64.1833];
function coordsCancha() {
  const p = D.partido || {}, u = String(p.maps_url || D.config.maps_url || '');
  const m = u.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || u.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || u.match(/[?&](?:q|query|ll|center|destination)=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i);
  const la = m ? +m[1] : NaN, lo = m ? +m[2] : NaN;
  return la >= -56 && la <= -21 && lo >= -74 && lo <= -53 ? [la, lo] : CBA;
}
const sumaDia = (f, n) => { const d = new Date(f + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function horaPartido(p) {
  const [h, m] = String(p.hora || '21:00').split(':').map(Number);
  const t = (h || 0) + ((m || 0) >= 30 ? 1 : 0);
  return t >= 24 ? { f: sumaDia(p.fecha, 1), h: t - 24 } : { f: p.fecha, h: t };
}
const CIELO = (c, dia) => c === 0 ? [dia ? '☀️' : '🌙', 'Despejado'] : c <= 2 ? [dia ? '🌤️' : '🌙', 'Algo nublado'] : c === 3 ? ['☁️', 'Nublado']
  : c <= 48 ? ['🌫️', 'Niebla'] : c <= 57 ? ['🌦️', 'Llovizna'] : c <= 67 ? ['🌧️', 'Lluvia'] : c <= 77 ? ['❄️', 'Nieve']
  : c <= 82 ? ['🌦️', 'Chaparrones'] : c <= 86 ? ['❄️', 'Nieve'] : ['⛈️', 'Tormenta'];
const vientoTxt = (v) => v < 15 ? 'viento suave' : v < 30 ? 'viento moderado' : 'viento fuerte';
const CLIMA_DEMO = { hourly: { time: [], temperature_2m: [], apparent_temperature: [], precipitation_probability: [], weather_code: [], wind_speed_10m: [], is_day: [] } };
function climaDemo(f) {
  const H = CLIMA_DEMO.hourly; Object.keys(H).forEach((k) => (H[k] = []));
  [f, sumaDia(f, 1)].forEach((d) => { for (let h = 0; h < 24; h++) {
    H.time.push(d + 'T' + String(h).padStart(2, '0') + ':00'); H.temperature_2m.push(Math.round(18 + 8 * Math.sin((h - 9) / 24 * 2 * Math.PI)));
    H.apparent_temperature.push(Math.round(17 + 8 * Math.sin((h - 9) / 24 * 2 * Math.PI))); const r = h >= 20 && h <= 22 ? [55, 70, 60][h - 20] : 15;
    H.precipitation_probability.push(r); H.weather_code.push(r >= 60 ? 61 : r >= 50 ? 80 : 2); H.wind_speed_10m.push(12 + (h % 5) * 3); H.is_day.push(h >= 7 && h < 20 ? 1 : 0);
  } });
  return CLIMA_DEMO;
}
function climaObjetivo() {
  const p = D && D.partido;
  if (p && D.esActual && p.estado !== 'cancelado' && !window.terminado(p)) return { fecha: p.fecha, hora: p.hora, prox: false };
  const hora = (D && D.config && D.config.hora) || '21:00';
  const dia = p ? new Date(p.fecha + 'T12:00:00Z').getUTCDay() : 4;
  let f = window.hoyAR();
  for (let k = 0; k < 8; k++) {
    const d = sumaDia(window.hoyAR(), k);
    if (new Date(d + 'T12:00:00Z').getUTCDay() !== dia) continue;
    if (k === 0 && window.terminado({ fecha: d, hora })) continue;
    if (p && d <= p.fecha && window.terminado(p)) continue;
    f = d; break;
  }
  return { fecha: f, hora, prox: true };
}
const climaTitulo = () => { const o = climaObjetivo(); return o.prox ? `Clima para el próximo ${DIAS[new Date(o.fecha + 'T12:00:00Z').getUTCDay()]}` : 'Clima a la hora del partido'; };
function climaClave() { const p = climaObjetivo(); if (!p) return ''; const [la, lo] = coordsCancha(); return p.fecha + '|' + p.hora + '|' + la.toFixed(2) + ',' + lo.toFixed(2); }
function pedirClima() {
  if (!D) return;
  const p = climaObjetivo();
  const k = climaClave(), C = S.clima;
  if (C && C.k === k && (C.cargando || Date.now() - C.t < 30 * 60e3)) return;
  const dias = Math.round((new Date(p.fecha + 'T12:00:00Z') - new Date(window.hoyAR() + 'T12:00:00Z')) / 864e5);
  if (dias > 15) { S.clima = { k, t: Date.now(), lejos: true }; return; }
  S.clima = { k, t: Date.now(), cargando: true, datos: C && C.k === k ? C.datos : null };
  const [la, lo] = coordsCancha();
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + la + '&longitude=' + lo +
    '&hourly=temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,is_day&timezone=America%2FArgentina%2FCordoba&start_date=' + p.fecha + '&end_date=' + sumaDia(p.fecha, 1);
  const listo = (datos) => { S.clima = { k, t: Date.now(), datos }; if (!editando()) render(); };
  fetch(url).then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((j) => listo(j && j.hourly ? j : null))
    .catch(() => (API.demo ? listo(climaDemo(p.fecha)) : (S.clima = { k, t: Date.now() - 25 * 60e3, datos: null })));
}
function climaHora(f, h) {
  const C = S.clima, H = C && C.k === climaClave() && C.datos && C.datos.hourly; if (!H) return null;
  const i = H.time.indexOf(f + 'T' + String(h).padStart(2, '0') + ':00'); if (i < 0 || H.temperature_2m[i] == null) return null;
  const ll = Math.round(H.precipitation_probability[i] || 0), dia = H.is_day ? H.is_day[i] : (h >= 7 && h < 20);
  let [emo, cielo] = CIELO(H.weather_code[i], dia);
  // El código del cielo puede decir "chaparrones" aunque la chance de lluvia sea baja: el ícono sigue al porcentaje
  if (/Llovizna|Lluvia|Chaparrones|Tormenta/.test(cielo) && ll < 30) [emo, cielo] = [dia ? '⛅' : '☁️', 'Nublado'];
  return { h, emo, cielo, t: Math.round(H.temperature_2m[i]), st: Math.round(H.apparent_temperature[i]), ll, v: Math.round(H.wind_speed_10m[i] || 0) };
}
function climaPartido() { const { f, h } = horaPartido(climaObjetivo()); return climaHora(f, h); }
const climaLinea = (c) => `${c.t}° · 💧 ${c.ll}% de lluvia · ${vientoTxt(c.v)}`;
function climaWidget() {
  const c = climaPartido(); if (!c) return '';
  const v = vientoTxt(c.v).replace('viento ', '');
  const o = climaObjetivo(), cuandoC = o.prox ? `Próximo ${DIAS[new Date(o.fecha + 'T12:00:00Z').getUTCDay()]} ${hs(o.hora)}` : `${c.cielo} a las ${hs(o.hora)}`;
  return `<div class="wclima" aria-label="${esc(cuandoC)}: ${esc(c.cielo)}, ${c.t} grados, ${c.ll}% de lluvia, viento ${v}">
    <span class="ce" aria-hidden="true">${c.emo}</span><span class="ct">${c.t}°</span>
    <div class="cd"><b>${esc(o.prox ? cuandoC + ' · ' + c.cielo : cuandoC)}</b>
      <div class="cchips"><span>💧 Lluvia ${c.ll}%</span><span>💨 Viento ${esc(v)}</span></div></div></div>`;
}
function climaHoras() {
  const p = climaObjetivo(), { f, h } = horaPartido(p), c = climaHora(f, h); if (!c) return '';
  // Las dos horas siguientes: si sube la chance de lluvia, se avisa
  let sube = null;
  for (let d = 1; d <= 2; d++) { let hh = h + d, ff = f; if (hh > 23) { hh -= 24; ff = sumaDia(f, 1); } const x = climaHora(ff, hh); if (x && x.ll >= 40 && x.ll >= c.ll + 15 && (!sube || x.ll > sube.ll)) sube = x; }
  return `<div class="hora1${c.ll >= 50 ? ' moja' : ''}"><span class="h1e" aria-hidden="true">${c.emo}</span><span class="h1t"><b>${c.t}° a las ${c.h} hs ⚽</b><small>${esc(c.cielo)} · 💧 ${c.ll}% · ${vientoTxt(c.v)}</small></span></div>`
    + (sube ? `<p class="sube-lluvia">☔ Ojo: a las ${sube.h} hs sube a ${sube.ll}% de lluvia.</p>` : '');
}
function climaPublico() {
  const p = climaObjetivo();
  const c = climaPartido(); if (!c) return '';
  const lluvia = c.ll >= 50 || /Tormenta/.test(c.cielo);
  return `<section class="card" id="climaJ"><h2>${esc(climaTitulo())}</h2>${climaHoras()}
    <p class="hint" style="margin:10px 0 0">${lluvia ? `☔ Hay ${c.ll}% de chance de ${/Tormenta/.test(c.cielo) ? 'tormenta' : 'lluvia'} a las ${esc(hs(p.hora))}. ${p.prox ? '' : 'Si se suspende, lo vas a ver arriba de todo.'}` : `Se siente como ${c.st}°. ${c.ll < 20 ? 'Pinta bien para jugar.' : 'Hay alguna chance de lluvia, ojo.'}`}</p></section>`;
}
function climaAdmin() {
  const p = D.partido || {}, o = climaObjetivo();
  const C = S.clima;
  if (C && C.k === climaClave() && C.lejos) return '<p class="hint clima-h">🌤️ El pronóstico del clima aparece cuando falten menos de dos semanas.</p>';
  const c = climaPartido(); if (!c) return '';
  const ej = p.juego || 'se_juega', lluvia = c.ll >= 50 || /Tormenta/.test(c.cielo);
  return `<div class="clima"><p class="clima-t">${esc(climaTitulo())}</p>${climaHoras()}
    ${lluvia ? `<div class="alerta-lluvia"><p>⚠️ Hay ${c.ll}% de chance de ${/Tormenta/.test(c.cielo) ? 'tormenta' : 'lluvia'} a las ${esc(hs(o.hora))}. Este aviso lo ves solo vos.</p>${ej === 'se_juega' && !o.prox ? '<button class="btn" data-act="estadoJuego" data-e="consultando">Pasar a "Consultando a la cancha"</button>' : ''}</div>` : `<p class="hint" style="margin:8px 0 0">Se siente como ${c.st}°. ${c.ll < 20 ? 'Pinta bien para jugar.' : 'Hay alguna chance de lluvia, ojo.'}</p>`}</div>`;
}

/* ---------- Encuestas ---------- */
const PLANTILLAS = {
  comida: ['¿Qué comemos en el tercer tiempo?', ['Asado', 'Pizza', 'Hamburguesas', 'Empanadas']],
  dia: ['¿Qué día jugamos esta semana?', ['Martes', 'Miércoles', 'Jueves', 'Viernes']],
  hora: ['¿A qué hora jugamos?', ['20 hs', '21 hs', '22 hs']],
  sino: ['', ['Sí', 'No']]
};
// Resultado de una encuesta: quién ganó (o empate / sin votos)
function ganadorEnc(e, vs) {
  const cuenta = e.opciones.map((_, k) => vs.filter((v) => v.opcion === k).length), max = Math.max(0, ...cuenta), tot = vs.length;
  if (!max) return 'Sin votos';
  const G = e.opciones.filter((_, k) => cuenta[k] === max), pct = Math.round((max / tot) * 100);
  return G.length > 1 ? `Empate: ${G.join(' y ')} (${max} c/u)` : `${G[0]} · ${pct}% (${max} ${max === 1 ? 'voto' : 'votos'})`;
}
// Fila de botones chicos, todos del mismo ancho
const barra = (B) => { B = B.filter(Boolean); return B.length ? `<div class="jf-bar" style="--n:${B.length}">${B.join('')}</div>` : ''; };
// Jugadores: las encuestas aparecen enteras solo si hay alguna abierta
function encuestasJ(admin) {
  if ((D.encuestas || []).some((e) => !e.cerrada) || S.encAbierta) return encuestas(!!admin);
  return `<button class="mini-card" data-act="encAbrir">📊 <span>Encuestas<small>${(D.encuestas || []).length ? 'Armá una o mirá las anteriores' : 'Armá una votación para el grupo'}</small></span><i aria-hidden="true">›</i></button>`;
}
function encuestas(admin) {
  const T = D.encuestas || [], V = D.votos || [], mis = D.mis || { votos: {}, creadas: [] }, yoN = getYo().nombre || '';
  const E = T.filter((e) => !e.cerrada), H = T.filter((e) => e.cerrada);
  const n = S.encOps || 3;
  const opciones = (e, vs, mio) => {
    const tot = vs.length, max = Math.max(0, ...e.opciones.map((_, k) => vs.filter((v) => v.opcion === k).length));
    return `<div class="opcs">${e.opciones.map((o, k) => {
      const quien = vs.filter((v) => v.opcion === k), c = quien.length, pct = tot ? Math.round((c / tot) * 100) : 0;
      return `<button class="opc${mio === k ? ' mia' : ''}${e.cerrada && c && c === max ? ' gana' : ''}" data-act="votar" data-e="${e.id}" data-o="${k}" ${e.cerrada ? 'disabled' : ''} aria-pressed="${mio === k}">
        <span class="bar" style="width:${pct}%"></span><span class="ot">${mio === k ? '✓ ' : ''}${esc(o)}</span><span class="oc">${c ? pct + '% · ' + c : '0'}</span>
        ${c ? `<small class="ov">${quien.map((v) => esc(nombre(v.jugador_id))).join(', ')}</small>` : ''}</button>`;
    }).join('')}</div>`;
  };
  let h = `<section class="card" id="encuestas"><div class="ttop"><h2>📊 Encuestas</h2>${T.length ? `<span class="cuenta"><b>${E.length}</b> ${E.length === 1 ? 'abierta' : 'abiertas'}</span>` : ''}</div>`;
  if (!E.length) h += `<p class="hint" style="margin:0 0 12px">${H.length ? 'No hay encuestas abiertas. Las finalizadas quedan en el historial, más abajo.' : 'Armá una votación: qué comemos, qué día jugamos o lo que se te ocurra. Después mandala al grupo.'}</p>`;
  if (E.length && !yoN) h += `<label class="enc-nom">Tu nombre para votar<input id="encNombre" data-keep maxlength="30" autocomplete="off" list="jlcE" placeholder="Tu nombre"></label>`;
  E.forEach((e) => {
    const vs = V.filter((v) => v.encuesta_id === e.id), tot = vs.length, mio = miVotoEnc(e);
    const maneja = admin || (mis.creadas || []).includes(e.id);
    h += `<div class="enc" id="enc-${e.id}"><p class="enc-q">${esc(e.pregunta)}</p>
      <p class="enc-meta">${e.creado_por ? 'Por ' + esc(nombre(e.creado_por)) + ' · ' : ''}${tot === 1 ? '1 voto' : tot + ' votos'}</p>
      ${opciones(e, vs, mio)}
      <a class="btn sm full enc-wa" href="${esc(wa(mensajeEncuesta(e)))}" target="_blank" rel="noopener">📲 Mandar al grupo</a>
      ${barra([mio !== undefined ? `<button class="mini" data-act="quitarVoto" data-e="${e.id}">↩️ Quitar mi voto</button>` : '',
        maneja ? `<button class="mini" data-act="cerrarEnc" data-e="${e.id}" data-c="1">🏁 Finalizar</button>` : '',
        maneja ? `<button class="mini peligro" data-act="borrarEnc" data-e="${e.id}">🗑️ Borrar</button>` : ''])}</div>`;
  });
  h += `<datalist id="jlcE">${activos().map((x) => `<option value="${esc(x.nombre)}"></option>`).join('')}</datalist>
    <details id="dEnc" class="enc-nueva"><summary>➕ Nueva encuesta</summary>
    <p class="lbl" style="margin-top:10px">Ideas rápidas</p>
    <div class="chips izq">${[['comida', '🍖 Qué comemos'], ['dia', '📅 Qué día'], ['hora', '🕘 A qué hora'], ['sino', '👍 Sí / No']].map(([k, l]) => `<button class="pill btnpill" data-act="encPlantilla" data-k="${k}">${l}</button>`).join('')}</div>
    <form id="fEnc" style="margin-top:10px"><label>Pregunta<input id="encPreg" name="pregunta" data-keep maxlength="120" placeholder="¿Qué comemos después del partido?" required></label>
      ${Array.from({ length: n }, (_, k) => `<label class="enc-op">Opción ${k + 1}<input id="encOp${k}" name="op${k}" data-keep maxlength="60" placeholder="${['Asado', 'Pizza', 'Empanadas', 'Hamburguesas', 'Choripán', 'Sushi', 'Milanesas', 'Otra'][k]}"></label>`).join('')}
      ${n < 8 ? '<button type="button" class="link" data-act="encMasOp">+ Agregar opción</button>' : ''}
      ${!yoN ? '<label>Tu nombre (opcional)<input id="encAutor" name="autor" data-keep maxlength="30" autocomplete="off" list="jlcE"></label>' : ''}
      <button class="btn full" type="submit" style="margin-top:10px">Crear encuesta</button></form></details>`;
  // Historial: las finalizadas, con su resultado
  if (H.length) {
    h += `<details id="dEncHist" class="enc-hist"><summary>🗂️ Historial de encuestas <span class="cuenta"><b>${H.length}</b></span></summary><div class="hist-encs">`;
    H.forEach((e) => {
      const vs = V.filter((v) => v.encuesta_id === e.id), tot = vs.length, maneja = admin || (mis.creadas || []).includes(e.id), ver = S.encVer === e.id;
      h += `<div class="enc cerrada" id="enc-${e.id}"><p class="enc-q">${esc(e.pregunta)}</p>
        <p class="enc-meta">🏁 Finalizada${e.cerrada_en ? ' el ' + esc(fCorta(e.cerrada_en)) : ''} · ${tot === 1 ? '1 voto' : tot + ' votos'}${e.creado_por ? ' · Por ' + esc(nombre(e.creado_por)) : ''}</p>
        <p class="enc-gana">🏆 ${esc(ganadorEnc(e, vs))}</p>
        ${ver ? opciones(e, vs, undefined) : ''}
        ${barra([`<button class="mini${ver ? ' on' : ''}" data-act="encVer" data-e="${e.id}" aria-pressed="${ver}">📊 ${ver ? 'Ocultar' : 'Votos'}</button>`,
          `<a class="mini" href="${esc(wa(mensajeEncuesta(e)))}" target="_blank" rel="noopener">📲 Mandar</a>`,
          maneja ? `<button class="mini" data-act="cerrarEnc" data-e="${e.id}" data-c="0">↩️ Reabrir</button>` : '',
          maneja ? `<button class="mini peligro" data-act="borrarEnc" data-e="${e.id}" data-h="1">🗑️ Borrar</button>` : ''])}</div>`;
    });
    h += '</div></details>';
  }
  return h + '</section>';
}
function mensajeEncuesta(e) {
  const vs = (D.votos || []).filter((v) => v.encuesta_id === e.id);
  return `📊 ${e.pregunta}${e.cerrada ? ' (finalizada)' : ''}\n\n${e.opciones.map((o, k) => { const c = vs.filter((v) => v.opcion === k).length; return `${k + 1}. ${o}${c ? ' — ' + c + (c === 1 ? ' voto' : ' votos') : ''}`; }).join('\n')}\n\n${e.cerrada ? 'Mirá el resultado' : 'Votá acá'} 👇\n${urlPublica()}`;
}

/* ---------- Sugerencias ---------- */
// El organizador va directo al buzón de sugerencias (desde el aviso o desde la notificación)
function irBuzon() {
  S.tab = 'stats'; render();
  requestAnimationFrame(() => { const el = document.getElementById('buzon'); if (el) abrirPadres(el), el.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
}
// Respuestas del organizador que este celular todavía no vio
const SUG_VISTAS = 'futbol-sug-vistas' + SUF;
const sugVistas = () => { try { return JSON.parse(localStorage.getItem(SUG_VISTAS)) || []; } catch (e) { return []; } };
const sugNoVistas = () => (D.misSugerencias || []).filter((x) => x.respuesta && !sugVistas().includes(x.id + '|' + x.respondida));
function marcarSugVistas() {
  const L = (D.misSugerencias || []).filter((x) => x.respuesta).map((x) => x.id + '|' + x.respondida);
  try { localStorage.setItem(SUG_VISTAS, JSON.stringify(L.slice(0, 40))); } catch (e) {}
}
function avisoRespuesta() {
  const L = sugNoVistas(); if (!L.length) return '';
  return `<div class="wrap avisos"><div class="aviso-enc aviso-resp"><button class="ae-ir" data-act="verRespuestas"><span class="ae-ico" aria-hidden="true">💬</span>
    <span class="ae-tx"><b>${L.length === 1 ? 'El organizador respondió tu sugerencia' : 'El organizador respondió ' + L.length + ' sugerencias tuyas'}</b><small>${esc(L[0].respuesta.slice(0, 80))}${L[0].respuesta.length > 80 ? '…' : ''}</small></span><span class="ae-v" aria-hidden="true">›</span></button></div></div>`;
}
function misSugerencias() {
  const L = D.misSugerencias || []; if (!L.length) return '';
  const nuevas = sugNoVistas().map((x) => x.id);
  return `<div class="mis-sug"><p class="lbl">Lo que mandaste</p><ul>${L.slice(0, 8).map((x) => `<li class="${nuevas.includes(x.id) ? 'nueva' : ''}"><p class="ms-t">“${esc(x.texto)}”</p><small>${esc(cuando(x.creado))}</small>
      ${x.respuesta ? `<div class="ms-r"><b>💬 Respuesta del organizador</b><p>${esc(x.respuesta)}</p></div>` : '<small class="ms-esp">⏳ Todavía sin respuesta</small>'}</li>`).join('')}</ul></div>`;
}
function sugerir() {
  const yoN = getYo().nombre || '', abierta = S.sugAbierta || sugNoVistas().length > 0;
  return `<details class="card sug-det" id="sugerencias"${abierta ? ' open' : ''}><summary><h2>💡 Sugerencias</h2><small>Para el organizador</small></summary>
    <p class="hint" style="margin:0 0 10px">¿Qué agregarías o cambiarías? Solo lo lee el organizador, y te puede responder acá.</p>
    <form id="fSug"><textarea id="sugTxt" name="texto" data-keep maxlength="500" rows="3" placeholder="Estaría bueno que…" required></textarea>
      <input id="sugNom" name="nombre" data-keep maxlength="40" autocomplete="off" value="${esc(yoN)}" placeholder="Tu nombre (opcional)" aria-label="Tu nombre (opcional)" style="margin-top:8px">
      <button class="btn full" type="submit" style="margin-top:10px">Enviar al organizador</button></form>${misSugerencias()}</details>`;
}
const cuando = (t) => { try {
  const P = {}; new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Cordoba', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t)).forEach((x) => (P[x.type] = x.value));
  return `${P.day} de ${P.month}, ${P.hour}:${P.minute} hs`; } catch (e) { return ''; } };
function celSug(s) {
  if (!s.cel_disp && !s.equipo) return '';
  const quien = s.cel_dueno ? 'celular de <b>' + esc(s.cel_dueno) + '</b>' : s.cel_etiqueta ? '<b>' + esc(s.cel_etiqueta) + '</b>' : s.cel_nombres ? 'se anotó como <b>' + esc(s.cel_nombres) + '</b>' : 'celular que nunca se anotó';
  const ojo = s.nombre && (s.cel_dueno || s.cel_nombres) && !String(s.cel_dueno || s.cel_nombres).toLowerCase().split(', ').includes(s.nombre.trim().toLowerCase());
  return `<small class="cel">📱 ${quien}${s.cel_dueno && s.cel_etiqueta ? ' (' + esc(s.cel_etiqueta) + ')' : ''}${s.equipo ? ' · ' + esc(s.equipo) : ''}${s.cel_disp ? ' · cel ' + esc(codigoCel(s.cel_disp)) : ''}</small>${ojo ? '<small class="cel alerta">Firmó con otro nombre</small>' : ''}`;
}
// Si la sugerencia es un pedido de link, botón para armarlo ahí mismo
function pedidoLink(s) {
  if (!/^📲 /.test(s.texto || '') || !s.nombre) return '';
  const j = (D.jugadores || []).find((x) => igualNom(x.nombre, s.nombre));
  if (!j) return '';
  const ya = s.cel_dueno && igualNom(s.cel_dueno, j.nombre);
  return (s.cel_disp && !ya ? `<button class="btn sm" data-act="aceptarCel" data-id="${j.id}" data-s="${s.id}" data-disp="${esc(s.cel_disp)}" data-etq="${esc(s.cel_etiqueta || '')}">✅ Aceptar</button>` : '')
    + (ya ? '<span class="sug-ok">✅ Aceptado</span>' : `<button class="btn sm ghost" data-act="linkJug" data-donde="sug${s.id}" data-id="${j.id}">📲 Link</button>`);
}
// El organizador dice quién era un jugador borrado (se le suman esos partidos)
function reasignarBorrado(viejo) {
  const veces = (D.historial || []).filter((p) => p.equipos && ((p.equipos.a || []).includes(viejo) || (p.equipos.b || []).includes(viejo))).length;
  // Solo los que no estaban en esos partidos (no puede jugar dos veces el mismo)
  const ya = new Set((D.historial || []).filter((p) => p.equipos && ((p.equipos.a || []).includes(viejo) || (p.equipos.b || []).includes(viejo))).flatMap((p) => [...(p.equipos.a || []), ...(p.equipos.b || [])]));
  const L = activos().filter((j) => !ya.has(j.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const fondo = document.createElement('div'); fondo.className = 'rc-fondo';
  fondo.innerHTML = `<div class="rc-caja" role="dialog" aria-label="¿Quién era?"><h3>¿Quién era?</h3>
    <p class="hint" style="margin:0 0 12px;text-align:left">Este jugador se borró, pero quedó su lugar en ${veces === 1 ? 'un partido' : veces + ' partidos'}. Elegí quién era: se le suman ${veces === 1 ? 'ese partido' : 'esos partidos'}, con sus victorias y derrotas.</p>
    ${L.length ? `<select aria-label="Jugador"><option value="">Elegí un jugador…</option>${L.map((j) => `<option value="${j.id}">${esc(j.nombre)}</option>`).join('')}</select>` : '<p class="hint" style="text-align:left">Todos los jugadores de la lista ya estaban en esos partidos. Si era alguien que no está en la lista, primero anotalo con su nombre.</p>'}
    <div class="dos" style="margin-top:14px"><button class="btn sm ghost" data-rc="no">Cancelar</button><button class="btn sm" data-rc="si">Guardar</button></div></div>`;
  document.body.appendChild(fondo); document.body.classList.add('rc-abierto');
  const cerrar = () => { fondo.remove(); document.body.classList.remove('rc-abierto'); };
  fondo.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rc]'); if (!b) { if (e.target === fondo) cerrar(); return; }
    if (b.dataset.rc === 'no') { cerrar(); return; }
    const sel = fondo.querySelector('select'), j = sel ? Number(sel.value) : 0; if (!j) { if (sel) toast('Elegí quién era'); else cerrar(); return; }
    cerrar(); hacer(() => API.admin.reasignarBorrado(viejo, j), `Listo: esos partidos ahora son de ${nombre(j)}`);
  });
}
// Respuesta del organizador a una sugerencia (la ve quien la mandó)
function respuestaSug(s) {
  if (S.respSug === s.id) return `<form class="resp-sug" data-sug="${s.id}"><div class="rs-rap">${['✅ Ya está solucionado', '👍 Gracias, lo vamos a hacer', '🤔 Lo vamos a pensar'].map((t) => `<button type="button" class="chip-btn" data-act="respRapida" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>
    <textarea name="r" maxlength="500" rows="3" placeholder="Escribí tu respuesta…" data-keep>${esc(s.respuesta || '')}</textarea>
    <div class="dos"><button class="btn sm ghost" type="button" data-act="respSug" data-id="0">Cancelar</button><button class="btn sm" type="submit">Enviar respuesta</button></div>
    <p class="hint" style="margin:6px 0 0">La va a ver ${s.cel_disp ? 'quien la mandó cuando vuelva a entrar al link' : 'solo si la mandó desde un celular (esta no tiene celular)'}.</p></form>`;
  return s.respuesta ? `<div class="ms-r"><b>💬 Tu respuesta</b> <small>${esc(cuando(s.respondida))}</small><p>${esc(s.respuesta)}</p></div>` : '';
}
function sugerenciasAdmin() {
  const L = D.sugerencias || [], nuevas = L.filter((s) => !s.leida).length;
  return `<section class="card" id="buzon"><div class="ttop"><h2>📬 Sugerencias</h2>${nuevas ? `<span class="cuenta nuevo"><b>${nuevas}</b> ${nuevas === 1 ? 'nueva' : 'nuevas'}</span>` : ''}</div>
    <p class="hint" style="margin:0 0 10px">Lo que mandan desde la página de jugadores. Solo lo ves vos.</p>
    ${L.length ? `<ul class="lista sugs">${L.map((s) => `<li class="${s.leida ? '' : 'nueva'}"><div class="sg"><p>${esc(s.texto)}</p><small>${s.nombre ? 'Firmó: ' + esc(s.nombre) : 'Sin firma'} · ${esc(cuando(s.creado))}</small>${celSug(s)}${linkBox('sug' + s.id)}${respuestaSug(s)}</div>
      <span class="acts">${pedidoLink(s)}${S.respSug === s.id ? '' : `<button class="btn sm" data-act="respSug" data-id="${s.id}">💬 ${s.respuesta ? 'Editar respuesta' : 'Responder'}</button>`}<button class="btn sm ghost" data-act="sugLeida" data-id="${s.id}" data-l="${s.leida ? 0 : 1}">${s.leida ? 'No leída' : 'Leída'}</button><button class="btn sm warn" data-act="sugBorrar" data-id="${s.id}">Borrar</button></span></li>`).join('')}</ul>`
      : '<p class="empty">Todavía no llegó ninguna.</p>'}</section>`;
}
function avisoPagos() {
  if (!D.partido || !(D.esActual || D.reciente)) return '';
  const L = D.inscripciones.filter((i) => i.estado === 'anotado' && i.aviso_pago && !i.pago);
  return L.length ? `<button class="aviso-sug aviso-pago" data-act="irLista">💸 ${L.length === 1 ? nombre(L[0].jugador_id) + ' avisó que transfirió' : L.length + ' avisaron que transfirieron'}. Fijate en Mercado Pago y confirmalo en la lista <span aria-hidden="true">›</span></button>` : '';
}
function avisoSugerencias() {
  const n = (D.sugerencias || []).filter((s) => !s.leida).length;
  return n ? `<button class="aviso-sug" data-act="irBuzon">📬 Tenés ${n === 1 ? '1 sugerencia nueva' : n + ' sugerencias nuevas'} <span aria-hidden="true">›</span></button>` : '';
}

/* ---------- Piezas comunes ---------- */
/* ---------- Historial de partidos ---------- */
// Partidos que ya pasaron (el más nuevo primero), sin el que está abierto
const historial = () => (D.historial || []).filter((p) => window.terminado(p) && !(D.esActual && D.partido && p.id === D.partido.id));
const MES3 = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fechaPildora = (p) => { const d = dObj(p.fecha); return `${cap(DIAS[d.getDay()])} ${d.getDate()} ${MES3[d.getMonth()]} · ${hs(p.hora)}`; };
// Fecha arriba de la tarjeta principal, con flechas para ver los partidos anteriores
function pildora(p, k, total) {
  return `<div class="wsel"><button class="wsb" data-act="histPrev" aria-label="Partido anterior"${k >= total ? ' disabled' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg></button>
    <b>${p ? esc(fechaPildora(p)) : 'Próximo partido'}</b>
    <button class="wsb" data-act="histNext" aria-label="Partido siguiente"${k === 0 ? ' disabled' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg></button></div>`;
}
function resultadoHist(p) {
  if (p.estado === 'cancelado') return { t: '❌ Suspendido', cl: 'sus' };
  if (p.resultado) return { t: resTxt(p), cl: p.resultado === 'empate' ? 'emp' : p.resultado === 'perdimos' ? 'nada' : 'gan' };
  return { t: 'Sin resultado', cl: 'nada' };
}
function equiposHist(p) {
  const e = p.equipos || {}, A = e.a || [], B = e.b || [], r = p.resultado;
  if (p.estado === 'cancelado') return '<p class="hint" style="margin:0">Ese partido no se jugó.</p>';
  if (!A.length && !B.length) return '<p class="hint" style="margin:0">No quedaron guardados los equipos.</p>';
  const quien = (id) => existe(id) ? esc(nombre(id))
    : esAdminVista() && S.sesion ? `<button class="borrado" data-act="reasig" data-id="${id}">Jugador borrado ✏️</button>` : '<span class="borrado">Jugador borrado</span>';
  const lado = (ids, t, cl) => `<div class="hlado ${cl}"><small>${t}</small><p>${ids.map(quien).join(', ') || '—'}</p></div>`;
  if (r === 'a' || r === 'b') {
    const gan = r === 'a' ? A : B, per = r === 'a' ? B : A, tg = r === 'a' ? 'Pecheras' : 'Sin pechera', tp = r === 'a' ? 'Sin pechera' : 'Pecheras';
    return `<div class="hequ">${lado(gan, '🏆 Ganaron · ' + tg, 'g')}${lado(per, '😓 Perdieron · ' + tp, 'p')}</div>`;
  }
  return `<div class="hequ">${lado(A, r === 'empate' ? '🤝 Pecheras' : 'Pecheras', '')}${lado(B, r === 'empate' ? '🤝 Sin pechera' : 'Sin pechera', '')}</div>`;
}
// Tarjeta grande de un partido anterior (al tocar la flecha de la fecha)
function histCard(p) {
  const r = resultadoHist(p);
  return `<section class="card widget hist lift" aria-label="Partido del ${esc(fechaPildora(p))}">
    <p class="hk">Partido anterior${p.lugar ? ' · ' + esc(p.lugar) : ''}</p>
    <p class="hres ${r.cl}">${r.t}</p>
    ${mvpHist(p)}${equiposHist(p)}
    <button class="link" data-act="histHoy" style="margin-top:12px">Volver al próximo partido ›</button></section>`;
}
// Sección con la lista de partidos anteriores
function historialSeccion() {
  const H = historial(); if (!H.length) return '';
  const ver = S.histTodos ? H : H.slice(0, 6);
  return `<section class="card" id="historial"><h2>📅 Historial de partidos</h2>
    <div class="hlista">${ver.map((p) => { const r = resultadoHist(p); const nc = +((D.charlaCuenta || {})[p.id] || 0); return `<details class="hrow" id="hrow-${p.id}"><summary><span class="hf"><b>${esc(fechaPildora(p))}</b>${mvpFila(p)}${nc ? `<span class="hch">💬 ${nc}</span>` : ''}</span><span class="hchip ${r.cl}">${r.t.replace('Ganó ', '')}</span></summary>${mvpFotoHist(p)}${equiposHist(p)}${charlaHist(p)}</details>`; }).join('')}</div>
    ${H.length > ver.length ? `<button class="btn ghost full" style="margin-top:10px" data-act="histVer">Ver los ${H.length} partidos</button>` : ''}</section>`;
}

// Apariencia: cada uno elige modo oscuro o claro en su celular
const botonModo = () => `<button class="ap-btn" data-act="apariencia" aria-expanded="${!!S.apAbierta}">Apariencia</button>`;
// Apariencia (modo y color): va dentro de Mi perfil y se guarda solo en este celular
const controlesApariencia = () => {
  const g = colorGrupo(D && D.config ? D.config.tema : ''), mio = colorLocal();
  const bolas = [['', 'Del grupo', TEMAS[g].g]].concat(Object.entries(TEMAS).map(([k, t]) => [k, t.n, t.g]))
    .map(([k, n, gr]) => `<button type="button" class="bola" data-act="colorSel" data-c="${k}" aria-pressed="${mio === k}" title="${esc(n)}"><i style="background:${lin(gr)}"></i><span>${esc(n)}</span></button>`).join('');
  return `<div class="pf-ap"><p class="pf-tit">Apariencia <small>(solo en tu celular)</small></p><div class="modos" role="group" aria-label="Modo">${[['oscuro', 'Modo oscuro'], ['claro', 'Modo claro']].map(([k, n]) => `<button type="button" data-act="modoSel" data-m="${k}" aria-pressed="${modoLocal() === k}">${n}</button>`).join('')}</div>
    <p class="ap-sub">Color</p><div class="bolas" role="group" aria-label="Color">${bolas}</div>
    <p class="ap-sub">Recuadros</p><div class="modos" role="group" aria-label="Recuadros">${[['simple', 'Fondo simple'], ['color', 'Con color']].map(([k, n]) => `<button type="button" data-act="seccSel" data-s="${k}" aria-pressed="${(seccColor() ? 'color' : 'simple') === k}">${n}</button>`).join('')}</div></div>`;
};
const ICONOS = {
    partido: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5l3.6 2.6-1.4 4.2H9.8l-1.4-4.2z" fill="currentColor"/><path d="M12 3v4.5M15.6 10.1l4.9-1.3M14.2 14.3l3 4M9.8 14.3l-3 4M8.4 10.1L3.5 8.8"/></svg>',
    stats: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3.5" y="12" width="4" height="8.5" rx="1.2"/><rect x="10" y="7" width="4" height="13.5" rx="1.2"/><rect x="16.5" y="3.5" width="4" height="17" rx="1.2"/></svg>',
    ajustes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/></svg>',
  equipos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M8 3L3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c0 2-1.6 3.2-4 3.2S8 5 8 3z"/></svg>',
  tercer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3v7a2 2 0 004 0V3M9 12v9M17 3c-2 1.5-2.6 4-2.6 7H17v11"/></svg>',
  historial: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 12A8.4 8.4 0 106 6"/><path d="M3 3.5V8h4.5M12 7.5V12l3 2"/></svg>'
};
// Nombre del grupo arriba; a la derecha tu nombre con tus escudos y el botón Perfil (adentro está la Apariencia)
const navGrupo = () => `<header class="nav"><div class="nav-in"><div class="nav-t">${limpio() ? '<p class="kick">Próximo partido a confirmar</p>' : ''}<h1>${escudoVista() ? `<button type="button" class="nav-esc-b" data-act="verEscudo" aria-label="Ver el escudo en grande"><img class="nav-esc" src="${esc(escudoVista())}" alt=""></button>` : ''}${esc(nombreVista())}</h1></div><div class="nav-der">${botonPerfil()}<button class="ap-btn" data-act="perfil" aria-expanded="${!!S.perfAbierto}">Perfil</button></div></div></header>` + panelPerfil() + avisoCumple();
// Datos de la cancha (del partido o de Ajustes)
function lugarDatos() {
  const p = limpio() ? null : D.partido, c = D.config;
  const src = { lugar: (p && p.lugar) || c.lugar, direccion: (p && p.direccion) || c.direccion, maps_url: (p && p.maps_url) || c.maps_url, foto_url: (p && p.foto_url) || c.foto_url };
  return { nom: src.lugar || 'Lugar a confirmar', direccion: src.direccion || '', foto: imgSegura(src.foto_url),
    mapa: urlSegura(src.maps_url) || (src.direccion ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(src.direccion) : '') };
}
// Voy / No voy al lado de cuántos son
function voyWidget() {
  if (!abierto()) return '';
  const yoN = getYo().nombre, yo = miJugador(), ins = yo && D.inscripciones.find((i) => i.jugador_id === yo.id), e = ins ? ins.estado : null;
  const conf = S.confirmar === 'bajarme';
  if (e === 'anotado' || e === 'suplente') {
    const { tit, sup } = grupos(), n = e === 'anotado' ? tit.findIndex((i) => i.jugador_id === yo.id) + 1 : sup.findIndex((i) => i.jugador_id === yo.id) + 1;
    return `<div class="wvoy si"><p class="wvoy-t">${e === 'anotado' ? '✓ Vas' : '⏳ Suplente'}</p><p class="wvoy-n">${e === 'anotado' ? 'N° ' + n + ' en la lista' : 'N° ' + n + ' de suplente'}</p>
      <button class="wvoy-baja" data-act="bajarme">${conf ? '¿Seguro? Tocá de nuevo' : 'Me bajo'}</button></div>`;
  }
  const act = yoN ? 'data-act="responder"' : 'data-act="voyNombre"';
  return `<div class="wvoy">${e ? `<p class="wvoy-n">${e === 'no_va' ? 'Dijiste que no vas' : 'Te bajaste'}</p>` : ''}
    <button class="wbtn voy" ${act} data-r="voy">${textoVoy()}</button>${e ? '' : `<button class="wbtn no" ${act} data-r="no_voy">No voy</button>`}</div>`;
}
// Después de "Voy": ¿te quedás al tercer tiempo?
function ttWidget() {
  if (!abierto() || !comidaAbierta()) return '';
  const yo = miJugador(), ins = yo && D.inscripciones.find((i) => i.jugador_id === yo.id);
  if (!ins || (ins.estado !== 'anotado' && ins.estado !== 'suplente')) return '';
  if ((D.comida || []).some((c) => c.jugador_id === yo.id)) return '<div class="wtt si"><span>🍖🍺 Te quedás al tercer tiempo</span><button class="wbtn chico" data-act="noComo">Ya no</button></div>';
  if (ttNoDijo()) return '';
  return '<div class="wtt"><span>🍖🍺 ¿Te quedás al tercer tiempo?</span><span class="wtt-b"><button class="wbtn chico voy" data-act="como">Sí</button><button class="wbtn chico" data-act="ttNo">No</button></span></div>';
}
const TTNO = 'futbol-tt-no' + SUF;
const ttNoDijo = () => { try { return localStorage.getItem(TTNO) === String(D.partido && D.partido.id); } catch (e) { return false; } };
function cabeceraJugador() {
  const p = D.partido, { tit } = grupos(), n = tit.length, cupo = p.cupo;
  const R = 44, L = 2 * Math.PI * R, frac = Math.min(n / cupo, 1), ej = estadoJuego(p);
  const dos = ej === 'suspendido' && (D.esActual || D.reciente), ts = tercerSusp(), lg = lugarDatos();
  return `<div class="wrap top${conGorro() ? ' con-gorro' : ''}">${conGorro() ? gorro() : ''}<section class="card widget wj lift e-${ej}" aria-label="${n} de ${cupo} anotados. ${ESTADOS[ej].join(' ')}">
    <div class="wfecha"><span class="wcal" aria-hidden="true"><i>${DIAS_C[dObj(p.fecha).getDay()]}</i><b>${+p.fecha.slice(8, 10)}</b></span><span class="wfe-t"><p class="wtit">${esc(fechaLarga(p.fecha))}</p><small>${esc(hs(p.hora))}</small></span></div>
${cambioDia(p)}${feriadoWidget(p)}
    ${esConv() ? `${tipoTxt(p) ? `<p class="wtipo">${esc(tipoTxt(p))}</p>` : ''}${p.rival ? `<p class="wvs">vs ${esc(p.rival)}<small>${[p.condicion === 'local' ? 'Local' : p.condicion === 'visitante' ? 'Visitante' : '', modalidadTxt(cupo)].filter(Boolean).join(' · ')}</small></p>` : ''}${convWidget()}` : `
    <div class="wfila"><div class="wleft"><svg class="ring" viewBox="0 0 104 104" aria-hidden="true"><circle class="trk" cx="52" cy="52" r="${R}" fill="none" stroke-width="12"/>
      <circle class="val" cx="52" cy="52" r="${R}" fill="none" stroke-width="12" stroke-linecap="round" stroke-dasharray="${L.toFixed(1)}" stroke-dashoffset="${(L * (1 - frac)).toFixed(1)}" transform="rotate(-90 52 52)"${frac === 0 ? ' opacity="0"' : ''}/></svg>
      <div><div class="wnum">${n}<span>/${cupo}</span></div><p class="wtxt">${n >= cupo ? 'Cupo completo' : 'Faltan ' + (cupo - n)}</p></div></div>
      ${voyWidget()}</div>`}
    ${dos ? `<div class="wdos"><div class="wbox wb-p"><small>⚽ Partido</small><b>SUSPENDIDO</b></div><div class="wbox wb-t t-${ts}"><small>🍖🍺 Tercer tiempo</small><b>${TERCER_CORTO[ts]}</b></div></div>`
      : `<div class="wjest"><i aria-hidden="true"></i><b>${ESTADOS[ej].map(esc).join(' ')}</b>${modalidadTxt(cupo) ? `<span>${esc(modalidadTxt(cupo))}</span>` : ''}</div>`}
    ${ttWidget()}
    <div class="wcancha">${lg.foto ? `<img src="${esc(lg.foto)}" alt="Foto de ${esc(lg.nom)}">` : '<span class="wc-ico" aria-hidden="true">📍</span>'}
      <div class="wc-t"><small>Dónde jugamos</small><b>${esc(lg.nom)}</b>${lg.direccion ? `<span>${esc(lg.direccion)}</span>` : ''}</div></div>
    <div class="wbar">${lg.mapa ? `<a class="wbtn voy" href="${esc(lg.mapa)}" target="_blank" rel="noopener">🗺️ Cómo llegar</a>` : ''}${D.esActual ? `<button class="wbtn" data-act="agendar" aria-expanded="${!!S.agendar}">📅 Agendar</button>` : ''}</div>
    ${S.agendar && D.esActual ? `<div class="wbar"><button class="wbtn chico" data-act="ics">Calendario del celular</button><a class="wbtn chico" href="${esc(googleCal())}" target="_blank" rel="noopener">Google Calendar</a></div>` : ''}
  </section></div>`;
}
function cabecera(jug) {
  if (jug && !limpio() && D.partido) return navGrupo() + cabeceraJugador();
  const c = D.config, p = D.partido, { tit } = grupos();
  const n = tit.length, cupo = p ? p.cupo : c.cupo;
  let estado = '';
  if (p && p.estado === 'cancelado') estado = ' · Suspendido';
  else if (p && !D.esActual) estado = ' · Ya se jugó';
  const nav = navGrupo();
  if (limpio()) return nav;
  const R = 44, L = 2 * Math.PI * R, frac = Math.min(n / cupo, 1);
  const ej = estadoJuego(p);
  const dos = ej === 'suspendido' && (D.esActual || D.reciente), ts = tercerSusp();
  return nav + `<div class="wrap top${conGorro() ? ' con-gorro' : ''}">${conGorro() ? gorro() : ''}<section class="card widget lift e-${ej}${dos ? ' con-dos' : ''}" aria-label="${n} de ${cupo} anotados. ${ESTADOS[ej].join(' ')}${dos ? '. ' + TERCER_TXT[ts].replace(/^\S+\s/, '') : ''}">
    <div class="wfecha"><span class="wcal" aria-hidden="true"><i>${DIAS_C[dObj(p.fecha).getDay()]}</i><b>${+p.fecha.slice(8, 10)}</b></span><span class="wfe-t"><p class="wtit">${esc(fechaLarga(p.fecha))}</p><small>${esc(hs(p.hora))}</small></span></div>${cambioDia(p)}${feriadoWidget(p)}
    <div class="wleft"><svg class="ring" viewBox="0 0 104 104" aria-hidden="true"><circle class="trk" cx="52" cy="52" r="${R}" fill="none" stroke-width="12"/>
      <circle class="val" cx="52" cy="52" r="${R}" fill="none" stroke-width="12" stroke-linecap="round" stroke-dasharray="${L.toFixed(1)}" stroke-dashoffset="${(L * (1 - frac)).toFixed(1)}" transform="rotate(-90 52 52)"${frac === 0 ? ' opacity="0"' : ''}/></svg>
    <div><div class="wnum">${n}<span>/${cupo}</span></div><p class="wtxt">${n >= cupo ? 'Cupo completo' : 'Faltan ' + (cupo - n)}${modalidadTxt(cupo) ? ' · ' + modalidadTxt(cupo) : ''}</p></div>
    </div>
    ${dos ? `<div class="wdos"><div class="wbox wb-p"><small>⚽ Partido</small><b>SUSPENDIDO</b></div><div class="wbox wb-t t-${ts}"><small>🍖🍺 Tercer tiempo</small><b>${TERCER_CORTO[ts]}</b>${ts === 'sigue' ? `<span class="wcuenta">${(D.comida || []).length === 1 ? '1 anotado' : (D.comida || []).length + ' anotados'}</span>` : ''}</div></div>${climaWidget()}`
      : `<div class="westado"><i aria-hidden="true"></i><b>${ESTADOS[ej].map(esc).join(' <br>')}</b></div>${climaWidget()}`}
  </section></div>`;
}

function lugar(admin) {
  const p = limpio() ? null : D.partido, c = D.config;
  const src = { lugar: (p && p.lugar) || c.lugar, direccion: (p && p.direccion) || c.direccion, maps_url: (p && p.maps_url) || c.maps_url, foto_url: (p && p.foto_url) || c.foto_url };
  const foto = imgSegura(src.foto_url), nom = src.lugar || 'Lugar a confirmar';
  const mapa = urlSegura(src.maps_url) || (src.direccion ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(src.direccion) : '');
  return `<section class="card venue lift" id="lugar">
    ${foto ? `<div class="vimg"><img class="foto" src="${esc(foto)}" alt="Foto de ${esc(nom)}">
      <div class="vover"><p>Dónde jugamos</p><h2>${esc(nom)}</h2></div></div>` : `<div class="vsin"><p>📍 Dónde jugamos</p><h2>${esc(nom)}</h2></div>`}
    <div class="vinfo">
      ${p ? `<div class="vrow"><span>Día</span><span>${esc(fechaLarga(p.fecha))}</span></div>` : ''}
      <div class="vrow"><span>Hora</span><span>${esc(hs(p ? p.hora : c.hora))}</span></div>
      ${src.direccion ? `<div class="vrow"><span>Dirección</span><span>${esc(src.direccion)}</span></div>` : ''}
      ${mapa ? `<a class="btn" href="${esc(mapa)}" target="_blank" rel="noopener">Cómo llegar</a>` : ''}
      ${p && D.esActual ? `<div class="share cal"><button class="btn ghost" data-act="ics">Agregar al calendario</button><a class="btn ghost" href="${esc(googleCal())}" target="_blank" rel="noopener">Google Calendar</a></div>` : ''}</div></section>`;
}

/* ---------- Calendario ---------- */
// Córdoba es UTC-3 todo el año: se pasa la hora del partido a UTC sumando 3 horas
function horasUTC(p, sumarHoras) {
  const [y, m, d] = p.fecha.split('-').map(Number), [h, mi] = String(p.hora || '21:00').split(':').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d, h + 3 + sumarHoras, mi || 0));
  return t.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}
const lugarTexto = (p) => [p.lugar, p.direccion].filter(Boolean).join(', ');
const detalleCal = () => `Cancha: ${pesos(division().cu)} cada uno${D.config.alias_pago ? ' al alias ' + D.config.alias_pago : ''}.\n${urlPublica()}`;
function googleCal() {
  const p = D.partido;
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('⚽ ' + nombreVista()) +
    '&dates=' + horasUTC(p, 0) + '/' + horasUTC(p, 1) + '&details=' + encodeURIComponent(detalleCal().replace(/\\n/g, '\n')) +
    '&location=' + encodeURIComponent(lugarTexto(p));
}
// Las líneas largas de un .ics se cortan y siguen con un espacio
const plegar = (l) => { const out = []; let x = [...l]; while (x.length > 70) { out.push(x.slice(0, 70).join('')); x = x.slice(70); } out.push(x.join('')); return out.join('\r\n '); };
function archivoICS() {
  const p = D.partido, t = (s) => String(s).replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Futbol con amigos//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:partido-' + p.id + '-' + p.fecha + '@futbol', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''),
    'DTSTART:' + horasUTC(p, 0), 'DTEND:' + horasUTC(p, 1), 'SUMMARY:' + t('⚽ ' + nombreVista()),
    'LOCATION:' + t(lugarTexto(p)), 'DESCRIPTION:' + t(detalleCal()),
    'BEGIN:VALARM', 'TRIGGER:-PT2H', 'ACTION:DISPLAY', 'DESCRIPTION:' + t('Hoy hay fútbol'), 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].map(plegar).join('\r\n');
}

function equipos(admin) {
  const p = D.partido; if (!p) return '';
  const { tit } = grupos(), yo = miJugador();
  if (!p.equipos || (!p.equipos.a.length && !p.equipos.b.length)) {
    const faltan = p.cupo - tit.length;
    return `<section class="card" id="equipos"><h2>Equipos</h2><div class="pitch vacia"><p>Se arman solos y al azar cuando se completa el cupo${faltan > 0 ? ` (faltan ${faltan})` : ''}.</p></div>
      ${admin && tit.length >= 2 ? '<button class="btn ghost full" style="margin-top:10px" data-act="sortear">Armar ahora con los que hay</button>' : ''}</section>`;
  }
  const mitad = (k, t) => `<div class="half ${k}${p.resultado === k ? ' gano' : ''}"><p class="tname">${p.resultado === k ? '🏆 ' : ''}${t} · ${p.equipos[k].length}</p><div class="chips">${p.equipos[k].map((id) => admin
      ? `<button class="pl ${k}${S.selJug === id ? ' sel' : ''}" data-act="selJug" data-id="${id}" aria-pressed="${S.selJug === id}" aria-label="Opciones para ${esc(nombre(id))}">${esc(nombre(id))}${posDe(id).length ? ' <small>' + posIco(posDe(id)) + '</small>' : ''}</button>`
      : `<span class="pl ${k}${yo && yo.id === id ? ' me' : ''}">${esc(nombre(id))}</span>`).join('')}</div></div>`;
  return `<section class="card" id="equipos"><div class="bar"><h2>Equipos</h2>${admin ? `<span class="acts"><button class="btn sm ghost" data-act="sortear">Sortear de nuevo</button><button class="btn sm warn" data-act="borrarEquipos">${S.confirmar === 'equipos' ? '¿Seguro?' : 'Borrar equipos'}</button></span>` : ''}</div>
    ${p.resultado ? `<p class="ganador">${p.resultado === 'empate' ? '🤝 Empataron' : '🏆 Ganó ' + (p.resultado === 'a' ? 'Pecheras' : 'Sin pechera')}</p>` : ''}
    ${admin ? '<p class="hint" style="margin:0 0 10px">👆 Tocá un jugador para <b>pasarlo al otro equipo</b> o <b>cambiarlo por un suplente</b>.</p>' : ''}
    <div class="pitch">${mitad('a', 'Pecheras')}${mitad('b', 'Sin pechera')}</div>${admin ? panelJugador(p) : ''}
    <button class="btn full wa-btn" style="margin-top:12px" data-act="compartirEquipos">👕 Compartir equipos en WhatsApp</button></section>`;
}

// Al tocar un jugador en la cancha (solo el organizador)
function panelJugador(p) {
  const id = S.selJug;
  if (!id || !(p.equipos.a.includes(id) || p.equipos.b.includes(id))) return '';
  const enA = p.equipos.a.includes(id), sup = grupos().sup;
  return `<div class="selpanel"><p class="sp-t"><b>${esc(nombre(id))}</b> · ${enA ? 'Pecheras' : 'Sin pechera'}${posDe(id).length ? ' · ' + posIco(posDe(id)) : ''}</p>
    <button class="btn full" data-act="cambiar" data-id="${id}">↔️ Pasarlo a ${enA ? 'Sin pechera' : 'Pecheras'}</button>
    ${sup.length ? `<p class="sp-l">🔁 O sacarlo y que entre un suplente en su lugar:</p><div class="sp-sup">${sup.map((i, k) => `<button class="btn sm ghost" data-act="titular" data-id="${id}" data-e="${i.jugador_id}">${k + 1}. ${esc(nombre(i.jugador_id))}${posDe(i.jugador_id).length ? ' ' + posIco(posDe(i.jugador_id)) : ''}</button>`).join('')}</div><p class="hint" style="margin:6px 0 0">El que sale queda primero en la fila de suplentes.</p>` : '<p class="hint" style="margin:10px 0 0">No hay suplentes para hacer un cambio.</p>'}
    <button class="link" data-act="selJug" data-id="" style="margin-top:8px">Cancelar</button></div>`;
}
function lista(admin) {
  const p = D.partido, { tit, sup, baj, nov } = grupos();
  const edita = admin && abierto(), cobro = admin && !D.esActual && D.reciente;
  // Botones de estado (pago / se bajó / quitar): todos del mismo ancho, en una fila
  const btnPago = (i) => `<button class="mini${i.pago ? ' ok' : i.aviso_pago ? ' av' : ''}" data-act="pago" data-id="${i.jugador_id}" aria-pressed="${i.pago}">${i.pago ? '<span class="mi">✅</span> Pagó' : i.aviso_pago ? '<span class="mi">⏳</span> Confirmar' : '<span class="mi">💵</span> Marcar pago'}</button>`;
  const acciones = (i) => {
    if (cobro && i.estado === 'anotado') return [btnPago(i)];
    if (!edita) return [];
    const id = i.jugador_id;
    if (i.estado === 'bajado' || i.estado === 'no_va') return [`<button class="mini" data-act="volver" data-id="${id}">↩️ Anotar</button>`];
    const q = S.confirmar === 'quitar' + id;
    return [i.estado === 'anotado' ? btnPago(i) : '',
      `<button class="mini" data-act="bajar" data-id="${id}"><span class="mi">👋</span> Se bajó</button>`,
      `<button class="mini peligro${q ? ' on' : ''}" data-act="quitar" data-id="${id}" aria-label="Quitar de la lista">${q ? '¿Seguro?' : '<span class="mi">🗑️</span> Quitar'}</button>`].filter(Boolean);
  };
  const cel = admin ? celulares() : null;
  const tagPago = (i) => i.estado === 'anotado' ? (i.pago ? '<span class="tag">✓ Pagó</span>' : i.aviso_pago ? '<span class="tag aviso">⏳ Avisó que pagó</span>' : '') : '';
  const fila = (i, k) => {
    const id = i.jugador_id, nom = `<span class="nm">${esc(nombre(id))}${chipPerfil(id)}${amigoDe(i)}</span>`;
    if (!admin) { const t = tagPago(i), ed = edadPr(perfilDe(id)); return `<li class="jf"><span class="n">${k}</span>${caraJug(id, 32, '', true)}<span class="nm">${esc(nombre(id))}${amigoDe(i)}${ed !== null ? ` <small class="jf-edad">${ed} años</small>` : ''}</span>${t ? `<span class="jf-der">${t}</span>` : ''}</li>`; }
    const A = acciones(i), t = tagPago(i), ed = edadPr(perfilDe(id));
    if (S.jugHoja === id) S._hoja = `<div class="hoja-fondo" data-act="jugHojaX" aria-hidden="true"></div><section class="hoja" role="dialog" aria-modal="true" aria-label="Opciones de ${esc(nombre(id))}">
        <div class="hoja-asa" aria-hidden="true"></div>
        <div class="hoja-cab">${caraJug(id, 52, '', true)}<div class="hoja-tit"><b>${esc(nombre(id))}</b><span>Nº ${k}${posDe(id).length ? ' · ' + esc(posTxt(id)) : ''}${ed !== null ? ' · ' + ed + ' años' : ''}</span></div>
          <button class="hoja-x" data-act="jugHojaX" aria-label="Cerrar">✕</button></div>
        <div class="jf-info">${posTags(id)}${t}</div>${celInfo(id, cel)}
        ${A.length ? `<div class="jf-bar${A.length === 3 ? ' est' : ''}" style="--n:${A.length}">${A.join('')}</div>` : ''}
        ${minisJugador(id, cel)}
        ${editoresJugador(id, cel)}</section>`;
    return `<li class="jf adm${S.jugHoja === id ? ' abierta' : ''}"><button type="button" class="jf-fila" data-act="jugHoja" data-id="${id}" aria-haspopup="dialog" aria-label="Opciones de ${esc(nombre(id))}"><span class="n">${k}</span>${caraJug(id, 36)}<span class="jf-c"><span class="nm">${esc(nombre(id))}${amigoDe(i)}</span>${ed !== null ? `<small class="jf-edad">${ed} años</small>` : ''}</span><span class="jf-der">${t}</span><span class="jf-mas" aria-hidden="true">›</span></button></li>`;
  };
  const slots = Array.from({ length: Math.max(p.cupo, tit.length) }, (_, k) => tit[k]
    ? fila(tit[k], k + 1)
    : `<li class="libre"><span class="n">${k + 1}</span><span class="nm">Lugar libre</span></li>`).join('');
  if (!admin && !S.listaVer) {
    const yo = miJugador();
    const item = (i, k) => { const pr = perfilDe(i.jugador_id), e = edadPr(pr);
      return `<li${yo && yo.id === i.jugador_id ? ' class="yo"' : ''}><span class="n">${k}</span>${caraJug(i.jugador_id, 40, '', true)}<span class="lm-t"><span class="lm-n">${esc(nombre(i.jugador_id))}</span><span class="lm-s">${e !== null ? `<small>${e} años</small>` : ''}</span></span></li>`; };
    return `<section class="card" id="lista"><div class="ttop"><h2>Van</h2><span class="cuenta"><b>${tit.length}</b>/${p.cupo}</span></div>
      ${tit.length ? `<ol class="lmini">${tit.map((i, k) => item(i, k + 1)).join('')}</ol>` : '<p class="empty">Todavía no se anotó nadie. ¡Sé el primero!</p>'}
      ${sup.length ? `<p class="lm-sub">Suplentes</p><ol class="lmini">${sup.map((i, k) => item(i, k + 1)).join('')}</ol>` : ''}
      <div class="dos lm-btns"><button class="btn ghost" data-act="verLista" aria-expanded="false">👀 Ver detalle</button><button class="btn ghost wa-btn" data-act="compartirLista">📸 Compartir</button></div></section>`;
  }
  let h = `<section class="card" id="lista"><div class="ttop"><h2>Van</h2>${!admin ? '<button class="link" data-act="verLista" aria-expanded="true">Ocultar</button>' : ''}</div><ol class="lista${admin ? ' adm' : ''}">${slots}</ol>`;
  if (sup.length) h += `<h3 class="sub">Suplentes</h3><ol class="lista${admin ? ' adm' : ''}">${sup.map((i, k) => fila(i, k + 1)).join('')}</ol><p class="hint" style="margin-top:4px">Si alguien se baja, entra el primero de la lista.</p>`;
  const resumen = (t, arr, tach) => arr.length ? `<p class="bajas"><b>${t}:</b> ${arr.map((i) => (tach ? '<s>' : '') + esc(nombre(i.jugador_id)) + (tach ? '</s>' : '')).join(', ')}</p>` : '';
  if (edita) {
    if (nov.length) h += `<h3 class="sub">No van</h3><ol class="lista${admin ? ' adm' : ''}">${nov.map((i, k) => fila(i, k + 1)).join('')}</ol>`;
    if (baj.length) h += `<h3 class="sub">Se bajaron</h3><ol class="lista${admin ? ' adm' : ''}">${baj.map((i, k) => fila(i, k + 1)).join('')}</ol>`;
    h += `<form id="fAgregar" class="row" style="margin-top:14px"><input id="agNom" data-keep name="nombre" list="jl" placeholder="Agregar jugador" maxlength="30" autocomplete="off" aria-label="Nombre del jugador a agregar"><button class="btn" type="submit">Agregar</button></form>${datalist()}`;
  } else {
    h += resumen('No van', nov, false) + resumen('Se bajaron', baj, true);
  }
  if (!admin) h += '<button class="btn ghost full wa-btn" style="margin-top:10px" data-act="compartirLista">📸 Compartir lista en WhatsApp</button>';
  return h + '</section>';
}

// Para cada jugador: el último celular que lo anotó, y si ese celular anotó a otros por su cuenta
// Posiciones del jugador para el organizador, con opción de cambiarlas
// El organizador carga o cambia el perfil de un jugador (equipos y fecha de nacimiento)
function perfilAdmin(jid) {
  if (!esAdminVista()) return '';
  const ed = S.editPerf === jid;
  if (!ed) return '';
  const pr = perfilDe(jid) || {}, L = misClubes({ clubes: pr.clubes || [] });
  const sel = (i) => { const x = L[i] || {}; return `<div class="pa-club"><select name="c${i}" class="paSel" aria-label="Equipo ${i + 1}"><option value="">${i ? 'Ninguno' : 'Elegí un equipo'}</option>${GRUPOS_CLUB.map(([g, G]) => `<optgroup label="${g}">${G.map(([k, n]) => `<option value="${k}"${k === x.c ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('')}<option value="otro"${x.c === 'otro' ? ' selected' : ''}>Otro equipo…</option></select>
    <input name="o${i}" class="paOtro" maxlength="40" placeholder="Nombre del equipo" value="${esc(x.o || '')}"${x.c === 'otro' ? '' : ' hidden'} aria-label="Nombre del equipo ${i + 1}"></div>`; };
  return `<form class="pf-edit" id="fPerfAdm" data-id="${jid}"><p class="pf-edit-t">Perfil de ${esc(nombre(jid))}</p>
    <span class="lbl">Hincha de</span>${sel(0)}
    <label class="lbl" style="margin-top:8px">Fecha de nacimiento<input type="date" name="nac" value="${esc(pr.nacimiento || '')}" max="${window.hoyAR()}"></label>
    <div class="row" style="margin-top:10px"><button class="btn sm" type="submit">Guardar</button><button class="btn sm ghost" type="button" data-act="editPerf" data-id="${jid}">Cancelar</button></div>
    <p class="hint" style="margin:6px 0 0">Lo ven todos en la lista. Si después el jugador lo cambia desde su celular, queda el cambio más nuevo.</p></form>`;
}
// Botones chicos para editar cada jugador (organizador)
function minisJugador(jid, cel) {
  const r = cel && cel.porJugador[jid];
  const b = (act, attr, ico, txt, on) => `<button type="button" class="mini${on ? ' on' : ''}" data-act="${act}" ${attr} aria-pressed="${!!on}"><span class="mi" aria-hidden="true">${ico}</span><span>${txt}</span></button>`;
  const nomOn = S.editNom === jid, celOn = S.editCel === 'cel-' + jid;
  const B = [b('editPos', `data-id="${jid}"`, '⚽', S.editPos === jid ? 'Listo' : 'Posición', S.editPos === jid),
    b('editPerf', `data-id="${jid}"`, '🛡️', 'Perfil', S.editPerf === jid),
    cel ? b('editNom', `data-k="${nomOn ? '' : jid}"`, '✏️', 'Nombre', nomOn) : '',
    r ? b('editCel', `data-k="${celOn ? '' : 'cel-' + jid}"`, '📱', 'Celular', celOn) : ''].filter(Boolean);
  return `<div class="minis jf-bar" style="--n:${B.length}">${B.join('')}</div>`;
}
// Lo que se abre debajo de la fila al tocar un botón (posición, perfil, nombre, celular)
function editoresJugador(jid, cel) {
  const ps = posDe(jid);
  const h = (S.editPos === jid ? `<div class="jf-pos">${elegirPos(ps, 'admPos', ` data-id="${jid}"`)}</div>` : '') + perfilAdmin(jid) + (cel ? celEditores(jid, cel) : '');
  return h ? `<div class="jf-ed">${h}</div>` : '';
}
function posTags(jid) {
  const ps = posDe(jid);
  return ps.length ? POS.filter(([k]) => ps.includes(k)).map(([, e, n]) => `<span class="ptag">${e} ${n}</span>`).join('') : '<span class="ptag vacio">Sin posición</span>';
}
function celulares() {
  const R = D.registros || [], porJugador = {}, propiosPorCel = {};
  R.forEach((r) => {
    porJugador[r.jugador_id] = r;
    if (r.accion !== 'amigo') (propiosPorCel[r.dispositivo] = propiosPorCel[r.dispositivo] || new Set()).add(r.jugador_id);
  });
  return { porJugador, propiosPorCel };
}
const celDe = (disp) => (D.celulares || []).find((c) => c.dispositivo === disp) || {};
const jugadorPorNombre = (n) => D.jugadores.find((j) => j.nombre.toLowerCase() === String(n || '').trim().replace(/\s+/g, ' ').toLowerCase());
function celEditores(jid, cel) {
  const r = cel.porJugador[jid];
  if (S.editNom === jid) return `<form class="renform row" data-jid="${jid}"><input name="nombre" id="renInp" data-keep maxlength="30" value="${esc(nombre(jid))}" aria-label="Nombre corregido"><button class="btn sm" type="submit">Guardar</button><button class="btn sm ghost" type="button" data-act="editNom" data-k="">Cancelar</button></form>`;
  if (!r || S.editCel !== 'cel-' + jid) return '';
  const c = celDe(r.dispositivo), etq = c.etiqueta || '';
  return `<form class="celform" data-disp="${esc(r.dispositivo)}">
        <label>Nombre o teléfono del celular<input name="etiqueta" id="celInp" data-keep maxlength="60" value="${esc(etq)}" placeholder="Ej: 351 555 1234"></label>
        <label>Es de<input name="dueno" id="celDue" data-keep list="jl2" maxlength="30" value="${esc(c.jugador_id ? nombre(c.jugador_id) : nombre(jid))}" placeholder="Nombre del jugador"></label>
        <datalist id="jl2">${activos().map((x) => `<option value="${esc(x.nombre)}"></option>`).join('')}</datalist>
        <div class="row"><button class="btn sm" type="submit">Guardar</button><button class="btn sm ghost" type="button" data-act="editCel" data-k="">Cancelar</button></div>
        <button class="link sm peligro" type="button" data-act="borrarCel" data-disp="${esc(r.dispositivo)}">🗑️ Borrar datos de este celular</button></form>`;
}
function celInfo(jid, cel) {
  const r = cel.porJugador[jid];
  if (!r) return '<small class="cel">📱 Sin dato del celular</small>';
  const c = celDe(r.dispositivo), etq = c.etiqueta || '';
  const dueno = c.jugador_id && c.jugador_id !== jid ? nombre(c.jugador_id) : '';
  const otros = [...(cel.propiosPorCel[r.dispositivo] || [])].filter((x) => x !== jid && x !== c.jugador_id);
  return `<small class="cel">📱 ${etq ? `<b>${esc(etq)}</b> · ` : ''}${esc(r.equipo || 'Celular')} · cel ${esc(codigoCel(r.dispositivo))}${r.accion === 'amigo' ? ' (lo agregó como amigo)' : ''}</small>` +
    (dueno && r.accion !== 'amigo' ? `<small class="cel alerta">Este celular es de ${esc(dueno)}</small>` : '') +
    (otros.length && r.accion !== 'amigo' ? `<small class="cel alerta">Mismo celular que ${otros.map((x) => esc(nombre(x))).join(', ')}</small>` : '');
}
function lineaCelular(jid, cel) {
  return celInfo(jid, cel) + `<span class="celacts">${celEditores(jid, cel)}</span>`;
}

const datalist = () => `<datalist id="jl">${activos().map((x) => `<option value="${esc(x.nombre)}"></option>`).join('')}</datalist>`;

// El tercer tiempo queda abierto mientras se ve el partido (hasta 2 días después)
const comidaAbierta = () => !!D.partido && (D.partido.estado !== 'cancelado' || D.partido.comida_sigue === true) && (D.esActual || D.reciente);
// Si el partido se suspendió: 'sigue', 'no' o 'confirmar' para el tercer tiempo
const tercerSusp = () => { const p = D.partido; return !p || p.estado !== 'cancelado' ? '' : p.comida_sigue === true ? 'sigue' : p.comida_sigue === false ? 'no' : 'confirmar'; };
const TERCER_CORTO = { sigue: 'SIGUE EN PIE', no: 'SUSPENDIDO', confirmar: 'A CONFIRMAR' };
const TERCER_TXT = { sigue: '🍖🍺 El tercer tiempo sigue en pie', no: '🍖 El tercer tiempo también se suspende', confirmar: '🍖 Tercer tiempo: a confirmar' };
const MIS_GASTOS = 'futbol-mis-gastos' + SUF;
const misGastos = () => { try { return JSON.parse(localStorage.getItem(MIS_GASTOS)) || []; } catch (e) { return []; } };
const guardarMiGasto = (id) => { try { const m = misGastos(); m.push(id); localStorage.setItem(MIS_GASTOS, JSON.stringify(m.slice(-50))); } catch (e) {} };

// Cuentas: total entre los que se quedan (redondeado o exacto, según Ajustes) y quién le pasa a quién
function cuentas() {
  const C = D.comida || [], G = D.gastos || [];
  const total = G.reduce((t, g) => t + (+g.monto || 0), 0), n = C.length;
  const cada = dividir(total, n, 'tercer');
  const puso = {}; G.forEach((g) => { puso[g.jugador_id] = (puso[g.jugador_id] || 0) + (+g.monto || 0); });
  const saldo = C.map((c) => ({ id: c.jugador_id, v: (puso[c.jugador_id] || 0) - cada }));
  const acreedores = saldo.filter((x) => x.v > 0).sort((a, b) => b.v - a.v).map((x) => ({ ...x }));
  const deudores = saldo.filter((x) => x.v < 0).sort((a, b) => a.v - b.v).map((x) => ({ id: x.id, v: -x.v }));
  const pasos = [];
  let ai = 0;
  deudores.forEach((d) => {
    while (d.v > 0 && ai < acreedores.length) {
      const a = acreedores[ai], m = Math.min(d.v, a.v);
      if (m > 0) pasos.push({ de: d.id, a: a.id, m });
      d.v -= m; a.v -= m;
      if (a.v <= 0) ai++;
    }
  });
  return { total, n, cada, puso, pasos, acreedores: saldo.filter((x) => x.v > 0) };
}

function tercerTiempo(admin) {
  const p = D.partido; if (!p) return '';
  const C = D.comida || [], G = D.gastos || [], yo = miJugador(), voy = yo && C.some((c) => c.jugador_id === yo.id), ab = comidaAbierta();
  const yoN = getYo().nombre || '', mios = misGastos(), k = cuentas();
  let h = `<section class="card" id="comida"><p class="emo" aria-hidden="true">🥩 🌭 🍖 🍺 🥃</p>
    <div class="ttop"><h2>Tercer tiempo</h2><span class="cuenta"><b>${C.length}</b> ${C.length === 1 ? 'se queda' : 'se quedan'}</span></div>
    ${tercerSusp() === 'no' ? '<p class="tt-aviso no">El partido se suspendió y el tercer tiempo también.</p>' : tercerSusp() === 'confirmar' ? '<p class="tt-aviso">El partido se suspendió. El tercer tiempo está a confirmar.</p>' : tercerSusp() === 'sigue' ? '<p class="tt-aviso si">El partido se suspendió, pero el tercer tiempo sigue en pie. Anotate si venís.</p>' : '<p class="hint" style="margin:0 0 12px">Después del partido. Anotate si te quedás a comer y tomar.</p>'}
    <datalist id="jlc">${activos().map((x) => `<option value="${esc(x.nombre)}"></option>`).join('')}</datalist>`;
  if (C.length) {
    h += admin && ab
      ? `<ul class="lista">${C.map((c) => `<li><span class="nm">${esc(nombre(c.jugador_id))}${amigoDe(c)}${lineaCelular(c.jugador_id, celulares())}</span><span class="acts"><button class="mini peligro" data-act="sacarComida" data-id="${c.jugador_id}">🗑️ Sacar</button></span></li>`).join('')}</ul>`
      : `<div class="chips izq">${C.map((c) => `<span class="pill${yo && yo.id === c.jugador_id ? ' me' : ''}">${esc(nombre(c.jugador_id))}${c.invitado_por ? ` <small>(amigo de ${esc(nombre(c.invitado_por))})</small>` : ''}</span>`).join('')}</div>`;
  } else {
    h += '<p class="empty">Todavía no se anotó nadie. Sé el primero en prender el fuego.</p>';
  }
  if (ab && !admin) h += yoN
    ? (voy
      ? `<button class="btn full ghost" style="margin-top:14px" data-act="noComo">No me quedo</button>`
      : `<button class="btn full" style="margin-top:14px" data-act="como">Me quedo a comer y tomar <span class="e" aria-hidden="true">🍖🍺</span></button>`)
    : `<form id="fComida" style="margin-top:14px"><input id="coYo" data-keep name="nombre" list="jlc" placeholder="Tu nombre" maxlength="30" autocomplete="off" aria-label="Tu nombre" required>
        <button class="btn full" style="margin-top:10px" type="submit">Me quedo a comer y tomar <span class="e" aria-hidden="true">🍖🍺</span></button></form>`;
  if (ab) h += `<form id="${admin ? 'fComidaAdm' : 'fSumaComida'}" class="row" style="margin-top:12px"><input id="${admin ? 'coNom' : 'coOtro'}" data-keep name="nombre" placeholder="¿Falta alguien? Escribí su nombre" maxlength="30" autocomplete="off" autocapitalize="words" aria-label="Nombre de quien falta"><button class="btn ghost" type="submit">Sumar</button></form>
    <p class="hint" style="margin-top:6px">${admin ? 'Podés poner cualquier nombre, aunque no se haya anotado nunca.' : 'Elegí un nombre del grupo. Si es alguien nuevo, pedile al organizador que lo agregue (o sumalo como amigo tuyo).'}</p>`;

  // Cuentas
  h += `<h3 class="sub" style="margin-top:22px">Cuentas 🧾</h3>`;
  if (G.length) {
    h += `<ul class="lista gastos">${G.map((g) => `<li><span class="nm"><b>${esc(nombre(g.jugador_id))}</b> puso <b>${pesos(g.monto)}</b>${g.detalle ? ` <small class="amigo">· ${esc(g.detalle)}</small>` : ''}</span>${ab && (admin || mios.includes(g.id)) ? `<span class="acts"><button class="btn sm warn" data-act="borrarGasto" data-id="${g.id}">Borrar</button></span>` : ''}</li>`).join('')}</ul>
      <div class="resumen"><div><span>Total</span><b>${pesos(k.total)}</b></div><div><span>Entre</span><b>${k.n}</b></div><div><span>Cada uno</span><b class="big">${pesos(k.cada)}</b></div></div>${admin ? selRedondeo('tercer') : ''}`;
    if (k.pasos.length) {
      h += `<p class="lbl" style="margin-top:12px">Quién le pasa a quién</p><ul class="lista pasos">${k.pasos.map((x) => `<li><span class="nm${yo && (yo.id === x.de || yo.id === x.a) ? ' mio' : ''}">${esc(nombre(x.de))} <span class="flecha">→</span> ${esc(nombre(x.a))}</span><b class="monto">${pesos(x.m)}</b></li>`).join('')}</ul>
        <p class="hint">Cada uno pone ${pesos(k.cada)}${redondeo('tercer') ? ' (redondeado)' : ''}. Los que compraron reciben la diferencia.</p>`;
    } else if (k.n) {
      h += '<p class="hint">Está todo parejo: nadie le debe a nadie.</p>';
    }
  } else {
    h += '<p class="hint" style="margin-top:0">Cargá lo que pusiste para las compras y la app divide entre todos los que se quedan.</p>';
  }
  if (C.length || G.length) h += `<p class="lbl" style="margin:16px 0 0">Mandar las cuentas al grupo</p><div class="dos tt-comp"><button class="btn sm" data-act="compartirTercer">📸 Imagen</button><a class="btn sm ghost" href="${esc(wa(mensajeTercer()))}" target="_blank" rel="noopener">💬 Texto</a></div>`;
  if (ab) h += `<form id="fGasto" class="gastoform">
      <div class="grid2"><label>¿Quién puso?<input name="pagador" id="gPag" data-keep list="jlc" maxlength="30" value="${esc(yoN)}" required autocomplete="off"></label>
      <label>Monto<input name="monto" id="gMonto" data-keep type="number" min="1" step="1" inputmode="numeric" placeholder="$" required></label></div>
      <label>En qué (opcional)<input name="detalle" id="gDet" data-keep maxlength="60" placeholder="Carne, fernet, hielo…"></label>
      <button class="btn full" type="submit">Agregar gasto</button></form>`;
  return h + '</section>';
}

function pagar(admin) {
  const p = D.partido, c = D.config, { tit } = grupos();
  if (!p) return '';
  const d = division(), pagaron = tit.filter((i) => i.pago).length;
  const edita = admin && (abierto() || (!D.esActual && D.reciente));
  let detalle = '';
  if (d.fijo) detalle = 'Monto fijo por persona.';
  else if (!d.auto) { const f = p.cupo - d.entre; detalle = f > 0 ? `Se divide entre ${d.entre}: ${f === 1 ? 'falta 1' : 'faltan ' + f}.` : `Se divide entre ${d.entre}.`; }
  const ICO = '<span class="pm-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10.5h18M7 15h3"/></svg></span>';
  if (!admin) return `<section class="card plata-mini" id="pagar">${ICO}<div class="pm-t"><b>${pesos(d.cu)} c/u</b><small>${pesos(p.precio)}${d.fijo ? '' : ` entre ${d.entre}`}${c.alias_pago ? ' · Alias ' + esc(c.alias_pago) : ''}</small></div>
    ${c.alias_pago ? `<button class="btn sm" data-act="copiar" data-txt="${esc(c.alias_pago)}">Copiar alias</button>` : ''}</section>`;
  const pc = tit.length ? Math.round((pagaron * 100) / tit.length) : 0;
  return `<section class="card plata-org" id="pagar"><div class="pm-fila">${ICO}<div class="pm-t"><b>${pesos(pagaron * d.cu)} <span>de ${pesos(p.precio)}</span></b><small>Pagaron ${pagaron} de ${tit.length} · ${pesos(d.cu)} c/u</small><span class="pm-bar"><i style="width:${pc}%"></i></span></div>
    ${tit.length && pagaron < tit.length ? `<a class="btn sm" href="${esc(wa(recordatorioPago()))}" target="_blank" rel="noopener">Recordar</a>` : ''}</div>
    <details class="pm-det" id="pagarDet"><summary>Precio, división y alias</summary>
    <div class="cobro"><span>${pesos(p.precio)}${d.fijo ? '' : ` entre ${d.entre}`}</span><span class="big">${pesos(d.cu)} c/u</span></div>
    ${admin && !d.fijo ? selRedondeo('cancha') : ''}
    ${detalle ? `<p class="hint">${detalle}</p>` : ''}
    ${c.alias_pago ? `<div class="alias"><span>Alias</span><code>${esc(c.alias_pago)}</code><button class="btn sm ghost" data-act="copiar" data-txt="${esc(c.alias_pago)}">Copiar alias</button></div>` : ''}
    ${admin ? `<form id="fPrecio" class="row precio-row"><label class="sr-only" for="pPrecio">Precio de la cancha</label><span class="lbl-in">Precio de la cancha $</span><input type="number" name="precio" id="pPrecio" data-keep min="0" step="500" inputmode="numeric" value="${p.precio}" required><button class="btn" type="submit">Cambiar</button></form>` : ''}
    ${edita ? `<div class="divrow"><span>Dividir entre</span><div class="stepper"><button data-act="entre" data-d="-1" aria-label="Uno menos">−</button><b>${d.entre}</b><button data-act="entre" data-d="1" aria-label="Uno más">+</button></div></div>
      <form id="fMonto" class="row"><input type="number" name="monto" id="mMonto" data-keep min="0" step="100" inputmode="numeric" placeholder="Monto fijo c/u" value="${d.fijo ? p.monto_cada : ''}" aria-label="Monto fijo por persona"><button class="btn" type="submit">Usar</button></form>
      ${d.auto ? '' : `<button class="link" data-act="divAuto">Volver a dividir entre el cupo (${p.cupo})</button>`}` : ''}
    </details></section>`;
}
// Mensaje para el grupo con los que todavía no pagaron
function recordatorioPago() {
  const p = D.partido, c = D.config, d = division(), F = grupos().tit.filter((i) => !i.pago).map((i) => nombre(i.jugador_id));
  return `💸 *Recordatorio de la cancha* · ${fechaLarga(p.fecha)}\n\nFaltan pagar: ${F.join(', ')}.\nSon *${pesos(d.cu)}* cada uno.${c.alias_pago ? `\nAlias: *${c.alias_pago}*` : ''}\n\nCuando transfieras, avisá en la app: ${urlPublica()}`;
}

function estadisticas(src) {   // src: las de un solo modo (partidos con amigos), si el grupo jugó de los dos tipos
  const yo = miJugador(), T = src ? src.total : D.totalJugados || 0;
  const rows = [...(src ? src.filas : D.stats)].map((s) => ({ ...s, jugados: +s.jugados, bajas: +s.bajas, no_fue: +s.no_fue, posibles: +s.posibles, ganados: +(s.ganados || 0), perdidos: +(s.perdidos || 0) }))
    .filter((s) => s.jugados || s.ganados || s.perdidos)
    .sort((a, b) => b.jugados - a.jugados || b.ganados - a.ganados || a.nombre.localeCompare(b.nombre, 'es'));
  if (!rows.length) return `<section class="card" id="stats"><h2>Estadísticas</h2><p class="empty">Todavía no se jugó ningún partido.</p></section>`;
  const th = (lg, sm, t, c = '') => `<th class="r ${c}" title="${t}"><span class="lg-only">${lg}</span><span class="sm-only" aria-label="${t}">${sm}</span></th>`;
  const n = (v) => v || '–', mvp = src ? Object.fromEntries(src.filas.map((f) => [f.id, +f.mvp || 0])) : mvpPorJugador();
  const pc = (s) => (T ? Math.min(100, Math.round((s.jugados * 100) / T)) : 0);
  const conPc = T >= 5;   // con pocos partidos, los porcentajes no dicen mucho
  const asis = (s) => conPc ? `<td class="r st-as"><b>${pc(s)}%</b><span class="st-bar"><i style="width:${pc(s)}%"></i></span></td>` : '';
  const hint = `Se ${T === 1 ? 'armó' : 'armaron'} <b>${T}</b> ${T === 1 ? 'partido' : 'partidos'}. ${conPc ? '<b>Asistencia</b>: cuántos jugó cada uno de todos esos partidos.' : 'Los porcentajes de asistencia aparecen desde el 5° partido.'}`;
  const ley = `J jugó · G ganó · P perdió · 🏅 veces MVP${conPc ? ` · Asist. sobre ${T} partidos` : ''}`;
  return `<section class="card" id="stats"><div class="ttop"><h2>📊 Estadísticas</h2><span class="cuenta"><b>${T}</b> ${T === 1 ? 'partido' : 'partidos'}</span></div>
    <p class="hint" style="margin:0 0 8px">${hint}</p>
    <table class="stats"><thead><tr><th>Jugador</th>${th('Jugó', 'J', 'Jugó')}${th('Ganó', 'G', 'Ganó')}${th('Perdió', 'P', 'Perdió')}${th('MVP', '🏅', 'Veces MVP')}${conPc ? th('Asistencia', 'Asist.', 'Asistencia sobre todos los partidos', 'st-ash') : ''}<th class="r hide-sm">Última</th></tr></thead><tbody>
    ${rows.map((s) => `<tr class="${yo && yo.id === s.id ? 'me' : ''}"><td><span class="st-nom">${esc(s.nombre)}${escuditos(s.id)}</span></td><td class="r st-j"><b>${s.jugados}</b><small>/${T}</small></td><td class="r gan">${n(s.ganados)}</td><td class="r">${n(s.perdidos)}</td><td class="r st-mvp">${mvp[s.id] ? `<b>${mvp[s.id]}</b>` : '–'}</td>${asis(s)}${src ? '' : `<td class="r hide-sm">${s.ultimo ? fechaCorta(s.ultimo) : '–'}</td>`}</tr>`).join('')}
    </tbody></table><p class="hint sm-only">${ley}</p></section>`;
}

// ---------- Estadísticas separadas: partidos con amigos y convocatorias ----------
async function cargarStatsM() {
  if (!API.statsModos) return;
  try { S.statsM = await API.statsModos(); } catch (e) { S.statsM = false; console.warn('stats_modos', e); }   // si la base todavía no tiene la actualización 43, queda la de siempre
  render();
}
function estadisticasModo() {
  if (S.statsM === undefined) { S.statsM = null; setTimeout(cargarStatsM, 0); }
  const M = S.statsM;
  if (!M || !M.convocatoria || !+M.convocatoria.total) return estadisticas();   // nunca hubo convocatorias: como siempre
  const hayA = +M.amigos.total > 0, ver = !hayA ? 'convocatoria' : (S.statsVer || M.modo);
  const op = [['amigos', '⚽ Con amigos', M.amigos.total], ['convocatoria', '🎽 Convocatorias', M.convocatoria.total]];
  const sel = hayA ? `<div class="st-modo" role="group" aria-label="Qué estadísticas ver">${op.map(([k, t, n]) => `<button type="button" class="${ver === k ? 'on' : ''}" data-act="statsVer" data-v="${k}" aria-pressed="${ver === k}">${t}<small>${n}</small></button>`).join('')}</div>` : '';
  return sel + (ver === 'amigos' ? estadisticas(M.amigos).replace('<h2>📊 Estadísticas</h2>', '<h2>📊 Partidos con amigos</h2>') : statsConv(M.convocatoria));
}
// Texto del resultado de un partido (amigos: qué equipo ganó; convocatoria: cómo le fue al equipo)
function resTxt(p, conGoles = true) {
  if (!p || !p.resultado) return '';
  const g = conGoles && p.goles_favor != null && p.goles_contra != null ? ` ${p.goles_favor} a ${p.goles_contra}` : '';
  if (p.resultado === 'ganamos') return '🏆 Ganamos' + g;
  if (p.resultado === 'perdimos') return '😔 Perdimos' + g;
  if (p.resultado === 'empate') return (p.goles_favor != null || p.modo === 'convocatoria' ? '🤝 Empatamos' : '🤝 Empataron') + g;
  return '🏆 Ganó ' + (p.resultado === 'a' ? 'Pecheras' : 'Sin pechera');
}
function statsConv(C) {
  const yo = miJugador(), E = C.equipo || {}, T = +C.total, con = (+E.g) + (+E.e) + (+E.p);
  const pts = con ? Math.round(((3 * E.g + +E.e) * 100) / (3 * con)) : null;
  const nom = esc(String(D.config.equipo || '').trim() || 'Tu equipo');
  const tipos = (C.tipos || []).map((t) => `<li><b>${esc(t.nombre)}</b><span>${t.pj} ${+t.pj === 1 ? 'partido' : 'partidos'}${(+t.g + +t.e + +t.p) ? ` · ${t.g}G ${t.e}E ${t.p}P` : ''}</span></li>`).join('');
  const filas = (C.filas || []).map((f) => { const fue = f.convocado ? Math.round(((+f.titular + +f.suplente) * 100) / f.convocado) : 0;
    return `<tr class="${yo && yo.id === f.id ? 'me' : ''}"><td><span class="st-nom">${esc(f.nombre)}${escuditos(f.id)}</span></td><td class="r st-j"><b>${f.convocado}</b></td><td class="r">${+f.titular || '–'}</td><td class="r">${+f.suplente || '–'}</td><td class="r st-mvp">${+f.mvp ? `<b>${f.mvp}</b>` : '–'}</td><td class="r st-as"><b>${fue}%</b><span class="st-bar"><i style="width:${fue}%"></i></span></td></tr>`; }).join('');
  const th = (lg, sm, t) => `<th class="r" title="${t}"><span class="lg-only">${lg}</span><span class="sm-only" aria-label="${t}">${sm}</span></th>`;
  return `<section class="card" id="statsConv"><div class="ttop"><h2>🛡️ ${nom}</h2><span class="cuenta"><b>${T}</b> ${T === 1 ? 'partido' : 'partidos'}</span></div>
    <div class="sc-k"><div><b>${E.g}</b><small>Ganados</small></div><div><b>${E.e}</b><small>Empates</small></div><div><b>${E.p}</b><small>Perdidos</small></div><div><b>${pts === null ? '–' : pts + '%'}</b><small>De los puntos</small></div></div>
    ${+E.con_goles ? `<p class="sc-gol">⚽ <b>${E.gf}</b> goles a favor · <b>${E.gc}</b> en contra <small>(en ${E.con_goles} ${+E.con_goles === 1 ? 'partido' : 'partidos'} con goles cargados)</small></p>` : ''}
    ${+E.sin ? `<p class="hint" style="margin:6px 0 0">${E.sin} ${+E.sin === 1 ? 'partido no tiene' : 'partidos no tienen'} el resultado cargado.</p>` : ''}
    ${tipos ? `<ul class="sc-tipos">${tipos}</ul>` : ''}</section>
  <section class="card" id="statsConvJ"><h2>👥 Los convocados</h2>
    <table class="stats"><thead><tr><th>Jugador</th>${th('Convocado', 'Conv.', 'Veces convocado')}${th('Titular', 'Tit.', 'Veces titular')}${th('Suplente', 'Sup.', 'Veces suplente')}${th('MVP', '🏅', 'Veces MVP')}${th('Fue', 'Fue', 'De las veces que lo convocaron, cuántas fue')}</tr></thead><tbody>${filas}</tbody></table>
    <p class="hint" style="margin:8px 0 0">Conv. convocado · Tit. titular · Sup. suplente · 🏅 veces MVP · Fue: de las veces que lo convocaron, cuántas fue (titular o suplente).</p></section>`;
}
// El organizador carga cómo salió la convocatoria
function resultadoConvCard() {
  const p = D.partido; if (!p || p.estado === 'cancelado' || window.inicioPartido(p) > window.ahoraAR()) return '';
  const r = p.resultado, op = [['ganamos', '🏆 Ganamos'], ['empate', '🤝 Empatamos'], ['perdimos', '😔 Perdimos']];
  return `<section class="card" id="resultado"><h2>Resultado</h2><p class="hint" style="margin:0 0 10px">Al terminar, cargá cómo salió. Se suma a las estadísticas del equipo.</p>
    <div class="share rc-op">${op.map(([k, l]) => `<button class="btn ${r === k ? '' : 'ghost'}" data-act="resConv" data-r="${k}" aria-pressed="${r === k}">${r === k ? '✓ ' : ''}${l}</button>`).join('')}</div>
    <form id="fResConv" class="rc-gol"><p class="lbl" style="margin:12px 0 6px">Goles (si querés)</p><div class="rc-gl">
      <label>${esc(String(D.config.equipo || '').trim() || 'Nosotros')}<input type="number" name="gf" min="0" max="99" inputmode="numeric" value="${p.goles_favor ?? ''}" data-keep></label>
      <span aria-hidden="true">a</span>
      <label>${esc(p.rival || 'Ellos')}<input type="number" name="gc" min="0" max="99" inputmode="numeric" value="${p.goles_contra ?? ''}" data-keep></label></div>
      <button class="btn sm ghost full" type="submit">Guardar goles</button></form>
    ${r ? '<button class="link" data-act="resConv" data-r="">Borrar resultado</button>' : ''}</section>`;
}

/* ---------- Editar y reiniciar estadísticas (solo el organizador) ---------- */
function statsAdmin() {
  const J = [...D.jugadores].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
  if (!J.length) return '';
  const sel = J.some((j) => j.id === S.statJ) ? S.statJ : J[0].id;
  const s = (D.stats || []).find((x) => x.id === sel) || {};
  const val = (k) => +(s[k] || 0), aj = +(s.aj_jugados || 0) || +(s.aj_ganados || 0) || +(s.aj_perdidos || 0);
  const desde = D.config.stats_desde;
  return `<section class="card" id="statsAdm"><h2>✏️ Editar estadísticas</h2>
    <p class="hint" style="margin:0 0 10px">Corregí lo que cuenta la app, por ejemplo partidos que se jugaron antes de usarla.</p>
    <form id="fStat"><label>Jugador<select id="statSel" name="jugador">${J.map((j) => `<option value="${j.id}" ${j.id === sel ? 'selected' : ''}>${esc(j.nombre)}</option>`).join('')}</select></label>
      <div class="grid3"><label>Jugó<input type="number" name="j" min="0" max="999" inputmode="numeric" value="${val('jugados')}" required></label>
      <label>Ganó<input type="number" name="g" min="0" max="999" inputmode="numeric" value="${val('ganados')}" required></label>
      <label>Perdió<input type="number" name="p" min="0" max="999" inputmode="numeric" value="${val('perdidos')}" required></label></div>
      ${aj ? `<p class="hint" style="margin:6px 0 0">Tiene cambios a mano. <button type="button" class="link" data-act="statSinAjuste" data-id="${sel}">Volver a lo que cuenta la app</button></p>` : ''}
      <button class="btn full" type="submit" style="margin-top:10px">Guardar</button></form>
    <div class="sep"></div>
    <h3 class="sub">🔄 Reiniciar</h3>
    <p class="hint" style="margin:0 0 10px">${desde ? `Ahora cuentan los partidos desde el <b>${esc(fechaLarga(desde).toLowerCase())}</b>.` : 'Ahora cuentan todos los partidos.'} Reiniciar pone todo en cero y cuenta desde hoy. No se borra nada: podés deshacerlo.</p>
    <div class="share"><button class="btn warn" data-act="reiniciarStats">Reiniciar estadísticas</button>${desde ? '<button class="btn ghost" data-act="statsTodo">Volver a contar todos los partidos</button>' : ''}</div></section>`;
}

/* ---------- Vista de los jugadores ---------- */
async function sumarmeComida(n) {
  try { const r = await API.comer(n, true, claveDe(n), miDispositivo()); setYo(n, (r && r.clave) || claveDe(n)); await registrar(n, 'come'); } catch (e) { toast('Quedaste anotado para jugar, pero no se pudo sumar al tercer tiempo: ' + e.message); }
}
// Explica cómo funciona el cupo y los suplentes (se muestra antes de anotarse)
function reglaCupo() {
  const p = D.partido, { tit, sup } = grupos(), lleno = tit.length >= p.cupo, faltan = p.cupo - tit.length;
  return lleno
    ? `<p class="regla lleno">🔁 <b>Ya son ${p.cupo}, cupo completo.</b> Si te anotás, quedás de <b>suplente N° ${sup.length + 1}</b>. Si alguien se baja, el primer suplente entra solo en su lugar (y en su equipo), y así en orden.</p>`
    : `<p class="regla">ℹ️ Juegan <b>${p.cupo}</b>${p.cupo % 2 === 0 ? `, ${p.cupo / 2} vs ${p.cupo / 2}` : ''} (${faltan === 1 ? 'falta 1' : 'faltan ' + faltan}). Al completarse se arman los equipos solos. Los que se anoten después quedan de <b>suplentes</b> y entran en orden si alguien se baja.</p>`;
}
const textoVoy = () => (grupos().tit.length >= D.partido.cupo ? 'Voy de suplente' : 'Voy');
function respuesta() {
  const p = D.partido;
  if (!abierto()) return `<p class="empty">${p.estado === 'cancelado' ? 'Este partido se suspendió.' : 'Este partido ya se jugó. Si todavía no pagaste la cancha, transferí ' + pesos(division().cu) + (D.config.alias_pago ? ' a ' + esc(D.config.alias_pago) : '') + '. Cuando el organizador abra el próximo, te vas a poder anotar acá.'}</p>`;
  const yoN = getYo().nombre, yo = miJugador(), ins = yo && D.inscripciones.find((i) => i.jugador_id === yo.id);
  if (!yoN) {
    if (!S.formVoy) return '';
    const voy = S.formVoy === 'voy';
    return `<section class="card" id="resp"><h2>${voy ? 'Anotate' : '¿Cómo te llamás?'}</h2>
      <form id="fResp"><input id="nom" data-keep name="nombre" list="jl" placeholder="Tu nombre" maxlength="30" autocomplete="off" aria-label="Tu nombre" required>
      ${voy ? pedirPos() : ''}
      <div class="dos"><button class="btn" type="submit" name="r" value="${voy ? 'voy' : 'no_voy'}">${voy ? textoVoy() : 'No voy'}</button><button class="btn ghost" type="button" data-act="voyNombre" data-r="">Cancelar</button></div></form>
      ${datalist()}${voy && !esConv() ? reglaCupo() : ''}<p class="hint">Poné tu nombre real: desde cada celular se anota una sola persona.</p></section>`;
  }
  const e = ins ? ins.estado : null;
  const textos = {
    anotado: `Estás anotado.${yo && equipoDe(yo.id) ? ` Jugás en <b>${equipoDe(yo.id)}</b>.` : ''}`,
    suplente: `Estás de <b>suplente N° ${grupos().sup.findIndex((i) => i.jugador_id === (yo && yo.id)) + 1}</b>. Si alguien se baja, entrás solo en su lugar, sin hacer nada. Los suplentes entran en el orden en que se anotaron.`,
    no_va: 'Dijiste que no vas.',
    bajado: 'Te bajaste de este partido.'
  };
  const confirmando = S.confirmar === 'bajarme';
  let botones;
  if (e === 'anotado' || e === 'suplente') {
    botones = `<button class="btn warn full" data-act="bajarme">${confirmando ? (e === 'anotado' ? '¿Seguro? Cuenta como baja' : '¿Seguro?') : 'Me bajo'}</button>`;
  } else {
    botones = `${pedirPos()}${comidaAbierta() ? '<label class="tt-check"><input type="checkbox" id="ttVoy" name="tercer" data-keep> 🍖🍺 Si voy, me quedo al tercer tiempo</label>' : ''}<div class="dos"><button class="btn" data-act="responder" data-r="voy">${textoVoy()}</button>${e === 'no_va' || e === 'bajado' ? '' : '<button class="btn ghost" data-act="responder" data-r="no_voy">No voy</button>'}</div>${reglaCupo()}`;
  }
  const juega = e === 'anotado' || e === 'suplente';
  const misAmigos = yo ? new Set([...D.inscripciones.filter((i) => i.invitado_por === yo.id), ...(D.comida || []).filter((c) => c.invitado_por === yo.id)].map((x) => x.jugador_id)).size : 0;
  const yaSumoAmigo = misAmigos >= 5, otroAmigo = misAmigos > 0 ? 'Agregar otro amigo' : 'Agregar amigo';
  const btnAmigo = (clase) => yaSumoAmigo ? '' : `<button class="btn ${clase}" data-act="amigoForm">${otroAmigo}</button>`;
  const formAmigo = `<form id="fAmigo" class="amigoform"><h3 class="sub" style="margin-top:4px">Agregar amigo</h3>
      <input id="amNom" data-keep name="amigo" placeholder="Nombre de tu amigo" maxlength="30" autocomplete="off" aria-label="Nombre de tu amigo" required>
      <div class="checks"><label><input type="checkbox" name="juega" id="amJuega" data-keep checked> Juega</label><label><input type="checkbox" name="come" id="amCome" data-keep> Se queda a comer y tomar</label></div>
      <div class="dos"><button class="btn" type="submit">Agregar</button><button class="btn ghost" type="button" data-act="amigoForm">Cancelar</button></div>
      <p class="hint">Podés sumar hasta 5 amigos, de a uno. Aparecen como amigos tuyos y solo vos o el organizador los pueden bajar.</p></form>`;
  const d = division(), alias = D.config.alias_pago, misIns = ins && ins.estado === 'anotado';
  const transferir = misIns && alias
    ? (ins.pago
      ? `<p class="paybox ok">Pago recibido. Gracias.</p>`
      : ins.aviso_pago
      ? `<div class="paybox avisado"><p class="pt">⏳ Avisaste que transferiste <b>${pesos(d.cu)}</b>.</p><p class="hint" style="margin:4px 0 8px">Cuando el organizador lo vea en Mercado Pago, te aparece "Pagó".</p><button class="link" data-act="avisoPago" data-s="0">No, todavía no transferí</button></div>`
      : `<div class="paybox"><p class="pt">Transferí <b>${pesos(d.cu)}</b> al alias</p><p class="pa"><code>${esc(alias)}</code></p>
          <div class="dos"><button class="btn" data-act="copiar" data-txt="${esc(alias)}">Copiar alias</button><button class="btn ghost" data-act="copiar" data-txt="${d.cu}">Copiar monto</button></div>
          <button class="btn full ok-btn" style="margin-top:10px" data-act="avisoPago" data-s="1">✅ Ya transferí</button>
          <p class="hint">Cancha ${pesos(D.partido.precio)} entre ${d.fijo ? 'todos' : d.entre}${d.fijo || !redondeo('cancha') ? '' : ', redondeado'}. El organizador marca cuando le llega.</p></div>`)
    : (e === 'suplente' && alias ? `<p class="hint" style="margin:-4px 0 10px">Si entrás, te toca transferir ${pesos(d.cu)} a ${esc(alias)}.</p>` : '');
  // El Voy / No voy y el tercer tiempo están arriba, en el recuadro del partido. Acá queda lo demás.
  if (!juega && !transferir) return S.amigoForm && !yaSumoAmigo ? `<section class="card" id="resp">${formAmigo}</section>`
    : `<p class="soy">Sos <b>${esc(yoN)}</b>${yaSumoAmigo ? '' : ` · <button class="link" data-act="amigoForm">${otroAmigo}</button>`} · <button class="link" data-act="noSoy">No soy ${esc(yoN)}</button></p>`;
  return `<section class="card" id="resp"><h2>${e === 'anotado' ? 'Estás anotado' : 'Sos suplente'}, ${esc(yoN)}</h2>
    ${e === 'suplente' ? `<p class="yo">${textos.suplente}</p>` : yo && equipoDe(yo.id) ? `<p class="yo ok">Jugás en <b>${equipoDe(yo.id)}</b>.</p>` : ''}${transferir}
    ${S.amigoForm && !yaSumoAmigo ? formAmigo : btnAmigo('ghost full')}
    ${yaSumoAmigo ? '<p class="hint">Ya sumaste 5 amigos. Si traés a alguien más, pedíselo al organizador.</p>' : ''}
    ${juega ? `<details class="mispos"${S.posAbierto ? ' open' : ''}><summary>${misPos().length ? posIco(misPos()) + ' Jugás de ' + esc(posNombres(misPos()).toLowerCase()) : '⚽ ¿De qué jugás?'} <span>Cambiar</span></summary>${elegirPos(misPos(), 'posMia')}<p class="pos-h">🔒 Solo lo ve el organizador, para armar equipos parejos.</p></details>` : ''}
    <button class="link" data-act="noSoy">No soy ${esc(yoN)}</button></section>`;
}

function amigos() {
  if (!abierto()) return '';
  const yoN = getYo().nombre, yo = miJugador();
  if (!yoN) return '';
  const ids = new Set();
  if (yo) {
    D.inscripciones.filter((i) => i.invitado_por === yo.id).forEach((i) => ids.add(i.jugador_id));
    (D.comida || []).filter((c) => c.invitado_por === yo.id).forEach((c) => ids.add(c.jugador_id));
  }
  const est = { anotado: 'Juega', suplente: 'Suplente', bajado: 'Se bajó', no_va: 'No juega' };
  const filas = [...ids].map((id) => {
    const i = D.inscripciones.find((x) => x.jugador_id === id), come = (D.comida || []).some((c) => c.jugador_id === id);
    const juega = i && (i.estado === 'anotado' || i.estado === 'suplente');
    return `<li><span class="nm">${esc(nombre(id))} <small class="amigo">${i ? est[i.estado] : 'No juega'}${come ? ' · come' : ''}</small></span><span class="acts">
      <button class="btn sm ${juega ? 'warn' : 'ghost'}" data-act="amigo" data-id="${id}" data-a="${juega ? 'no_voy' : 'voy'}">${juega ? 'Bajar' : 'Que juegue'}</button>
      <button class="btn sm ghost" data-act="amigo" data-id="${id}" data-a="${come ? 'no_come' : 'come'}">${come ? 'No come' : 'Que coma'}</button></span></li>`;
  }).join('');
  if (!filas) return '';
  return `<section class="card" id="amigos"><h2>Tus amigos</h2><ul class="lista">${filas}</ul>
    <p class="hint">Solo vos o el organizador los pueden bajar.</p></section>`;
}

// Qué votó yo en una encuesta: por este celular o, si no, por mi nombre (por si cambié de celular o de navegador)
function miVotoEnc(e) {
  const mis = (D.mis && D.mis.votos) || {}, m = mis[e.id] ?? mis[String(e.id)];
  if (m !== undefined) return m;
  const yo = miJugador(), v = yo && (D.votos || []).find((x) => x.encuesta_id === e.id && x.jugador_id === yo.id);
  return v ? v.opcion : undefined;
}
// Aviso al entrar: encuestas abiertas en las que todavía no voté
function encuestasSinVotar() {
  return (D.encuestas || []).filter((e) => !e.cerrada && miVotoEnc(e) === undefined);
}
function avisoEncuesta() {
  const L = encuestasSinVotar();
  if (!L.length || S.encOculta) return '';
  const e = L[0];
  return `<div class="wrap avisos"><div class="aviso-enc"><button class="ae-ir" data-act="irEncuesta" data-e="${e.id}"><span class="ae-ico" aria-hidden="true">📊</span>
    <span class="ae-tx"><b>${L.length === 1 ? 'Hay una encuesta para votar' : 'Hay ' + L.length + ' encuestas para votar'}</b><small>${esc(e.pregunta)}</small></span><span class="ae-v" aria-hidden="true">›</span></button>
    <button class="ae-x" data-act="encOcultar" aria-label="Cerrar aviso">✕</button></div></div>`;
}

// Aviso al entrar: ya se jugó el partido y este jugador todavía no votó al MVP
const mvpOcultoKey = (pid) => 'futbol-mvp-oculto-' + pid;
const PEDIDO = 'futbol-pedido' + SUF;
const getPedido = () => { try { return localStorage.getItem(PEDIDO) || ''; } catch (e) { return ''; } };
const setPedido = (n) => { try { if (n) localStorage.setItem(PEDIDO, n); else localStorage.removeItem(PEDIDO); } catch (e) {} };
// Mientras espera que el organizador acepte este celular, se fija en cada actualización si ya lo aceptó
async function revisarPedido() {
  const n = getPedido(); if (!n || !API || !API.quienSoy || esAdminVista()) return;
  const q = await API.quienSoy(miDispositivo()).catch(() => null);
  if (q && igualNom(q, n)) { setPedido(''); setYo(q, claveDe(q)); S.mvpBloq = null; S.mvpPedido = false; render(); toast(`¡El organizador te aceptó, ${q}! Ya podés votar.`); }
}
function avisoMvp() {
  const p = mvpEnJuego(); if (!p || !mvpAbierto(p)) return '';
  const yo = miJugador(); if (!yo || !jugaronMvp(p).includes(yo.id) || miVotoMvp(p.id, yo.id)) return '';
  try { if (localStorage.getItem(mvpOcultoKey(p.id))) return ''; } catch (e) { /* sin almacenamiento */ }
  return `<div class="wrap avisos"><div class="aviso-enc aviso-mvp"><button class="ae-ir" data-act="irMvp"><span class="ae-ico" aria-hidden="true">🏅</span>
    <span class="ae-tx"><b>¡Votá al MVP del partido!</b><small>¿Quién fue el mejor? Tenés hasta ${mvpCierreTxt(p)}.</small></span><span class="ae-v" aria-hidden="true">›</span></button>
    <button class="ae-x" data-act="mvpOcultar" aria-label="Cerrar aviso">✕</button></div></div>`;
}

// Página de los jugadores: una pantalla por botón de la barra de abajo
const TABS_J = [['partido', 'Partido'], ['equipos', 'Equipos'], ['tercer', 'Tercer tiempo'], ['stats', 'Estadísticas'], ['historial', 'Historial']];
function vPublica() {
  const t = TABS_J.some(([k]) => k === S.tabJ) ? S.tabJ : 'partido';
  const vacio = (txt) => `<section class="card"><p class="empty" style="margin:0">${txt}</p></section>`;
  const sinPartido = 'Todavía no hay partido abierto. Cuando el organizador abra el próximo, lo vas a ver acá.';
  let cuerpo;
  if (t === 'partido') {
    cuerpo = (limpio()
      ? `<p class="empty">${D.partido ? 'El último partido ya se jugó. ¡Gracias por venir!' : 'Todavía no hay partido.'} Cuando el organizador abra el próximo, vas a poder anotarte acá.</p>${cumplesSemana()}${mvpAnteriorCard()}${charlaCard(false)}${lugar(false)}${encuestasJ()}${cumpleanosLista()}${sugerir()}`
      : esConv() ? cumplesSemana() + (convAbierta() && !getYo().nombre && S.formVoy ? respuesta() : '')
        + sector('partido', 'La convocatoria', [fila(convocadosLista(), 'lista', 'Convocados', '', true), fila(formacion(false), 'cancha', 'Formación'), fila(climaPublico(), 'clima', 'Clima a la hora')])
        + pagar(false) + sectoresAbajo()
      : cumplesSemana() + respArriba()
        + sector('partido', 'El partido', [respFila(), fila(lista(false), 'lista', 'Lista y equipos', cuentaLista()), fila(climaPublico(), 'clima', 'Clima a la hora'), fila(amigos(), 'amigos', 'Traer un amigo')])
        + pagar(false) + sectoresAbajo());
  } else if (t === 'equipos') {
    cuerpo = limpio() ? vacio(sinPartido) : esConv() ? (formacion(false) || vacio('El organizador todavía no armó la formación. Cuando esté, la vas a ver acá.'))
      : (formacion(false) || equipos(false) || vacio(sinPartido));
  } else if (t === 'tercer') {
    cuerpo = (!limpio() && tercerTiempo(false)) || (D.partido && comidaAbierta() && tercerTiempo(false)) || vacio(sinPartido);
  } else if (t === 'stats') {
    cuerpo = (botonResumen() + estadisticasModo() + tarjetasGrupo(false)) || vacio('Todavía no hay estadísticas.');
  } else {
    const todos = S.histTodos; S.histTodos = true;
    cuerpo = historialSeccion() || vacio('Todavía no hay partidos anteriores.');
    S.histTodos = todos;
  }
  // El aviso de encuesta va arriba de todo, justo debajo del nombre del grupo
  const nav = navGrupo(), arriba = t === 'partido' ? cabecera(true) : nav;
  const sinNav = arriba.startsWith(nav) ? arriba.slice(nav.length) : arriba;
  return (arriba.startsWith(nav) ? nav : '') + (avisoRespuesta() + avisoMvp() + avisoEncuesta()).split('</div></div><div class="wrap avisos">').join('</div>') + (t === 'partido' && (regaloCard() || avisoResumen() || avisoSobre()) ? `<div class="wrap wr-arriba">${regaloCard()}${avisoSobre()}${avisoResumen()}</div>` : '') + sinNav + `<div class="wrap">${cuerpo}</div>` + pie(false)
    + `<nav class="tabbar t5" aria-label="Secciones">${TABS_J.map(([k, l]) => `<button data-act="tabJ" data-t="${k}" aria-pressed="${t === k}">${ICONOS[k]}<span>${l}</span></button>`).join('')}</nav>`;
}

const pie = (admin) => (admin ? '<footer><a href="#jugadores">Ver la página de los jugadores</a></footer>' : '<footer></footer>');

/* ---------- Íconos 3D del resumen (dibujados, sin emojis) ---------- */
const I3D = (() => {
  const sombra = (cx = 60, cy = 110, rx = 36) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="6" fill="#000" opacity=".28" filter="url(#ib)"/>`;
  const base = (id, defs, cuerpo) => `<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true"><defs>
    <filter id="ib" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>${defs}</defs>${cuerpo}</svg>`;
  const oro = (id) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".35" stop-color="#ffd23f"/><stop offset=".7" stop-color="#f2a900"/><stop offset="1" stop-color="#b86e00"/></linearGradient>`;
  return {
    pelota: base('p', `<radialGradient id="pb" cx=".35" cy=".3" r=".75"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#eef1f6"/><stop offset="1" stop-color="#9aa3b5"/></radialGradient>
      <radialGradient id="pn" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#4a4f5c"/><stop offset="1" stop-color="#0d0f14"/></radialGradient>
      <radialGradient id="ps" cx=".38" cy=".32" r=".78"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#1b2033" stop-opacity=".45"/></radialGradient>
      <clipPath id="pc"><circle cx="60" cy="56" r="44"/></clipPath>`,
      `${sombra(60, 108, 34)}<circle cx="60" cy="56" r="44" fill="url(#pb)"/>
      <g clip-path="url(#pc)" fill="url(#pn)">
        <path d="M60 38 L77 50 L70 70 L50 70 L43 50 Z"/>
        <path d="M60 12 L72 18 L70 30 L60 34 L50 30 L48 18 Z"/><path d="M98 44 L104 58 L96 70 L84 64 L84 50 L92 44 Z"/>
        <path d="M22 44 L28 44 L36 50 L36 64 L24 70 L16 58 Z"/><path d="M84 88 L80 100 L66 104 L64 92 L74 82 Z"/><path d="M36 88 L46 82 L56 92 L54 104 L40 100 Z"/>
      </g>
      <circle cx="60" cy="56" r="44" fill="url(#ps)"/>
      <ellipse cx="38" cy="30" rx="11" ry="6" fill="#fff" opacity=".75" transform="rotate(-35 38 30)"/>`),
    copa: base('c', `${oro('cg')}<linearGradient id="cb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7a4a2a"/><stop offset="1" stop-color="#3b2214"/></linearGradient>
      <linearGradient id="cs" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#c98a00"/><stop offset=".5" stop-color="#ffe066"/><stop offset="1" stop-color="#a86400"/></linearGradient>`,
      `${sombra(60, 110, 30)}
      <path d="M30 22 C10 22 10 52 36 56" fill="none" stroke="url(#cg)" stroke-width="7" stroke-linecap="round"/>
      <path d="M90 22 C110 22 110 52 84 56" fill="none" stroke="url(#cg)" stroke-width="7" stroke-linecap="round"/>
      <path d="M28 14 H92 V30 C92 54 78 68 60 68 C42 68 28 54 28 30 Z" fill="url(#cg)"/>
      <ellipse cx="60" cy="14" rx="32" ry="6" fill="#ffeaa0"/><ellipse cx="60" cy="14.5" rx="27" ry="3.8" fill="#d99600"/>
      <path d="M53 66 H67 L65 82 H55 Z" fill="url(#cs)"/><ellipse cx="60" cy="84" rx="14" ry="4" fill="url(#cs)"/>
      <path d="M38 88 H82 L86 104 H34 Z" fill="url(#cb)"/><rect x="34" y="102" width="52" height="5" rx="2" fill="#2a170d"/>
      <rect x="48" y="92" width="24" height="7" rx="1.5" fill="url(#cg)"/>
      <path d="M38 22 C38 44 46 56 56 60" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".55"/>
      <path d="M60 30 l4 8 9 1 -7 6 2 9 -8 -5 -8 5 2 -9 -7 -6 9 -1 z" fill="#fff6c4" opacity=".9"/>`),
    medalla: base('m', `${oro('mg')}<linearGradient id="mr1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4f7dff"/><stop offset="1" stop-color="#1f3fbf"/></linearGradient>
      <linearGradient id="mr2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5a6e"/><stop offset="1" stop-color="#c0142c"/></linearGradient>
      <radialGradient id="mi" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#ffe680"/><stop offset="1" stop-color="#e09a00"/></radialGradient>`,
      `${sombra(60, 112, 26)}
      <path d="M34 4 H54 L66 46 H48 Z" fill="url(#mr1)"/><path d="M86 4 H66 L54 46 H72 Z" fill="url(#mr2)"/>
      <path d="M34 4 H54 L56 12 H37 Z" fill="#fff" opacity=".25"/>
      <circle cx="60" cy="74" r="32" fill="url(#mg)"/><circle cx="60" cy="74" r="24" fill="url(#mi)" stroke="#b97800" stroke-width="2"/>
      <path d="M60 58 l5 10 11 1.5 -8 7.5 2 11 -10 -5.5 -10 5.5 2 -11 -8 -7.5 11 -1.5 z" fill="#fff4c2" stroke="#c98a00" stroke-width="1.2"/>
      <ellipse cx="48" cy="60" rx="10" ry="6" fill="#fff" opacity=".5" transform="rotate(-35 48 60)"/>`),
    calendario: base('k', `<linearGradient id="kr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff6b6b"/><stop offset="1" stop-color="#d7263d"/></linearGradient>
      <linearGradient id="kw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#dfe4ee"/></linearGradient>`,
      `${sombra(62, 110, 38)}
      <rect x="22" y="26" width="82" height="80" rx="14" fill="#b9c1d1"/>
      <rect x="18" y="20" width="82" height="82" rx="14" fill="url(#kw)"/>
      <path d="M18 34 a14 14 0 0 1 14 -14 h54 a14 14 0 0 1 14 14 v12 h-82 z" fill="url(#kr)"/>
      <rect x="34" y="10" width="8" height="20" rx="4" fill="#8a93a6"/><rect x="76" y="10" width="8" height="20" rx="4" fill="#8a93a6"/>
      <g fill="#c7cede">${[0, 1, 2, 3].map((c) => [0, 1, 2].map((r) => `<rect x="${28 + c * 17}" y="${54 + r * 14}" width="11" height="9" rx="3"/>`).join('')).join('')}</g>
      <rect x="62" y="68" width="11" height="9" rx="3" fill="#2fbf71"/>
      <path d="M24 30 C30 24 50 22 70 24" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".45" fill="none"/>`),
    asado: base('a', `<radialGradient id="am" cx=".4" cy=".35" r=".8"><stop offset="0" stop-color="#d0743a"/><stop offset=".6" stop-color="#9b3f17"/><stop offset="1" stop-color="#5c210a"/></radialGradient>
      <linearGradient id="ah" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffaf0"/><stop offset="1" stop-color="#d9cdb8"/></linearGradient>`,
      `${sombra(60, 110, 34)}
      <path d="M70 70 L92 92" stroke="url(#ah)" stroke-width="12" stroke-linecap="round"/>
      <circle cx="96" cy="88" r="8" fill="url(#ah)"/><circle cx="88" cy="97" r="8" fill="url(#ah)"/>
      <path d="M30 26 C52 8 86 22 84 52 C82 76 58 84 40 76 C20 68 12 42 30 26 Z" fill="url(#am)"/>
      <g stroke="#3a1405" stroke-width="5" stroke-linecap="round" opacity=".55"><path d="M34 40 L62 30"/><path d="M32 54 L72 40"/><path d="M40 66 L76 54"/></g>
      <path d="M34 30 C44 20 60 18 70 22" stroke="#ffd2a8" stroke-width="5" stroke-linecap="round" opacity=".6" fill="none"/>`),
    pecheras: base('v', `<linearGradient id="va" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4ff6e"/><stop offset="1" stop-color="#a8c400"/></linearGradient>
      <linearGradient id="vb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#c9d0dc"/></linearGradient>`,
      `${sombra(60, 110, 44)}
      <g transform="translate(6 18) rotate(-8 30 40)"><path d="M14 10 L26 4 C28 10 36 10 38 4 L50 10 L58 26 L48 30 L48 76 H16 L16 30 L6 26 Z" fill="url(#vb)" stroke="#9aa3b5" stroke-width="1.5"/>
        <path d="M18 34 V70" stroke="#fff" stroke-width="4" opacity=".7"/></g>
      <g transform="translate(52 14) rotate(8 30 40)"><path d="M12 12 L24 4 C27 14 37 14 40 4 L52 12 C46 20 46 30 52 36 L52 80 H12 L12 36 C18 30 18 20 12 12 Z" fill="url(#va)" stroke="#7e9300" stroke-width="1.5"/>
        <path d="M24 4 C27 14 37 14 40 4" fill="none" stroke="#5e6e00" stroke-width="3.5" stroke-linecap="round"/><rect x="14" y="40" width="36" height="6" fill="#ff8a00" opacity=".85"/>
        <path d="M19 18 V70" stroke="#fff" stroke-width="4" opacity=".55"/></g>`),
    estrella: base('e', `${oro('eg')}<linearGradient id="ed" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e09a00"/><stop offset="1" stop-color="#8a5200"/></linearGradient>`,
      `${sombra(60, 110, 32)}
      <path d="M60 10 l14 30 32 4 -24 22 6 32 -28 -16 -28 16 6 -32 -24 -22 32 -4 z" fill="url(#ed)" transform="translate(0 4)"/>
      <path d="M60 10 l14 30 32 4 -24 22 6 32 -28 -16 -28 16 6 -32 -24 -22 32 -4 z" fill="url(#eg)"/>
      <path d="M60 22 l9 20 21 3 -16 14 4 21 -18 -10 z" fill="#fff" opacity=".28"/>
      <ellipse cx="50" cy="36" rx="8" ry="5" fill="#fff" opacity=".7" transform="rotate(-30 50 36)"/>`),
    regalo: base('g', `<linearGradient id="gb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5fa2"/><stop offset="1" stop-color="#b3125a"/></linearGradient>
      <linearGradient id="gt" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff86b9"/><stop offset="1" stop-color="#e0337c"/></linearGradient>
      ${oro('gr')}`,
      `${sombra(60, 110, 40)}
      <rect x="22" y="50" width="76" height="56" rx="8" fill="url(#gb)"/><rect x="16" y="38" width="88" height="20" rx="7" fill="url(#gt)"/>
      <rect x="53" y="38" width="14" height="68" fill="url(#gr)"/>
      <path d="M60 38 C44 18 22 26 34 36 C40 40 52 40 60 38 Z" fill="url(#gr)"/><path d="M60 38 C76 18 98 26 86 36 C80 40 68 40 60 38 Z" fill="url(#gr)"/>
      <path d="M26 56 V98" stroke="#fff" stroke-width="5" opacity=".35" stroke-linecap="round"/>`),
    jugadores: base('j', `<radialGradient id="jh" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#ffd9b8"/><stop offset="1" stop-color="#c98a5e"/></radialGradient>
      <linearGradient id="j1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5ad1ff"/><stop offset="1" stop-color="#1673d6"/></linearGradient>
      <linearGradient id="j2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7df0b0"/><stop offset="1" stop-color="#14a35c"/></linearGradient>`,
      `${sombra(60, 110, 44)}
      <circle cx="38" cy="38" r="14" fill="url(#jh)"/><path d="M14 100 C14 70 26 58 38 58 C50 58 62 70 62 100 Z" fill="url(#j2)"/>
      <circle cx="80" cy="34" r="16" fill="url(#jh)"/><path d="M52 104 C52 70 66 56 80 56 C94 56 108 70 108 104 Z" fill="url(#j1)"/>
      <ellipse cx="74" cy="28" rx="5" ry="3" fill="#fff" opacity=".6"/><ellipse cx="33" cy="33" rx="4" ry="2.5" fill="#fff" opacity=".6"/>`)
  };
})();
// El ícono como imagen (para dibujarlo en la imagen para compartir)
const i3dImg = (k) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(I3D[k]); });

/* ---------- Resumen del año (tipo "Wrapped") ---------- */
const MESES_RES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const anioResumen = () => +window.hoyAR().slice(0, 4);
function botonResumen(chico) {
  if (!D || !(D.totalJugados > 0) || !enVentanaResumen()) return '';
  const a = anioResumen();
  return `<button class="wr-boton${chico ? ' chico' : ''}" data-act="resumen"><span class="wr-b-ico" aria-hidden="true">${I3D.regalo}</span><span class="wr-b-tx"><b>El ${a} del grupo en números</b><small>Partidos, cracks, MVP y tus números. Hasta el 31 de diciembre</small></span><span aria-hidden="true">›</span></button>`;
}
// En diciembre y enero, un acceso también en la pestaña Partido
const MesCap = (m) => MESES_RES[m - 1][0].toUpperCase() + MESES_RES[m - 1].slice(1);
// El resumen del año está disponible una vez por año: del 20 al 31 de diciembre
const enVentanaResumen = () => window.hoyAR().slice(5) >= '12-20';
function avisoResumen() {
  if (!D || !(D.totalJugados > 0) || !enVentanaResumen()) return '';
  const a = anioResumen();
  return `<button class="wr-boton wr-listo" data-act="resumen" data-anio="${a}"><span class="wr-b-ico" aria-hidden="true">${I3D.regalo}</span>
    <span class="wr-b-tx"><b>¡Ya está el resumen del ${a}!</b><small>Miralo y compartilo con el grupo. Disponible hasta el 31 de diciembre</small></span><span aria-hidden="true">›</span></button>`;
}
// Los empatados en el primer puesto, y el resto (hasta 5 en total) con su puesto
const wrLideres = (L) => (L || []).filter((x) => x.n === L[0].n);
const wrResto = (L) => { const a = wrLideres(L).length; return (L || []).slice(a, Math.max(a, 5)).map((x) => ({ ...x, pos: L.filter((o) => o.n > x.n).length + 1 })); };
const wrNoms = (L) => { const A = wrLideres(L); return A.length === 1 ? `<p class="wr-nom">${esc(A[0].nombre)}</p>`
  : `<p class="wr-noms n${Math.min(A.length, 6)}">${A.map((x) => `<span>${esc(x.nombre)}</span>`).join('')}</p>`; };
const wrTitAsis = (R) => { const v = wrLideres(R.asistencia).length > 1, todos = R.asistencia[0].n === R.partidos;
  return todos ? (v ? 'Los que nunca faltaron' : 'El que nunca faltó') : (v ? 'Los que más vinieron' : 'El que más vino'); };
const wrProm = (R) => R.partidos ? Math.round(R.presencias / R.partidos) : 0;
const WR_COLORES = [['#ff3cac', '#784ba0', '#2b86c5'], ['#f83600', '#f97d00'], ['#00c6fb', '#005bea'], ['#8e2de2', '#4a00e0'], ['#0f9b8e', '#1fb86a'],
  ['#ee0979', '#ff6a00'], ['#fc466b', '#3f5efb'], ['#ff512f', '#dd2476'], ['#0f0c29', '#302b63', '#24243e']];
const wrGrad = (k, ang = 160) => `linear-gradient(${ang}deg,${WR_COLORES[k % WR_COLORES.length].join(',')})`;
function wrSlides(R) {
  const g = esc(nombreVista()), S2 = [], top = (L, u) => { const T = wrResto(L); return T.length ? `<ol class="wr-top">${T.map((x) => `<li><span>${x.pos}</span>${esc(x.nombre)}<b>${x.n} ${x.n === 1 ? u[0] : u[1]}</b></li>`).join('')}</ol>` : ''; };
  const varios = (L) => wrLideres(L).length > 1, M = R.mesR, del = M ? 'del mes' : 'del año';
  S2.push(`<div class="wr-i3">${I3D.pelota}</div><p class="wr-k">${g}${M ? ' · ' + R.anio : ''}</p><p class="wr-mega${M ? ' mes' : ''}">${M ? MesCap(M) : R.anio}</p><p class="wr-t">Así fue ${M ? 'el mes' : 'el año'}<br>en la cancha</p><p class="wr-s">Tocá para seguir ›</p>`);
  S2.push(`<div class="wr-i3">${I3D.jugadores}</div><p class="wr-k">${M ? 'Este mes' : 'Este año'}</p><p class="wr-t">jugamos</p><p class="wr-mega">${R.partidos}</p><p class="wr-t">${R.partidos === 1 ? 'partido' : 'partidos'}</p>
    <p class="wr-s">Pasaron <b>${R.jugadores}</b> jugadores distintos y fuimos <b>${wrProm(R)}</b> por partido, en promedio.</p>`);
  if ((R.asistencia || []).length) { const A = R.asistencia, v = varios(A), todos = A[0].n === R.partidos;
    S2.push(`<div class="wr-i3">${I3D.calendario}</div><p class="wr-k">${wrTitAsis(R)}</p>${wrNoms(A)}
    <p class="wr-s">${v ? 'Vinieron' : 'Vino'} a <b>${A[0].n}</b> de ${R.partidos} partidos${todos ? '. ¡A todos!' : ''}</p>${top(A, ['partido', 'partidos'])}`); }
  if ((R.mvp || []).length) { const M = R.mvp, v = varios(M);
    S2.push(`<div class="wr-i3">${I3D.medalla}</div><p class="wr-k">${v ? 'Los cracks ' + del : 'El crack ' + del}</p>${wrNoms(M)}
    <p class="wr-s">${v ? 'Fueron' : 'Fue'} MVP <b>${M[0].n} ${M[0].n === 1 ? 'vez' : 'veces'}</b>${v ? ' cada uno' : ''}</p>${top(M, ['vez', 'veces'])}`); }
  if ((R.ganadores || []).length) { const G = R.ganadores, v = varios(G);
    S2.push(`<div class="wr-i3">${I3D.copa}</div><p class="wr-k">${v ? 'Los que más ganaron' : 'El que más ganó'}</p>${wrNoms(G)}
    <p class="wr-s"><b>${G[0].n}</b> ${G[0].n === 1 ? 'victoria' : 'victorias'}${v ? ' cada uno' : ''}</p>${top(G, ['victoria', 'victorias'])}`); }
  if (R.pecheras + R.sinPechera + R.empates > 0) {
    const gan = R.pecheras > R.sinPechera ? 'Ganaron las pecheras' : R.sinPechera > R.pecheras ? 'Ganaron los sin pechera' : 'Empate técnico';
    S2.push(`<div class="wr-i3">${I3D.pecheras}</div><p class="wr-k">El clásico de todos los partidos</p><div class="wr-vs"><span><b>${R.pecheras}</b>Pecheras</span><i>vs</i><span><b>${R.sinPechera}</b>Sin pechera</span></div>
      <p class="wr-s">${R.empates ? `Y ${R.empates} ${R.empates === 1 ? 'empate' : 'empates'}. ` : ''}<b>${gan}</b></p>`);
  }
  if (R.asados || (R.mes && !M)) S2.push(`<p class="wr-k">Y después del partido…</p>${R.asados ? `<div class="wr-i3">${I3D.asado}</div><p class="wr-mega">${R.asados}</p><p class="wr-t">${R.asados === 1 ? 'tercer tiempo' : 'tercer tiempos'}</p><p class="wr-s">Con <b>${R.comensales}</b> por mesa, en promedio.</p>` : ''}
    ${R.mes && !M ? `<p class="wr-s">El mes más futbolero fue <b>${MESES_RES[R.mes - 1]}</b>, con ${R.mesPartidos} ${R.mesPartidos === 1 ? 'partido' : 'partidos'}.</p>` : ''}`);
  const Y = R.yo;
  if (Y && Y.jugados) S2.push(`<div class="wr-i3">${I3D.estrella}</div><p class="wr-k">Tu ${M ? MESES_RES[M - 1] : R.anio}, ${esc(String(Y.nombre).split(/\s+/)[0])}</p><div class="wr-grid">
      <span><b>${Y.jugados}</b>${Y.jugados === 1 ? 'partido' : 'partidos'}</span><span><b>${Y.ganados}</b>${Y.ganados === 1 ? 'ganado' : 'ganados'}</span>
      <span><b>${Y.perdidos}</b>${Y.perdidos === 1 ? 'perdido' : 'perdidos'}</span><span><b>${Y.mvp}</b>${Y.mvp === 1 ? 'vez MVP' : 'veces MVP'}</span></div>
    <p class="wr-s">Fuiste el <b>#${Y.puesto}</b> en asistencia de ${R.jugadores}${Y.companero ? `, y con <b>${esc(Y.companero)}</b> compartiste equipo ${Y.companeroVeces} ${Y.companeroVeces === 1 ? 'vez' : 'veces'}` : ''}.</p>`);
  S2.push(`<div class="wr-i3">${I3D.pelota}</div><p class="wr-t">¡Gracias por ${M ? 'otro mes' : 'un año'}<br>de fútbol con amigos!</p><p class="wr-s">Nos vemos en la cancha en ${M ? MESES_RES[M % 12] : R.anio + 1}.</p>
    <div class="wr-acc"><button class="wr-btn" data-wr="compartir">Compartir el resumen</button><button class="wr-btn ghost" data-wr="otra">Ver de nuevo</button></div>`);
  return S2;
}
async function abrirResumen(per = { anio: anioResumen(), mes: null }) {
  const fondo = document.createElement('div'); fondo.className = 'wr-fondo'; fondo.setAttribute('role', 'dialog'); fondo.setAttribute('aria-label', 'Resumen del año');
  fondo.innerHTML = `<div class="wr-slide" style="background:${wrGrad(0)}"><div class="wr-in"><p class="wr-t">Armando el resumen…</p></div></div>`;
  document.body.appendChild(fondo); document.body.classList.add('rc-abierto');
  let R;
  try { R = await API.resumen(per.anio, per.mes); if (R) R.mesR = per.mes || null; } catch (e) { fondo.remove(); document.body.classList.remove('rc-abierto'); toast(e.message || 'No se pudo armar el resumen'); return; }
  if (!R || !R.partidos) { fondo.remove(); document.body.classList.remove('rc-abierto'); toast(per.mes ? `Todavía no hay partidos jugados en ${MESES_RES[per.mes - 1]}` : 'Todavía no hay partidos jugados este año'); return; }
  const SL = wrSlides(R); let k = 0, t = null;
  const pintar = () => {
    clearTimeout(t);
    fondo.innerHTML = `<div class="wr-barras">${SL.map((_, i) => `<i class="${i < k ? 'lleno' : i === k ? 'va' : ''}"></i>`).join('')}</div>
      <button class="wr-x" data-wr="cerrar" aria-label="Cerrar">✕</button>
      <div class="wr-slide" style="background:${wrGrad(k)}"><span class="wr-blob a"></span><span class="wr-blob b"></span><div class="wr-in">${SL[k]}</div></div>`;
    if (k < SL.length - 1) t = setTimeout(() => { k++; pintar(); }, 6500);
  };
  const cerrar = () => { clearTimeout(t); fondo.remove(); document.body.classList.remove('rc-abierto'); document.removeEventListener('keydown', tecla); };
  const tecla = (e) => { if (e.key === 'Escape') cerrar(); else if (e.key === 'ArrowRight' && k < SL.length - 1) { k++; pintar(); } else if (e.key === 'ArrowLeft' && k > 0) { k--; pintar(); } };
  document.addEventListener('keydown', tecla);
  fondo.addEventListener('click', (e) => {
    const b = e.target.closest('[data-wr]');
    if (b) { const q = b.dataset.wr; if (q === 'cerrar') cerrar(); else if (q === 'otra') { k = 0; pintar(); } else if (q === 'compartir') compartirImagen(() => imagenResumen(R), mensajeResumen(R), `resumen-${R.anio}${R.mesR ? '-' + String(R.mesR).padStart(2, '0') : ''}.png`); return; }
    const izq = e.clientX < window.innerWidth * 0.33;
    if (izq && k > 0) { k--; pintar(); } else if (!izq && k < SL.length - 1) { k++; pintar(); }
  });
  pintar();
}
function mensajeResumen(R) {
  const M = R.mesR, del = M ? 'del mes' : 'del año';
  let t = M ? `🎁 *${nombreVista()}: así fue ${MESES_RES[M - 1]} ${R.anio}*` : `🎁 *El ${R.anio} de ${nombreVista()} en números*`;
  t += `\n\n⚽ ${R.partidos} partidos · ${R.jugadores} jugadores\n`;
  const ns = (L) => { const A = wrLideres(L).map((x) => `*${x.nombre}*`); return A.length > 1 ? A.slice(0, -1).join(', ') + ' y ' + A[A.length - 1] : A[0]; };
  const v = (L) => wrLideres(L).length > 1;
  if ((R.asistencia || [])[0]) t += `📅 ${wrTitAsis(R)}: ${ns(R.asistencia)} (${R.asistencia[0].n} de ${R.partidos})\n`;
  if ((R.mvp || [])[0]) t += `🏅 ${v(R.mvp) ? 'Cracks' : 'Crack'} ${del}: ${ns(R.mvp)} (${R.mvp[0].n} MVP${v(R.mvp) ? ' cada uno' : ''})\n`;
  if ((R.ganadores || [])[0]) t += `🏆 ${v(R.ganadores) ? 'Los que más ganaron' : 'El que más ganó'}: ${ns(R.ganadores)} (${R.ganadores[0].n}${v(R.ganadores) ? ' cada uno' : ''})\n`;
  if (R.pecheras + R.sinPechera) t += `🦺 Pecheras ${R.pecheras} - ${R.sinPechera} Sin pechera\n`;
  if (R.asados) t += `🍖 ${R.asados} tercer tiempos\n`;
  return t + '\n' + urlPublica();
}
async function imagenResumen(R) {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const IC = {}; await Promise.all(['pelota', 'jugadores', 'calendario', 'medalla', 'copa', 'pecheras', 'estrella', 'asado'].map(async (k) => { IC[k] = await i3dImg(k); }));
  const F = '-apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif', W = 1080, H = 1920, X = 80;
  // El fondo va en la imagen final; el contenido se dibuja aparte y, si con empates no entra, se achica un poco para que entre entero
  const fin = document.createElement('canvas'); fin.width = W; fin.height = H; const g0f = fin.getContext('2d');
  const cv = document.createElement('canvas'); cv.width = W; cv.height = 3200; let g = g0f;
  const gr = g.createLinearGradient(0, 0, W * 0.4, H); ['#ff3cac', '#784ba0', '#2b86c5'].forEach((c, i, a) => gr.addColorStop(i / (a.length - 1), c));
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // Manchas de luz
  [[880, 260, 420, 'rgba(255,214,10,0.35)'], [160, 1500, 520, 'rgba(56,239,125,0.28)'], [980, 1250, 360, 'rgba(255,106,0,0.30)']].forEach(([x, y, r0, c]) => {
    const rg = g.createRadialGradient(x, y, 0, x, y, r0); rg.addColorStop(0, c); rg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = rg; g.fillRect(0, 0, W, H); });
  g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.textBaseline = 'alphabetic';
  g.font = '800 34px ' + F; g.globalAlpha = 0.85; g.fillText(cortar(g, nombreVista().toUpperCase(), W - 2 * X), X, 150); g.globalAlpha = 1;
  const M = R.mesR;
  if (M) { let fs = 200; g.font = '900 200px ' + F; while (fs > 90 && g.measureText(MesCap(M)).width > W - 2 * X - 270) { fs -= 6; g.font = '900 ' + fs + 'px ' + F; } g.fillText(MesCap(M), X - 6, 380); }
  else { g.font = '900 240px ' + F; g.fillText(String(R.anio), X - 8, 380); }
  g.font = '800 54px ' + F; g.fillText(M ? R.anio + ' en números' : 'en números', X, 460);
  if (IC.pelota) g.drawImage(IC.pelota, W - X - 250, 150, 250, 250);
  // Nombres empatados: en renglones, sin cortar un nombre por la mitad; devuelve los renglones y el tamaño
  const armarNoms = (L, w) => {
    const N = wrLideres(L).map((x) => x.nombre);
    for (let fs = 92; ; fs -= 4) {
      g.font = '900 ' + fs + 'px ' + F; const lin = []; let a = '';
      N.forEach((n) => { const b = a ? a + ' · ' + n : n; if (!a || g.measureText(b).width <= w) a = b; else { lin.push(a); a = n; } }); lin.push(a);
      if ((lin.length <= 1 || fs <= 64) && lin.every((l) => g.measureText(l).width <= w) && lin.length <= 3) return { lin, fs };
      if (fs <= 40) return { lin: lin.slice(0, 4).map((l) => cortar(g, l, w)), fs };
    }
  };
  const tileNoms = (x, y, w, L, lab, sub, ico) => {
    const t = 150, { lin, fs } = armarNoms(L, w - 72 - t - 10), alto = Math.max(CH, 58 + lin.length * Math.round(fs * 1.06) + 84);
    rrect(g, x, y, w, alto, 40); g.fillStyle = 'rgba(255,255,255,0.16)'; g.fill(); g.fillStyle = '#fff';
    if (IC[ico]) g.drawImage(IC[ico], x + w - t - 20, y + (alto - t) / 2, t, t);
    g.font = '800 26px ' + F; g.globalAlpha = 0.85; g.fillText(lab.toUpperCase(), x + 36, y + 58); g.globalAlpha = 1;
    g.font = '900 ' + fs + 'px ' + F; lin.forEach((l, i) => g.fillText(l, x + 36, y + 58 + fs + 6 + i * Math.round(fs * 1.06)));
    g.font = '600 30px ' + F; g.globalAlpha = 0.9; g.fillText(cortar(g, sub, w - 72 - t), x + 36, y + alto - 34); g.globalAlpha = 1;
    return alto;
  };
  const tile = (x, y, w, h, big, lab, sub, ico) => {
    rrect(g, x, y, w, h, 40); g.fillStyle = 'rgba(255,255,255,0.16)'; g.fill(); g.fillStyle = '#fff';
    const ancho = w, im = ico && IC[ico], t = w < 500 ? 118 : Math.min(h - 40, 170);
    if (im) { g.drawImage(im, x + w - t - (w < 500 ? 14 : 20), w < 500 ? y + 18 : y + (h - t) / 2, t, t); w -= t + 10; }
    g.font = '800 26px ' + F; g.globalAlpha = 0.85; g.fillText(lab.toUpperCase(), x + 36, y + 58); g.globalAlpha = 1;
    let fs = Math.min(92, h - 140); g.font = '900 ' + fs + 'px ' + F; while (fs > 44 && g.measureText(big).width > w - 72) { fs -= 4; g.font = '900 ' + fs + 'px ' + F; }
    g.fillText(big, x + 36, y + 58 + fs + 6);
    if (sub) { g.font = '600 30px ' + F; g.globalAlpha = 0.9; g.fillText(cortar(g, sub, ancho - 72), x + 36, y + h - 34); g.globalAlpha = 1; }
  };
  const w2 = (W - 2 * X - 24) / 2, ESP = 20, CH = 220, GR = 232; let y = 500;
  tile(X, y, w2, GR, String(R.partidos), 'Partidos', `${wrProm(R)} jugadores por partido`, 'pelota'); tile(X + w2 + 24, y, w2, GR, String(R.jugadores), 'Jugadores', 'pasaron por la cancha', 'jugadores'); y += GR + ESP;
  const a0 = (R.asistencia || [])[0], m0 = (R.mvp || [])[0], g0 = (R.ganadores || [])[0];
  const cu = (L) => (wrLideres(L).length > 1 ? ' cada uno' : ''), CW = W - 2 * X;
  if (a0) y += tileNoms(X, y, CW, R.asistencia, wrTitAsis(R), `${a0.n} de ${R.partidos} partidos${cu(R.asistencia)}`, 'calendario') + ESP;
  if (m0) y += tileNoms(X, y, CW, R.mvp, (wrLideres(R.mvp).length > 1 ? 'Cracks ' : 'Crack ') + (M ? 'del mes' : 'del año'), `${m0.n} ${m0.n === 1 ? 'vez' : 'veces'} MVP${cu(R.mvp)}`, 'medalla') + ESP;
  const pech = (x, w) => tile(x, y, w, GR, `${R.pecheras} - ${R.sinPechera}`, 'Pecheras vs Sin', R.empates ? `y ${R.empates} ${R.empates === 1 ? 'empate' : 'empates'}` : 'el clásico', 'pecheras');
  if (g0 && wrLideres(R.ganadores).length > 1) { y += tileNoms(X, y, CW, R.ganadores, 'Los que más ganaron', `${g0.n} ${g0.n === 1 ? 'victoria' : 'victorias'}${cu(R.ganadores)}`, 'copa') + ESP; pech(X, CW); }
  else { if (g0) tile(X, y, w2, GR, g0.nombre, 'Más ganó', `${g0.n} ${g0.n === 1 ? 'victoria' : 'victorias'}`, 'copa'); pech(g0 ? X + w2 + 24 : X, g0 ? w2 : CW); }
  y += GR + ESP;
  const lugar = (h) => y + h < H - 170;
  if (R.yo && R.yo.jugados && lugar(CH)) { tile(X, y, W - 2 * X, CH, `${R.yo.jugados} PJ · ${R.yo.ganados} G · ${R.yo.mvp} MVP`, `Mi ${M ? MESES_RES[M - 1] : R.anio} · ${R.yo.nombre}`, `#${R.yo.puesto} en asistencia`, 'estrella'); y += CH + ESP; }
  if (R.asados && lugar(CH)) { tile(X, y, W - 2 * X, CH, `${R.asados} ${R.asados === 1 ? 'asado' : 'asados'}`, 'Tercer tiempo', `con ${R.comensales} por mesa en promedio`, 'asado'); y += CH + ESP; }
  const alto = Math.max(H, y + 150);
  g.font = '700 30px ' + F; g.globalAlpha = 0.85; g.fillText('Fútbol con amigos', X, alto - 110);
  g.font = '600 32px ' + F; g.fillText(cortar(g, urlPublica().replace(/^https?:\/\//, '').replace(/\/$/, ''), W - 2 * X), X, alto - 64); g.globalAlpha = 1;
  const k = H / alto; g0f.drawImage(cv, 0, 0, W, alto, (W - W * k) / 2, 0, W * k, H);
  return new Promise((ok, mal) => fin.toBlob((b) => (b ? ok(b) : mal(new Error('x'))), 'image/png'));
}

/* ---------- Panel del organizador ---------- */
function login() {
  const reg = !!S.registro;
  return `<div class="wrap"><section class="card"><h2>${reg ? 'Creá tu cuenta de organizador' : S.olvide ? 'Recuperá tu contraseña' : 'Panel del organizador'}</h2>
    ${API.demo ? '<p class="yo">Modo demo: entrá con cualquier mail y contraseña.</p>' : ''}
    ${S.confirmarMail ? '<p class="tt-aviso si">Te mandamos un mail para confirmar la cuenta. Abrilo, tocá el link y después entrá acá con tu mail y contraseña.</p>' : ''}
    ${reg ? `<form id="fRegistro"><label>Mail<input name="email" type="email" autocomplete="username" required></label>
      <label>Contraseña<input name="pass" type="password" autocomplete="new-password" minlength="6" required></label>
      <label>Repetí la contraseña<input name="pass2" type="password" autocomplete="new-password" minlength="6" required></label>
      <button class="btn full" type="submit">Crear cuenta</button></form>
      <p class="hint" style="margin-top:12px">¿Ya tenés cuenta? <button class="link" data-act="modoLogin" data-r="0">Entrar</button></p>`
    : S.olvide ? (S.olvideOk ? `<p class="tt-aviso si">Te mandamos un mail a <b>${esc(S.olvideOk)}</b> con un link para elegir una contraseña nueva. Abrilo desde este celular. Si no lo ves, fijate en spam o correo no deseado.</p>
      <button class="btn ghost full" data-act="olvide" data-v="0">Volver a entrar</button>`
      : `<p class="hint" style="margin:0 0 12px">Escribí el mail con el que entrás y te mandamos un link para elegir una contraseña nueva.</p>
      <form id="fOlvide"><label>Mail<input name="email" type="email" autocomplete="username" required></label><button class="btn full" type="submit">Mandarme el link</button></form>
      <p class="hint" style="margin-top:12px"><button class="link" data-act="olvide" data-v="0">Volver a entrar</button></p>`)
    : `<form id="fLogin"><label>Mail<input name="email" type="email" autocomplete="username" required></label><label>Contraseña<input name="pass" type="password" autocomplete="current-password" required></label><button class="btn full" type="submit">Entrar</button></form>
      <p class="hint" style="margin-top:12px"><button class="link" data-act="olvide" data-v="1">¿Te olvidaste la contraseña?</button></p>
      <p class="hint" style="margin-top:6px">¿Querés armar tu propio grupo? <button class="link" data-act="modoLogin" data-r="1">Creá tu cuenta</button></p>`}
    </section></div>${pie(true)}`;
}

// Grupo creado pero sin pagar: pantalla para activarlo
// ---------- Prueba gratis ----------
const diaAR = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Cordoba', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
const diasQuedan = (hasta) => Math.max(0, Math.ceil((new Date(hasta).getTime() - Date.now()) / 864e5));
const textoQuedan = (n) => (n <= 0 ? 'termina hoy' : n === 1 ? 'te queda 1 día' : 'te quedan ' + n + ' días');
function avisoPrueba() {
  const g = D.grupo || {};
  if (!g.en_prueba || !g.prueba_hasta) return '';
  const n = diasQuedan(g.prueba_hasta), urge = n <= 2;
  return `<div class="wrap top"><div class="aviso-prueba${urge ? ' urge' : ''}"><span class="ap-ico" aria-hidden="true">${urge ? '⏳' : '🎁'}</span>
    <div class="ap-tx"><b>Prueba gratis: ${textoQuedan(n)}</b><small>Hasta el ${esc(fechaLarga(diaAR(g.prueba_hasta)).toLowerCase())}. Después, para seguir usando la app, activá tu grupo con un pago único de ${pesos(PRECIO_APP)}.</small></div>
    <button class="btn sm" data-act="verPago">Activar</button></div></div>`;
}
// El dueño de la app dio de baja este grupo
function vBaja() {
  return cabecera() + `<div class="wrap"><section class="card"><p class="kick">Grupo pausado</p><h2>⛔ Tu grupo está dado de baja</h2>
    <p>El administrador de la app pausó este grupo. Mientras tanto, vos y tus jugadores no pueden usarlo. <b>No se borró nada</b>: cuando lo reactive, queda todo como lo dejaste.</p>
    <p class="hint">Si querés que lo reactive, escribile desde acá abajo.</p></section>${contactoDueno()}</div>`;
}
function vPago() {
  const g = D.grupo || {}, email = S.sesion.email;
  if (g.pagado) return `<div class="wrap" style="padding-top:40px"><section class="card"><h2>Tu grupo está pausado</h2><p>El administrador de la app pausó este grupo. Si creés que es un error, comunicate con él.</p><button class="btn ghost full" data-act="salir">Salir</button></section></div>`;
  if (S.pago && !S.pago.fallo && !S.pago.auto) { S.pago.auto = true; setTimeout(() => revisarPago(false), 300); }
  const fallo = S.pago && S.pago.fallo, esperando = S.pago && !fallo;
  const kick = g.en_prueba ? 'Prueba gratis: ' + textoQuedan(diasQuedan(g.prueba_hasta)) : g.prueba_vencida ? 'Terminó tu prueba gratis' : 'Último paso';
  return `<div class="wrap" style="padding-top:28px"><section class="card pagoapp">
    <p class="kick">${esc(kick)}</p><h2>${g.prueba_vencida ? 'Activá tu grupo para seguir' : 'Activá tu grupo'}</h2>
    ${g.prueba_vencida ? '<p class="tt-aviso">Mientras tanto, tus jugadores no pueden anotarse. No se borró nada: cuando lo actives, queda todo como lo dejaste.</p>' : ''}
    <p class="pa-grupo"><b>${esc(g.nombre || D.config.nombre)}</b><span>${esc(linkGrupo(g.slug || GRUPO).replace(/^https?:\/\//, ''))}</span></p>
    <div class="pa-precio"><b>${pesos(PRECIO_APP)}</b><span>Pago único · sin cuotas</span></div>
    <ul class="pa-lista"><li>Tus jugadores se anotan con un link, sin instalar nada</li><li>Lista, equipos, tercer tiempo, encuestas y estadísticas</li><li>Clima del partido, cobro de la cancha y colores a elección</li></ul>
    <p class="tt-aviso">⚠️ <b>Un pago por mail.</b> Con ${esc(email)} podés tener un solo grupo. Para armar otro grupo hace falta otro mail.</p>
    ${fallo ? '<p class="tt-aviso no">El pago no se completó. Podés probar de nuevo.</p>' : ''}
    ${esperando ? `<p class="tt-aviso si">${S.revisando ? '⏳ Revisando tu pago…' : 'Si ya pagaste, se activa solo en unos segundos. Si pagaste en efectivo, puede tardar un poco más.'}</p>` : ''}
    <button class="btn full btn-mp" data-act="pagar"${S.yendoMP ? ' disabled' : ''}><span>${S.yendoMP ? 'Abriendo' : 'Pagar con'}</span><img src="mercadopago.png" alt="Mercado Pago" width="111" height="30"></button>
    <button class="btn ghost full" style="margin-top:10px" data-act="revisarPago"${S.revisando ? ' disabled' : ''}>Ya pagué, revisar</button>
    <p class="hint" style="margin:12px 0 0;text-align:center">Con tarjeta, dinero en Mercado Pago o efectivo.</p>
    ${g.en_prueba ? '<button class="btn ghost full" style="margin-top:10px" data-act="volverPanel">Seguir con la prueba</button>' : ''}
    <p style="text-align:center;margin:8px 0 0"><a class="link" href="info/manual.html" target="_blank" rel="noopener">📘 Ver el manual del organizador</a> · <button class="link" data-act="salir">Salir</button></p>
  </section></div>`;
}
async function revisarPago(manual) {
  if (S.revisando) return;
  S.revisando = true; render();
  try {
    for (let i = 0; i < (manual ? 1 : 6); i++) {
      if (await API.verificarPago(S.pago && S.pago.pago)) {
        S.pago = null; S.revisando = false; await recargar(); toast('¡Listo! Tu grupo ya está activo 🎉'); return;
      }
      if (!manual) await new Promise((r) => setTimeout(r, 4000));
    }
    if (manual) toast('Todavía no llegó la confirmación de Mercado Pago. Si pagaste en efectivo, puede tardar.');
  } catch (e) { toast(e.message || 'No se pudo revisar el pago'); }
  S.revisando = false; render();
}

// Entró con su cuenta pero no es el organizador de este link
function sinPermiso() {
  const s = S.sesion;
  if (s.multi && s.mio) {
    return `<div class="wrap"><section class="card"><h2>Este no es tu grupo</h2><p>Con ${esc(s.email)} manejás otro grupo.</p>
      <a class="btn full" style="margin-top:12px" href="${esc(linkGrupo(s.mio))}#admin">Ir a mi grupo</a>
      <button class="btn ghost full" style="margin-top:10px" data-act="salir">Salir</button></section></div>`;
  }
  if (s.multi) {
    const sug = S.slugSug || '';
    return `<div class="wrap"><section class="card"><h2>Armá tu grupo</h2>
      <p class="hint" style="margin:0 0 12px">Entraste como ${esc(s.email)}. Con este mail podés tener un grupo.</p>
      <form id="fCrearGrupo"><label>Nombre del grupo<input id="cgNombre" name="nombre" data-keep maxlength="40" placeholder="Los del martes" required></label>
      <label>Link del grupo<input id="cgSlug" name="slug" data-keep maxlength="40" placeholder="${esc(sug || 'los-del-martes')}" autocapitalize="off" autocomplete="off"></label>
      <p class="hint" style="margin:-4px 0 12px">Solo letras, números y guiones. Si lo dejás vacío, se arma con el nombre.</p>
      <button class="btn full" type="submit">Crear grupo</button></form>
      <button class="btn ghost full" style="margin-top:10px" data-act="salir">Salir</button></section></div>`;
  }
  return `<div class="wrap"><section class="card"><h2>Falta un paso</h2><p>Entraste como ${esc(s.email)}, pero todavía no figurás como organizador. Ejecutá en Supabase la última línea del archivo de la base de datos con tu mail.</p><button class="btn ghost" data-act="salir">Salir</button></section></div>`;
}

function nuevaClaveCard() {
  return `<div class="wrap"><section class="card"><h2>Elegí tu contraseña nueva</h2>
    <p class="hint" style="margin:0 0 12px">Escribila dos veces. Después entrás con tu mail y esta contraseña.</p>
    <form id="fNuevaClave"><label>Contraseña nueva<input name="pass" type="password" autocomplete="new-password" minlength="6" required></label>
    <label>Repetila<input name="pass2" type="password" autocomplete="new-password" minlength="6" required></label>
    <button class="btn full" type="submit">Guardar contraseña</button></form></section></div>${pie(true)}`;
}
function vAdmin() {
  if (S.recuperando) return (D.sinGrupo ? '' : navGrupo()) + nuevaClaveCard();
  if (!S.sesion) return (D.sinGrupo ? '' : cabecera()) + login();
  if (!S.sesion.admin || D.sinGrupo) return sinPermiso();
  if (D.grupo && D.grupo.baja && D.grupo.admin) return vBaja();
  if (D.grupo && D.grupo.activo === false && D.grupo.admin && (!D.grupo.en_prueba || S.verPago)) return vPago();
  const ic = ICONOS;
  ic.dueno = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4 18h16l1-10-5 3.5L12 5l-4 6.5L3 8z"/><path d="M4 21h16"/></svg>';
  const tabs = [['partido', 'Partido'], ['stats', 'Estadísticas'], ['ajustes', 'Ajustes']];
  if (S.sesion.dueno) { tabs.push(['dueno', 'Dueño']); if (S.duenoMsj === undefined) setTimeout(cargarDuenoMsj, 0); }
  if (S.tab === 'dueno' && !S.sesion.dueno) S.tab = 'partido';
  S._hoja = '';
  const cuerpo = { partido: () => avisoSobre() + avisoResumen() + avisoPagos() + avisoFeriados() + avisoSugerencias() + cumplesSemana() + tPartido() + charlaCard(true) + encuestasJ(true) + cumpleanosLista() + (D.esActual || D.reciente ? mensajeGrupo() : ''), stats: () => ((D.sugerencias || []).some((x) => !x.leida) ? sugerenciasAdmin() + botonResumen() + estadisticas() + tarjetasGrupo(true) + historialSeccion() + statsAdmin()
      : botonResumen() + estadisticasModo() + tarjetasGrupo(true) + historialSeccion() + statsAdmin() + sugerenciasAdmin()), ajustes: tAjustes, dueno: tDueno }[S.tab]();
  const nav = navGrupo(), cab = cabecera();
  return (cab.startsWith(nav) ? nav + avisoPrueba() + cab.slice(nav.length) : avisoPrueba() + cab) + `<div class="wrap">${cuerpo}</div>` + pie(true) + `<nav class="tabbar${tabs.length > 3 ? ' t4' : ''}" aria-label="Secciones">${tabs.map(([k, l]) => `<button data-act="tab" data-t="${k}" aria-pressed="${S.tab === k}">${ic[k]}<span>${l}</span>${k === 'dueno' && sinLeer() ? `<i class="tbadge" aria-label="${sinLeer()} mensajes sin leer">${sinLeer()}</i>` : ''}</button>`).join('')}</nav>` + (S.tab === 'partido' ? S._hoja || '' : '');
}

/* ---------- Panel del dueño de la app ---------- */
const PRECIO_APP = 20000;
const fCorta = (s) => { if (!s) return ''; const d = String(s).length === 10 ? dObj(s) : new Date(s); return d.getDate() + '/' + (d.getMonth() + 1); };
async function cargarDueno() {
  S.duenoGrupos = 'cargando'; render();
  try { S.duenoGrupos = await API.duenoGrupos(); } catch (e) { S.duenoGrupos = { error: e.message || 'No se pudieron cargar los grupos' }; }
  try { S.diasPrueba = API.diasPrueba ? await API.diasPrueba() : null; } catch (e) { S.diasPrueba = null; }
  render();
}
async function cambiarDueno(id, activo, pagado, nota) {
  await API.duenoGrupo(id, activo, pagado, nota);
  S.duenoGrupos = await API.duenoGrupos();
}
// ---------- Mensajes de los organizadores al dueño de la app ----------
const TIPOS_MSJ = { problema: ['⚠️', 'Problema'], sugerencia: ['💡', 'Sugerencia'], otro: ['💬', 'Otro'] };
async function cargarMisMsj() { S.misMsj = 'cargando'; try { S.misMsj = API.misMensajesDueno ? await API.misMensajesDueno() : null; } catch (e) { S.misMsj = null; } render(); }
async function cargarDuenoMsj() { S.duenoMsj = 'cargando'; try { S.duenoMsj = API.duenoMensajes ? await API.duenoMensajes() : null; } catch (e) { S.duenoMsj = null; } render(); }
const sinLeer = () => (Array.isArray(S.duenoMsj) ? S.duenoMsj.filter((m) => !m.leido).length : 0);
const fHora = (ts) => { const d = new Date(ts); return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: 'America/Argentina/Cordoba' }) + ' · ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Cordoba' }); };
// Cajón en Ajustes para que el organizador te escriba
/* ---------- Avisos al celular del organizador (notificaciones) ---------- */
const b64u = (t) => { const b = atob((t + '='.repeat((4 - (t.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
const epDemo = () => 'https://demo.avisos/' + miDispositivo();
function soporteAvisos() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const instalada = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || !window.isSecureContext) return ios && !instalada ? 'ios' : 'no';
  return Notification.permission === 'denied' ? 'bloq' : 'ok';
}
async function regSW() {
  if (!(await navigator.serviceWorker.getRegistration())) { try { await navigator.serviceWorker.register('sw.js'); } catch (e) { /* sigue */ } }
  return Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('No se pudo preparar el celular para los avisos. Recargá la página y probá de nuevo.')), 8000))]);
}
async function miSuscripcion() { if (API.demo) return { endpoint: epDemo(), demo: true }; return (await regSW()).pushManager.getSubscription(); }
async function revisarAvisos() {
  const s = soporteAvisos();
  if (s !== 'ok') S.av = { st: s };
  else { try { const sub = await miSuscripcion(); S.av = { st: sub && (await API.avisos.estado(sub.endpoint)) ? 'on' : 'off' }; } catch (e) { S.av = { st: 'off' }; } }
  if (document.getElementById('avisos')) render();
}
async function activarAvisos() {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Bloqueaste los avisos. Habilitalos en los ajustes del navegador para esta página.' : 'Tocá «Permitir» para recibir los avisos.');
  if (API.demo) return API.avisos.activar(epDemo(), 'demo', 'demo');
  const key = await API.avisos.clave(), reg = await regSW();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(key) });
  const j = sub.toJSON();
  return API.avisos.activar(j.endpoint, j.keys.p256dh, j.keys.auth);
}
async function apagarAvisos() {
  const sub = await miSuscripcion(); if (!sub) return;
  await API.avisos.desactivar(sub.endpoint);
  if (!sub.demo) try { await sub.unsubscribe(); } catch (e) { /* ya estaba */ }
}
function avisosCard() {
  if (!S.av) { S.av = { st: 'cargando' }; setTimeout(revisarAvisos, 0); }
  const st = S.av.st, dueno = S.sesion && S.sesion.dueno;
  let h = `<section class="card" id="avisos"><div class="ttop"><h2>🔔 Avisos al celular</h2>${st === 'on' ? '<span class="av-on">✓ Activados</span>' : ''}</div>
    <p class="hint" style="margin:0 0 6px">Te llega una notificación al celular cuando:</p>
    <ul class="av-que"><li>💸 Un jugador avisa que te transfirió</li><li>💡 Te mandan una sugerencia</li>${dueno ? '<li>✉️ Un organizador te escribe</li><li>💰 Pagan un grupo</li>' : ''}</ul>`;
  if (st === 'cargando') h += '<p class="hint" style="margin:0">Revisando…</p>';
  else if (st === 'ios') h += '<p class="av-nota">📱 En iPhone: tocá <b>Compartir</b> → <b>Agregar a inicio</b>, abrí la app desde ese ícono y activá los avisos ahí.</p>';
  else if (st === 'no') h += '<p class="av-nota">Este navegador no permite avisos. Probá desde Chrome o desde la app instalada.</p>';
  else if (st === 'bloq') h += '<p class="av-nota">Los avisos están bloqueados para esta página. Habilitalos en los ajustes del navegador (el candado 🔒 junto a la dirección → Notificaciones → Permitir) y recargá.</p>';
  else if (st === 'on') h += '<div class="dos"><button class="btn ghost" data-act="avProbar">🔔 Probar</button><button class="btn ghost" data-act="avApagar">Desactivar</button></div>';
  else h += '<button class="btn full" data-act="avActivar">🔔 Activar avisos en este celular</button><p class="hint" style="margin:8px 0 0">Se activan en cada celular por separado.</p>';
  return h + '</section>';
}

function contactoDueno() {
  if (!S.sesion || S.sesion.dueno) return '';
  if (S.misMsj === undefined) setTimeout(cargarMisMsj, 0);
  if (S.misMsj === null) return '';   // la base todavía no tiene la actualización 21
  const tipo = S.contTipo || 'problema', L = Array.isArray(S.misMsj) ? S.misMsj : [];
  return `<section class="card" id="contacto"><h2>💬 Escribile al creador de la app</h2>
    <p class="hint" style="margin:0 0 12px">¿Algo no funciona o se te ocurre una mejora? Mandá tu mensaje y te contesto a tu mail${S.sesion.email ? ` (<b>${esc(S.sesion.email)}</b>)` : ''}.</p>
    <form id="fContacto"><div class="modos mod3" role="group" aria-label="Tipo de mensaje">${Object.entries(TIPOS_MSJ).map(([k, [e, n]]) => `<button type="button" data-act="contTipo" data-v="${k}" aria-pressed="${tipo === k}">${e} ${n}</button>`).join('')}</div>
      <label class="sr" for="contTexto">Tu mensaje</label><textarea id="contTexto" name="texto" data-keep rows="4" maxlength="2000" required placeholder="${tipo === 'problema' ? 'Contame qué pasó: en qué pantalla, qué tocaste y qué te apareció' : tipo === 'sugerencia' ? '¿Qué te gustaría que tenga la app?' : 'Escribí tu mensaje'}"></textarea>
      <button class="btn full" type="submit" style="margin-top:10px">Enviar mensaje</button></form>
    ${L.length ? `<p class="lbl" style="margin:16px 0 8px">Tus mensajes</p><ul class="msjs">${L.slice(0, 5).map((m) => `<li><div class="msj-top"><span class="mtag ${m.tipo}">${TIPOS_MSJ[m.tipo] ? TIPOS_MSJ[m.tipo].join(' ') : esc(m.tipo)}</span><small>${esc(fHora(m.creado))} · ${m.leido ? '✓ Leído' : 'Enviado'}</small></div><p>${esc(m.texto)}</p></li>`).join('')}</ul>` : ''}</section>`;
}
// Bandeja en tu panel de Dueño
function bandejaDueno() {
  const M = S.duenoMsj;
  if (M === undefined) setTimeout(cargarDuenoMsj, 0);
  if (M === null) return '';
  if (!Array.isArray(M)) return '<section class="card" id="bandeja"><h2>💬 Mensajes de organizadores</h2><p class="hint">Cargando…</p></section>';
  const n = sinLeer(), f = S.msjFiltro || 'sinleer', ver = M.filter((m) => f === 'todos' || !m.leido);
  const item = (m) => `<li class="${m.leido ? '' : 'nuevo'}"><div class="msj-top"><span class="mtag ${m.tipo}">${TIPOS_MSJ[m.tipo] ? TIPOS_MSJ[m.tipo].join(' ') : esc(m.tipo)}</span><small>${esc(fHora(m.creado))}</small></div>
      <p class="msj-de"><b>${esc(m.grupo || 'Grupo borrado')}</b>${m.email ? ` · ${esc(m.email)}` : ''}</p><p>${esc(m.texto)}</p>
      <div class="dg-acts">${m.email ? `<a class="btn sm" href="mailto:${esc(m.email)}?subject=${encodeURIComponent('Re: tu mensaje sobre Fútbol con amigos')}&body=${encodeURIComponent('Hola! Gracias por escribir.\n\n\n---\nTu mensaje: ' + m.texto)}">Responder por mail</a>` : ''}
      <button class="btn sm ghost" data-act="msjLeido" data-id="${m.id}" data-v="${m.leido ? '0' : '1'}">${m.leido ? 'Marcar no leído' : 'Marcar leído'}</button></div></li>`;
  return `<section class="card" id="bandeja"><h2>💬 Mensajes de organizadores${n ? ` <span class="badge">${n}</span>` : ''}</h2>
    <div class="modos" role="group" aria-label="Qué mensajes ver" style="margin:0 0 12px">${[['sinleer', 'Sin leer (' + n + ')'], ['todos', 'Todos (' + M.length + ')']].map(([k, l]) => `<button type="button" data-act="msjFiltro" data-v="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</div>
    ${ver.length ? `<ul class="msjs">${ver.map(item).join('')}</ul>` : `<p class="empty">${f === 'sinleer' ? 'No tenés mensajes sin leer.' : 'Todavía no te escribió nadie.'}</p>`}</section>`;
}
function tDueno() {
  const L = S.duenoGrupos;
  if (L === undefined || L === 'cargando') return bandejaDueno() + '<section class="card"><h2>Panel del dueño</h2><p class="hint">Cargando grupos…</p></section>';
  if (L.error) return `<section class="card"><h2>Panel del dueño</h2><p class="empty">${esc(L.error)}</p><button class="btn" data-act="duenoCargar">Reintentar</button></section>`;
  const otros = L.filter((g) => !g.mio), pagaron = otros.filter((g) => g.pagado_en), gratis = otros.filter((g) => !g.pagado_en && g.activo), deben = otros.filter((g) => !g.pagado_en && !g.activo);
  const f = S.duenoFiltro || 'todos';
  const ver = L.filter((g) => f === 'todos' || (!g.mio && (f === 'pagaron' ? g.pagado_en : f === 'gratis' ? !g.pagado_en && g.activo : !g.pagado_en && !g.activo)));
  const item = (g) => {
    const uso = [g.jugadores + (g.jugadores === 1 ? ' jugador' : ' jugadores'), g.partidos + (g.partidos === 1 ? ' partido' : ' partidos')];
    if (g.ultimo) uso.push('último ' + fCorta(g.ultimo));
    const conf = S.confirmar === 'dact' + g.id;
    return `<article class="dg${g.mio ? ' mio' : g.activo || g.en_prueba ? '' : ' off'}">
      <div class="dg-top"><div class="dg-nom"><b>${esc(g.nombre)}</b><span>?g=${esc(g.slug)}</span></div>
        ${g.mio ? '<span class="dtag tu">Tu grupo</span>' : !g.activo && !g.en_prueba && (g.pagado_en || g.nota === 'baja') ? '<span class="dtag no">Dado de baja</span>' : g.pagado_en ? `<span class="dtag ok">Pagó ${fCorta(g.pagado_en)}</span>` : g.activo ? '<span class="dtag ok">🎁 Gratis</span>' : g.en_prueba ? `<span class="dtag prueba">En prueba · ${diasQuedan(g.prueba_hasta)} d</span>` : '<span class="dtag no">Sin pagar</span>'}</div>
      ${g.email ? `<a class="dg-mail" href="mailto:${esc(g.email)}">${esc(g.email)}</a>` : ''}
      <p class="dg-uso">Creado el ${fCorta(g.creado)} · ${uso.join(' · ')}${g.activo || g.mio ? '' : g.en_prueba ? ` · Prueba hasta el ${fCorta(g.prueba_hasta)}` : g.prueba_hasta && !g.pagado_en ? ` · <b>Prueba vencida el ${fCorta(g.prueba_hasta)}</b>` : ' · <b>Desactivado</b>'}</p>
      <div class="dg-acts">
        ${g.mio || g.activo ? '' : `<button class="btn sm" data-act="duenoActivo" data-id="${g.id}" data-v="1">🎁 ${g.pagado_en || g.nota === 'baja' ? 'Reactivar' : 'Habilitar gratis'}</button>`}
        ${g.mio ? '' : g.pagado_en ? `<button class="btn sm ghost" data-act="duenoPago" data-id="${g.id}" data-v="0">Quitar pago</button>` : `<button class="btn sm ghost" data-act="duenoPago" data-id="${g.id}" data-v="1">Marcar pagado</button>`}
        ${g.mio || g.pagado_en || g.activo || g.nota === 'baja' ? '' : `<button class="btn sm ghost" data-act="duenoExtender" data-id="${g.id}">+7 días de prueba</button>`}
        ${g.mio || !g.activo ? '' : `<button class="btn sm warn" data-act="duenoActivo" data-id="${g.id}" data-v="0">${conf ? '¿Seguro? Ni el organizador ni sus jugadores van a poder entrar' : '⛔ Dar de baja'}</button>`}
        <a class="btn sm ghost" href="${esc(linkGrupo(g.slug))}" target="_blank" rel="noopener">Abrir ↗</a>
      </div></article>`;
  };
  return bandejaDueno() + `<section class="card"><div class="bar"><h2>👑 Panel del dueño</h2><button class="btn sm ghost" data-act="duenoCargar">Actualizar</button></div>
    <p class="hint" style="margin:0 0 12px">Todos los grupos que usan la app. Esto lo ves solo vos.</p>
    <div class="dres"><div><b>${otros.length}</b><span>${otros.length === 1 ? 'grupo' : 'grupos'}</span></div><div><b>${pagaron.length}</b><span>pagaron</span></div><div><b>${gratis.length}</b><span>gratis</span></div><div><b>${pesos(pagaron.length * PRECIO_APP)}</b><span>cobrado</span></div></div>
    ${deben.length ? `<p class="daviso">⏳ ${deben.length === 1 ? '1 grupo todavía no pagó' : deben.length + ' grupos todavía no pagaron'}.</p>` : ''}
    <div class="seg" role="group" aria-label="Filtrar">${[['todos', 'Todos'], ['deben', 'Sin pagar'], ['gratis', 'Gratis'], ['pagaron', 'Pagaron']].map(([k, l]) => `<button class="btn sm ${f === k ? '' : 'ghost'}" data-act="duenoFiltro" data-f="${k}" aria-pressed="${f === k}">${l}</button>`).join('')}</div>
    <div class="dgs">${ver.length ? ver.map(item).join('') : '<p class="empty">No hay grupos acá.</p>'}</div>
    ${S.diasPrueba !== null && S.diasPrueba !== undefined ? `<form id="fDiasPrueba" class="dprueba"><label>🎁 Días de prueba gratis para los grupos nuevos<input type="number" name="dias" min="0" max="90" inputmode="numeric" value="${S.diasPrueba}" required></label><button class="btn sm" type="submit">Guardar</button></form>
    <p class="hint" style="margin:6px 0 0">Con 0, los grupos nuevos tienen que pagar para empezar. Cambiarlo no afecta a los grupos que ya están en prueba.</p>` : ''}
    <p class="hint" style="margin-top:12px">Los pagos con Mercado Pago se marcan solos. Si alguien te paga por otro lado, tocá <b>Marcar pagado</b>. Con <b>🎁 Habilitar gratis</b> el organizador usa la app sin pagar, y con <b>⛔ Dar de baja</b> lo cortás cuando quieras (después lo podés reactivar).</p></section>`;
}

function mensajeInvitacion() {
  const p = D.partido, { tit } = grupos();
  if (esConv()) return `📋 ${nombreVista()}${p.rival ? ' vs ' + p.rival : ''}${tipoTxt(p) ? '\n' + tipoTxt(p) : ''}\n${fechaLarga(p.fecha)} · ${hs(p.hora)}${p.lugar ? '\n📍 ' + p.lugar : ''}\n${convAbierta() ? `Vamos ${tit.length} de ${p.cupo}. ¿Querés jugar? Anotate acá:` : 'Mirá la convocatoria y anotate al tercer tiempo acá:'}\n${urlPublica()}`;
  return `⚽ ${nombreVista()}\n${fechaLarga(p.fecha)} · ${hs(p.hora)}${p.lugar ? '\n📍 ' + p.lugar : ''}\nVamos ${tit.length} de ${p.cupo}. Cancha: ${pesos(division().cu)} c/u${D.config.alias_pago ? ' al alias ' + D.config.alias_pago : ''}.\nDecí si vas acá:\n${urlPublica()}`;
}
function mensajeEquipos() {
  const p = D.partido, { tit } = grupos(), e = p.equipos, C = D.comida || [];
  return `⚽ Equipos para el ${fechaLarga(p.fecha).toLowerCase()} ${hs(p.hora)}${p.lugar ? ' en ' + p.lugar : ''}\n\n🟧 Pecheras: ${e.a.map(nombre).join(', ')}\n⬜ Sin pechera: ${e.b.map(nombre).join(', ')}\n\nCancha ${pesos(p.precio)}: ${pesos(division().cu)} cada uno${D.config.alias_pago ? '\nAlias: ' + D.config.alias_pago : ''}${C.length ? `\n\n🍖🍺 Tercer tiempo: ${C.length} se quedan` : ''}\n\n${urlPublica()}`;
}
const wa = (txt) => 'https://wa.me/?text=' + encodeURIComponent(txt);

/* ---------- Imagen de la lista para WhatsApp ---------- */
function mensajeLista() {
  const p = D.partido, { tit } = grupos(), faltan = p.cupo - tit.length;
  const cl = climaPartido();
  const nc = (D.comida || []).length, tsM = tercerSusp();
  if (tsM) return `⚽ ${nombreVista()} · ${fechaLarga(p.fecha)} · ${hs(p.hora)}\n❌ Partido suspendido\n${TERCER_TXT[tsM]}${tsM === 'sigue' ? ' (' + nc + (nc === 1 ? ' anotado' : ' anotados') + ')' : ''}\n${urlPublica()}`;
  return `⚽ ${nombreVista()} · ${fechaLarga(p.fecha)} · ${hs(p.hora)}${cl ? '\n' + cl.emo + ' ' + climaLinea(cl) : ''}\nVamos ${tit.length} de ${p.cupo}${faltan > 0 ? ' (faltan ' + faltan + ')' : ' · cupo completo'}.${nc ? ' 🍖🍺 Tercer tiempo: ' + nc + '.' : ''} Anotate acá:\n${urlPublica()}`;
}
function cortar(g, txt, max) {
  if (g.measureText(txt).width <= max) return txt;
  let t = txt; while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t + '…';
}
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
async function imagenLista() {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const p = D.partido, c = D.config, { tit, sup } = grupos();
  const F = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif';
  const W = 1080, cupo = Math.max(p.cupo, tit.length), filas = Math.ceil(cupo / 2);
  const top = 430, filaH = 96, listaH = filas * filaH, supH = sup.length ? 80 : 0;
  const cv = document.createElement('canvas'); cv.width = W;
  let g = cv.getContext('2d');
  // Tercer tiempo: nombres en pastillas que bajan de renglón solas
  const juegan = new Set(tit.concat(sup).map((i) => i.jugador_id));
  const comen = (D.comida || []).map((x) => ({ n: nombre(x.jugador_id) + (juegan.has(x.jugador_id) ? '' : ' (solo come)') }));
  g.font = '600 32px ' + F;
  const pastH = 64, pastG = 14, filasCom = [];
  comen.forEach((x) => {
    x.w = Math.min(g.measureText(x.n).width + 48, W - 120);
    const f = filasCom[filasCom.length - 1];
    if (f && f.w + pastG + x.w <= W - 120) { f.items.push(x); f.w += pastG + x.w; } else filasCom.push({ items: [x], w: x.w });
  });
  const comH = comen.length ? 110 + filasCom.length * (pastH + pastG) : 0;
  const H = top + 40 + listaH + supH + comH + 230;
  cv.height = H; g = cv.getContext('2d');
  g.fillStyle = '#eff5f9'; g.fillRect(0, 0, W, H);
  // Cabecera con degradé y brillo
  const gr = g.createLinearGradient(0, 0, W, top); gr.addColorStop(0, TEMA.b[0]); gr.addColorStop(0.55, TEMA.b[1]); gr.addColorStop(1, TEMA.b[2]);
  g.fillStyle = gr; g.fillRect(0, 0, W, top);
  const br = g.createLinearGradient(0, 0, 0, top * 0.5); br.addColorStop(0, 'rgba(255,255,255,0.28)'); br.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = br; g.fillRect(0, 0, W, top * 0.5);
  g.fillStyle = '#ffffff'; g.textBaseline = 'alphabetic';
  g.font = '600 34px ' + F; g.globalAlpha = 0.9;
  g.fillText(cortar(g, fechaLarga(p.fecha) + ' · ' + hs(p.hora) + (p.lugar || c.lugar ? ' · ' + (p.lugar || c.lugar) : ''), W - 120), 60, 92);
  g.globalAlpha = 1; g.font = '800 72px ' + F;
  g.fillText(cortar(g, '⚽ ' + c.nombre, W - 120), 60, 180);
  // Contador
  g.font = '800 150px ' + F; g.fillText(String(tit.length), 60, 350);
  const wN = g.measureText(String(tit.length)).width;
  g.font = '600 70px ' + F; g.globalAlpha = 0.75; g.fillText('/' + p.cupo, 66 + wN, 350); g.globalAlpha = 1;
  const faltan = p.cupo - tit.length;
  const tsL = tercerSusp();
  g.textAlign = 'right';
  if (tsL) {
    g.font = '900 54px ' + F; g.fillText('SUSPENDIDO', W - 60, 270);
    const txt = { sigue: '🍖🍺 Tercer tiempo sigue · ' + (D.comida || []).length, no: 'Sin tercer tiempo', confirmar: 'Tercer tiempo a confirmar' }[tsL];
    g.font = '800 34px ' + F; const wt = Math.min(g.measureText(txt).width, 560);
    rrect(g, W - 60 - wt - 48, 300, wt + 48, 64, 32);
    if (tsL === 'sigue') { const gt = g.createLinearGradient(W - 108 - wt, 0, W - 60, 0); gt.addColorStop(0, TEMA.b[0]); gt.addColorStop(1, TEMA.b[1]); g.fillStyle = gt; g.fill(); g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 2; g.stroke(); }
    else { g.fillStyle = 'rgba(255,255,255,0.2)'; g.fill(); }
    g.fillStyle = '#ffffff'; g.fillText(cortar(g, txt, 560), W - 84, 344);
  } else {
    g.font = '700 46px ' + F; g.fillText(faltan > 0 ? 'Faltan ' + faltan : 'Cupo completo', W - 60, 345);
    g.font = '800 40px ' + F; g.fillText(ESTADOS[estadoJuego(p)].join(' '), W - 60, 280);
  }
  g.textAlign = 'left';
  // Lista en dos columnas
  const colW = (W - 60 * 2 - 24) / 2;
  for (let k = 0; k < cupo; k++) {
    const col = k < filas ? 0 : 1, fila = k < filas ? k : k - filas;
    const x = 60 + col * (colW + 24), y = top + 40 + fila * filaH;
    const i = tit[k];
    rrect(g, x, y, colW, filaH - 16, 22);
    if (i) { g.fillStyle = '#ffffff'; g.fill(); g.strokeStyle = 'rgba(0,65,70,0.10)'; g.lineWidth = 2; g.stroke(); }
    else { g.setLineDash([10, 8]); g.strokeStyle = 'rgba(0,65,70,0.28)'; g.lineWidth = 3; g.stroke(); g.setLineDash([]); }
    g.beginPath(); g.arc(x + 44, y + (filaH - 16) / 2, 24, 0, Math.PI * 2);
    g.fillStyle = i ? TEMA.c2 : 'rgba(148,147,152,0.25)'; g.fill();
    g.fillStyle = i ? '#ffffff' : TEMA.c3; g.font = '700 26px ' + F; g.textAlign = 'center';
    g.fillText(String(k + 1), x + 44, y + (filaH - 16) / 2 + 9); g.textAlign = 'left';
    g.fillStyle = i ? TEMA.c3 : '#949398'; g.font = (i ? '600 ' : '500 ') + '34px ' + F;
    g.fillText(cortar(g, i ? nombre(i.jugador_id) : 'Libre', colW - 100), x + 84, y + (filaH - 16) / 2 + 12);
  }
  let y = top + 40 + listaH + 10;
  if (sup.length) {
    g.fillStyle = TEMA.c3; g.font = '600 32px ' + F;
    g.fillText(cortar(g, 'Suplentes: ' + sup.map((i) => nombre(i.jugador_id)).join(', '), W - 120), 60, y + 40);
    y += supH;
  }
  if (comen.length) {
    rrect(g, 60, y + 20, W - 120, comH - 20, 32); g.fillStyle = '#ffffff'; g.fill(); g.strokeStyle = 'rgba(0,65,70,0.10)'; g.lineWidth = 2; g.stroke();
    g.fillStyle = TEMA.c3; g.font = '800 40px ' + F; g.fillText(cortar(g, '🍖🍺 Tercer tiempo · ' + comen.length + (tsL === 'sigue' ? ' · sigue en pie' : tsL === 'no' ? ' · suspendido' : ''), W - 192), 96, y + 84);
    g.font = '600 32px ' + F;
    filasCom.forEach((f, r) => {
      let x = 96; const yy = y + 110 + r * (pastH + pastG);
      f.items.forEach((it) => {
        const w = Math.min(it.w, W - 192);
        rrect(g, x, yy, w, pastH, pastH / 2); g.fillStyle = TEMA.c1 + '29'; g.fill();
        g.fillStyle = TEMA.c3; g.fillText(cortar(g, it.n, w - 48), x + 24, yy + 43);
        x += w + pastG;
      });
    });
    y += comH;
  }
  // Pie con el link
  rrect(g, 60, y + 20, W - 120, 160, 32);
  const gp = g.createLinearGradient(60, 0, W - 60, 0); gp.addColorStop(0, TEMA.b[1]); gp.addColorStop(1, TEMA.b[2]);
  g.fillStyle = gp; g.fill();
  g.fillStyle = '#ffffff'; g.font = '700 38px ' + F; g.fillText(tsL ? 'Más info 👇' : 'Anotate acá 👇', 100, y + 88);
  g.font = '500 32px ' + F; g.globalAlpha = 0.92;
  g.fillText(cortar(g, urlPublica().replace(/^https?:\/\//, '').replace(/\/$/, ''), W - 200), 100, y + 140); g.globalAlpha = 1;
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo armar la imagen'))), 'image/png'));
}
async function imagenEstado() {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const p = D.partido, c = D.config, { tit } = grupos(), ej = estadoJuego(p);
  const F = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif';
  const W = 1080, H = 1080, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const colores = { se_juega: TEMA.b, consultando: ['#ffb27a', '#ffcf73', '#ffe98a'], suspendido: ['#b3121f', '#d6301c', '#e86214'], jugado: [TEMA.b[1], TEMA.b[2], TEMA.c3] }[ej];
  const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, colores[0]); gr.addColorStop(0.55, colores[1]); gr.addColorStop(1, colores[2]);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const br = g.createLinearGradient(0, 0, 0, H * 0.45); br.addColorStop(0, 'rgba(255,255,255,0.22)'); br.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = br; g.fillRect(0, 0, W, H * 0.45);
  const tinta = ej === 'consultando' ? '#4a2a00' : '#ffffff';
  g.fillStyle = tinta; g.textAlign = 'left';
  g.font = '800 64px ' + F; g.fillText(cortar(g, '⚽ ' + c.nombre, W - 160), 80, 150);
  g.font = '600 42px ' + F; g.globalAlpha = 0.92;
  g.fillText(cortar(g, fechaLarga(p.fecha) + ' · ' + hs(p.hora), W - 160), 80, 225);
  if (p.lugar || c.lugar) g.fillText(cortar(g, '📍 ' + (p.lugar || c.lugar), W - 160), 80, 285);
  g.globalAlpha = 1;
  if (ej === 'suspendido') {
    const ts = tercerSusp(), bw = (W - 160 - 30) / 2, by = 350, bh = 420;
    const partir = (valor, t) => { g.font = '900 ' + t + 'px ' + F; const ls = []; valor.split(' ').forEach((w) => { const u = ls[ls.length - 1]; if (u && g.measureText(u + ' ' + w).width <= bw - 72) ls[ls.length - 1] = u + ' ' + w; else ls.push(w); }); return ls; };
    const medir = (valor) => { let t = 96; while (t > 36) { const ls = partir(valor, t); if (Math.max(...ls.map((l) => g.measureText(l).width)) <= bw - 72 && ls.length * t * 1.05 <= bh - 250) break; t -= 4; } return t; };
    const tt = Math.min(medir('SUSPENDIDO'), medir(TERCER_CORTO[ts]));
    const caja = (x, fondo, titulo, valor, extra) => {
      rrect(g, x, by, bw, bh, 36);
      if (fondo === 'teal') { const gt = g.createLinearGradient(x, by, x + bw, by + bh); gt.addColorStop(0, TEMA.b[0]); gt.addColorStop(1, TEMA.b[1]); g.fillStyle = gt; }
      else g.fillStyle = fondo;
      g.fill(); g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3; g.stroke();
      g.fillStyle = '#ffffff'; g.font = '700 38px ' + F; g.fillText(cortar(g, titulo, bw - 70), x + 36, by + 76);
      const t = tt, lineasV = partir(valor, t); g.font = '900 ' + t + 'px ' + F;
      let yy = by + 120 + ((bh - 230) - lineasV.length * t * 1.05) / 2 + t * 0.85;
      lineasV.forEach((l) => { g.fillText(l, x + 36, yy); yy += t * 1.05; });
      if (extra) { rrect(g, x + 28, by + bh - 92, bw - 56, 64, 32); g.fillStyle = 'rgba(255,255,255,0.22)'; g.fill(); g.fillStyle = '#ffffff'; g.font = '800 36px ' + F; g.textAlign = 'center'; g.fillText(cortar(g, extra, bw - 90), x + bw / 2, by + bh - 47); g.textAlign = 'left'; }
    };
    caja(80, 'rgba(255,255,255,0.16)', '⚽ Partido', 'SUSPENDIDO');
    const nc = (D.comida || []).length;
    caja(80 + bw + 30, ts === 'sigue' ? 'teal' : ts === 'no' ? 'rgba(90,0,0,0.30)' : 'rgba(255,255,255,0.16)', '🍖🍺 Tercer tiempo', TERCER_CORTO[ts], ts === 'sigue' ? (nc === 1 ? '1 anotado' : nc + ' anotados') : '');
    g.font = '700 40px ' + F; g.globalAlpha = 0.95; g.fillText(cortar(g, 'Atentos al grupo por novedades.', W - 160), 80, 840); g.globalAlpha = 1;
    rrect(g, 80, 880, W - 160, 130, 30); g.fillStyle = 'rgba(255,255,255,0.16)'; g.fill();
    g.fillStyle = '#ffffff'; g.font = '700 36px ' + F; g.fillText('Más info 👇', 120, 935);
    g.font = '500 32px ' + F; g.globalAlpha = 0.92;
    g.fillText(cortar(g, urlPublica().replace(/^https?:\/\//, '').replace(/\/$/, ''), W - 240), 120, 985); g.globalAlpha = 1;
    return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo armar la imagen'))), 'image/png'));
  }
  // Estado en grande
  const lineas = ESTADOS[ej];
  let tam = lineas.length > 1 ? 130 : 180;
  // Achica la letra hasta que la línea más larga entre en el ancho
  do { g.font = '900 ' + tam + 'px ' + F; tam -= 4; } while (tam > 40 && Math.max(...lineas.map((l) => g.measureText(l).width)) > W - 160);
  tam += 4;
  let y = 560 - (lineas.length - 1) * tam * 0.5;
  lineas.forEach((l) => { g.fillText(cortar(g, l, W - 160), 80, y); y += tam * 1.02; });
  // Anotados
  const linea = ej === 'suspendido' ? ({ sigue: '🍖🍺 El tercer tiempo sigue en pie.', no: 'Sin tercer tiempo. Atentos al grupo.', confirmar: 'Tercer tiempo a confirmar. Atentos al grupo.' }[tercerSusp()] || 'Atentos al grupo por si lo pasamos a otro día.') : 'Vamos ' + tit.length + ' de ' + p.cupo + (p.cupo - tit.length > 0 ? ' · faltan ' + (p.cupo - tit.length) : ' · cupo completo');
  let tl = 46; do { g.font = '700 ' + tl + 'px ' + F; tl -= 2; } while (tl > 26 && g.measureText(linea).width > W - 160);
  if (ej === 'suspendido' && tercerSusp() === 'sigue') {
    g.font = '800 ' + (tl + 2) + 'px ' + F; const wl = Math.min(g.measureText(linea).width, W - 220);
    rrect(g, 80, 830 - tl - 14, wl + 60, tl + 44, 24);
    const gt = g.createLinearGradient(80, 0, 140 + wl, 0); gt.addColorStop(0, TEMA.b[0]); gt.addColorStop(1, TEMA.b[1]);
    g.fillStyle = gt; g.fill(); g.fillStyle = '#ffffff'; g.fillText(cortar(g, linea, W - 220), 110, 830);
  } else { g.globalAlpha = 0.95; g.fillText(cortar(g, linea, W - 160), 80, 830); }
  g.globalAlpha = 1;
  // Link
  rrect(g, 80, 880, W - 160, 130, 30); g.fillStyle = ej === 'consultando' ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.16)'; g.fill();
  g.fillStyle = tinta; g.font = '700 36px ' + F; g.fillText(ej === 'suspendido' ? 'Más info 👇' : 'Anotate acá 👇', 120, 935);
  g.font = '500 32px ' + F; g.globalAlpha = 0.92;
  g.fillText(cortar(g, urlPublica().replace(/^https?:\/\//, '').replace(/\/$/, ''), W - 240), 120, 985); g.globalAlpha = 1;
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo armar la imagen'))), 'image/png'));
}
async function imagenEquipos() {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const p = D.partido, c = D.config, e = p.equipos;
  const F = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif';
  const W = 1080, top = 300, filaH = 92, filas = Math.max(e.a.length, e.b.length, 1);
  const H = top + 150 + filas * filaH + 240;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#eff5f9'; g.fillRect(0, 0, W, H);
  const gr = g.createLinearGradient(0, 0, W, top); gr.addColorStop(0, TEMA.b[0]); gr.addColorStop(0.55, TEMA.b[1]); gr.addColorStop(1, TEMA.b[2]);
  g.fillStyle = gr; g.fillRect(0, 0, W, top);
  const br = g.createLinearGradient(0, 0, 0, top * 0.5); br.addColorStop(0, 'rgba(255,255,255,0.28)'); br.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = br; g.fillRect(0, 0, W, top * 0.5);
  g.fillStyle = '#ffffff'; g.font = '600 34px ' + F; g.globalAlpha = 0.9;
  g.fillText(cortar(g, fechaLarga(p.fecha) + ' · ' + hs(p.hora) + (p.lugar || c.lugar ? ' · ' + (p.lugar || c.lugar) : ''), W - 120), 60, 92);
  g.globalAlpha = 1; g.font = '800 72px ' + F; g.fillText(cortar(g, '⚽ ' + c.nombre, W - 120), 60, 180);
  g.font = '700 44px ' + F; g.fillText('Equipos', 60, 255);
  const colW = (W - 60 * 2 - 24) / 2;
  [['a', 'Pecheras', TEMA.c1, TEMA.c3], ['b', 'Sin pechera', '#ffffff', TEMA.c3]].forEach(([k, t, fondo, txt], col) => {
    const x = 60 + col * (colW + 24);
    rrect(g, x, top + 30, colW, 90, 26); g.fillStyle = col ? TEMA.c3 : TEMA.c2; g.fill();
    g.fillStyle = '#ffffff'; g.font = '800 40px ' + F; g.textAlign = 'center';
    g.fillText(cortar(g, (p.resultado === k ? '🏆 ' : '') + t + ' · ' + e[k].length, colW - 40), x + colW / 2, top + 90); g.textAlign = 'left';
    e[k].forEach((id, n) => {
      const y = top + 140 + n * filaH;
      rrect(g, x, y, colW, filaH - 16, 38); g.fillStyle = fondo; g.fill(); g.strokeStyle = 'rgba(0,65,70,0.14)'; g.lineWidth = 2; g.stroke();
      g.fillStyle = txt; g.font = '600 34px ' + F; g.textAlign = 'center';
      g.fillText(cortar(g, nombre(id), colW - 60), x + colW / 2, y + (filaH - 16) / 2 + 12); g.textAlign = 'left';
    });
  });
  const y = top + 150 + filas * filaH;
  rrect(g, 60, y + 20, W - 120, 160, 32);
  const gp = g.createLinearGradient(60, 0, W - 60, 0); gp.addColorStop(0, TEMA.b[1]); gp.addColorStop(1, TEMA.b[2]);
  g.fillStyle = gp; g.fill();
  g.fillStyle = '#ffffff'; g.font = '700 38px ' + F; g.fillText('Mirá todo acá 👇', 100, y + 88);
  g.font = '500 32px ' + F; g.globalAlpha = 0.92;
  g.fillText(cortar(g, urlPublica().replace(/^https?:\/\//, '').replace(/\/$/, ''), W - 200), 100, y + 140); g.globalAlpha = 1;
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo armar la imagen'))), 'image/png'));
}
const hayEquipos = () => !!(D.partido && D.partido.equipos && (D.partido.equipos.a.length || D.partido.equipos.b.length));
const compartirEquipos = () => compartirImagen(imagenEquipos, mensajeEquipos(), 'equipos-futbol.png');

function mensajeEstado() {
  const p = D.partido, { tit } = grupos(), ej = estadoJuego(p);
  const cl = ej === 'suspendido' ? null : climaPartido();
  return `⚽ ${nombreVista()} · ${fechaLarga(p.fecha)} · ${hs(p.hora)}${cl ? '\n' + cl.emo + ' ' + climaLinea(cl) : ''}\n${ESTADOS[ej].join(' ')}${ej === 'suspendido' ? '\n' + TERCER_TXT[tercerSusp()] + (tercerSusp() === 'sigue' ? ' (' + (D.comida || []).length + ((D.comida || []).length === 1 ? ' anotado)' : ' anotados)') : '') : '\nVamos ' + tit.length + ' de ' + p.cupo + '. Anotate acá:'}\n${urlPublica()}`;
}
async function compartirImagen(armar, texto, archivo) {
  let blob;
  try { blob = await armar(); } catch (e) { toast('No se pudo armar la imagen. Mandá el link.'); window.open(wa(texto), '_blank'); return; }
  try {
    const file = new File([blob], archivo, { type: 'image/png' });
    // Va casi solo la imagen: el texto que la acompaña es únicamente el link
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: urlPublica() }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  try {
    const url = URL.createObjectURL(blob), l = document.createElement('a');
    l.href = url; l.download = archivo; document.body.appendChild(l); l.click(); l.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) {}
  toast('Se bajó la imagen. Adjuntala en el chat de WhatsApp.');
  setTimeout(() => window.open(wa(urlPublica()), '_blank'), 600);
}
const compartirEstado = () => compartirImagen(imagenEstado, mensajeEstado(), 'estado-futbol.png');

async function compartirLista() {
  let blob;
  try { blob = await imagenLista(); } catch (e) { toast('No se pudo armar la imagen. Mandá el link.'); window.open(wa(mensajeLista()), '_blank'); return; }
  const texto = urlPublica();   // casi solo la imagen: el texto es únicamente el link
  try {
    const file = new File([blob], 'lista-futbol.png', { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text: texto });
      return;
    }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  // Sin "compartir" del celular: se baja la imagen y se abre WhatsApp solo con el link
  try {
    const url = URL.createObjectURL(blob), l = document.createElement('a');
    l.href = url; l.download = 'lista-futbol.png'; document.body.appendChild(l); l.click(); l.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  } catch (e) {}
  toast('Se bajó la imagen de la lista. Adjuntala en el chat de WhatsApp.');
  setTimeout(() => window.open(wa(texto), '_blank'), 600);
}

function estadoCard() {
  const p = D.partido; if (!p) return '';
  const pasado = window.terminado(p);
  const ej = p.estado === 'cancelado' ? 'suspendido' : pasado ? 'se_juega' : (p.juego || 'se_juega');
  const op = pasado
    ? [['se_juega', '✅ Se jugó'], ['suspendido', '❌ No se jugó (suspendido)']]
    : [['se_juega', '✅ Se juega'], ['consultando', '⏳ Consultando a la cancha si se juega'], ['suspendido', '❌ Suspendido']];
  return `<section class="card" id="estado"><h2>${pasado ? '¿Se jugó?' : '¿Se juega?'}</h2><p class="hint" style="margin:0 0 10px">${pasado ? 'Si al final no se jugó, marcalo acá: no cuenta para las estadísticas.' : 'Lo que elijas aparece en grande en el recuadro de arriba.'}</p>${climaAdmin()}
    <div class="share">${op.map(([k, l]) => `<button class="btn ${ej === k ? '' : 'ghost'}" data-act="estadoJuego" data-e="${k}" aria-pressed="${ej === k}">${l}</button>`).join('')}</div>
    ${ej === 'suspendido' ? `<div class="tt-susp${tercerSusp() === 'confirmar' ? ' pide' : ''}"><p class="clima-t">¿Y el tercer tiempo?</p>
      <div class="dos"><button class="btn ${tercerSusp() === 'sigue' ? '' : 'ghost'}" data-act="tercerSigue" data-s="1" aria-pressed="${tercerSusp() === 'sigue'}">🍖🍺 Sigue en pie</button>
      <button class="btn ${tercerSusp() === 'no' ? '' : 'ghost'}" data-act="tercerSigue" data-s="0" aria-pressed="${tercerSusp() === 'no'}">❌ También se suspende</button></div>
      <p class="hint" style="margin:8px 0 0">${tercerSusp() === 'confirmar' ? 'Elegí una opción: los jugadores ven "a confirmar" hasta que lo hagas.' : tercerSusp() === 'sigue' ? 'Se pueden seguir anotando para comer y cargar gastos.' : 'Los jugadores ven que no hay tercer tiempo.'}</p></div>` : ''}
    <button class="btn full" style="margin-top:12px" data-act="compartirEstado">📣 Compartir estado en WhatsApp</button>
    ${ej === 'suspendido' && !D.esActual ? '<button class="btn full ghost" style="margin-top:10px" data-act="compartirLista">📸 Compartir lista (imagen)</button>' : ''}</section>`;
}

function resultadoCard() {
  const p = D.partido;
  if (!p || !p.equipos || (!p.equipos.a.length && !p.equipos.b.length)) return '';
  const op = [['a', 'Ganó Pecheras'], ['b', 'Ganó Sin pechera'], ['empate', 'Empate']];
  return `<section class="card" id="resultado"><h2>Resultado</h2><p class="hint" style="margin:0 0 10px">Al terminar, marcá quién ganó. A cada integrante se le suma un partido ganado o perdido en las estadísticas.</p>
    <div class="share">${op.map(([k, l]) => `<button class="btn ${p.resultado === k ? '' : 'ghost'}" data-act="resultado" data-r="${k}" aria-pressed="${p.resultado === k}">${p.resultado === k ? '✓ ' : ''}${l}</button>`).join('')}</div>
    ${p.resultado ? '<button class="link" data-act="resultado" data-r="">Borrar resultado</button>' : ''}</section>`;
}

function campoFoto(id, url) {
  const src = imgSegura(url);
  return `<div class="fotoup"><div class="prev" id="${id}Prev">${src ? `<img src="${esc(src)}" alt="Foto del lugar">` : '<span>Sin foto</span>'}</div>
    <input type="hidden" name="foto_url" id="${id}" data-keep value="${esc(url || '')}">
    <div class="acts"><label class="btn sm ghost">Elegir foto<input type="file" accept="image/*" data-foto="${id}" hidden></label>
    <button type="button" class="btn sm ghost" data-act="sinFoto" data-for="${id}">Quitar</button></div></div>`;
}

function tPartido() {
  const p = D.partido;
  if (!D.esActual) return `<section class="card"><h2>Abrir el próximo partido</h2><p>${p ? 'El último fue el ' + esc(fechaLarga(p.fecha).toLowerCase()) + '.' : 'Todavía no creaste ninguno.'}</p>
    <form id="fNuevo"><div class="grid2"><label>Día<input type="date" name="fecha" id="nFecha" data-keep value="${proxPartido(p && p.fecha)}" min="${window.hoyAR()}" required></label>
    <label>Hora<input type="time" name="hora" id="nHora" data-keep value="${esc(D.config.hora)}" required></label></div><button class="btn full" type="submit">Abrir anotación</button></form>
    <p class="hint">Viene con el mismo día de la semana del último partido, pero podés elegir cualquier día y hora. El lugar, la foto, el cupo y el precio salen de Ajustes.</p></section>` + mvpAnteriorCard(true) +
    (D.reciente && p.estado === 'cancelado' ? estadoCard() + (p.comida_sigue === true ? tercerTiempo(true) : '') : '') +
    (D.reciente && p.estado !== 'cancelado' ? `<p class="empty">Durante dos días podés cargar el resultado y marcar quién pagó el último partido.</p>${estadoCard()}${mvpCard(true)}${esConv() ? resultadoConvCard() : resultadoCard()}${lista(true)}${tercerTiempo(true)}${pagar(true)}${esConv() ? formacion(false) : equipos(false) + formacion(false)}` : '');
  const cancel = p.estado === 'cancelado';
  return `${estadoCard()}<section class="card" id="diahora"><h2>Día y hora</h2><p class="hint" style="margin:0 0 10px">¿Cambió el día o la hora? Cambialo acá y avisá por WhatsApp.</p>
      <form id="fDiaHora"><div class="grid2"><label>Día<input type="date" name="fecha" data-keep id="dFecha" value="${esc(p.fecha)}" required></label>
      <label>Hora<input type="time" name="hora" data-keep id="dHora" value="${esc(p.hora)}" required></label></div>
      <button class="btn full" type="submit">Guardar día y hora</button></form></section>
    <section class="card"><h2>Compartir</h2><div class="share">
      <a class="btn" href="${esc(wa(mensajeInvitacion()))}" target="_blank" rel="noopener">Mandar link por WhatsApp</a>
      ${!esConv() && p.equipos && p.equipos.a.length ? `<a class="btn" href="${esc(wa(mensajeEquipos()))}" target="_blank" rel="noopener">Mandar equipos por WhatsApp</a>` : ''}
      <button class="btn" data-act="compartirLista">📸 Compartir lista (imagen)</button>
      <button class="btn" data-act="compartirEstado">📣 Compartir estado (imagen)</button>
      <button class="btn ghost" data-act="copiar" data-txt="${esc(urlPublica())}">Copiar link</button></div></section>
    ${mvpAnteriorCard(true)}${mvpCard(true)}
    ${cancel ? '<p class="empty">Este partido está suspendido. Los jugadores lo ven así en el link.</p>' : ''}
    ${esConv() ? equipoCard() + rivalCard() + convocatoriaCard() + formacion(true) + resultadoConvCard() + tercerTiempo(true) + pagar(true) + lugar(true)
      : lista(true) + tercerTiempo(true) + pagar(true) + equipos(true) + formacion(true) + resultadoCard() + lugar(true)}
    <section class="card"><details id="dEditar"><summary>Editar partido</summary>
      <form id="fEditar" style="margin-top:10px">${selModalidad('eCupo', p.cupo)}<div class="grid2">
        <label>${esConv() ? 'Titulares' : 'Jugadores en total'}<input type="number" name="cupo" data-keep id="eCupo" min="2" max="30" value="${p.cupo}" required></label>
        <label>Precio de la cancha<input type="number" name="precio" data-keep id="ePrecio" min="0" step="500" inputmode="numeric" value="${p.precio}" required></label></div>
        <label>Lugar<input name="lugar" data-keep id="eLugar" value="${esc(p.lugar)}" maxlength="60"></label>
        <label>Dirección<input name="direccion" data-keep id="eDir" value="${esc(p.direccion)}" maxlength="120" autocomplete="off" placeholder="Empezá a escribir y elegí de la lista"></label>
        <div class="dir-sug" id="eDirSug" role="listbox" aria-label="Direcciones sugeridas"></div>
        <label>Link de Google Maps (se completa solo)<input name="maps_url" type="url" data-keep id="eMaps" value="${esc(p.maps_url)}" placeholder="Se arma solo con la dirección"></label>
        <div class="mapa-prev" id="eMapPrev">${mapaPrev(p.maps_url, p.lugar, p.direccion)}</div>
        <p class="lbl">Foto del lugar (opcional)</p>${campoFoto('eFoto', p.foto_url)}
        <button class="btn full" type="submit">Guardar cambios</button></form></details>
</section>`;
}


/* ---------- Dirección de la cancha → link de Google Maps automático ----------
   Mientras el organizador escribe la dirección se sugieren direcciones reales (Photon / OpenStreetMap, sin clave).
   Al elegir una, el link de Maps se arma con las coordenadas (también sirven para el clima de esa zona).
   Si no elige ninguna, el link se arma con el lugar y la dirección escritos. Si pega su propio link, se respeta. */
const MAPS_BUSCA = 'https://www.google.com/maps/search/?api=1&query=';
const esLinkAuto = (u) => !u || String(u).startsWith(MAPS_BUSCA);
const linkMaps = (lugar, dir) => { const q = [lugar, dir].map((x) => String(x || '').trim()).filter(Boolean).join(', '); return q ? MAPS_BUSCA + encodeURIComponent(q) : ''; };
function mapaPrev(url, lugar, dir) {
  const u = urlSegura(url) || linkMaps(lugar, dir); if (!u) return '';
  const m = String(u).match(/query=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/i);
  const q = m ? m[1] + ',' + m[2] : [lugar, dir].filter(Boolean).join(', ');
  return `${q ? `<iframe title="Mapa de la cancha" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=16&output=embed"></iframe>` : ''}
    <a class="mini" href="${esc(u)}" target="_blank" rel="noopener">🗺️ Probar en Google Maps</a>`;
}
const SUG = { x: '', items: [], t: null, prev: null, pedido: 0 };
const campo = (x, k) => document.getElementById(x + k);
function ponerMaps(x, url) {
  const m = campo(x, 'Maps'); if (!m) return;
  m.value = url; m.dataset.dirty = '1';
  clearTimeout(SUG.prev);
  SUG.prev = setTimeout(() => { const pr = campo(x, 'MapPrev'); if (pr) pr.innerHTML = mapaPrev(m.value, (campo(x, 'Lugar') || {}).value, (campo(x, 'Dir') || {}).value); }, 700);
}
function sugerencias(x, items) {
  const box = campo(x, 'DirSug'); if (!box) return;
  SUG.x = x; SUG.items = items;
  box.innerHTML = items.map((it, i) => `<button type="button" class="dsug" data-act="dirSug" data-x="${x}" data-i="${i}" role="option"><b>${esc(it.titulo)}</b>${it.resto ? `<small>${esc(it.resto)}</small>` : ''}</button>`).join('');
}
async function buscarDir(x, q) {
  const n = ++SUG.pedido, [la, lo] = coordsCancha();
  try {
    const r = await fetch('https://photon.komoot.io/api/?limit=5&lat=' + la + '&lon=' + lo + '&bbox=-73.6,-55.1,-53.6,-21.8&q=' + encodeURIComponent(q));
    if (!r.ok || n !== SUG.pedido) return;
    const j = await r.json(), vistos = new Set();
    const items = (j.features || []).map((f) => {
      const P = f.properties || {}, [lon, lat] = (f.geometry && f.geometry.coordinates) || [];
      const calle = P.street ? P.street + (P.housenumber ? ' ' + P.housenumber : '') : (P.osm_key === 'highway' ? P.name : '');
      const ciudad = P.city || P.town || P.village || P.district || P.county || '';
      const nombre = P.name && P.name !== calle && P.osm_key !== 'highway' ? P.name : '';
      const dir = [calle || (nombre ? '' : P.name), ciudad].filter(Boolean).join(', ');
      const titulo = nombre || calle || P.name || ciudad, resto = [nombre ? calle : '', ciudad, P.state].filter(Boolean).join(', ');
      return { titulo, resto, dir: dir || titulo, nombre, lat, lon };
    }).filter((it) => it.titulo && typeof it.lat === 'number' && !vistos.has(it.titulo + it.resto) && vistos.add(it.titulo + it.resto));
    if (document.activeElement === campo(x, 'Dir')) sugerencias(x, items);
  } catch (e) { /* sin sugerencias: el link se arma igual con lo escrito */ }
}
document.addEventListener('input', (e) => {
  const id = e.target.id || '', m = id.match(/^([ce])(Lugar|Dir|Maps)$/); if (!m) return;
  const [, x, k] = m, mp = campo(x, 'Maps');
  if (k === 'Maps') { S.mapManual = S.mapManual || {}; S.mapManual[x] = !esLinkAuto(mp.value); clearTimeout(SUG.prev); SUG.prev = setTimeout(() => { const pr = campo(x, 'MapPrev'); if (pr) pr.innerHTML = mapaPrev(mp.value, campo(x, 'Lugar').value, campo(x, 'Dir').value); }, 700); return; }
  const manual = (S.mapManual && S.mapManual[x]) || (mp && !esLinkAuto(mp.value) && !mp.dataset.dirty);
  if (mp && !manual) ponerMaps(x, linkMaps(campo(x, 'Lugar').value, campo(x, 'Dir').value));
  if (k === 'Dir') {
    clearTimeout(SUG.t); const q = e.target.value.trim();
    if (q.length < 4) { sugerencias(x, []); return; }
    SUG.t = setTimeout(() => buscarDir(x, q), 350);
  }
});
document.addEventListener('focusout', (e) => { const m = (e.target.id || '').match(/^([ce])Dir$/); if (m) setTimeout(() => { if (!(document.activeElement && document.activeElement.classList.contains('dsug'))) sugerencias(m[1], []); }, 200); });
function elegirDir(x, i) {
  const it = SUG.items[i]; if (!it) return;
  const d = campo(x, 'Dir'), l = campo(x, 'Lugar');
  if (d) { d.value = it.dir; d.dataset.dirty = '1'; }
  if (l && !l.value.trim() && it.nombre) { l.value = it.nombre; l.dataset.dirty = '1'; }
  S.mapManual = S.mapManual || {}; S.mapManual[x] = false;
  ponerMaps(x, MAPS_BUSCA + it.lat.toFixed(6) + ',' + it.lon.toFixed(6));
  sugerencias(x, []);
  toast('Listo: el link de Google Maps quedó con esa dirección. Tocá Guardar.');
}


/* ---------- Mensaje para el grupo (el organizador arma un aviso y lo manda como imagen, sin texto) ---------- */
const MSJ_EMOS = ['📣', '⚽', '🦺', '💵', '⏰', '🍖', '🍺', '⚠️', '🎉'];
function plantillasMsj() {
  const p = D.partido, d = p ? division() : null, alias = D.config.alias_pago;
  return {
    pecheras: ['🦺', '¡No se olviden las pecheras!', 'El que tenga pecheras que las traiga. Nos vemos en la cancha.'],
    pago: ['💵', 'Recuerden transferir', d ? `Los que todavía no pagaron la cancha, transfieran ${pesos(d.cu)}${alias ? ' al alias ' + alias : ''}. ¡Gracias!` : 'Los que todavía no pagaron la cancha, transfieran. ¡Gracias!'],
    horario: ['⏰', 'Cambio de horario', p ? `El partido es el ${fechaLarga(p.fecha).toLowerCase()} a las ${hs(p.hora)}. ¡No lleguen tarde!` : 'Cambió el horario del partido. ¡No lleguen tarde!'],
    tercer: ['🍖', 'Tercer tiempo', 'Después del partido nos quedamos a comer. Anótense en la app así sabemos cuánto comprar.'],
    lluvia: ['⚠️', 'Se suspende por lluvia', 'Hoy no se juega. Avisamos la nueva fecha por acá.'],
    saludo: ['🎉', '¡Felices fiestas!', 'Gracias por un año de fútbol con amigos. ¡Nos vemos en la cancha!']
  };
}
const PLANT_MSJ = [['pecheras', '🦺 Pecheras'], ['pago', '💵 Pagos'], ['horario', '⏰ Horario'], ['tercer', '🍖 Tercer tiempo'], ['lluvia', '⚠️ Lluvia'], ['saludo', '🎉 Saludo']];
function mensajeGrupo() {
  const emo = S.msjEmo || '📣';
  return `<section class="card" id="msjGrupo"><h2>📣 Mensaje para el grupo</h2>
    <p class="hint" style="margin:0 0 12px">Armá un aviso y mandalo al grupo como imagen. Se manda solo la imagen, sin texto.</p>
    <p class="lbl">Ideas rápidas</p>
    <div class="chips izq">${PLANT_MSJ.map(([k, l]) => `<button type="button" class="pill btnpill" data-act="msjPlantilla" data-k="${k}">${l}</button>`).join('')}</div>
    <p class="lbl" style="margin-top:12px">Dibujo</p>
    <div class="msj-emos" role="group" aria-label="Dibujo del mensaje">${MSJ_EMOS.map((e) => `<button type="button" data-act="msjEmo" data-e="${e}" aria-pressed="${e === emo}">${e}</button>`).join('')}</div>
    <label style="margin-top:12px">Título<input id="mTit" data-keep maxlength="40" placeholder="¡Atención!" autocomplete="off"></label>
    <label>Mensaje<textarea id="mTxt" data-keep maxlength="220" rows="3" placeholder="Escribí lo que querés avisar"></textarea></label>
    <p class="lbl" style="margin-top:12px">Así se ve</p>
    <div class="msj-prev"><img id="mPrev" alt="Vista previa del mensaje"></div>
    <button class="btn full" style="margin-top:12px" data-act="msjCompartir">📲 Compartir imagen en el grupo</button></section>`;
}
// Parte un texto en renglones que entren en el ancho
function renglones(g, txt, max) {
  const out = [];
  String(txt || '').split('\n').forEach((par) => {
    let l = '';
    par.split(/\s+/).filter(Boolean).forEach((w) => { const t = l ? l + ' ' + w : w; if (g.measureText(t).width <= max || !l) l = t; else { out.push(l); l = w; } });
    out.push(l);
  });
  return out.map((l) => cortar(g, l, max));
}
async function imagenMensaje() {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const c = D.config, F = '-apple-system, BlinkMacSystemFont, "SF Pro Display", Inter, system-ui, sans-serif';
  const v = (id) => { const e = document.getElementById(id); return e ? e.value.trim() : ''; };
  const tit = v('mTit') || '¡Atención!', txt = v('mTxt'), emo = S.msjEmo || '📣';
  const W = 1080, H = 1350, X = 90, ancho = W - 2 * X;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, TEMA.b[0]); gr.addColorStop(0.55, TEMA.b[1]); gr.addColorStop(1, TEMA.b[2]);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const br = g.createRadialGradient(140, 80, 10, 140, 80, 700); br.addColorStop(0, 'rgba(255,255,255,0.28)'); br.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = br; g.fillRect(0, 0, W, H);
  g.fillStyle = '#ffffff'; g.textAlign = 'left';
  // Encabezado: nombre del grupo
  rrect(g, X, 80, ancho, 92, 46); g.fillStyle = 'rgba(0,0,0,0.16)'; g.fill();
  g.fillStyle = '#ffffff'; g.font = '800 40px ' + F; g.fillText(cortar(g, '⚽ ' + c.nombre, ancho - 70), X + 36, 140);
  // Medidas: dibujo, título y mensaje se centran en el espacio libre
  const arriba = 230, abajo = H - 140;
  let tt = 96; g.font = '900 ' + tt + 'px ' + F; let lt = renglones(g, tit, ancho);
  while (lt.length > 2 && tt > 56) { tt -= 4; g.font = '900 ' + tt + 'px ' + F; lt = renglones(g, tit, ancho); }
  lt = lt.slice(0, 3);
  const altoEmo = 170, altoTit = lt.length * tt * 1.04;
  let tm = 50, lm = [];
  if (txt) { const libre = abajo - arriba - altoEmo - altoTit - 40; g.font = '600 ' + tm + 'px ' + F; lm = renglones(g, txt, ancho);
    while (lm.length * tm * 1.3 > libre && tm > 30) { tm -= 2; g.font = '600 ' + tm + 'px ' + F; lm = renglones(g, txt, ancho); }
    while (lm.length && lm.length * tm * 1.3 > libre) lm.pop(); }
  const altoTxt = lm.length ? 40 + lm.length * tm * 1.3 : 0, total = altoEmo + altoTit + altoTxt;
  let y = arriba + Math.max(0, (abajo - arriba - total) / 2);
  g.fillStyle = '#ffffff'; g.font = '150px ' + F; g.fillText(emo, X - 6, y + 140); y += altoEmo;
  g.font = '900 ' + tt + 'px ' + F; lt.forEach((l) => { g.fillText(l, X, y + tt * 0.85); y += tt * 1.04; });
  if (lm.length) { y += 40; g.font = '600 ' + tm + 'px ' + F; g.globalAlpha = 0.95; lm.forEach((l) => { g.fillText(l, X, y + tm * 0.9); y += tm * 1.3; }); g.globalAlpha = 1; }
  // Pie: la app
  g.fillStyle = '#ffffff'; g.globalAlpha = 0.75; g.font = '700 26px ' + F; g.fillText('⚽ Fútbol con amigos', X, H - 92);
  g.globalAlpha = 0.9; g.font = '600 30px ' + F; g.fillText(cortar(g, urlPublica().replace(/^https?:\/\//, '').replace(/\/$/, ''), ancho), X, H - 50); g.globalAlpha = 1;
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo armar la imagen'))), 'image/png'));
}
let tMsj = null, urlMsj = '';
function previaMensaje() {
  const im = document.getElementById('mPrev'); if (!im) return;
  clearTimeout(tMsj);
  tMsj = setTimeout(async () => { try { const b = await imagenMensaje(); const u = URL.createObjectURL(b); const i2 = document.getElementById('mPrev'); if (i2) { i2.src = u; if (urlMsj) URL.revokeObjectURL(urlMsj); urlMsj = u; } } catch (e) {} }, 250);
}
document.addEventListener('input', (e) => { if (['mTit', 'mTxt'].includes(e.target.id)) previaMensaje(); });
async function compartirMensaje() {
  if (!(document.getElementById('mTit') || {}).value && !(document.getElementById('mTxt') || {}).value) { toast('Escribí un título o un mensaje'); return; }
  let blob; try { blob = await imagenMensaje(); } catch (e) { toast('No se pudo armar la imagen'); return; }
  const file = new File([blob], 'mensaje-futbol.png', { type: 'image/png' });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { const u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = 'mensaje-futbol.png'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); } catch (e) {}
  toast('Se bajó la imagen. Mandala al grupo de WhatsApp.');
}


/* ---------- Cumpleaños del grupo, mes por mes (organizador) ---------- */
const cumplesOcultos = () => ((D && D.config && D.config.cumples_ocultos) || []).map(Number);
const MESES_L = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIAS_C = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
function cumpleanos(admin) {
  const h = window.hoyAR(), aH = +h.slice(0, 4), mH = +h.slice(5, 7), dH = +h.slice(8, 10);
  const hoyT = Date.UTC(aH, mH - 1, dH), ids = new Set(activos().map((j) => j.id));
  const oc = cumplesOcultos(), conFecha = (D.perfiles || []).filter((x) => ids.has(x.jugador_id) && mdPr(x));
  const P = conFecha.filter((x) => !oc.includes(x.jugador_id)), O = conFecha.filter((x) => oc.includes(x.jugador_id));
  const meses = [];
  for (let k = 0; k < 12; k++) {
    const m = ((mH - 1 + k) % 12) + 1, anio = aH + (mH - 1 + k >= 12 ? 1 : 0);
    const L = P.filter((x) => +mdPr(x).slice(0, 2) === m).map((x) => {
      let d = +mdPr(x).slice(3, 5);
      if (m === 2 && d === 29 && !esBisiesto(anio)) d = 28;
      const t = Date.UTC(anio, m - 1, d), dias = Math.round((t - hoyT) / 864e5), e = edadPr(x), cumple = e === null ? '' : (dias <= 0 ? e : e + 1);
      return { id: x.jugador_id, d, dias, cumple, dow: DIAS_C[new Date(t).getUTCDay()] };
    }).sort((a, b) => a.d - b.d);
    if (L.length) meses.push({ m, anio, L });
  }
  const sinFecha = grupos().tit.concat(grupos().sup).filter((i) => !conFecha.some((x) => x.jugador_id === i.jugador_id)).length;
  const todo = !!S.cumpleTodo, ver = todo ? meses : meses.slice(0, 3);
  const cuando = (x) => x.dias === 0 ? '<b class="cu-hoy">¡Hoy! 🎉</b>' : x.dias === 1 ? '<b>Mañana</b>' : x.dias < 0 ? 'Ya cumplió' : x.dias <= 31 ? `En ${x.dias} días` : '';
  if (!admin && !P.length) return '';
  let h2 = `<section class="card${admin ? '' : ' cu-ver'}" id="cumples"><div class="ttop"><h2>🎂 Cumpleaños</h2>${P.length ? `<span class="cuenta"><b>${P.length}</b> con fecha</span>` : ''}</div>`;
  if (!P.length) h2 += '<p class="empty">Todavía nadie cargó su fecha de nacimiento. Cada uno la pone en <b>Perfil</b>, o se la cargás vos con 🛡️ Perfil en la lista.</p>';
  ver.forEach(({ m, anio, L }) => {
    h2 += `<div class="cu-mes"><p class="cu-tit">${MESES_L[m - 1]}${anio !== aH ? ' ' + anio : ''}<span>${L.length === 1 ? '1 cumple' : L.length + ' cumples'}</span></p><ul class="cu-lista">${L.map((x) => `
      <li class="${x.dias < 0 ? 'pasado' : x.dias === 0 ? 'hoy' : ''}"><span class="cu-dia"><b>${x.d}</b><small>${x.dow}</small></span>
        <span class="cu-nom"><span>${esc(nombre(x.id))}${escuditos(x.id, 15)}</span><small>${x.cumple === '' ? (x.dias < 0 ? 'Ya cumplió' : 'Cumple') : (x.dias < 0 ? 'Cumplió' : 'Cumple') + ' ' + x.cumple}</small></span>
        <span class="cu-cuando">${cuando(x)}</span>
        ${admin ? `<button class="cu-x" data-act="cuSacar" data-id="${x.id}" aria-label="Sacar a ${esc(nombre(x.id))} de cumpleaños" title="Sacar de la lista">✕</button>` : ''}</li>`).join('')}</ul></div>`;
  });
  if (meses.length > 3) h2 += `<button class="btn ghost full" style="margin-top:12px" data-act="cumpleTodo" aria-expanded="${todo}">${todo ? 'Ver menos' : `📅 Ver todo el año (${P.length})`}</button>`;
  if (admin && O.length) h2 += `<details class="cu-ocultos" id="dCuOc"><summary>🙈 Sacados de la lista <span class="cuenta"><b>${O.length}</b></span></summary>
    <ul class="cu-lista">${O.map((x) => `<li class="oc"><span class="cu-nom"><span>${esc(nombre(x.jugador_id))}${escuditos(x.jugador_id, 15)}</span><small>${+mdPr(x).slice(3, 5)} de ${MESES_L[+mdPr(x).slice(0, 2) - 1].toLowerCase()}</small></span>
      <button class="mini" data-act="cuVolver" data-id="${x.jugador_id}">↩️ Volver a agregar</button></li>`).join('')}</ul></details>`;
  if (admin && P.length && sinFecha) h2 += `<p class="hint" style="margin:12px 0 0;text-align:center">${sinFecha === 1 ? '1 anotado no cargó' : sinFecha + ' anotados no cargaron'} su fecha. Se la podés poner con 🛡️ Perfil en la lista.</p>`;
  if (!admin && !(miJugadorId() && P.some((x) => x.jugador_id === miJugadorId()))) h2 += '<p class="hint" style="margin:12px 0 0;text-align:center">¿No estás? Cargá tu fecha de nacimiento en <button class="link" data-act="perfil">Perfil</button>.</p>';
  return h2 + '</section>';
}

/* ---------- Modo del grupo (Ajustes) ---------- */
function modoCard() {
  const m = esConv() ? 'convocatoria' : 'amigos';
  const op = [['amigos', '⚽', 'Partido entre amigos', 'Cada uno se anota solo con Voy / No voy. Cuando se llena el cupo, los equipos se arman solos.'],
    ['convocatoria', '📋', 'Convocatoria de equipo', 'Tu equipo con nombre y escudo. Se anotan los que quieren jugar o los convocás vos, y elegís titulares y suplentes.']];
  return `<section class="card" id="modoGrupo"><h2>⚙️ ¿Cómo usan la app?</h2><p class="hint" style="margin:0 0 12px">Lo podés cambiar cuando quieras. El tercer tiempo funciona igual en los dos.</p>
    <div class="tg" role="radiogroup" aria-label="Cómo usan la app">${op.map(([k, i, t, d]) => `<button type="button" role="radio" class="${k === m ? 'on' : ''}" data-act="modoGrupo" data-m="${k}" aria-checked="${k === m}"><span class="ico" aria-hidden="true">${i}</span><span><b>${t}</b><small>${d}</small></span><i class="rad" aria-hidden="true"></i></button>`).join('')}</div></section>`;
}
function cambiarModo(m) {
  if ((m === 'convocatoria') === esConv()) return;
  const conv = m === 'convocatoria', c = D.config, p = D.partido;
  const pasar = (cupo) => (conv ? Math.max(2, Math.round(cupo / 2)) : Math.min(30, cupo * 2));
  if (!confirm(conv ? '¿Pasar a Convocatoria de equipo? Vos acomodás titulares y suplentes, y elegís si los jugadores se pueden anotar solos.' : '¿Pasar a Partido entre amigos? Los jugadores se van a anotar solos y los equipos se arman al llenarse el cupo.')) return;
  hacer(async () => {
    await API.admin.config({ modo: m, cupo: pasar(c.cupo) });
    if (p && D.esActual) { await API.admin.editar(p.id, { cupo: pasar(p.cupo) }); await API.admin.formacion(p.id, {}); }
  }, conv ? 'Listo: ahora es Convocatoria de equipo' : 'Listo: ahora es Partido entre amigos');
}

/* ---------- Plantel y convocados (modo convocatoria) ---------- */
const plantelFuera = () => ((D.config && D.config.plantel_fuera) || []).map(Number);
const plantel = () => activos().filter((j) => !plantelFuera().includes(j.id)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
const posTxt = (jid) => { const ps = posDe(jid); return ps.length ? POS.filter(([k]) => ps.includes(k)).map(([, , n]) => n).join(' / ') : ''; };
function rivalTxt(p) { return p && p.rival ? 'vs ' + p.rival : ''; }
function rivalCard() {
  const p = D.partido, c = p.condicion || '', ti = p.tipo || '', ins = p.instancia || '';
  const mF = /^Fecha\s*(\d+)?$/i.exec(ins), et = !ins ? 'fecha' : mF ? 'fecha' : (ETAPAS.find(([, l]) => l.toLowerCase() === ins.toLowerCase()) || ['otra'])[0];
  return `<section class="card" id="rivalCard"><h2>🆚 Próximo partido</h2>
    <form id="fRival"><p class="lbl rv-l">¿Qué partido es?</p>
    <div class="seg2" role="radiogroup" aria-label="Tipo de partido">${[['amistoso', '🤝 Amistoso'], ['torneo', '🏆 Torneo']].map(([k, l]) => `<label class="segb"><input type="radio" name="tipo" value="${k}" ${ti === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <div class="rv-torneo"><label>Nombre del torneo<input name="torneo" data-keep maxlength="40" value="${esc(p.torneo || '')}" placeholder="Ej: Liga del barrio" autocomplete="off"></label>
      <label>Instancia<select name="etapa" data-keep>${ETAPAS.map(([k, l]) => `<option value="${k}"${k === et ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="rv-fn">Número de fecha<input name="fechaN" data-keep type="number" min="1" max="60" inputmode="numeric" value="${mF && mF[1] ? mF[1] : ''}" placeholder="Ej: 3"></label>
      <label class="rv-otra">¿Cuál?<input name="otraInst" data-keep maxlength="40" value="${et === 'otra' ? esc(ins) : ''}" placeholder="Ej: Repechaje"></label></div>
    <div class="rv-cupo">${selModalidad('rvCupo', p.cupo)}<label>Jugadores por equipo (titulares)<input type="number" name="cupo" id="rvCupo" data-keep min="2" max="30" inputmode="numeric" value="${p.cupo}"></label></div>
    <label>Rival<input name="rival" id="rvNom" data-keep maxlength="40" value="${esc(p.rival || '')}" placeholder="Ej: Los Pumas FC" autocomplete="off"></label>
    <div class="seg2" role="radiogroup" aria-label="Local o visitante">${[['local', '🏠 Local'], ['visitante', '🚌 Visitante']].map(([k, l]) => `<label class="segb"><input type="radio" name="condicion" value="${k}" ${c === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <button class="btn full" type="submit" style="margin-top:10px">Guardar</button></form>
    ${tipoTxt(p) ? `<p class="hint rv-ver">Los jugadores ven: <b>${esc(tipoTxt(p))}</b></p>` : ''}</section>`;
}
// El equipo: nombre, escudo y si los jugadores se pueden anotar solos
function equipoCard() {
  const c = D.config, e = escudoVista(), ab = convAbierta();
  return `<section class="card" id="equipoCard"><h2>🛡️ Tu equipo</h2>
    <div class="eq-top"><label class="eq-esc" title="${e ? 'Cambiar el escudo' : 'Subir el escudo'}">${e ? `<img src="${esc(e)}" alt="Escudo">` : '<span>🛡️<small>Escudo</small></span>'}<input type="file" accept="image/*" data-escudo hidden></label>
      <form id="fEquipo" class="eq-f"><label>Nombre del equipo<input name="equipo" data-keep maxlength="40" value="${esc(c.equipo || '')}" placeholder="Ej: Los Halcones FC" autocomplete="off"></label><button class="btn sm" type="submit">Guardar nombre</button></form></div>
    <div class="eq-acc"><label class="btn sm ghost">📸 ${e ? 'Cambiar escudo' : 'Subir escudo'}<input type="file" accept="image/*" data-escudo hidden></label>${e ? '<button class="btn sm ghost" data-act="escudoQuitar">Quitar escudo</button>' : ''}</div>
    <p class="hint" style="margin:8px 0 14px">El nombre y el escudo aparecen arriba de todo y en la convocatoria que mandás.</p>
    <label class="tt-check"><input type="checkbox" id="convAb"${ab ? ' checked' : ''}> 🙋 Que los jugadores se anoten solos</label>
    <p class="hint" style="margin:6px 0 0">${ab ? 'Mandás el link y se anota el que quiere jugar: entran de titulares hasta llenar el cupo y después de suplentes. Vos acomodás titulares y suplentes cuando quieras.' : 'Solo vos elegís a los convocados. Los jugadores ven la lista, el tercer tiempo y la charla.'}</p></section>`;
}
function convocatoriaCard() {
  const p = D.partido, { tit, sup } = grupos(), edita = abierto(), L = plantel();
  const rolDe = (id) => (tit.some((i) => i.jugador_id === id) ? 't' : sup.some((i) => i.jugador_id === id) ? 's' : '');
  const conv = L.filter((j) => rolDe(j.id)), resto = L.filter((j) => !rolDe(j.id));
  const orden = [...conv.filter((j) => rolDe(j.id) === 't'), ...conv.filter((j) => rolDe(j.id) === 's'), ...resto];
  const fila = (j) => { const r = rolDe(j.id), pt = posTxt(j.id), pr = perfilDe(j.id), e = edadPr(pr);
    return `<li class="${r ? 'si' : 'no'}">
      <button class="ck" data-act="convocar" data-id="${j.id}" data-rol="${r ? 'no' : (tit.length < p.cupo ? 'titular' : 'suplente')}" aria-pressed="${!!r}" aria-label="${r ? 'Desconvocar' : 'Convocar'} a ${esc(j.nombre)}" ${edita ? '' : 'disabled'}>${r ? '✓' : ''}</button>
      <span class="nm2"><span>${esc(j.nombre)}${r && seAnoto(j.id) ? ' <span class="solo" title="Se anotó solo">🙋</span>' : ''}${escuditos(j.id, 15)}</span><small>${[pt, e !== null ? e + ' años' : ''].filter(Boolean).join(' · ') || '&nbsp;'}</small></span>
      ${r ? `<button class="rol ${r}" data-act="convocar" data-id="${j.id}" data-rol="${r === 't' ? 'suplente' : 'titular'}" ${edita ? '' : 'disabled'} aria-label="Pasar a ${r === 't' ? 'suplente' : 'titular'}">${r === 't' ? '⭐ Titular' : 'Suplente'}</button>`
        : `<span class="pl-acc"><button class="rol" data-act="convocar" data-id="${j.id}" data-rol="${tit.length < p.cupo ? 'titular' : 'suplente'}" ${edita ? '' : 'disabled'}>Convocar</button><button class="cu-x" data-act="plantelSacar" data-id="${j.id}" aria-label="Sacar a ${esc(j.nombre)} del plantel" title="Sacar del plantel">✕</button></span>`}</li>`; };
  const fuera = D.jugadores.filter((j) => plantelFuera().includes(j.id));
  return `<section class="card" id="convocados"><div class="ttop"><h2>📋 Convocados</h2><span class="cuenta"><b>${tit.length + sup.length}</b>/${L.length} del plantel</span></div>
    ${convAbierta() && conv.some((j) => seAnoto(j.id)) ? '<p class="hint" style="margin:0 0 8px">🙋 = se anotó solo desde el link</p>' : ''}
    <div class="cnt"><span><b>${tit.length}<small>/${p.cupo}</small></b>titulares</span><span><b>${sup.length}</b>suplentes</span><span><b>${resto.length}</b>sin convocar</span></div>
    ${L.length ? `<ul class="plant">${orden.map(fila).join('')}</ul>` : '<p class="empty">Todavía no hay nadie en el plantel. Agregalos abajo.</p>'}
    <form id="fPlantel" class="pl-f" style="margin-top:12px"><input name="nombre" id="plNom" data-keep maxlength="30" placeholder="Nombre del jugador" autocomplete="off" aria-label="Agregar jugador"><div class="dos"><button class="btn" type="submit" name="a" value="conv"${edita ? '' : ' disabled'}>➕ Anotar al partido</button><button class="btn ghost" type="submit" name="a" value="plantel">Solo al plantel</button></div></form>
    ${fuera.length ? `<details class="cu-ocultos" id="dPlFuera"><summary>🙈 Sacados del plantel <span class="cuenta"><b>${fuera.length}</b></span></summary><ul class="cu-lista">${fuera.map((j) => `<li class="oc"><span class="cu-nom"><span>${esc(j.nombre)}</span></span><button class="mini" data-act="plantelVolver" data-id="${j.id}">↩️ Volver al plantel</button></li>`).join('')}</ul></details>` : ''}
    <div class="dos" style="margin-top:12px"><button class="btn" data-act="compartirConv">📸 Mandar convocatoria</button><button class="btn ghost" data-act="copiar" data-txt="${esc(urlPublica())}">Copiar link</button></div></section>`;
}
// Lo que ven los jugadores: titulares y suplentes
function convocadosLista() {
  const { tit, sup } = grupos(), yo = miJugador();
  if (!tit.length && !sup.length) return '<section class="card" id="lista"><h2>Convocados</h2><p class="empty">El organizador todavía no armó la convocatoria.</p></section>';
  const CORTA = { Mediocampista: 'Medio' };   // en el recuadro chico va la palabra corta, para que entre
  const item = (i, k) => { const pt0 = posTxt(i.jugador_id).split(' / ')[0], pt = CORTA[pt0] || pt0;
    const e = edadPr(perfilDe(i.jugador_id)), sub = [pt, e !== null ? e + ' años' : ''].filter(Boolean).join(' · ');
    // el escudo chiquito va al lado de la edad (si tiene foto; si no, el escudo ya es su círculo)
    const jj = (D.jugadores || []).find((x) => x.id === i.jugador_id), cl = misClubes({ clubes: ((perfilDe(i.jugador_id) || {}).clubes) || [] })[0];
    const escE = cl && jj && imgSegura(jj.foto || '') ? `<span class="lm-esc">${insignia(cl.c, 16, cl.o)}</span>` : '';
    return `<li${yo && yo.id === i.jugador_id ? ' class="yo"' : ''}><span class="n">${k}</span>${caraJug(i.jugador_id, 40, '', true, true)}<span class="lm-t"><span class="lm-n">${esc(nombre(i.jugador_id))}</span>${sub || escE ? `<small>${sub ? sub.split(' · ').map((x, n, A) => `<span class="nw">${esc(x)}${n === A.length - 1 ? escE : ''}</span>`).join(' · ') : escE}</small>` : ''}</span></li>`; };
  return `<section class="card" id="lista"><div class="ttop"><h2>Convocados</h2><span class="cuenta"><b>${tit.length + sup.length}</b></span></div>
    ${tit.length ? `<p class="lm-sub" style="margin-top:0">⭐ Titulares</p><ol class="lmini">${tit.map((i, k) => item(i, k + 1)).join('')}</ol>` : ''}
    ${sup.length ? `<p class="lm-sub">Suplentes</p><ol class="lmini">${sup.map((i, k) => item(i, tit.length + k + 1)).join('')}</ol>` : ''}
    <div class="dos lm-btns"><button class="btn ghost wa-btn" data-act="compartirConv">📸 Compartir</button><button class="btn ghost" data-act="copiar" data-txt="${esc(urlPublica())}">Copiar link</button></div></section>`;
}
// ¿Quién sos? (en convocatoria nadie se anota solo: cada uno elige su nombre del plantel)
function quienSos() {
  return `<form id="fSoy" class="wsoy"><select name="j" aria-label="¿Quién sos?"><option value="">¿Quién sos? Elegí tu nombre</option>${plantel().map((j) => `<option value="${esc(j.nombre)}">${esc(j.nombre)}</option>`).join('')}</select><button class="wbtn voy chico" type="submit">Listo</button></form>`;
}
function convWidget() {
  const yoN = getYo().nombre, yo = miJugador(), ins = yo && D.inscripciones.find((i) => i.jugador_id === yo.id);
  const ab = convAbierta() && abierto();
  if (!yoN) return `<div class="wconv">${ab ? '<button class="wbtn voy wq" data-act="voyNombre" data-r="voy">🙋 Quiero jugar</button><p class="wcv-o">¿Ya estás en el plantel? Elegí tu nombre</p>' : ''}${quienSos()}</div>`;
  const baja = ab ? `<button class="link wcv-b" data-act="bajarme">${S.confirmar === 'bajarme' ? '¿Seguro? Tocá de nuevo para bajarte' : 'Me bajo'}</button>` : '';
  const pt = yo ? posTxt(yo.id).split(' / ')[0] : '';
  if (ins && ins.estado === 'anotado') return `<div class="wconv"><p class="wcv-t">✓ Estás convocado</p><p class="wcv-s">⭐ Titular${pt ? ' · ' + esc(pt) : ''}</p>${baja}</div>`;
  if (ins && ins.estado === 'suplente') return `<div class="wconv"><p class="wcv-t">✓ Estás convocado</p><p class="wcv-s">Suplente${pt ? ' · ' + esc(pt) : ''}</p>${baja}</div>`;
  if (ab) return `<div class="wconv"><p class="wcv-t no">${ins && ins.estado === 'no_va' ? 'Dijiste que no podés' : ins && ins.estado === 'bajado' ? 'Te bajaste de este partido' : 'Todavía no estás anotado'}</p>
    <div class="wbar"><button class="wbtn voy" data-act="responder" data-r="voy">🙋 Quiero jugar</button>${ins && ins.estado === 'no_va' ? '' : '<button class="wbtn" data-act="responder" data-r="no_voy">No puedo</button>'}</div>
    <p class="wcv-s">${esc(yoN)} · <button class="link" data-act="noSoy">No soy ${esc(yoN)}</button></p></div>`;
  return `<div class="wconv"><p class="wcv-t no">Esta vez no estás convocado</p><p class="wcv-s">${esc(yoN)} · <button class="link" data-act="noSoy">No soy ${esc(yoN)}</button></p></div>`;
}

/* ---------- Formación en la cancha ---------- */
const ESQUEMAS = { 5: ['2-1-1', '1-2-1', '2-2', '3-1'], 6: ['2-2-1', '3-1-1', '2-1-2'], 7: ['2-3-1', '3-2-1', '3-1-2', '2-2-2'], 8: ['3-3-1', '2-3-2', '3-2-2'], 9: ['3-3-2', '3-4-1', '4-3-1'], 10: ['4-3-2', '3-4-2', '4-4-1'], 11: ['4-4-2', '4-3-3', '3-5-2', '5-3-2'] };
const porLado = () => { const p = D.partido; return p ? (esConv() ? p.cupo : Math.round(p.cupo / 2)) : 0; };
function esquemasDe(n) {
  if (ESQUEMAS[n]) return ESQUEMAS[n];
  const r = Math.max(n - 1, 1), a = Math.ceil(r / 3), b = Math.ceil((r - a) / 2), c = r - a - b;
  return [[a, b, c].filter((x) => x > 0).join('-')];
}
const lineas = (e) => String(e).split('-').map(Number);
// Puestos de un esquema: "0-0" es el arquero; "L-i" es el jugador i de la línea L (1 = defensa)
function puestos(e) { const out = [{ k: '0-0', l: 0, i: 0, n: 1 }]; lineas(e).forEach((n, li) => { for (let i = 0; i < n; i++) out.push({ k: (li + 1) + '-' + i, l: li + 1, i, n }); }); return out; }
const NOMBRE_LINEA = (l, total) => (l === 0 ? 'ARQ' : l === 1 ? 'DEF' : l === total ? 'DEL' : 'MED');
// Dónde va cada puesto (en %): una cancha entera para un equipo, o media cancha por equipo
// Ancho para el nombre de cada jugador en la cancha: todo el espacio entre él y su vecino, sin pisarse
const anchoFicha = (n, pk, conv) => pk === '0-0' ? (conv ? 40 : 34) : n === 1 ? 44 : 100 / (n + 1) - 1.5;
function lugarPuesto(pt, total, lado) {
  let y; const x = pt.l === 0 ? 50 : ((pt.i + 1) * 100) / (pt.n + 1);
  if (lado === 'todo') y = pt.l === 0 ? 88 : total === 1 ? 48 : 72 - ((pt.l - 1) * 52) / (total - 1);
  else { const yb = pt.l === 0 ? 91.5 : total === 1 ? 70 : 81.5 - ((pt.l - 1) * 25) / (total - 1); y = lado === 'b' ? yb : 100 - yb; }
  return { x: Math.min(88, Math.max(12, x)), y };
}
// Para mirar la formación (no para armarla): en cada línea los que están ubicados quedan repartidos parejo,
// centrados y todos a la misma altura, aunque la línea tenga lugares vacíos
function puestosParejos(e, P) {
  const L = {}; puestos(e).forEach((pt) => { if (P[pt.k]) (L[pt.l] = L[pt.l] || []).push(pt); });
  const out = []; Object.values(L).forEach((fila) => fila.sort((a, b) => a.i - b.i).forEach((pt, j) => out.push({ ...pt, i: j, n: fila.length, jid: P[pt.k] })));
  return out;
}
function equipoForm(k) {
  const p = D.partido; if (!p) return [];
  if (esConv()) return k === 'a' ? grupos().tit.map((i) => i.jugador_id) : [];
  return (p.equipos && p.equipos[k]) || [];
}
function formDe(k, auto) {
  const p = D.partido, f = (p && p.formacion && p.formacion[k]) || {}, ops = esquemasDe(porLado());
  const e = ops.includes(f.e) ? f.e : ops[0], vale = new Set(puestos(e).map((x) => x.k)), J = equipoForm(k), P = {}, usados = new Set();
  Object.entries(f.p || {}).forEach(([pk, jid]) => { jid = +jid; if (vale.has(pk) && J.includes(jid) && !usados.has(jid)) { P[pk] = jid; usados.add(jid); } });
  let sugeridos = 0;
  if (auto) sugeridos = completarFormacion(e, P, J.filter((j) => !usados.has(j)), usados);
  return { e, p: P, banco: J.filter((j) => !usados.has(j)), sugeridos };
}
// Para los jugadores: si el organizador no ubicó a todos, la app completa la cancha según la posición de cada uno
function completarFormacion(e, P, sueltos, usados) {
  const total = lineas(e).length, tipo = (pt) => (pt.l === 0 ? 'arquero' : pt.l === 1 ? 'defensor' : pt.l === total ? 'delantero' : 'medio');
  const libres = () => puestos(e).filter((pt) => !P[pt.k]).sort((a, b) => Math.abs(a.i - (a.n - 1) / 2) - Math.abs(b.i - (b.n - 1) / 2));
  let n = 0; const poner = (pt, j) => { P[pt.k] = j; usados.add(j); n++; };
  for (let r = 0; r < 4; r++) sueltos.forEach((j) => { if (usados.has(j)) return; const pr = posDe(j)[r]; if (!pr) return; const pt = libres().find((x) => tipo(x) === pr); if (pt) poner(pt, j); });
  // El arco nunca queda vacío: si nadie es arquero, va al arco el que no eligió posición (o el último que queda)
  const resto = sueltos.filter((j) => !usados.has(j));
  if (!P['0-0'] && resto.length) { const j = resto.find((x) => !posDe(x).length) || resto[resto.length - 1]; poner(libres().find((x) => x.l === 0), j); }
  sueltos.filter((j) => !usados.has(j)).sort((a, b) => posDe(b).length - posDe(a).length).forEach((j) => {
    const L = libres(), pt = L.find((x) => x.l !== 0) || L[0]; if (pt) poner(pt, j);
  });
  return n;
}
function formacionGuardar(k, cambio) {
  const p = D.partido, f = JSON.parse(JSON.stringify(p.formacion || {})), act = formDe(k);
  f[k] = { e: act.e, p: Object.assign({}, act.p) };
  cambio(f[k]);
  p.formacion = f; S.formSel = null; render();   // se ve al instante
  API.admin.formacion(p.id, f).then(() => recargar(), (e) => { toast((e && e.message) || 'No se pudo guardar la formación'); recargar(); });
}
function ubicar(k, jid, pk) {
  formacionGuardar(k, (F) => {
    const antes = Object.keys(F.p).find((x) => +F.p[x] === jid), otro = F.p[pk];
    if (antes) delete F.p[antes];
    if (otro && +otro !== jid && antes) F.p[antes] = otro;   // si el puesto estaba ocupado, se intercambian
    F.p[pk] = jid;
  });
}
// Dentro del círculo de la cancha: la foto de su tarjeta (con el escudo chiquito), o el escudo, o la inicial
function caraFicha(jid, conEscudo = true) {   // en la formación va sin el escudo chiquito
  const j = (D.jugadores || []).find((x) => x.id === jid), f = j && imgSegura(j.foto || '');
  const c = misClubes({ clubes: ((perfilDe(jid) || {}).clubes) || [] })[0];
  if (f) return `<img class="sl-f" src="${esc(f)}" alt="" loading="lazy" decoding="async">${c && conEscudo ? `<span class="sl-e">${insignia(c.c, 18, c.o)}</span>` : ''}`;
  if (c) return `<span class="sl-esc">${insignia(c.c, 26, c.o)}</span>`;
  return iniciales(nombre(jid));
}
function formacion(admin) {
  const p = D.partido; if (!p) return '';
  const conv = esConv(), eqs = conv ? ['a'] : ['a', 'b'];
  if (!conv && !(p.equipos && (p.equipos.a.length || p.equipos.b.length))) return admin ? '' : '';
  const F = { a: formDe('a', !admin), b: conv ? null : formDe('b', !admin) };
  const hay = eqs.some((k) => Object.keys(F[k].p).length), sug = !admin && eqs.some((k) => F[k].sugeridos);
  if (!admin && !hay) return '';
  const k = conv ? 'a' : (S.formEq === 'b' ? 'b' : 'a'), yo = miJugador(), sel = admin ? S.formSel : null;
  const nomEq = { a: conv ? nombreVista() : 'Pecheras', b: 'Sin pechera' };
  const ficha = (kk, jid, pk, pos, n) => `<div class="sl ${kk === 'a' && !conv ? 'pe' : 'sp'}${sel === jid ? ' sel' : ''}${yo && yo.id === jid ? ' yo' : ''}" style="left:${pos.x}%;top:${pos.y}%;width:${anchoFicha(n, pk, conv).toFixed(1)}%"${admin && kk === k ? ` data-slot="${pk}" data-eq="${kk}"` : ''}>
      <span class="c"${admin && kk === k ? ` data-drag="${jid}" data-eq="${kk}" role="button" tabindex="0" aria-label="${esc(nombre(jid))}"` : ` data-act="verCara" data-id="${jid}" role="button" tabindex="0" aria-label="Ver en grande: ${esc(nombre(jid))}"`}>${caraFicha(jid, false)}</span><span class="t">${esc(nombre(jid))}</span></div>`;
  let cancha = '';
  eqs.forEach((kk) => {
    const pts = puestos(F[kk].e), total = lineas(F[kk].e).length, lado = conv ? 'todo' : kk;
    if (!(admin && kk === k)) { puestosParejos(F[kk].e, F[kk].p).forEach((pt) => { cancha += ficha(kk, pt.jid, pt.k, lugarPuesto(pt, total, lado), pt.n); }); return; }
    pts.forEach((pt) => {
      const pos = lugarPuesto(pt, total, lado), jid = F[kk].p[pt.k];
      if (jid) cancha += ficha(kk, jid, pt.k, pos, pt.n);
      else if (admin && kk === k) cancha += `<div class="sl vac${sel ? ' ok' : ''}" style="left:${pos.x}%;top:${pos.y}%" data-slot="${pt.k}" data-eq="${kk}"><span class="c">+</span><span class="t">${NOMBRE_LINEA(pt.l, total)}</span></div>`;
    });
  });
  const ub = (kk) => Object.keys(F[kk].p).length, n = equipoForm(k).length;
  let h = `<section class="card" id="formacion"><div class="ttop"><h2>🥅 ${conv ? 'Formación' : 'Formación de los equipos'}</h2>${admin ? `<span class="cuenta"><b>${ub(k)}</b>/${puestos(F[k].e).length} ubicados</span>` : ''}</div>`;
  if (admin) {
    if (!conv) h += `<div class="eqt" role="tablist">${['a', 'b'].map((kk) => `<button type="button" role="tab" class="${kk === k ? 'on' : ''}" data-act="formEq" data-k="${kk}" aria-selected="${kk === k}">${kk === 'a' ? '🦺' : '⚪'} ${nomEq[kk]}</button>`).join('')}</div>`;
    h += `<div class="esq" role="group" aria-label="Esquema">${esquemasDe(porLado()).map((e) => `<button type="button" class="${e === F[k].e ? 'on' : ''}" data-act="formEsq" data-k="${k}" data-e="${e}" aria-pressed="${e === F[k].e}">${e}</button>`).join('')}</div>`;
  } else {
    if (p.resultado) h += `<p class="ganador">${resTxt(p)}</p>`;
    const ht = [conv ? 'Esquema ' + F.a.e : '', sug ? 'Armada por la app según la posición de cada uno' : ''].filter(Boolean).join(' · ');
    if (ht) h += `<p class="hint" style="margin:0 0 10px">${ht}</p>`;
  }
  const lados = conv ? '' : `<span class="lado la" aria-hidden="true">🦺 Pecheras</span><span class="lado lb" aria-hidden="true">⚪ Sin pechera</span>`;
  h += `<div class="cancha${conv ? '' : ' dos-eq'}" id="cancha"><i class="ln med"></i><i class="ln cir"></i><i class="ln ar1"></i><i class="ln ar2"></i><i class="ln ch1"></i><i class="ln ch2"></i>${lados}${cancha}</div>`;
  if (admin) {
    const B = F[k].banco;
    h += `<p class="bl">${conv ? 'Titulares sin ubicar' : (k === 'a' ? '🦺 ' : '⚪ ') + nomEq[k] + ' sin ubicar'} · arrastralos a un puesto</p>
      <div class="banco" id="banco">${B.length ? B.map((jid) => `<button type="button" class="ch${!conv && k === 'a' ? ' pe' : ''}${sel === jid ? ' sel' : ''}" data-drag="${jid}" data-eq="${k}"><i>${iniciales(nombre(jid))}</i>${esc(nombre(jid))}</button>`).join('') : `<span class="hint" style="margin:0">${n ? '¡Todos ubicados! 👌' : (conv ? 'Primero elegí a los titulares en Convocados.' : 'Todavía no hay equipos.')}</span>`}</div>
      ${sel && Object.values(F[k].p).includes(sel) ? `<div class="dos" style="margin-top:10px"><button class="btn ghost" data-act="formSacar" data-k="${k}" data-id="${sel}">↩️ Sacar a ${esc(nombre(sel))}</button><button class="btn ghost" data-act="formSel" data-id="">Listo</button></div>` : ''}
      <p class="hint" style="margin:10px 0 0">Arrastrá a cada uno a su puesto, o tocalo y después tocá el puesto. Si lo soltás sobre otro jugador, cambian de lugar.</p>
      ${hay ? '<button class="btn full" style="margin-top:12px" data-act="compartirForm">📸 Mandar formación al grupo</button>' : ''}`;
  } else {
    const resto = eqs.flatMap((kk) => F[kk].banco);
    if (resto.length) h += `<p class="bl">También juegan</p><div class="banco">${resto.map((jid) => `<span class="ch"><i>${iniciales(nombre(jid))}</i>${esc(nombre(jid))}</span>`).join('')}</div>`;
    h += `<button class="btn ghost full wa-btn" style="margin-top:12px" data-act="compartirForm" data-auto="1">📸 Compartir formación</button>`;
  }
  return h + '</section>';
}
// En el círculo va solo la inicial: la primera letra del nombre (sin paréntesis ni otros signos)
const iniciales = (n) => { const m = String(n || '').match(/\p{L}|\d/u); return m ? esc(m[0].toUpperCase()) : '⚽'; };
// ---------- Secciones por color, con filas que se abren (diseño minimalista) ----------
// Abre los desplegables que contienen un elemento (para poder ir hasta él)
function abrirPadres(el) { let d = el && el.closest ? el.closest('details:not([open])') : null; while (d) { d.open = true; d = d.parentElement ? d.parentElement.closest('details:not([open])') : null; } }
const ICO_F = {
  lista: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
  clima: 'M7 16a4 4 0 0 1 .5-8A6 6 0 0 1 19 10a3.5 3.5 0 0 1-1 6.8z',
  amigos: 'M9 8a3.5 3.5 0 1 0 0 .01M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 6',
  charla: 'M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 20 12z',
  encuesta: 'M5 20V11M12 20V4M19 20v-7',
  mvp: 'M12 3l2.6 5.6 6.1.6-4.6 4.1 1.3 6-5.4-3.1-5.4 3.1 1.3-6-4.6-4.1 6.1-.6z',
  cumple: 'M4 21h16M5 21v-8h14v8M5 16.5c2.3 1.5 4.7 1.5 7 0s4.7-1.5 7 0M12 13V9M12 6.5v.01',
  idea: 'M9 18h6M10 21h4M12 3a6 6 0 0 1 4 10.5c-.8.8-1 1.5-1 2.5H9c0-1-.2-1.7-1-2.5A6 6 0 0 1 12 3z',
  cancha: 'M3 5h18v14H3zM12 5v14M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M3 9h3v6H3M21 9h-3v6h3',
  plata: 'M3 6h18v13H3zM3 10.5h18M7 15h3'
};
const icoF = (k) => `<span class="sf-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${ICO_F[k] || ICO_F.lista}"/></svg></span>`;
// Convierte un recuadro en una fila que se abre al tocarla (lo de adentro queda igual)
function fila(html, ico, titulo, valor = '', abierta = false) {
  if (!html) return '';
  const t = html.trim();
  const sum = `${icoF(ico)}<span class="sf-t">${titulo}</span>${valor ? `<span class="sf-v">${valor}</span>` : ''}<span class="sf-fl" aria-hidden="true">›</span>`;
  if (/^<details\b/.test(t)) return t.replace(/^<details class="([^"]*)"/, () => '<details class="sfila sf-det"').replace(/<summary([^>]*)>[\s\S]*?<\/summary>/, `<summary$1>${sum}</summary>`);
  const m = t.match(/^<section class="([^"]*)"([^>]*)>/);
  if (!m || !t.endsWith('</section>')) return t;
  const id = (m[2].match(/\bid="([^"]+)"/) || [])[1] || '';
  const cuerpo = t.slice(m[0].length, t.length - '</section>'.length);
  return `<details class="sfila"${id ? ` id="f-${id}"` : ''}${abierta ? ' open' : ''}><summary class="sf-sum">${icoF(ico)}<span class="sf-t">${titulo}</span>${valor ? `<span class="sf-v">${valor}</span>` : ''}<span class="sf-fl" aria-hidden="true">›</span></summary>
    <div class="sf-cuerpo ${m[1].replace(/\bcard\b/, '').trim()}"${m[2]}>${cuerpo}</div></details>`;
}
// Un sector de color con su título y sus filas
function sector(tipo, titulo, partes) {
  const h = partes.filter(Boolean).join('');
  return h ? `<section class="card sector sg-${tipo}"><p class="sg-tit">${titulo}</p>${h}</section>` : '';
}
// Si ya estás anotado, tu lugar y el pago quedan en una fila; si no, el formulario va arriba
const respChica = (r) => getYo().nombre && !S.amigoForm && /^<section class="card" id="resp"><h2>(Estás anotado|Sos suplente)/.test(r.trim());
function respArriba() { const r = respuesta(); return respChica(r) ? '' : r; }
function respFila() {
  const r = respuesta();
  if (!respChica(r)) return '';
  const yo = miJugador(), ins = yo && D.inscripciones.find((i) => i.jugador_id === yo.id);
  const v = ins && ins.estado === 'suplente' ? 'Suplente' : (ins && ins.pago ? 'Pagado' : ins && ins.aviso_pago ? 'Avisaste' : 'Falta pagar');
  return fila(r, 'plata', 'Tu lugar y el pago', v);
}
// La previa, después del partido y el grupo: iguales para los dos modos
function sectoresAbajo() {
  const pm = mvpEnJuego(), abre = pm && mvpAbierto(pm);
  return sector('previa', 'La previa', [fila(charlaCard(false), 'charla', 'Charla del partido', cuentaCharla()), fila(encuestasJ(), 'encuesta', 'Encuestas')])
    + sector('despues', 'Después del partido', [fila(mvpCard(false), 'mvp', 'MVP del partido', abre ? 'Votá' : '', !!avisoMvp()), fila(mvpAnteriorCard(), 'mvp', 'MVP del partido anterior')])
    + sector('grupo', 'El grupo', [regaloFila(), fila(cumpleanosLista(), 'cumple', 'Cumpleaños del grupo'), fila(sugerir(), 'idea', 'Sugerencias')]);
}
const cuentaLista = () => { const p = D.partido; if (!p) return ''; const n = (D.inscripciones || []).filter((i) => i.estado === 'anotado').length; return `${n} de ${p.cupo}`; };
const cuentaCharla = () => { const n = (D.charla || []).length; return n ? `${n} ${n === 1 ? 'mensaje' : 'mensajes'}` : ''; };
// Cara del jugador: la foto de su tarjeta con el escudo de su equipo en la esquina; sin foto, el escudo; sin nada, su inicial
function caraJug(id, tam = 36, cls = '', ver = false, sinEscudito = false) {   // sinEscudito: la foto sola, sin el escudo chiquito
  const j = (D && D.jugadores || []).find((x) => x.id === id), f = j && imgSegura(j.foto || '');
  const pr = perfilDe(id), c = misClubes({ clubes: (pr && pr.clubes) || [] })[0];
  const t = Math.round(tam), e = Math.round(tam * 0.5);
  // Si se puede tocar para verla en grande, es un botón; si no, un dibujo
  const ab = ver ? `<button type="button" class="cara-ver" data-act="verCara" data-id="${id}" aria-label="Ver en grande: ${esc(j ? j.nombre : '')}">` : '', ce = ver ? '</button>' : '';
  if (ver && (f || c)) return ab + caraJug(id, tam, cls, false, sinEscudito) + ce;
  if (f) return `<span class="cara con-foto ${cls}" style="--t:${t}px" aria-hidden="true"><img class="cara-f" src="${esc(f)}" alt="" loading="lazy" decoding="async">${c && !sinEscudito ? `<span class="cara-e">${insignia(c.c, e, c.o)}</span>` : ''}</span>`;
  if (c) return `<span class="cara solo-esc ${cls}" style="--t:${t}px" aria-hidden="true">${insignia(c.c, t, c.o)}</span>`;
  return `<span class="cara sin ${cls}" style="--t:${t}px" aria-hidden="true">${iniciales(j ? j.nombre : '')}</span>`;
}

// Arrastrar y soltar (con el dedo o el mouse). También anda tocar el jugador y después el puesto.
const ARR = { on: false, jid: 0, eq: '', x0: 0, y0: 0, fantasma: null };
document.addEventListener('pointerdown', (e) => {
  const d = e.target.closest('[data-drag]'); if (!d || !document.getElementById('cancha')) return;
  Object.assign(ARR, { on: false, jid: +d.dataset.drag, eq: d.dataset.eq, x0: e.clientX, y0: e.clientY, id: e.pointerId, origen: d });
});
document.addEventListener('pointermove', (e) => {
  if (!ARR.jid || e.pointerId !== ARR.id) return;
  if (!ARR.on) {
    if (Math.hypot(e.clientX - ARR.x0, e.clientY - ARR.y0) < 8) return;
    ARR.on = true;
    const f = document.createElement('div'); f.className = 'arrastre' + (ARR.eq === 'a' && !esConv() ? ' pe' : '');
    f.innerHTML = `<span class="c">${iniciales(nombre(ARR.jid))}</span><span class="t">${esc(nombre(ARR.jid))}</span>`; document.body.appendChild(f); ARR.fantasma = f;
    ARR.origen.classList.add('fant');
    document.querySelectorAll(`#cancha [data-slot][data-eq="${ARR.eq}"]`).forEach((x) => x.classList.add('ok'));
  }
  e.preventDefault();
  ARR.fantasma.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -60%) scale(1.12)`;
  document.querySelectorAll('#cancha .sl.sobre').forEach((x) => x.classList.remove('sobre'));
  const bajo = document.elementFromPoint(e.clientX, e.clientY), sl = bajo && bajo.closest(`[data-slot][data-eq="${ARR.eq}"]`);
  if (sl) sl.classList.add('sobre');
}, { passive: false });
function finArrastre(e) {
  if (!ARR.jid || (e && e.pointerId !== ARR.id)) return;
  const fue = ARR.on, jid = ARR.jid, eq = ARR.eq;
  if (ARR.fantasma) ARR.fantasma.remove();
  Object.assign(ARR, { on: false, jid: 0, fantasma: null });
  if (!fue) return;   // fue un toque: lo maneja el click
  ARR.ignorarClick = true; setTimeout(() => (ARR.ignorarClick = false), 50);
  const bajo = e && document.elementFromPoint(e.clientX, e.clientY), sl = bajo && bajo.closest(`[data-slot][data-eq="${eq}"]`);
  if (sl) ubicar(eq, jid, sl.dataset.slot); else render();
}
document.addEventListener('pointerup', finArrastre);
document.addEventListener('pointercancel', () => { if (ARR.fantasma) ARR.fantasma.remove(); Object.assign(ARR, { on: false, jid: 0, fantasma: null }); render(); });
// Tocar y tocar
document.addEventListener('click', (e) => {
  if (ARR.ignorarClick) { e.stopPropagation(); e.preventDefault(); return; }
  const c = document.getElementById('cancha'); if (!c) return;
  const d = e.target.closest('[data-drag]'), sl = e.target.closest('[data-slot]');
  if (S.formSel && sl && !d) { e.stopPropagation(); ubicar(sl.dataset.eq, S.formSel, sl.dataset.slot); return; }
  if (S.formSel && sl && d && +d.dataset.drag !== S.formSel) { e.stopPropagation(); ubicar(sl.dataset.eq, S.formSel, sl.dataset.slot); return; }
  if (d) { e.stopPropagation(); S.formSel = S.formSel === +d.dataset.drag ? null : +d.dataset.drag; render(); }
}, true);

/* ---------- Imágenes: convocatoria y formación ---------- */
/* ---------- Tercer tiempo para compartir: texto para WhatsApp e imagen ---------- */
function mensajeTercer() {
  const p = D.partido, C = D.comida || [], G = D.gastos || [], k = cuentas();
  let t = `🍖 *Tercer tiempo* · ${nombreVista()}\n📅 ${fechaLarga(p.fecha)}\n\n`;
  t += C.length ? `*Se quedan ${C.length}:* ${C.map((c) => nombre(c.jugador_id)).join(', ')}\n` : 'Todavía no se anotó nadie.\n';
  if (G.length) {
    t += `\n🧾 *Gastos*\n${G.map((g) => `• ${nombre(g.jugador_id)}: ${pesos(g.monto)}${g.detalle ? ' (' + g.detalle + ')' : ''}`).join('\n')}\n`;
    t += `\nTotal ${pesos(k.total)} entre ${k.n} · *Cada uno ${pesos(k.cada)}*${redondeo('tercer') ? ' (redondeado)' : ''}\n`;
    t += k.pasos.length ? `\n💸 *Quién le pasa a quién*\n${k.pasos.map((x) => `• ${nombre(x.de)} → ${nombre(x.a)}: ${pesos(x.m)}`).join('\n')}\n` : (k.n ? '\n✅ Está todo parejo: nadie le debe a nadie.\n' : '');
  }
  return t + '\n' + urlPublica();
}
// Parte un texto en renglones que entren en el ancho
function renglones(g, txt, max) {
  const L = []; let a = '';
  String(txt).split(/\s+/).forEach((w) => { const b = a ? a + ' ' + w : w; if (g.measureText(b).width <= max || !a) a = b; else { L.push(a); a = w; } });
  if (a) L.push(a); return L;
}
async function imagenTercer() {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const p = D.partido, C = D.comida || [], G = D.gastos || [], k = cuentas();
  const F = '-apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif', W = 1080, X = 90, ancho = W - 2 * X;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = 5000; const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, W, 2200); gr.addColorStop(0, TEMA.b[0]); gr.addColorStop(0.55, TEMA.b[1]); gr.addColorStop(1, TEMA.b[2]); g.fillStyle = gr; g.fillRect(0, 0, W, 5000);
  const caja = (y0, h) => { rrect(g, X - 30, y0, ancho + 60, h, 34); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fill(); g.fillStyle = '#fff'; };
  const der = (txt, x, y) => { g.textAlign = 'right'; g.fillText(txt, x, y); g.textAlign = 'left'; };
  rrect(g, X, 80, ancho, 92, 46); g.fillStyle = 'rgba(0,0,0,0.16)'; g.fill();
  g.fillStyle = '#fff'; g.font = '800 40px ' + F; g.fillText(cortar(g, '⚽ ' + nombreVista(), ancho - 70), X + 36, 140);
  g.font = '900 96px ' + F; g.fillText('🍖 Tercer tiempo', X, 300);
  g.font = '700 38px ' + F; g.globalAlpha = 0.92; g.fillText(cortar(g, '📅 ' + fechaLarga(p.fecha) + ' · ' + (C.length === 1 ? '1 se queda' : C.length + ' se quedan'), ancho), X, 366); g.globalAlpha = 1;
  let y = 366;
  if (C.length) {
    g.font = '600 34px ' + F; const L = renglones(g, C.map((c) => nombre(c.jugador_id)).join(' · '), ancho);
    y += 34; L.forEach((l) => { y += 48; g.globalAlpha = 0.9; g.fillText(l, X, y); }); g.globalAlpha = 1;
  }
  if (G.length) {
    // Totales
    y += 50; caja(y, 190);
    const col = ancho / 3;
    [['TOTAL', pesos(k.total)], ['ENTRE', String(k.n)], ['CADA UNO', pesos(k.cada)]].forEach(([a, b], i) => {
      g.font = '800 26px ' + F; g.globalAlpha = 0.8; g.fillText(a, X + i * col, y + 62); g.globalAlpha = 1;
      g.font = (i === 2 ? '900 64px ' : '800 52px ') + F; g.fillText(b, X + i * col, y + 140);
    });
    y += 190;
    // Gastos
    y += 80; g.font = '800 30px ' + F; g.globalAlpha = 0.85; g.fillText('🧾 GASTOS', X, y); g.globalAlpha = 1;
    G.forEach((x) => { y += 64; g.font = '700 38px ' + F; g.fillText(cortar(g, nombre(x.jugador_id) + (x.detalle ? ' · ' + x.detalle : ''), ancho - 260), X, y); g.font = '800 38px ' + F; der(pesos(x.monto), X + ancho, y); });
    // Quién le pasa a quién
    y += 90; g.font = '800 30px ' + F; g.globalAlpha = 0.85; g.fillText('💸 QUIÉN LE PASA A QUIÉN', X, y); g.globalAlpha = 1;
    if (k.pasos.length) {
      y += 20;
      k.pasos.forEach((x) => { y += 84; caja(y - 58, 78); g.font = '700 38px ' + F; g.fillText(cortar(g, nombre(x.de) + '  →  ' + nombre(x.a), ancho - 280), X, y - 6); g.font = '900 42px ' + F; der(pesos(x.m), X + ancho, y - 6); });
    } else { y += 64; g.font = '700 38px ' + F; g.fillText(k.n ? '✅ Está todo parejo' : 'Falta anotarse', X, y); }
    if (redondeo('tercer')) { y += 56; g.font = '600 28px ' + F; g.globalAlpha = 0.8; g.fillText('Montos redondeados', X, y); g.globalAlpha = 1; }
  } else {
    y += 90; g.font = '700 38px ' + F; g.fillText('Todavía no hay gastos cargados.', X, y);
  }
  const H = Math.max(1350, y + 190);
  g.globalAlpha = 0.75; g.font = '700 26px ' + F; g.fillText('⚽ Fútbol con amigos', X, H - 92);
  g.globalAlpha = 0.9; g.font = '600 30px ' + F; g.fillText(cortar(g, urlPublica().replace(/^https?:\/\//, '').replace(/\/$/, ''), ancho), X, H - 50); g.globalAlpha = 1;
  const out = document.createElement('canvas'); out.width = W; out.height = H; out.getContext('2d').drawImage(cv, 0, 0);
  return new Promise((ok, mal) => out.toBlob((b) => (b ? ok(b) : mal(new Error('x'))), 'image/png'));
}

async function imagenConvocatoria() {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const p = D.partido, { tit, sup } = grupos(), F = '-apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif', W = 1080, X = 90, ancho = W - 2 * X;
  const filas = Math.ceil(tit.length / 2) + (sup.length ? Math.ceil(sup.length / 2) + 1 : 0), H = Math.max(1350, 640 + filas * 72 + 200);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, TEMA.b[0]); gr.addColorStop(0.55, TEMA.b[1]); gr.addColorStop(1, TEMA.b[2]); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; rrect(g, X, 80, ancho, 92, 46); g.fillStyle = 'rgba(0,0,0,0.16)'; g.fill();
  const escI = escudoVista() ? limpiaImg(await cargarImg(escudoVista())) : null;
  if (escI) { const s0 = 74, k0 = Math.min(s0 / escI.width, s0 / escI.height); g.drawImage(escI, X + 24 + (s0 - escI.width * k0) / 2, 89 + (s0 - escI.height * k0) / 2, escI.width * k0, escI.height * k0); }
  g.fillStyle = '#fff'; g.font = '800 40px ' + F; g.fillText(cortar(g, (escI ? '' : '⚽ ') + nombreVista(), ancho - (escI ? 140 : 70)), X + (escI ? 112 : 36), 140);
  g.font = '900 104px ' + F; g.fillText('📋 Convocados', X, 300);
  let y = 300;
  if (tipoTxt(p)) { y += 70; g.font = '800 44px ' + F; g.fillText(cortar(g, tipoTxt(p), ancho), X, y); }
  if (p.rival) { y += 80; g.font = '800 54px ' + F; g.fillText(cortar(g, 'vs ' + p.rival + (p.condicion ? ' · ' + (p.condicion === 'local' ? 'Local' : 'Visitante') : ''), ancho), X, y); }
  y += 62; g.font = '700 38px ' + F; g.globalAlpha = 0.92; g.fillText(cortar(g, '📅 ' + fechaLarga(p.fecha) + ' · ' + hs(p.hora) + (lugarDatos().nom ? ' · ' + lugarDatos().nom : ''), ancho), X, y); g.globalAlpha = 1;
  const bloque = (titulo, L, desde) => {
    y += 76; g.font = '800 30px ' + F; g.globalAlpha = 0.85; g.fillText(titulo, X, y); g.globalAlpha = 1; y += 22;
    L.forEach((i, k) => { const col = k % 2, fy = y + Math.floor(k / 2) * 72 + 50, fx = X + col * (ancho / 2);
      g.beginPath(); g.arc(fx + 26, fy - 14, 26, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,0.22)'; g.fill();
      g.fillStyle = '#fff'; g.font = '800 24px ' + F; g.textAlign = 'center'; g.fillText(String(desde + k), fx + 26, fy - 5); g.textAlign = 'left';
      g.font = '700 40px ' + F; g.fillText(cortar(g, nombre(i.jugador_id), ancho / 2 - 90), fx + 70, fy); });
    y += Math.ceil(L.length / 2) * 72;
  };
  if (tit.length) bloque('⭐ TITULARES', tit, 1);
  if (sup.length) bloque('SUPLENTES', sup, tit.length + 1);
  g.globalAlpha = 0.75; g.font = '700 26px ' + F; g.fillText('⚽ Fútbol con amigos', X, H - 92);
  g.globalAlpha = 0.9; g.font = '600 30px ' + F; g.fillText(cortar(g, urlPublica().replace(/^https?:\/\//, '').replace(/\/$/, ''), ancho), X, H - 50); g.globalAlpha = 1;
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('x'))), 'image/png'));
}
// Escribe el nombre entero, centrado: achica la letra y, si no entra, lo parte en dos renglones
// Nombre completo en la imagen: en un renglón o partido en dos. tamNombre da la letra más grande con la que entra.
function partirNombre(g, txt) {
  const w = txt.split(/\s+/); let mejor = [txt, ''], peor = Infinity;
  for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(' '), b = w.slice(i).join(' '), m = Math.max(g.measureText(a).width, g.measureText(b).width); if (m < peor) { peor = m; mejor = [a, b]; } }
  return mejor;
}
function tamNombre(g, txt, max, F) {
  for (let t = 30; t > 16; t--) {
    g.font = '800 ' + t + 'px ' + F;
    if (g.measureText(txt).width <= max) return t;
    const [a, b] = partirNombre(g, txt); if (b && t <= 26 && Math.max(g.measureText(a).width, g.measureText(b).width) <= max) return t;
  }
  return 16;
}
function nombreCompleto(g, txt, x, y, max, F, t) {
  t = t || tamNombre(g, txt, max, F); g.font = '800 ' + t + 'px ' + F;
  if (g.measureText(txt).width <= max) { g.fillText(txt, x, y); return; }
  const [a, b] = partirNombre(g, txt);
  if (!b) { g.fillText(txt, x, y); return; }
  g.fillText(a, x, y - t * 0.1); g.fillText(b, x, y + t * 1.05);
}
async function imagenFormacion(auto) {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const p = D.partido, conv = esConv(), F0 = '-apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif', W = 1080, H = conv ? 1350 : 1600;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, TEMA.b[0]); gr.addColorStop(1, TEMA.b[2]); g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = '#fff'; g.font = '900 56px ' + F0; g.fillText(cortar(g, '🥅 ' + (conv && p.rival ? 'vs ' + p.rival : 'Formación'), W - 160), 80, 104);
  g.font = '700 32px ' + F0; g.globalAlpha = 0.9; g.fillText(cortar(g, nombreVista() + ' · ' + fechaLarga(p.fecha) + ' · ' + hs(p.hora), W - 160), 80, 152); g.globalAlpha = 1;
  const cx = 80, cy = 190, cw = W - 160, ch = H - 290;
  rrect(g, cx, cy, cw, ch, 28); g.save(); g.clip();
  for (let k = 0; k < 10; k++) { g.fillStyle = k % 2 ? '#2a8447' : '#2f8f4e'; g.fillRect(cx, cy + (k * ch) / 10, cw, ch / 10 + 1); }
  g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 4;
  g.strokeRect(cx + 4, cy + 4, cw - 8, ch - 8); g.beginPath(); g.moveTo(cx, cy + ch / 2); g.lineTo(cx + cw, cy + ch / 2); g.stroke();
  g.beginPath(); g.arc(cx + cw / 2, cy + ch / 2, 110, 0, Math.PI * 2); g.stroke();
  g.strokeRect(cx + cw * 0.22, cy, cw * 0.56, ch * 0.15); g.strokeRect(cx + cw * 0.22, cy + ch * 0.85, cw * 0.56, ch * 0.15);
  const eqs = conv ? ['a'] : ['a', 'b'];
  const anchoNom = (pt) => Math.min(pt.n === 1 ? 380 : 290, cw / (pt.n + 1) - 16);
  // Todos los nombres con la misma letra: la que hace entrar al más largo
  let tN = 30;
  eqs.forEach((k) => { const f = formDe(k, auto); puestos(f.e).forEach((pt) => { const jid = f.p[pt.k]; if (jid) tN = Math.min(tN, tamNombre(g, nombre(jid), anchoNom(pt), F0)); }); });
  eqs.forEach((k) => {
    const f = formDe(k, auto), total = lineas(f.e).length;
    puestosParejos(f.e, f.p).forEach((pt) => {
      const jid = pt.jid;
      const pos = lugarPuesto(pt, total, conv ? 'todo' : k), x = cx + (pos.x / 100) * cw, y = cy + (pos.y / 100) * ch;
      g.beginPath(); g.arc(x, y, 40, 0, Math.PI * 2);
      if (!conv && k === 'a') { const gg = g.createLinearGradient(x - 40, y - 40, x + 40, y + 40); gg.addColorStop(0, TEMA.b[0]); gg.addColorStop(1, TEMA.b[2]); g.fillStyle = gg; } else g.fillStyle = '#fff';
      g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 12; g.fill(); g.shadowBlur = 0;
      if (!conv && k === 'a') { g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(); }
      g.fillStyle = !conv && k === 'a' ? '#fff' : TEMA.c3; g.font = '900 34px ' + F0; g.textAlign = 'center'; g.fillText(iniciales(nombre(jid)).replace(/&amp;/g, '&'), x, y + 11);
      g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,0.7)'; g.shadowBlur = 6;
      nombreCompleto(g, nombre(jid), x, y + 76, anchoNom(pt), F0, tN); g.shadowBlur = 0; g.textAlign = 'left';
    });
  });
  if (!conv) {
    const cartel = (txt, y, pe) => {
      g.font = '800 30px ' + F0; const w = g.measureText(txt).width + 44, x = cx + 22;
      rrect(g, x, y, w, 54, 27);
      if (pe) { const gg = g.createLinearGradient(x, y, x + w, y + 54); gg.addColorStop(0, TEMA.b[0]); gg.addColorStop(1, TEMA.b[2]); g.fillStyle = gg; } else g.fillStyle = '#fff';
      g.shadowColor = 'rgba(0,0,0,0.3)'; g.shadowBlur = 10; g.fill(); g.shadowBlur = 0;
      if (pe) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke(); }
      g.fillStyle = pe ? '#fff' : TEMA.c3; g.fillText(txt, x + 22, y + 38);
    };
    cartel('🦺 Pecheras', cy + 22, true);
    cartel('⚪ Sin pechera', cy + ch - 76, false);
  }
  g.restore();
  if (!conv) { g.font = '700 28px ' + F0; g.globalAlpha = 0.85; g.fillStyle = '#fff'; g.fillText('Fútbol con amigos', cx, H - 60); g.globalAlpha = 1; }
  else { g.font = '700 28px ' + F0; g.globalAlpha = 0.85; g.fillStyle = '#fff'; g.fillText('Esquema ' + formDe('a').e + ' · Fútbol con amigos', cx, H - 60); g.globalAlpha = 1; }
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('x'))), 'image/png'));
}

/* ---------- MVP del partido: después de cada partido, cada uno de los que jugaron vota al mejor ---------- */
// Abierta desde que empieza el partido hasta 24 h después (o hasta que votan todos, o la cierra el organizador; él la puede reabrir)
const mvpYaVotaronTodos = (p) => { const J = jugaronMvp(p), V = mvpVotos(p.id); return J.length > 0 && J.every((id) => V.some((v) => v.votante === id)); };
const mvpAbierto = (p) => !!p && p.estado !== 'cancelado' && window.ahoraAR() >= window.inicioPartido(p) && window.ahoraAR() < window.finMvp(p)
  && !(!p.mvp_hasta && mvpYaVotaronTodos(p));
const mvpEmpezo = (p) => !!p && p.estado !== 'cancelado' && window.ahoraAR() >= window.inicioPartido(p);
const horaCorta = (ms) => { const d = new Date(ms); return String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0'); };
function mvpCierreTxt(p) {
  const f = window.finMvp(p), dia = new Date(f).toISOString().slice(0, 10);
  return (dia === window.hoyAR() ? 'hoy' : 'mañana') + ' a las ' + horaCorta(f);
}
const mvpVotos = (pid) => (D.mvp || []).filter((v) => v.partido_id === pid);
const MVP_MIO = (pid) => 'futbol-mvp-mio-' + pid;
// Mi voto: lo dice la base (si el celular es mío) o lo recuerda este celular
function miVotoMvp(pid, jid) {
  const v = mvpVotos(pid).find((x) => x.votante === jid); if (v) return v;
  try { const m = JSON.parse(localStorage.getItem(MVP_MIO(pid)) || 'null'); if (m && m.j === jid && mvpVotos(pid).some((x) => x.elegido === m.e)) return { votante: jid, elegido: m.e }; } catch (e) {}
  return null;
}
function mvpConteo(pid) {
  const c = {}; mvpVotos(pid).forEach((v) => (c[v.elegido] = (c[v.elegido] || 0) + 1));
  return Object.entries(c).map(([id, n]) => ({ id: +id, n })).sort((a, b) => b.n - a.n || nombre(a.id).localeCompare(nombre(b.id), 'es'));
}
// "4 de 8 votos" (o "4 votos cada uno, de 8" si empataron)
const mvpCuantos = (pid) => { const G = mvpGanadores(pid), t = mvpVotos(pid).length; if (!G.length) return ''; const n = G[0].n;
  return G.length > 1 ? `Empatados: ${n} ${n === 1 ? 'voto' : 'votos'} cada uno, de ${t}` : `${n} de ${t} ${t === 1 ? 'voto' : 'votos'}`; };
const mvpGanadores = (pid) => { const C = mvpConteo(pid); return C.length ? C.filter((x) => x.n === C[0].n) : []; };
const listaNom = (L) => L.map((x) => esc(x)).join(L.length > 2 ? ', ' : ' y ').replace(/, ([^,]*)$/, ' y $1');
// Los que jugaron (y votan): los del partido de la tarjeta, o los del partido anterior que todavía se vota
function jugaronMvp(p = mvpEnJuego()) {
  if (!p) return [];
  if (D.partido && p.id === D.partido.id) return (D.inscripciones || []).filter((i) => i.estado === 'anotado' || (esConv() && i.estado === 'suplente')).map((i) => i.jugador_id);
  return D.mvpPrevio && D.mvpPrevio.id === p.id ? (D.mvpPrevio.jugaron || []).map(Number) : [];
}
// ¿De qué partido es la votación que se muestra? El último que se jugó, aunque ya esté abierto el próximo
function mvpEnJuego() {
  if (!D) return null;
  const p = D.partido, actual = !!p && p.estado !== 'cancelado' && (D.esActual || D.reciente);
  if (actual && mvpEmpezo(p)) return p;
  const pr = D.mvpPrevio && (D.historial || []).find((h) => h.id === D.mvpPrevio.id);
  if (pr && !(p && pr.id === p.id) && mvpAbierto(pr)) return pr;
  return actual ? p : null;
}
// ---------- Regalo para el grupo (por ejemplo, de Navidad) ----------
// A cada uno le toca una imagen y un mensaje al azar, una sola vez. Lo puede ver 4 días y después se borra solo.
const fechaL = (iso) => (iso ? new Date(String(iso).slice(0, 19)) : null);   // la base manda la hora de Córdoba sin zona
const diaCorto = (iso) => { const d = fechaL(iso); return d ? `${DIAS_C[d.getDay()]} ${d.getDate()}` : ''; };
const abriTu = (t) => { t = (t || 'Regalo de Navidad').trim(); return 'Abrí tu ' + t.charAt(0).toLowerCase() + t.slice(1); };
const tuRegalo = (t) => { t = (t || 'Regalo de Navidad').trim(); return 'Tu ' + t.charAt(0).toLowerCase() + t.slice(1); };
function hayRegaloCerca() {
  const c = D && D.config; if (!c || !c.regalo_n || !c.regalo_listo || !c.regalo_hasta) return false;
  return Date.now() < fechaL(c.regalo_hasta).getTime() + 4 * 864e5;   // hasta 4 días después de que termina (para volver a verlo)
}
async function cargarRegalo() {
  if (!API.miRegalo || !hayRegaloCerca()) { if (S.regalo) { S.regalo = null; render(); } return; }
  try { S.regalo = await API.miRegalo(); render(); } catch (e) { /* si falla, no se muestra */ }
}
const REG_CAJA = `<svg class="rg-svg" viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="rgC" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ef4444"/><stop offset="1" stop-color="#991b1b"/></linearGradient><linearGradient id="rgT" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f87171"/><stop offset="1" stop-color="#b91c1c"/></linearGradient><linearGradient id="rgL" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fde047"/><stop offset=".5" stop-color="#facc15"/><stop offset="1" stop-color="#ca8a04"/></linearGradient></defs>
  <g class="rg-base"><rect x="18" y="52" width="84" height="58" rx="6" fill="url(#rgC)"/><rect x="53" y="52" width="14" height="58" fill="url(#rgL)"/><rect x="18" y="52" width="84" height="6" fill="#7f1d1d" opacity=".35"/></g>
  <g class="rg-tapa"><rect x="12" y="38" width="96" height="18" rx="5" fill="url(#rgT)"/><rect x="53" y="38" width="14" height="18" fill="url(#rgL)"/>
    <path d="M60 38c-6-14-26-20-28-9-2 9 14 10 28 9zM60 38c6-14 26-20 28-9 2 9-14 10-28 9z" fill="url(#rgL)" stroke="#a16207" stroke-width="1.5"/><circle cx="60" cy="37" r="5" fill="#eab308" stroke="#a16207" stroke-width="1.5"/></g></svg>`;
function regaloCard() {
  const r = S.regalo; if (!r || !r.activo || r.abierto) return '';
  return `<button class="regalo-card" data-act="abrirRegalo"><span class="rg-ico">${REG_CAJA}</span><span class="rg-t"><b>${esc(abriTu(r.titulo))}</b><small>${r.identificado ? 'Tocá el paquete: hay una sorpresa para cada uno' : 'Anotate a un partido desde este celular para abrirlo'}</small></span><span class="rg-fl" aria-hidden="true">›</span></button>`;
}
// Ya lo abrió: una fila para volver a verlo hasta que vence
function regaloFila() {
  const r = S.regalo; if (!r || !r.abierto || !r.imagen) return '';
  return `<button class="sfila sf-btn" data-act="verRegalo"><span class="sf-ico">🎁</span><span class="sf-t">${esc(tuRegalo(r.titulo))}</span><span class="sf-v">hasta el ${esc(diaCorto(r.vence))}</span><span class="sf-fl" aria-hidden="true">›</span></button>`;
}
function regaloAcciones(r) {
  return `<div class="rgx-bot"><a class="btn" href="${esc(r.imagen)}" download="regalo.jpg">⬇️ Guardar</a><button class="btn ghost" data-act="compartirRegalo">📤 Compartir</button></div>
    <p class="rgx-vence">Lo podés volver a ver hasta el ${esc(diaCorto(r.vence))} en «El grupo». Después se borra solo.</p>`;
}
function verRegalo() {
  const r = S.regalo; if (!r || !r.imagen) return;
  capaT(`<div class="rgx"><p class="rgx-tit">${esc(tuRegalo(r.titulo))}&nbsp;🎄</p>${r.mensaje ? `<p class="rgx-msj">${esc(r.mensaje)}</p>` : ''}
    <div class="rgx-img"><img src="${esc(r.imagen)}" alt="Tu regalo"></div>${regaloAcciones(r)}</div>`, 'rgx-capa');
}
function abrirRegaloUI() {
  const r = S.regalo; if (!r || !r.activo || r.abierto) return;
  if (!r.identificado) { toast('Anotate a un partido desde este celular para abrir tu regalo'); return; }
  const f = capaT(`<div class="rgx"><p class="rgx-tit" id="rgTit">${esc(abriTu(r.titulo))}&nbsp;🎄</p>
    <div class="rgx-esc" id="rgEsc"><div class="rgx-luz"></div><div class="rgx-caja" id="rgCaja" role="button" tabindex="0" aria-label="Abrir el regalo">${REG_CAJA}</div><div class="rgx-conf" id="rgConf"></div>
      <div class="rgx-sale" id="rgSale" hidden></div></div>
    <p class="rgx-toca" id="rgToca">Tocá el paquete para abrirlo</p><div id="rgFin"></div></div>`, 'rgx-capa');
  const $ = (id) => f.querySelector('#' + id), caja = $('rgCaja'); let yendo = false;
  const abrir = async () => {
    if (yendo) return; yendo = true; $('rgToca').hidden = true; caja.classList.add('tiembla');
    let x; try { x = await API.abrirRegalo(); } catch (e) { caja.classList.remove('tiembla'); $('rgToca').hidden = false; $('rgToca').textContent = e.message || 'No se pudo abrir el regalo'; yendo = false; return; }
    S.regalo = x;
    const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches, t = quieto ? 0 : 1;
    setTimeout(() => { caja.classList.remove('tiembla'); caja.classList.add('abre'); f.querySelector('.rgx-luz').classList.add('ya');
      const c = $('rgConf'); const col = ['#facc15', '#ef4444', '#22c55e', '#fff', '#38bdf8'];
      if (!quieto) for (let i = 0; i < 40; i++) { const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 170, el = document.createElement('i');
        el.style.setProperty('--dx', Math.cos(a) * d + 'px'); el.style.setProperty('--dy', Math.sin(a) * d - 40 + 'px'); el.style.background = col[i % col.length]; el.style.animationDelay = Math.random() * 0.12 + 's'; c.appendChild(el); }
    }, 700 * t);
    setTimeout(() => {
      const s = $('rgSale'); s.innerHTML = `${x.mensaje ? `<p class="rgx-msj">${esc(x.mensaje)}</p>` : ''}<div class="rgx-img"><img src="${esc(x.imagen || '')}" alt="Tu regalo"></div>`;
      s.hidden = false; requestAnimationFrame(() => s.classList.add('ya')); caja.classList.add('chau');
      $('rgTit').textContent = '¡Feliz Navidad!\u00a0🎄'; $('rgFin').innerHTML = regaloAcciones(x);
      render();
    }, 1300 * t + 50);
  };
  $('rgEsc').addEventListener('click', abrir); $('rgToca').addEventListener('click', abrir);
  caja.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(); } });
}
async function compartirRegalo() {
  const r = S.regalo; if (!r || !r.imagen) return;
  try {
    const blob = await (await fetch(r.imagen)).blob(), file = new File([blob], 'regalo.jpg', { type: 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], text: (r.mensaje || '') + ' 🎁' }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = r.imagen; a.download = 'regalo.jpg'; document.body.appendChild(a); a.click(); a.remove();
}
// Las imágenes del regalo: hasta 1280 px de lado, en JPG
async function achicarRegalo(file) {
  const cv0 = await abrirImagen(file), k = Math.min(1, 1280 / Math.max(cv0.width, cv0.height)), cv = document.createElement('canvas');
  cv.width = Math.round(cv0.width * k); cv.height = Math.round(cv0.height * k);
  const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(cv0, 0, 0, cv.width, cv.height);
  let q = 0.82, u = cv.toDataURL('image/jpeg', q);
  while (u.length > 1100000 && q > 0.4) { q -= 0.12; u = cv.toDataURL('image/jpeg', q); }
  return u;
}
// ---------- Panel del organizador ----------
const isoInput = (d) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
async function cargarRegAdm() { S.regAdm = 'cargando'; try { S.regAdm = await API.admin.regalo(); } catch (e) { S.regAdm = { error: e.message || 'No se pudo cargar' }; } render(); }
function regaloAdmin() {
  const R = S.regAdm;
  if (R === undefined) { setTimeout(cargarRegAdm, 0); S.regAdm = 'cargando'; }
  const tit = `<section class="card" id="regaloAdm"><h2>🎁 Regalo para el grupo</h2>`;
  if (!R || R === 'cargando') return tit + '<p class="hint">Cargando…</p></section>';
  if (R.error) return tit + `<p class="hint">${esc(R.error)}</p><button class="btn sm ghost" data-act="regRecargar">Reintentar</button></section>`;
  const expl = '<p class="hint" style="margin:0 0 12px">Subís varias imágenes y escribís mensajes. Cada jugador abre un paquete y le toca una imagen y un mensaje al azar, una sola vez. Lo puede ver 4 días; después se borra solo, y las imágenes también se borran cuando termina el regalo.</p>';
  if (!R.n || R.terminado) {
    const def = new Date(); def.setDate(def.getDate() + 7); def.setHours(23, 59, 0, 0);
    return tit + expl + (R.terminado ? `<p class="lbl">El último regalo ya terminó.</p>` : '') + `<form id="fRegaloNuevo">
      <label>Nombre<input name="titulo" maxlength="40" value="Regalo de Navidad" data-keep></label>
      <label>Se puede abrir hasta<input name="hasta" type="datetime-local" value="${isoInput(def)}" required data-keep></label>
      <button class="btn full" type="submit">🎁 Preparar un regalo</button></form></section>`;
  }
  const jug = activos(), abrieron = R.abrieron || [], imgs = R.imagenes || [];
  const estado = R.listo ? (R.activo ? `<p class="rg-estado on">✅ Entregado · se puede abrir hasta el ${esc(diaCorto(R.hasta))} a las ${esc(String(R.hasta).slice(11, 16))}</p>` : `<p class="rg-estado">⏸️ Entregado, pero no hay imágenes para abrir</p>`)
    : '<p class="rg-estado">✏️ Preparando: todavía no lo ve nadie</p>';
  const aviso = `🎁 ¡${abriTu(R.titulo)}! Hay una sorpresa para cada uno. Entrá y tocá el paquete: ${urlPublica()}`;
  return tit + expl + estado + `
    <p class="lbl">Imágenes (${imgs.length})</p>
    <div class="rg-imgs">${imgs.map((i) => `<div class="rg-im"><img src="${esc(i.imagen)}" alt="" loading="lazy"><button class="rg-x" data-act="regBorrar" data-id="${i.id}" aria-label="Borrar esta imagen">✕</button>${i.veces ? `<span class="rg-v">${i.veces}</span>` : ''}</div>`).join('')}
      <label class="rg-mas"><span>＋</span><small>Subir</small><input type="file" accept="image/*" multiple data-regalo hidden></label></div>
    <form id="fRegalo">
      <label>Mensajes (uno por renglón; a cada uno le toca uno al azar)<textarea name="mensajes" rows="6" maxlength="5000" data-keep>${esc((R.mensajes || []).join('\n'))}</textarea></label>
      <label>Nombre<input name="titulo" maxlength="40" value="${esc(R.titulo)}" data-keep></label>
      <label>Se puede abrir hasta<input name="hasta" type="datetime-local" value="${esc(String(R.hasta || '').slice(0, 16))}" data-keep></label>
      <button class="btn sm ghost full" type="submit">Guardar cambios</button></form>
    ${R.listo ? `<div class="dos" style="margin-top:12px"><a class="btn sm" href="${esc(wa(aviso))}" target="_blank" rel="noopener">💬 Avisar al grupo</a><button class="btn sm ghost" data-act="regTerminar">Terminar ya</button></div>`
      : `<button class="btn full" style="margin-top:12px" data-act="regEntregar"${imgs.length ? '' : ' disabled'}>🎁 Entregar el regalo</button>${imgs.length ? '' : '<p class="hint" style="margin:6px 0 0">Subí al menos una imagen para entregarlo.</p>'}`}
    <p class="lbl" style="margin-top:14px">Lo abrieron ${abrieron.length} de ${jug.length}</p>
    ${abrieron.length ? `<ul class="rg-quien">${abrieron.map((a) => { const im = imgs.find((i) => i.id === a.regalo_id);
      return `<li>${im ? `<img class="rg-qi" src="${esc(im.imagen)}" alt="La imagen que le tocó a ${esc(nombre(a.jugador_id))} (tocá para verla grande)" data-act="verImgRegalo" loading="lazy">` : '<span class="rg-qi rg-qv" title="La imagen ya se borró">🎁</span>'}
        <span class="rg-qt"><b>${esc(nombre(a.jugador_id))}</b>${a.mensaje ? `<span>«${esc(a.mensaje)}»</span>` : ''}<small>${esc(diaCorto(a.abierto))} · ${esc(String(a.abierto).slice(11, 16))} hs</small></span></li>`; }).join('')}</ul>` : '<p class="hint" style="margin:0">Todavía nadie.</p>'}
  </section>`;
}
// Club y edad de un jugador, para mostrar debajo del nombre
function clubEdad(id) {
  const c = misClubes({ clubes: ((perfilDe(id) || {}).clubes) || [] })[0], e = edadPr(perfilDe(id));
  return [c ? (c.c === 'otro' ? c.o : (clubDe(c.c) || [])[1]) : '', e !== null ? e + ' años' : ''].filter(Boolean).join(' · ');
}
const ESTRELLA = 'M12 3l2.6 5.6 6.1.6-4.6 4.1 1.3 6-5.4-3.1-5.4 3.1 1.3-6-4.6-4.1 6.1-.6z';
// Recuadro de arriba: quién va ganando (o quién fue), la foto del MVP y cuántos votaron
function mvpHero(p, admin, abierto) {
  const G = mvpGanadores(p.id), V = mvpVotos(p.id), J = jugaronMvp(p), f = imgSegura(p.mvp_foto);
  const k = !G.length ? (abierto ? 'Todavía nadie votó' : 'Nadie votó') : abierto ? 'Va ganando' : (G.length > 1 ? 'Los MVP fueron' : 'El MVP fue');
  let h = `<div class="mvp-hero${abierto ? '' : ' cerr'}"><svg class="mh-st" aria-hidden="true" viewBox="0 0 24 24"><path d="${ESTRELLA}"/></svg><span class="mh-k">${k}</span>`;
  if (f) h += `<div class="mh-foto"><img class="mvp-ver" src="${esc(f)}" alt="Foto del MVP (tocá para verla grande)" data-act="verFoto"></div>`;
  if (G.length) {
    const n = G[0].n, votos = `${n} ${n === 1 ? 'voto' : 'votos'}${G.length > 1 ? ' cada uno' : ''}`;
    const sub = G.length === 1 ? [votos, clubEdad(G[0].id)].filter(Boolean).join(' · ') : 'Empatados · ' + votos;
    h += `<div class="mh-q">${G.length === 1 ? caraJug(G[0].id, 64, 'mh-c', true) : `<span class="mh-varios">${G.slice(0, 3).map((g) => caraJug(g.id, 44, 'mh-c')).join('')}</span>`}<span class="mh-n"><b>${listaNom(G.map((x) => nombre(x.id)))}</b><small>${esc(sub)}</small></span></div>`;
  }
  if (J.length) {
    const ya = Math.min(J.length, V.length);   // cada uno vota una vez (los jugadores no ven quién votó, solo cuántos)
    h += `<div class="mh-p"><span>Votaron ${ya} de ${J.length}</span><span>${abierto ? 'Cierra ' + mvpCierreTxt(p) : '🔒 Cerrada'}</span></div><div class="mh-bar"><i style="width:${Math.round((ya / J.length) * 100)}%"></i></div>`;
  }
  // La foto la pone el organizador: desde el panel, o desde acá si entró con su cuenta en este celular
  if (admin || S.sesion) h += mvpFotoBotones(p, true);
  return h + '</div>';
}
// Cada jugador en un círculo (como en la formación), con su nombre y sus votos abajo. Si se puede votar, es un botón
function mvpFilas(ids, pid, votar, mioId) {
  const C = mvpConteo(pid), cu = (id) => (C.find((x) => x.id === id) || {}).n || 0, G = mvpGanadores(pid);
  return `<ul class="mvp-circ">${ids.map((id) => {
    const n = cu(id), mio = mioId === id, top = n && G.some((g) => g.id === id);
    const et = mio ? 'Tu voto' : n ? `${n} ${n === 1 ? 'voto' : 'votos'}` : 'Sin votos';
    const dentro = `<span class="mc-c">${caraFicha(id)}${top ? '<span class="mc-top" aria-hidden="true">🏅</span>' : ''}${n ? `<span class="mc-n" aria-hidden="true">${n}</span>` : ''}</span><span class="mc-t">${esc(nombre(id))}</span><span class="mc-v">${et}</span>`;
    const cls = `mc${mio ? ' on' : ''}${top ? ' top' : ''}${n ? '' : ' cero'}`;
    return `<li>${votar ? `<button class="${cls}" data-act="mvpVotar" data-id="${id}" aria-pressed="${mio}" aria-label="${esc(nombre(id))}: ${et}">${dentro}</button>` : `<button class="${cls}" data-act="verCara" data-id="${id}" aria-label="Ver en grande: ${esc(nombre(id))}. ${et}">${dentro}</button>`}</li>`;
  }).join('')}</ul>`;
}
const ordenVotos = (ids, pid) => { const C = mvpConteo(pid), cu = (id) => (C.find((x) => x.id === id) || {}).n || 0; return ids.slice().sort((a, b) => cu(b) - cu(a) || nombre(a).localeCompare(nombre(b), 'es')); };
function mvpCompartir(p, ant) {
  if (!mvpGanadores(p.id).length) return '';
  return `<div class="dos mvp-comp"><button class="btn sm" data-act="${ant ? 'compartirMvpAnt' : 'compartirMvp'}">📸 Imagen</button><a class="btn sm ghost" href="${esc(wa(mensajeMvp(p, ant)))}" target="_blank" rel="noopener">Mandar al grupo</a></div>`;
}
function mvpCard(admin) {
  const p = mvpEnJuego(); if (!p) return '';
  const previo = !D.partido || p.id !== D.partido.id;
  const abierto = mvpAbierto(p), V = mvpVotos(p.id);
  if (!abierto && !V.length && !(admin && mvpEmpezo(p))) return '';
  const J = jugaronMvp(p), yo = miJugador(), yoJugo = !!yo && J.includes(yo.id), mio = yo && miVotoMvp(p.id, yo.id);
  const C = mvpConteo(p.id);
  let h = `<section class="card" id="mvp"><div class="ttop"><h2>🏅 MVP del partido</h2><span class="cuenta${abierto ? '' : ' mvp-cerr'}">${abierto ? `<b>${V.length}</b> ${V.length === 1 ? 'voto' : 'votos'}` : '🔒 Cerrada'}</span></div>${previo ? `<p class="hint" style="margin:0 0 10px">📅 ${esc(fechaLarga(p.fecha))}</p>` : ''}`;
  h += mvpHero(p, admin, abierto);
  let lista = '';   // la lista de jugadores: para votar o para ver los votos
  if (abierto && !admin) {
    const soy = S.mvpSoy && J.includes(S.mvpSoy) ? S.mvpSoy : null;
    if (!S.mvpBloq && getPedido() && !yoJugo) { S.mvpBloq = getPedido(); S.mvpPedido = true; }
    const titulo = (t2) => `<div class="mvp-lt"><h3>¿Quién fue el mejor?</h3>${t2 ? `<span>${t2}</span>` : ''}</div>`;
    if (S.mvpBloq) h += `<div class="mvp-bloq"><p><b>${esc(S.mvpBloq)}</b>, tu nombre ya está guardado en otro celular o en otro navegador.</p>
      <p class="hint">Pasa si antes abriste el link desde otro lado: por ejemplo, desde WhatsApp y ahora desde Chrome, o desde la app instalada. Si lo abrís desde ahí, vas a poder votar. Si no, pedile al organizador que acepte este celular.</p>
      ${S.mvpPedido ? '<p class="mvp-ok">⏳ Le avisamos al organizador. Cuando acepte este celular vas a poder votar acá (o te manda tu link por WhatsApp).</p>' : '<button class="btn sm full" data-act="mvpPedirLink">📲 Pedirle al organizador que acepte este celular</button>'}
      <button class="link" data-act="mvpSoy" data-id="0" style="margin-top:8px">No soy ${esc(S.mvpBloq)}</button></div>`;
    else if (soy) h += `<p class="mvp-mio">Votás como <b>${esc(nombre(soy))}</b> <button class="link" data-act="mvpSoy" data-id="0">No soy yo</button></p>${titulo('Tocá para votar')}${mvpFilas(ordenVotos(J.filter((id) => id !== soy), p.id), p.id, true, null)}`;
    else if (!yo || (!yoJugo && S.mvpElegir)) h += `<p class="lbl" style="margin-top:4px">¿Jugaste? Tocá tu nombre para votar</p><div class="mvp-op soy">${J.slice().sort((a, b) => nombre(a).localeCompare(nombre(b), 'es')).map((id) => `<button class="mvp-b" data-act="mvpSoy" data-id="${id}"><span class="mvp-t">${esc(nombre(id))}</span></button>`).join('')}</div><p class="hint" style="margin:8px 0 0">Este celular queda a tu nombre.</p>`;
    else if (!yoJugo) { h += `<p class="hint" style="margin:12px 0 0">Votan los que jugaron este partido. <button class="link" data-act="mvpElegir">¿Jugaste con otro nombre?</button></p>`; lista = 'ver'; }
    else h += titulo(mio ? 'Tocá otro para cambiar' : 'Tocá para votar') + mvpFilas(ordenVotos(J.filter((id) => id !== yo.id), p.id), p.id, true, mio ? mio.elegido : null);
  } else lista = 'ver';
  let mas = '';
  if (lista) mas += C.length ? mvpFilas((S.mvpTodos ? C : C.slice(0, 5)).map((x) => x.id), p.id, false, mio ? mio.elegido : null) + (C.length > 5 ? `<button class="link" data-act="mvpTodos" style="margin-top:6px">${S.mvpTodos ? 'Ver menos' : 'Ver todos los votados'}</button>` : '') : '';
  // Organizador: quién votó y quién falta, y cerrar o reabrir
  if (admin && J.length) {
    const ya = J.filter((id) => V.some((v) => v.votante === id)), faltan = J.filter((id) => !ya.includes(id));
    const orden = (L) => L.slice().sort((a, b) => nombre(a).localeCompare(nombre(b), 'es'));
    mas += `<div class="mvp-quien"><p class="lbl">Votaron ${ya.length} de ${J.length}</p>
      ${ya.length ? `<div class="mvp-chips">${orden(ya).map((id) => `<span class="mvp-ch si">✅ ${esc(nombre(id))}</span>`).join('')}</div>` : ''}
      ${faltan.length ? `<p class="lbl" style="margin-top:10px">${abierto ? 'Faltan votar' : 'No votaron'} (${faltan.length})</p><div class="mvp-chips">${orden(faltan).map((id) => abierto ? `<button class="mvp-ch no" data-act="linkJug" data-donde="mvp" data-id="${id}">⏳ ${esc(nombre(id))} <span class="mvp-lk">📲</span></button>` : `<span class="mvp-ch no">⏳ ${esc(nombre(id))}</span>`).join('')}</div>${abierto ? '<p class="hint" style="margin:6px 0 0">Si alguien no puede votar desde su celular (por ejemplo, porque lo anotaste vos), tocá su nombre y mandale su link.</p>' : ''}${linkBox('mvp')}` : ''}
      ${ya.length ? `<details class="mvp-det"><summary>A quién votó cada uno</summary><ul>${orden(ya).map((id) => `<li><span>${esc(nombre(id))}</span><span class="mvp-fl">→</span><b>${esc(nombre(V.find((v) => v.votante === id).elegido))}</b></li>`).join('')}</ul><p class="hint" style="margin:6px 0 0">Esto lo ves solo vos.</p></details>` : ''}</div>`;
  }
  if (admin && mvpEmpezo(p)) mas += abierto
    ? `<button class="btn sm ghost mvp-acc" data-act="mvpCerrar" data-pid="${p.id}">🔒 Cerrar votación ya</button>`
    : `<button class="btn sm ghost mvp-acc" data-act="mvpReabrir" data-pid="${p.id}">🔓 Reabrir votación por 24 horas</button>`;
  if (!mas && !C.length && lista) mas = `<p class="empty" style="margin:10px 0 0">${abierto ? 'Todavía nadie votó.' : 'Nadie votó.'}</p>`;
  const comp = mvpCompartir(p);
  // Votación cerrada: la tarjeta queda chica; los votos y las opciones, plegados
  if (!abierto) return h + comp + (mas ? `<details class="mvp-mas"><summary>Ver los votos${admin ? ' y opciones' : ''}</summary>${mas}</details>` : '') + '</section>';
  return h + mas + comp + `<p class="hint mvp-pie">Votan los que jugaron. Podés cambiar tu voto hasta que cierre (${mvpCierreTxt(p)}, o antes si ya votaron todos). Nadie se puede votar a sí mismo.</p></section>`;
}
// Link personal de un jugador (lo arma el organizador)
function linkBox(donde) {
  const L = S.linkJug; if (!L || L.donde !== donde) return '';
  const n = nombre(L.id), txt = `Hola ${n}! Este es tu link para ${nombreVista()} ⚽\nAbrilo desde tu celular y queda a tu nombre (para anotarte y votar el MVP):\n${L.url}`;
  return `<div class="linkjug" id="linkJug"><p><b>Link de ${esc(n)}</b> <button class="link" data-act="linkCerrar">Cerrar</button></p>
    <div class="alias"><code>${esc(L.url)}</code></div>
    <div class="dos tt-comp"><a class="btn sm" href="${esc(wa(txt))}" target="_blank" rel="noopener">💬 Mandar</a><button class="btn sm ghost" data-act="copiar" data-txt="${esc(L.url)}">Copiar</button></div>
    <p class="hint" style="margin:6px 0 0">Mandáselo solo a ${esc(n)}: con este link se responde a su nombre.</p></div>`;
}
// Foto del MVP
// Foto chica al lado del nombre (cuando la votación ya cerró)
const mvpThumb = (p) => { const f = imgSegura(p.mvp_foto); return f ? `<img class="mvp-th mvp-ver" src="${esc(f)}" alt="Foto del MVP (tocá para verla grande)" data-act="verFoto">` : ''; };
// La foto del MVP en grande, entera, sobre fondo oscuro
function verFoto(src, txt = 'Foto del MVP', html = '', cls = '') {
  if (!html && !imgSegura(src)) return;
  const f = document.createElement('div'); f.className = 'foto-grande' + (html ? ' fg-cara' : '') + (cls ? ' ' + cls : ''); f.setAttribute('role', 'dialog'); f.setAttribute('aria-label', txt);
  f.innerHTML = `<button class="fg-x" aria-label="Cerrar">✕</button>${html || `<img src="${esc(imgSegura(src))}" alt="${esc(txt)}">`}`;
  const cerrar = () => { f.remove(); document.body.classList.remove('rc-abierto'); document.removeEventListener('keydown', tecla); };
  const tecla = (e) => { if (e.key === 'Escape') cerrar(); };
  f.addEventListener('click', (e) => { e.stopPropagation(); if (e.target.tagName !== 'IMG') cerrar(); });
  document.addEventListener('keydown', tecla); document.body.appendChild(f); document.body.classList.add('rc-abierto');
}
// Ver en grande la foto de un jugador (la de su tarjeta) con el escudo de su equipo, o el escudo solo
function verCara(id) {
  const j = (D.jugadores || []).find((x) => x.id === id); if (!j) return;
  const f = imgSegura(j.foto || ''), c = misClubes({ clubes: ((perfilDe(id) || {}).clubes) || [] })[0];
  if (!f && !c) return;
  const club = c ? (c.c === 'otro' ? c.o : (clubDe(c.c) || [])[1]) : '', e = edadPr(perfilDe(id));
  verFoto('', 'Foto de ' + j.nombre, `<figure class="fg-fig">${f ? `<img src="${esc(f)}" alt="Foto de ${esc(j.nombre)}">` : `<span class="fg-esc-g">${insignia(c.c, 220, c.o)}</span>`}
    <figcaption>${f && c ? `<span class="fg-esc">${insignia(c.c, 46, c.o)}</span>` : ''}<span><b>${esc(j.nombre)}</b>${[club, e !== null ? e + ' años' : ''].filter(Boolean).length ? `<small>${esc([club, e !== null ? e + ' años' : ''].filter(Boolean).join(' · '))}</small>` : ''}</span></figcaption></figure>`);
}
function mvpFotoBotones(p, admin) { return mvpFotoHtml(p, admin, true); }
function mvpFotoHtml(p, admin, soloBotones) {
  const f = imgSegura(p.mvp_foto), G = mvpGanadores(p.id);
  let h = f && !soloBotones ? `<div class="mvp-foto"><img class="mvp-ver" src="${esc(f)}" alt="Foto del MVP (tocá para verla grande)" data-act="verFoto"><small>Tocá la foto para verla en grande</small></div>` : '';
  if (admin && (G.length || mvpEmpezo(p))) h += `<div class="mvp-fsub"><label class="btn sm ghost">📷 ${f ? 'Cambiar foto' : 'Poner foto del MVP'}<input type="file" accept="image/*" data-mvpfoto="${p.id}" hidden></label>${f ? `<button class="btn sm ghost" data-act="mvpSinFoto" data-pid="${p.id}">Quitar foto</button>` : ''}</div>`;
  return h;
}
// Último partido con votos de MVP que no está en la tarjeta de arriba
function mvpAnterior() {
  if (!D) return null;
  const p = D.partido, enTarjeta = p && p.estado !== 'cancelado' && (D.esActual || D.reciente);
  if (p && D.esActual && mvpEmpezo(p)) return null;   // ya arrancó la votación del partido nuevo
  const enJuego = mvpEnJuego();
  return (D.historial || []).find((h) => h.estado !== 'cancelado' && !(enTarjeta && h.id === p.id) && !(enJuego && h.id === enJuego.id) && mvpVotos(h.id).length) || null;
}
// Se puede reabrir la votación de un partido de hace 3 días o menos (como mucho)
function mvpReabrible(p) { const d = new Date(Date.parse(window.hoyAR() + 'T00:00:00Z') - 3 * 86400000).toISOString().slice(0, 10); return !!p && p.estado !== 'cancelado' && p.fecha >= d && p.fecha <= window.hoyAR(); }
function mvpAnteriorCard(admin) {
  const p = mvpAnterior(); if (!p) return '';
  const C = mvpConteo(p.id), V = mvpVotos(p.id), yo = miJugador(), mio = yo && miVotoMvp(p.id, yo.id);
  return `<section class="card" id="mvpAnt"><div class="ttop"><h2>🏅 MVP del partido anterior</h2><span class="cuenta"><b>${V.length}</b> ${V.length === 1 ? 'voto' : 'votos'}</span></div>
    <p class="hint" style="margin:0 0 10px">📅 ${esc(fechaLarga(p.fecha))}</p>${mvpHero(p, admin, false)}${mvpCompartir(p, true)}
    <details class="mvp-mas"><summary>Ver los votos${admin ? ' y opciones' : ''}</summary>${admin && mvpReabrible(p) ? `<button class="btn sm ghost mvp-acc" data-act="mvpReabrir" data-pid="${p.id}">🔓 Reabrir votación por 24 horas</button>` : ''}${mvpFilas(C.slice(0, 5).map((x) => x.id), p.id, false, mio ? mio.elegido : null)}</details></section>`;
}
// Texto e imagen del MVP para mandar al grupo
function mensajeMvp(p = D.partido, final = false) {
  const C = mvpConteo(p.id), G = mvpGanadores(p.id), V = mvpVotos(p.id), ab = !final && mvpAbierto(p);
  let t = `🏅 *MVP del partido* · ${nombreVista()}\n📅 ${fechaLarga(p.fecha)}\n\n`;
  t += G.length ? `${ab ? 'Va ganando' : (G.length > 1 ? '¡Los MVP fueron' : '¡El MVP fue')} *${G.map((x) => nombre(x.id)).join(' y ')}*${ab ? '' : '!'} 👏\n` : 'Todavía nadie votó.\n';
  if (C.length) t += `\n🗳️ *Votos* (${V.length})\n${C.slice(0, 8).map((x) => `• ${nombre(x.id)}: ${x.n}`).join('\n')}\n`;
  if (ab) t += `\nTodavía se puede votar hasta ${mvpCierreTxt(p)}.\n`;
  return t + '\n' + urlPublica();
}
async function imagenMvp(p = D.partido, final = false) {
  try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
  const C = mvpConteo(p.id), G = mvpGanadores(p.id), V = mvpVotos(p.id), ab = !final && mvpAbierto(p);
  const F = '-apple-system, BlinkMacSystemFont, Inter, system-ui, sans-serif', W = 1080, X = 90, ancho = W - 2 * X;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = 3000; const g = cv.getContext('2d');
  const gr = g.createLinearGradient(0, 0, W, 1800); gr.addColorStop(0, TEMA.b[0]); gr.addColorStop(0.55, TEMA.b[1]); gr.addColorStop(1, TEMA.b[2]); g.fillStyle = gr; g.fillRect(0, 0, W, 3000);
  const cen = (txt, y) => { g.textAlign = 'center'; g.fillText(txt, W / 2, y); g.textAlign = 'left'; };
  // Encabezado
  rrect(g, X, 80, ancho, 92, 46); g.fillStyle = 'rgba(0,0,0,0.16)'; g.fill();
  g.fillStyle = '#fff'; g.font = '800 40px ' + F; g.fillText(cortar(g, '⚽ ' + nombreVista(), ancho - 70), X + 36, 140);
  g.font = '900 88px ' + F; cen(ab ? '🏅 Va ganando' : '🏅 MVP del partido', 300);
  g.font = '700 38px ' + F; g.globalAlpha = 0.9; cen('📅 ' + fechaLarga(p.fecha), 366); g.globalAlpha = 1;
  // Medalla: la foto del MVP o sus iniciales
  const foto = G.length && imgSegura(p.mvp_foto) ? await new Promise((ok) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => ok(im); im.onerror = () => ok(null); im.src = imgSegura(p.mvp_foto); setTimeout(() => ok(null), 8000); }) : null;
  let yNom = 860;
  if (foto) {
    // Recuadro vertical 4:5 con borde dorado
    // El recuadro toma la forma de la foto: se ve entera, sin recortar nada
    const fw0 = foto.naturalWidth || 4, fh0 = foto.naturalHeight || 5, kk = Math.min(820 / fw0, 650 / fh0);
    const FW = Math.round(fw0 * kk), FH = Math.round(fh0 * kk), fx = (W - FW) / 2, fy = 420 + (650 - FH) / 2, b = 10;
    const oro = g.createLinearGradient(fx, fy, fx + FW, fy + FH); oro.addColorStop(0, '#ffe37a'); oro.addColorStop(0.5, '#ffc300'); oro.addColorStop(1, '#ff9f0a');
    g.save(); g.shadowColor = 'rgba(0,0,0,0.35)'; g.shadowBlur = 44; g.shadowOffsetY = 14; rrect(g, fx - b, fy - b, FW + 2 * b, FH + 2 * b, 34); g.fillStyle = oro; g.fill(); g.restore();
    const fw = foto.naturalWidth, fh = foto.naturalHeight, k = Math.max(FW / fw, FH / fh), sw = FW / k, sh = FH / k;
    g.save(); rrect(g, fx, fy, FW, FH, 26); g.clip(); g.drawImage(foto, (fw - sw) / 2, (fh - sh) / 2, sw, sh, fx, fy, FW, FH); g.restore();
    yNom = 420 + 650 + 130;
  } else {
    const cx = W / 2, cy = 570, r = 150;
    const oro = g.createLinearGradient(cx - r, cy - r, cx + r, cy + r); oro.addColorStop(0, '#ffe37a'); oro.addColorStop(0.5, '#ffc300'); oro.addColorStop(1, '#ff9f0a');
    g.save(); g.shadowColor = 'rgba(0,0,0,0.3)'; g.shadowBlur = 40; g.shadowOffsetY = 12; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = oro; g.fill(); g.restore();
    g.beginPath(); g.arc(cx, cy, r - 16, 0, Math.PI * 2); g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,0.7)'; g.stroke();
    g.fillStyle = '#6b4500'; g.font = '900 ' + (G.length === 1 ? 110 : 96) + 'px ' + F; g.textBaseline = 'middle';
    cen(G.length === 1 ? iniciales(nombre(G[0].id)) : G.length ? '🏅' : '?', cy + 6); g.textBaseline = 'alphabetic';
  }
  // Ganador o ganadores
  g.fillStyle = '#fff'; let y = yNom;
  const nom = G.length ? G.map((x) => nombre(x.id)).join(' y ') : 'Sin votos todavía';
  let fs = 100; g.font = '900 ' + fs + 'px ' + F; while (fs > 56 && g.measureText(nom).width > ancho) { fs -= 4; g.font = '900 ' + fs + 'px ' + F; }
  const L = renglones(g, nom, ancho).slice(0, 3); L.forEach((l, i) => cen(l, y + i * (fs + 8))); y += (L.length - 1) * (fs + 8);
  if (G.length) { y += 70; g.font = '700 40px ' + F; g.globalAlpha = 0.92; cen((G.length > 1 ? 'Empatados con ' : 'Con ') + G[0].n + (G[0].n === 1 ? ' voto' : ' votos') + ' de ' + V.length, y); g.globalAlpha = 1; }
  // Los demás votados
  const resto = C.filter((x) => !G.some((w) => w.id === x.id)).slice(0, 5);
  if (resto.length) {
    y += 70; const h = 92 + resto.length * 64; rrect(g, X - 30, y, ancho + 60, h, 34); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fill(); g.fillStyle = '#fff';
    g.font = '800 26px ' + F; g.globalAlpha = 0.8; g.fillText('TAMBIÉN RECIBIERON VOTOS', X, y + 58); g.globalAlpha = 1;
    resto.forEach((x, i) => { const yy = y + 126 + i * 64; g.font = '700 38px ' + F; g.fillText(cortar(g, nombre(x.id), ancho - 160), X, yy); g.font = '800 38px ' + F; g.textAlign = 'right'; g.fillText(x.n + (x.n === 1 ? ' voto' : ' votos'), X + ancho, yy); g.textAlign = 'left'; });
    y += h;
  }
  if (ab) { y += 70; g.font = '600 32px ' + F; g.globalAlpha = 0.85; cen('Se sigue votando hasta ' + mvpCierreTxt(p), y); g.globalAlpha = 1; }
  const H = Math.max(1350, y + 190);
  g.globalAlpha = 0.75; g.font = '700 26px ' + F; g.fillText('⚽ Fútbol con amigos', X, H - 92);
  g.globalAlpha = 0.9; g.font = '600 30px ' + F; g.fillText(cortar(g, urlPublica().replace(/^https?:\/\//, '').replace(/\/$/, ''), ancho), X, H - 50); g.globalAlpha = 1;
  const out = document.createElement('canvas'); out.width = W; out.height = H; out.getContext('2d').drawImage(cv, 0, 0);
  return new Promise((ok, mal) => out.toBlob((b) => (b ? ok(b) : mal(new Error('x'))), 'image/png'));
}
// Para el historial y las estadísticas
// En la fila del historial: quién fue el MVP (solo si ya terminó la votación)
function mvpFila(p) {
  const G = mvpGanadores(p.id); if (!G.length || mvpAbierto(p)) return '';
  return `<small class="hmvp">🏅 MVP: <b>${listaNom(G.map((x) => nombre(x.id)))}</b> <i>· ${mvpCuantos(p.id)}</i></small>`;
}
// Al abrir un partido del historial: solo la foto (el nombre ya está en la fila)
function mvpFotoHist(p) { const f = imgSegura(p.mvp_foto); return f && mvpGanadores(p.id).length && !mvpAbierto(p) ? `<img class="hmvp-foto mvp-ver" src="${esc(f)}" alt="Foto del MVP (tocá para verla grande)" loading="lazy" data-act="verFoto">` : ''; }
function mvpHist(p) {
  const G = mvpGanadores(p.id), n = G.length ? G[0].n : 0, t = mvpVotos(p.id).length;
  const f = imgSegura(p.mvp_foto);
  return G.length ? (f ? `<img class="hmvp-foto mvp-ver" src="${esc(f)}" alt="Foto del MVP (tocá para verla grande)" loading="lazy" data-act="verFoto">` : '') + `<p class="mvp-hist">🏅 MVP: <b>${listaNom(G.map((x) => nombre(x.id)))}</b> <small>(${n} de ${t} ${t === 1 ? 'voto' : 'votos'}${G.length > 1 ? ' cada uno' : ''})</small></p>` : '';
}
function mvpPorJugador() {
  const c = {}; ((D && D.historial) || []).forEach((p) => { if (mvpAbierto(p)) return; mvpGanadores(p.id).forEach((g) => (c[g.id] = (c[g.id] || 0) + 1)); });
  return c;
}

// Modalidad: Fútbol 5, 7 u 11 (el cupo es el doble); si el cupo es otro número, se muestra "Otro"
const MODALIDADES = [5, 6, 7, 8, 9, 11];
// Modo del grupo: 'amigos' (se anotan solos y se arman dos equipos) o 'convocatoria' (el organizador elige a los convocados de su plantel)
const esConv = () => !!(D && D.config && D.config.modo === 'convocatoria');
// En Convocatoria se muestra el nombre y el escudo del equipo (en el modo con amigos, el nombre del grupo)
const nombreVista = () => (D && D.config ? (esConv() && String(D.config.equipo || '').trim()) || D.config.nombre : '');
const escudoVista = () => (esConv() ? imgSegura(D.config.escudo || '') : '');
const convAbierta = () => esConv() && D.config.conv_abierta !== false;
// Tipo de partido: amistoso o de torneo (con el nombre del torneo y la instancia)
const ETAPAS = [['fecha', 'Fecha'], ['octavos', 'Octavos de final'], ['cuartos', 'Cuartos de final'], ['semi', 'Semifinal'], ['final', 'Final'], ['otra', 'Otra']];
const tipoTxt = (p) => (!p || !esConv() ? '' : p.tipo === 'amistoso' ? '🤝 Amistoso' : p.tipo === 'torneo' ? '🏆 ' + ([p.torneo, p.instancia].filter(Boolean).join(' · ') || 'Partido de torneo') : '');
const seAnoto = (id) => (D.registros || []).some((r) => r.jugador_id === id && r.accion === 'voy');
const porEquipo = () => (esConv() ? 1 : 2);   // en convocatoria el cupo son los titulares de UN equipo
const modalidadTxt = (cupo) => (esConv() ? (MODALIDADES.includes(+cupo) ? 'Fútbol ' + cupo : cupo + ' titulares')
  : (cupo % 2 === 0 ? (MODALIDADES.includes(cupo / 2) ? 'Fútbol ' + cupo / 2 : cupo / 2 + ' vs ' + cupo / 2) : ''));
function selModalidad(inputId, cupo) {
  const n = MODALIDADES.find((m) => m * porEquipo() === +cupo);
  return `<p class="lbl">Modalidad</p><div class="modos mod3" role="group" aria-label="Modalidad" data-para="${inputId}">${MODALIDADES.map((m) => `<button type="button" data-act="modalidad" data-n="${m}" data-para="${inputId}" aria-pressed="${n === m}">Fútbol ${m}<small>${m} vs ${m}</small></button>`).join('')}</div>`;
}
function tAjustes() {
  const c = D.config;
  const conNombre = activos().sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')), archivados = D.jugadores.filter((j) => j.archivado).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const ta = { color: colorGrupo(c.tema) };
  const colores = `<section class="card" id="colores"><h2>🎨 Colores del grupo</h2><p class="hint" style="margin:0 0 12px">Es el color que ve todo el grupo de entrada. Cada uno puede cambiarlo en su celular desde «Perfil» → Apariencia, igual que el modo oscuro o claro.</p>
    <p class="lbl">Color de botones y detalles</p>
    <div class="temas">${Object.entries(TEMAS).map(([k, t]) => `<button type="button" class="tema" data-act="tema" data-t="${k}" aria-pressed="${k === ta.color}"><i style="background:${lin(t.g)}"></i><span>${esc(t.n)}${k === 'verde' ? '<small>original</small>' : ''}</span></button>`).join('')}</div></section>`;
  const manual = `<a class="aviso-sug" href="info/manual.html" target="_blank" rel="noopener">📘 Manual del organizador: cómo usar cada parte de la app <span aria-hidden="true">›</span></a>`;
  return avisosCard() + contactoDueno() + manual + regaloAdmin() + modoCard() + colores + cumpleanos(true) + `<section class="card"><h2>Ajustes</h2><p class="hint" style="margin:0 0 12px">Se usan en cada partido nuevo. El lugar, la dirección y la foto también se aplican al partido abierto.</p>
    <form id="fConfig"><label>Nombre del grupo<input name="nombre" data-keep id="cNombre" value="${esc(c.nombre)}" maxlength="40" required></label>
    <label>Lugar donde juegan<input name="lugar" data-keep id="cLugar" value="${esc(c.lugar)}" maxlength="60" placeholder="Cancha El Potrero"></label>
    <label>Dirección<input name="direccion" data-keep id="cDir" value="${esc(c.direccion)}" maxlength="120" autocomplete="off" placeholder="Empezá a escribir y elegí de la lista"></label>
    <div class="dir-sug" id="cDirSug" role="listbox" aria-label="Direcciones sugeridas"></div>
        <label>Link de Google Maps (se completa solo)<input name="maps_url" type="url" data-keep id="cMaps" value="${esc(c.maps_url)}" placeholder="Se arma solo con la dirección"></label>
        <div class="mapa-prev" id="cMapPrev">${mapaPrev(c.maps_url, c.lugar, c.direccion)}</div>
    <p class="lbl">Foto del lugar (opcional)</p>${campoFoto('cFoto', c.foto_url)}
    ${selModalidad('cCupo', c.cupo)}
    <div class="grid2"><label>Hora<input type="time" name="hora" data-keep id="cHora" value="${esc(c.hora)}" required></label>
    <label>${esConv() ? 'Titulares' : 'Jugadores en total'}<input type="number" name="cupo" data-keep id="cCupo" min="2" max="30" value="${c.cupo}" required></label>
    <label>Precio de la cancha<input type="number" name="precio" data-keep id="cPrecio" min="0" step="500" inputmode="numeric" value="${c.precio}" required></label></div>
    <label>Alias para transferir<input name="alias_pago" data-keep id="cAlias" value="${esc(c.alias_pago)}" maxlength="40" placeholder="tu.alias.mp"></label>
    <button class="btn full" type="submit">Guardar</button></form></section>
    <section class="card"><h2>Link para los jugadores</h2><div class="alias"><code>${esc(urlPublica())}</code><button class="btn sm ghost" data-act="copiar" data-txt="${esc(urlPublica())}">Copiar</button></div>
    <p class="hint">Responden si van, suman amigos y se anotan al tercer tiempo. No pueden editar nada más.</p></section>
    <section class="card"><h2>Corregir nombres</h2><p class="hint" style="margin:0 0 10px">Si alguien se anotó con cualquier nombre, corregilo acá. Si ponés un nombre que ya existe, se unen los dos y se suman sus partidos.</p>
    <form id="fRenombrar"><label>Jugador<select name="jugador">${conNombre.map((j) => `<option value="${j.id}">${esc(j.nombre)}</option>`).join('')}</select></label>
    <label>Nombre correcto<input name="nombre" id="renAj" data-keep maxlength="30" required list="jl3"></label><datalist id="jl3">${conNombre.map((x) => `<option value="${esc(x.nombre)}"></option>`).join('')}</datalist>
    <button class="btn full" type="submit">Guardar nombre</button></form></section>
    <section class="card" id="archivar"><h2>🗄️ Archivar nombres</h2><p class="hint" style="margin:0 0 10px">Para los que ya no vienen o los nombres inventados. Dejan de aparecer en las listas, pero sus partidos, estadísticas y el historial quedan intactos. Si es la misma persona con otro nombre, mejor usá "Corregir nombres" para unirlos.</p>
    <form id="fBorrarNom" class="row"><select name="jugador" aria-label="Nombre a archivar">${conNombre.map((j) => `<option value="${j.id}">${esc(j.nombre)}</option>`).join('')}</select><button class="btn warn" type="submit">Archivar</button></form>
    ${archivados.length ? `<details class="cu-ocultos" id="dArch"><summary>🗄️ Archivados <span class="cuenta"><b>${archivados.length}</b></span></summary><ul class="cu-lista">${archivados.map((j) => `<li class="oc"><span class="cu-nom"><span>${esc(j.nombre)}</span></span><button class="mini" data-act="restaurarJug" data-id="${j.id}">↩️ Restaurar</button></li>`).join('')}</ul></details>` : ''}</section>
    <section class="card"><h2>Cambio de celular</h2><p class="hint" style="margin:0 0 10px">Cada nombre queda atado al celular con el que respondió. Si alguien cambió de celular o borró el navegador, liberalo acá.</p>
    <form id="fLiberar" class="row"><select name="jugador" aria-label="Jugador">${conNombre.map((j) => `<option value="${j.id}">${esc(j.nombre)}</option>`).join('')}</select><button class="btn" type="submit">Liberar</button></form>
    <p class="hint" style="margin:12px 0 8px">O mandale su link personal: cuando lo abre, su celular queda a su nombre (sirve para los que anotaste vos).</p>
    <button class="btn ghost full" type="button" data-act="linkJugSel" data-donde="cel">📲 Link para su celular</button>${linkBox('cel')}</section>
    <div class="share">${API.demo ? '<button class="btn ghost" data-act="reiniciar">Reiniciar datos de ejemplo</button>' : ''}<button class="btn ghost" data-act="salir">Cerrar sesión</button></div>`;
}

/* ---------- Render, carga y eventos ---------- */
// Cada desplegable tiene una clave (su id, o la tarjeta donde está y su título) para que siga abierto al actualizar la pantalla
// Las filas que abrís o cerrás quedan así aunque cambies de pestaña
S.filas = S.filas || {};
document.addEventListener('toggle', (e) => { const d = e.target; if (d && d.classList && d.classList.contains('sfila') && d.id) S.filas[d.id] = d.open; }, true);
function clavesDesplegables() {
  const vistas = {}, out = [];
  document.querySelectorAll('#app details').forEach((d) => {
    let k = d.id;
    if (!k) { const sec = d.closest('[id]'), sm = d.querySelector('summary'); k = (sec ? sec.id : '') + '|' + (sm ? sm.textContent.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim() : ''); }
    const n = (vistas[k] = (vistas[k] || 0) + 1);
    out.push([k + '|' + n, d]);
  });
  return out;
}
function render() {
  const keep = {}, abiertos = new Set(), sy = window.scrollY;
  document.querySelectorAll('[data-keep]').forEach((el) => { if (el.id && el.dataset.dirty) keep[el.id] = el.type === 'checkbox' ? el.checked : el.value; });
  clavesDesplegables().forEach(([k, d]) => { if (d.open) abiertos.add(k); });
  const foco = document.activeElement && document.activeElement.id;
  const app = $('#app');
  if (!D) {
    app.innerHTML = S.error ? `<div class="wrap"><p class="empty">${esc(S.error)}</p><button class="btn" data-act="reintentar">Reintentar</button></div>` : '<p style="text-align:center;padding:40px">Cargando…</p>';
    return;
  }
  if (D.sinGrupo) {
    document.title = 'Fútbol con amigos';
    app.innerHTML = esAdminVista() ? vAdmin() : (D.grupo && D.grupo.pendiente)
      ? `<div class="wrap" style="padding-top:60px"><section class="card"><h2>${esc(D.grupo.nombre)}</h2><p>${D.grupo.baja ? 'Este grupo está pausado por ahora.' : D.grupo.prueba_vencida ? 'Este grupo está pausado hasta que el organizador lo active.' : 'Este grupo todavía no está activo.'} ${D.grupo.baja ? 'Cuando vuelva a estar activo' : 'Cuando lo active'}, vas a poder anotarte acá con este mismo link.</p></section></div>`
      : `<div class="wrap" style="padding-top:60px"><section class="card"><h2>Este grupo no existe</h2><p>Revisá que el link esté completo, o pedile al organizador que te lo mande de nuevo.</p></section></div>`;
    document.body.classList.toggle('contab', false);
    return;
  }
  document.title = nombreVista();
  if (!S.temaPrevio) aplicarTema(D.config.tema);
  const nav = esNavidad();
  document.documentElement.classList.toggle('navidad', nav);
  app.innerHTML = (nav ? guirnalda() : '') + (API.demo ? '<p class="demo">Modo demo: datos de ejemplo guardados solo en este navegador.</p>' : '') + (esAdminVista() ? vAdmin() : vPublica());
  document.body.classList.toggle('contab', !!app.querySelector('.tabbar'));
  Object.entries(keep).forEach(([id, v]) => {
    const el = document.getElementById(id); if (!el) return;
    if (el.type === 'checkbox') el.checked = v; else el.value = v;
    el.dataset.dirty = '1';
    const prev = document.getElementById(id + 'Prev'), src = imgSegura(v);
    if (prev) prev.innerHTML = src ? `<img src="${esc(src)}" alt="Foto del lugar">` : '<span>Sin foto</span>';
  });
  document.querySelectorAll('#app details.sfila[id]').forEach((d) => { if (d.id in S.filas) d.open = S.filas[d.id]; });
  if (abiertos.size) { clavesDesplegables().forEach(([k, d]) => { if (abiertos.has(k)) d.open = true; }); if (Math.abs(window.scrollY - sy) > 2) window.scrollTo(0, sy); }
  if (foco) { const el = document.getElementById(foco); if (el && el.focus) el.focus({ preventScroll: true }); }
  try { pedirClima(); } catch (e) {}
  ajustarEstado();
  ajustarListaCorta();
  ajustarCancha();
  if (document.getElementById('mPrev')) previaMensaje();
}
// Cancha: todos los nombres con la misma letra, la más grande con la que ningún nombre toca a otro jugador
function ajustarCancha() {
  const c = document.getElementById('cancha'); if (!c || !c.clientWidth) return;
  const S = [...c.querySelectorAll('.sl:not(.vac)')]; if (!S.length) return;
  const T = S.map((s) => s.querySelector('.t')), O = [...c.querySelectorAll('.sl .c, .sl .t, .lado')];
  const toca = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
  const bien = () => {
    const R = new Map(O.map((e) => [e, e.getBoundingClientRect()])), C = c.getBoundingClientRect();
    return T.every((t) => { const r = R.get(t); return t.scrollWidth <= t.clientWidth + 0.5 && r.bottom <= C.bottom + 1 && O.every((e) => e === t || e.parentNode === t.parentNode || !toca(r, R.get(e))); });
  };
  for (let k = 1; k >= 0.7 - 1e-9; k -= 0.04) { c.style.setProperty('--kc', +k.toFixed(2)); if (bien()) return; }
}
// Lista corta: todos los nombres con el mismo tamaño de letra, el más grande que hace entrar completos a todos.
// Primero prueba en un renglón; si la letra quedaría muy chica, usa hasta dos renglones.
function ajustarListaCorta() {
  const card = document.getElementById('lista'), L = card ? [...card.querySelectorAll('.lmini')] : [];
  if (!L.length) return;
  const N = [...card.querySelectorAll('.lmini .lm-n')], X = [...card.querySelectorAll('.lmini .lm-s')]; if (!N.length || !N[0].clientWidth) return;
  const poner = (k, modo) => L.forEach((ol) => { ol.style.setProperty('--k', k); ol.classList.toggle('dos-l', modo >= 2); ol.classList.toggle('ult', modo === 9); });
  const anchoOk = () => [...N, ...X].every((n) => n.scrollWidth <= n.clientWidth + 0.5);
  poner(1, 1);
  let k1 = 1; [...N, ...X].forEach((n) => { if (n.clientWidth && n.scrollWidth > n.clientWidth) k1 = Math.min(k1, n.clientWidth / n.scrollWidth); });
  if (k1 >= 0.86) return poner(Math.floor(k1 * 100) / 100, 1);
  const entra = (lineas) => anchoOk() && N.every((n) => n.scrollHeight <= parseFloat(getComputedStyle(n).lineHeight) * lineas + 1);
  for (const [lineas, min] of [[2, 0.72], [3, 0.62]]) for (let k = 1; k >= min - 1e-9; k -= 0.04) { poner(+k.toFixed(2), lineas); if (entra(lineas)) return; }
  poner(0.62, 9); // último recurso: un nombre larguísimo puede partirse

}

// Achica el cartel grande (SE JUEGA / SUSPENDIDO…) hasta que entre en su lugar, con cualquier tipografía y ancho.
function ajustarEstado() {
  const achicar = (b) => {
    b.style.fontSize = '';
    let t = parseFloat(getComputedStyle(b).fontSize) || 30;
    while (t > 14 && b.scrollWidth > b.clientWidth + 1) { t -= 1; b.style.fontSize = t + 'px'; }
    return t;
  };
  document.querySelectorAll('.wdos').forEach((d) => {
    const bs = [...d.querySelectorAll('.wbox b')], t = Math.min(...bs.map(achicar));
    bs.forEach((b) => (b.style.fontSize = t + 'px'));
  });
  document.querySelectorAll('.widget').forEach((w) => {
    const b = w.querySelector('.westado b'); if (!b) return;
    w.classList.remove('apilado');
    const lineas = b.querySelectorAll('br').length + 1;
    // Si al lado queda chico, va abajo (como en el celu) y en grande.
    if (achicar(b) < (lineas > 1 ? 20 : 26)) { w.classList.add('apilado'); achicar(b); }
  });
}
let tAjuste;
addEventListener('resize', () => { clearTimeout(tAjuste); tAjuste = setTimeout(() => { ajustarEstado(); ajustarListaCorta(); ajustarCancha(); }, 80); });
try { if (document.fonts && document.fonts.ready) document.fonts.ready.then(ajustarEstado); } catch (e) {}

async function recargar() {
  try { D = await API.cargar(); S.error = null; }
  catch (e) { if (!D) S.error = 'No se pudo cargar. Revisá tu conexión.'; }
  ajustarYo();
  render();
  revisarPedido();
  cargarRegalo();
  if (S.statsM) cargarStatsM();
  if (S.yaArranco) arrancarPerfil(true);   // por si el celular se identificó recién (o lo cambió el organizador)
}
// Si el nombre guardado en el celular no coincide con el de la lista (espacios de más, mayúsculas,
// o el organizador le corrigió el nombre), se pone el de la lista. Si no, el celular no reconoce al jugador.
let yoRevisado = '';
function ajustarYo() {
  const yo = getYo(); if (!yo.nombre || !D || !D.jugadores || D.sinGrupo) return;
  if (D.jugadores.some((j) => j.nombre === yo.nombre)) return;
  const j = D.jugadores.find((x) => igualNom(x.nombre, yo.nombre));
  if (j) { setYo(j.nombre, yo.clave); return; }
  if (!API.miNombre || yoRevisado === yo.nombre) return;
  yoRevisado = yo.nombre;
  API.miNombre(yo.clave, miDispositivo()).then((r) => { if (r && r.nombre && !igualNom(r.nombre, yo.nombre)) { setYo(r.nombre, r.clave || yo.clave); render(); } }, () => {});
}

let tt;
function toast(m, deshacer) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(m)}</span>${deshacer ? '<button type="button" id="undo">Deshacer</button>' : ''}`;
  el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), deshacer ? 10000 : 5000);
  if (deshacer) $('#undo').onclick = () => { el.classList.remove('on'); hacer(deshacer); };
}

async function hacer(fn, msg, deshacer) {
  if (ocupado) return false; ocupado = true;
  document.querySelectorAll('#app button:not([disabled])').forEach((b) => { b.disabled = true; b.dataset.trabado = '1'; });
  let bien = false;
  try { await fn(); await recargar(); if (msg) toast(typeof msg === 'function' ? msg() : msg, deshacer); bien = true; }
  catch (e) { render(); toast(e.message || 'Algo salió mal'); }
  finally { ocupado = false; document.querySelectorAll('#app button[data-trabado]').forEach((b) => { b.disabled = false; delete b.dataset.trabado; }); }
  return bien;
}

// Respuesta propia: guarda la clave que devuelve la base
async function responderYo(n, r) {
  const yo = getYo();
  const mismo = yo.nombre && igualNom(yo.nombre, n);
  // Las posiciones se guardan antes de anotarse, así cuentan si con este se completan los equipos
  let posOk = !(r === 'voy' && misPos().length);
  if (!posOk) { try { await API.posiciones(n, (mismo && yo.clave) || claveDe(n), misPos(), miDispositivo()); posOk = true; } catch (e) { /* se reintenta después */ } }
  const res = await API.responder(n, r, (mismo && yo.clave) || claveDe(n), miDispositivo(), await miEquipo());
  setYo(n, res && res.clave);
  { const pf = getPerfil(); if (pf.nac || misClubes(pf).length) sincPerfil(); }
  if (!posOk && res && (res.estado === 'anotado' || res.estado === 'suplente')) {
    try { await API.posiciones(n, (res && res.clave) || claveDe(n), misPos(), miDispositivo()); } catch (e) { /* no frena la anotación */ }
  }
  return res;
}
const textoEstado = { anotado: 'Listo, estás anotado. Transferí lo de la cancha y compartí la lista en el grupo', suplente: 'Quedaste de suplente: si alguien se baja, entrás solo en su lugar', no_va: 'Anotamos que no vas', bajado: 'Te bajaste. Gracias por avisar' };
// En Convocatoria no hay subida automática: el organizador acomoda titulares y suplentes
const textoEst = (e) => (esConv() && { anotado: '¡Listo! Quedaste de titular ⭐', suplente: 'Quedaste de suplente. El organizador arma los titulares.' }[e]) || textoEstado[e];

document.addEventListener('input', (e) => { if (e.target.dataset.keep !== undefined) e.target.dataset.dirty = '1'; if (e.target.name === 'cupo') marcarModalidad(e.target); });
function marcarModalidad(inp) {
  document.querySelectorAll(`[data-act="modalidad"][data-para="${inp.id}"]`).forEach((x) => x.setAttribute('aria-pressed', String(+x.dataset.n * porEquipo() === +inp.value)));
}
document.addEventListener('change', (e) => { if (e.target.type === 'checkbox' && e.target.dataset.keep !== undefined) e.target.dataset.dirty = '1'; });

// Foto: se endereza (rotación del celular), se recorta centrada a 16:9 y se achica antes de subirla
async function achicar(file, R = 16 / 9, maxW = 1600) {
  let fuente, w, h, liberar = () => {};
  try {
    fuente = await createImageBitmap(file, { imageOrientation: 'from-image' });
    w = fuente.width; h = fuente.height; liberar = () => fuente.close && fuente.close();
  } catch (e) {
    fuente = await new Promise((ok, mal) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => { URL.revokeObjectURL(url); ok(img); };
      img.onerror = () => mal(new Error('Ese archivo no parece una foto'));
      img.src = url;
    });
    w = fuente.naturalWidth; h = fuente.naturalHeight;
  }
  let cw = w, ch = Math.round(w / R);
  if (ch > h) { ch = h; cw = Math.round(h * R); }
  const sx = Math.round((w - cw) / 2), sy = Math.round((h - ch) / 2);
  const W = Math.min(maxW, cw), H = Math.round(W / R);
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  cv.getContext('2d').drawImage(fuente, sx, sy, cw, ch, 0, 0, W, H);
  liberar();
  return new Promise((ok, mal) => cv.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo procesar la foto'))), 'image/jpeg', 0.85));
}
// Guarda la foto al toque: la de Ajustes también se aplica al partido abierto
async function guardarFoto(id, url) {
  const pid = D.partido && D.esActual ? D.partido.id : null;
  await hacer(async () => {
    if (id === 'cFoto') { await API.admin.config({ foto_url: url }); if (pid) await API.admin.editar(pid, { foto_url: url }); }
    else if (pid) await API.admin.editar(pid, { foto_url: url });
  }, url ? 'Foto guardada' : 'Foto quitada');
}
document.addEventListener('change', (e) => {   // editor del organizador: mostrar el nombre si eligió "Otro equipo"
  if (!e.target.classList || !e.target.classList.contains('paSel')) return;
  const o = e.target.parentElement.querySelector('.paOtro'); if (o) { o.hidden = e.target.value !== 'otro'; if (!o.hidden) o.focus(); }
});
// La fecha se guarda también mientras se elige (algunos celulares avisan el cambio recién al salir)
document.addEventListener('input', (e) => {
  if (e.target.id === 'perfNac' && /^\d{4}-\d\d-\d\d$/.test(e.target.value)) { S.perfEditado = true; setPerfil({ nac: e.target.value, t: Date.now() }); }
});
document.addEventListener('change', (e) => {   // perfil: se guarda al cambiar cada dato
  const id = e.target.id;
  if (id === 'perfNom' || id === 'perfNac' || (e.target.classList && (e.target.classList.contains('perfClub') || e.target.classList.contains('perfOtro')))) S.perfEditado = true;
  if (id === 'perfNom') setPerfil({ nombre: e.target.value.trim().slice(0, 20) });
  else if (e.target.classList.contains('perfClub') || e.target.classList.contains('perfOtro')) {
    const L = misClubes().map((x) => ({ c: x.c, o: x.o || '' })), i = +e.target.dataset.i;
    if (e.target.classList.contains('perfOtro')) { if (L[i]) L[i].o = e.target.value.trim().slice(0, 40); }
    else { const v = e.target.value; if (clubDe(v) || v === 'otro') L[i] = { c: v, o: L[i] && L[i].c === v ? L[i].o : '' }; else L.splice(i, 1); }
    setPerfil({ clubes: L.filter(Boolean).slice(0, 1), club: undefined, otro: undefined, t: Date.now() });
    sincPerfil();
  }
  else if (id === 'perfNac') { setPerfil({ nac: /^\d{4}-\d\d-\d\d$/.test(e.target.value) ? e.target.value : '', t: Date.now() }); sincPerfil(); }
  else return;
  render();
});
// Foto del MVP: primero se acomoda en el recuadro (arrastrar y acercar) y después se sube
document.addEventListener('change', async (e) => {
  const inp = e.target; if (!inp.dataset || inp.dataset.regalo === undefined || !inp.files || !inp.files.length) return;
  const files = [...inp.files]; inp.value = '';
  let n = 0;
  for (const file of files) {
    toast(`Subiendo ${n + 1} de ${files.length}…`);
    try { await API.admin.regaloSubir(await achicarRegalo(file)); n++; } catch (err) { toast(err.message || 'No se pudo subir una imagen'); break; }
  }
  try { S.regAdm = await API.admin.regalo(); } catch (err) {}
  render(); if (n) toast(n === 1 ? 'Imagen subida 🎁' : `${n} imágenes subidas 🎁`);
});
const MVP_R = 4 / 5;   // ancho / alto del recuadro
document.addEventListener('change', async (e) => {
  const inp = e.target; if (!inp.dataset || !inp.dataset.mvpfoto || !inp.files || !inp.files[0]) return;
  const pid = Number(inp.dataset.mvpfoto), file = inp.files[0]; inp.value = '';
  let img;
  try { img = await abrirImagen(file); } catch (err) { toast(err.message || 'Ese archivo no parece una foto'); return; }
  editorFoto(img, async (blob) => {
    toast('Subiendo la foto…');
    let url;
    try { url = await API.subirFoto(blob, 'mvp'); } catch (err) { toast(err.message || 'No se pudo subir la foto'); return; }
    hacer(() => API.admin.mvpFoto(pid, url), 'Foto del MVP guardada 📷');
  });
});
// La foto entera, derecha y achicada a 2000 px como máximo (para moverla rápido en el editor)
async function abrirImagen(file) {
  let fuente, w, h;
  try { fuente = await createImageBitmap(file, { imageOrientation: 'from-image' }); w = fuente.width; h = fuente.height; }
  catch (e) {
    fuente = await new Promise((ok, mal) => { const im = new Image(), u = URL.createObjectURL(file); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => mal(new Error('Ese archivo no parece una foto')); im.src = u; });
    w = fuente.naturalWidth; h = fuente.naturalHeight;
  }
  const k = Math.min(1, 2000 / Math.max(w, h)), cv = document.createElement('canvas');
  cv.width = Math.round(w * k); cv.height = Math.round(h * k); cv.getContext('2d').drawImage(fuente, 0, 0, cv.width, cv.height);
  if (fuente.close) fuente.close();
  return cv;
}
// Editor: la foto se arrastra con el dedo y se acerca con la barra o con dos dedos. Devuelve un JPG de 864×1080.
// Fondo desenfocado (la misma foto, borrosa y un poco más oscura) para rellenar lo que no cubre la foto
function fondoBorroso(g, src, W, H) {
  const k = Math.max(W / src.width, H / src.height), sw = W / k, sh = H / k;
  const chico = document.createElement('canvas'); chico.width = 24; chico.height = Math.max(1, Math.round(24 * H / W));
  const c1 = chico.getContext('2d'); c1.imageSmoothingQuality = 'high';
  c1.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, chico.width, chico.height);
  const medio = document.createElement('canvas'); medio.width = 96; medio.height = Math.max(1, Math.round(96 * H / W));
  const c2 = medio.getContext('2d'); c2.imageSmoothingQuality = 'high'; c2.drawImage(chico, 0, 0, medio.width, medio.height);
  g.imageSmoothingQuality = 'high'; g.drawImage(medio, 0, 0, W, H);
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, 0, W, H);
}
// Editor: arranca con la foto entera. Se mueve con el dedo y se agranda o achica con la barra o con dos dedos.
// Lo que no cubre la foto se rellena con la misma foto desenfocada. Devuelve un JPG de 864×1080.
function editorFoto(src, listo) {
  const w = src.width, h = src.height;
  const fondo = document.createElement('div'); fondo.className = 'rc-fondo';
  fondo.innerHTML = `<div class="rc-caja" role="dialog" aria-label="Acomodar la foto del MVP"><h3>Acomodá la foto</h3>
    <div class="rc-vista"><canvas class="rc-borroso"></canvas><img alt="" draggable="false"><span class="rc-marco"></span></div>
    <label class="rc-zoom"><span>➖</span><input type="range" step="0.005" aria-label="Tamaño de la foto"><span>➕</span></label>
    <div class="rc-atajos"><button class="btn sm ghost" data-rc="entera">Ver entera</button><button class="btn sm ghost" data-rc="llenar">Llenar el recuadro</button></div>
    <p class="hint">Mové la foto con el dedo y agrandala o achicala con la barra (o con dos dedos) hasta que quede como quieras.</p>
    <div class="dos"><button class="btn sm ghost" data-rc="no">Cancelar</button><button class="btn sm" data-rc="si">Guardar foto</button></div></div>`;
  document.body.appendChild(fondo); document.body.classList.add('rc-abierto');
  const vista = fondo.querySelector('.rc-vista'), im = fondo.querySelector('img'), barra = fondo.querySelector('input'), borr = fondo.querySelector('canvas');
  im.src = src.toDataURL('image/jpeg', 0.9);
  let V, VH, s, x = 0, y = 0;
  const entera = () => Math.min(V / w, VH / h), llena = () => Math.max(V / w, VH / h);
  const sMin = () => entera() * 0.5, sMax = () => llena() * 4;
  const limitar = () => {
    s = Math.max(sMin(), Math.min(sMax(), s));
    // La foto se puede mover libre, pero siempre queda al menos un pedazo adentro del recuadro
    const mx = (w * s + V) / 2 - 40, my = (h * s + VH) / 2 - 40;
    x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
  };
  const pintar = () => {
    limitar(); barra.min = sMin(); barra.max = sMax(); barra.value = s;
    im.style.width = w * s + 'px'; im.style.height = h * s + 'px';
    im.style.left = (V / 2 - (w * s) / 2 + x) + 'px'; im.style.top = (VH / 2 - (h * s) / 2 + y) + 'px';
  };
  const medir = () => {
    V = vista.clientWidth; VH = vista.clientHeight;
    borr.width = Math.round(V); borr.height = Math.round(VH); fondoBorroso(borr.getContext('2d'), src, borr.width, borr.height);
  };
  medir(); s = entera(); pintar();
  const ptrs = new Map(); let ini = null;
  vista.addEventListener('pointerdown', (e) => { vista.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); ini = null; });
  vista.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    const ant = ptrs.get(e.pointerId); ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) { x += e.clientX - ant.x; y += e.clientY - ant.y; }
    else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
      if (!ini) ini = { d, s, x, y }; else { const k = d / ini.d; s = ini.s * k; x = ini.x * k; y = ini.y * k; }
    }
    pintar();
  });
  const soltar = (e) => { ptrs.delete(e.pointerId); ini = null; };
  vista.addEventListener('pointerup', soltar); vista.addEventListener('pointercancel', soltar);
  const zoomA = (nuevo) => { const k = Math.max(sMin(), Math.min(sMax(), nuevo)) / s; x *= k; y *= k; s *= k; pintar(); };
  vista.addEventListener('wheel', (e) => { e.preventDefault(); zoomA(s * (e.deltaY < 0 ? 1.06 : 0.94)); }, { passive: false });
  barra.addEventListener('input', () => zoomA(+barra.value));
  const cerrar = () => { fondo.remove(); document.body.classList.remove('rc-abierto'); window.removeEventListener('resize', alCambiar); };
  const alCambiar = () => { const k0 = V; medir(); const k = V / k0; s *= k; x *= k; y *= k; pintar(); };
  window.addEventListener('resize', alCambiar);
  fondo.addEventListener('click', (e) => {
    const b = e.target.closest('[data-rc]'); if (!b) { if (e.target === fondo) cerrar(); return; }
    const q = b.dataset.rc;
    if (q === 'no') { cerrar(); return; }
    if (q === 'entera') { s = entera(); x = 0; y = 0; pintar(); return; }
    if (q === 'llenar') { s = llena(); x = 0; y = Math.max(0, (h * s - VH) / 2); pintar(); return; }   // desde arriba, donde suele estar la cabeza
    const OW = 864, OH = 1080, k = OW / V, out = document.createElement('canvas'); out.width = OW; out.height = OH;
    const g = out.getContext('2d'); fondoBorroso(g, src, OW, OH);
    const L = V / 2 - (w * s) / 2 + x, T = VH / 2 - (h * s) / 2 + y;
    g.imageSmoothingQuality = 'high'; g.drawImage(src, L * k, T * k, w * s * k, h * s * k);
    cerrar();
    out.toBlob((bl) => (bl ? listo(bl) : toast('No se pudo procesar la foto')), 'image/jpeg', 0.9);
  });
}
document.addEventListener('change', (e) => { if (e.target.id === 'statSel') { S.statJ = Number(e.target.value); render(); } });
document.addEventListener('change', async (e) => {
  const inp = e.target; if (!inp.dataset || !inp.dataset.foto || !inp.files || !inp.files[0]) return;
  const id = inp.dataset.foto, hidden = document.getElementById(id), prev = document.getElementById(id + 'Prev');
  prev.innerHTML = '<span>Subiendo…</span>';
  try {
    const url = await API.subirFoto(await achicar(inp.files[0]));
    hidden.value = url;
    prev.innerHTML = `<img src="${esc(imgSegura(url))}" alt="Foto del lugar">`;
    await guardarFoto(id, url);
  } catch (err) { prev.innerHTML = '<span>Sin foto</span>'; toast(err.message || 'No se pudo subir la foto'); }
});

document.addEventListener('click', (e) => {
  const sb = e.target.closest('button[name=r]'); if (sb) S.ultimaRespuesta = sb.value;
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, id = Number(b.dataset.id), pid = D && D.partido && D.partido.id;
  if (a !== 'quitar' && a !== 'bajarme' && a !== 'borrarEquipos' && a !== 'duenoActivo' && S.confirmar) S.confirmar = null;
  const yo = getYo();
  switch (a) {
    case 'tab': S.tab = b.dataset.t; render(); scrollTo(0, 0); if (S.tab === 'dueno' && (S.duenoGrupos === undefined || S.duenoGrupos.error)) cargarDueno(); break;
    case 'tema': {
      const antes = colorGrupo(D.config.tema), nuevo = b.dataset.t;
      if (nuevo === antes) break;
      S.temaPrevio = true; aplicarTema(nuevo);
      if (colorLocal()) toast('Color del grupo guardado. En tu celular sigue tu color personal (Perfil → Apariencia → Del grupo para verlo).');
      hacer(async () => { try { await API.admin.config({ tema: nuevo }); } finally { S.temaPrevio = false; } }, 'Color: ' + TEMAS[nuevo].n,
        async () => { await API.admin.config({ tema: antes }); });
      break;
    }
    case 'apariencia': S.apAbierta = !S.apAbierta; S.perfAbierto = false; render(); break;
    case 'contTipo': S.contTipo = b.dataset.v; render(); break;
    case 'msjFiltro': S.msjFiltro = b.dataset.v; render(); break;
    case 'msjLeido': {
      const id = +b.dataset.id, v = b.dataset.v === '1';
      hacer(async () => { await API.duenoMensajeLeido(id, v); S.duenoMsj = await API.duenoMensajes(); }, v ? 'Marcado como leído' : 'Marcado como no leído');
      break;
    }
    case 'redondear': {   // cada cuenta por separado; se guarda al tocar, con deshacer
      const cual = b.dataset.c === 'tercer' ? 'tercer' : 'cancha', campo = cual === 'tercer' ? 'redondear_tercer' : 'redondear';
      const nuevo = b.dataset.v === 'true', antes = redondeo(cual);
      if (nuevo === antes) break;
      const que = cual === 'tercer' ? 'Tercer tiempo' : 'Cancha';
      hacer(async () => { await API.admin.config({ [campo]: nuevo }); }, que + (nuevo ? ': cuentas redondeadas' : ': cuentas exactas, al peso'),
        async () => { await API.admin.config({ [campo]: antes }); });
      break;
    }
    case 'modalidad': {   // pone el cupo (sin guardar todavía: se guarda con el botón del formulario)
      const inp = document.getElementById(b.dataset.para);
      if (inp) { inp.value = +b.dataset.n * porEquipo(); inp.dataset.dirty = '1'; marcarModalidad(inp); }
      break;
    }
    case 'cumpleOcultar': S.cumpleOculto = true; render(); break;
    case 'perfil': S.perfAbierto = !S.perfAbierto; S.apAbierta = false; if (S.perfAbierto) arrancarPerfil(true); else { S.perfPide = null; S.perfBienvenida = false; } render(); break;
    case 'perfListo': {
      if (!perfilCompleto()) { S.perfErr = 'Elegí tu equipo y tu fecha de nacimiento para poder anotarte.'; render(); break; }
      const pend = S.perfPide; S.perfPide = null; S.perfBienvenida = false; S.perfAbierto = false; S.perfErr = '';
      try { localStorage.setItem('futbol-perfil-visto', '1'); } catch (e) {}
      if (!pend) { render(); toast('Perfil listo 👍'); break; }
      let res;
      hacer(async () => { res = await responderYo(pend.nombre, pend.r); if (pend.tt && res && (res.estado === 'anotado' || res.estado === 'suplente')) await sumarmeComida(pend.nombre); S.formVoy = null; const nm = document.getElementById('nom'); if (nm) delete nm.dataset.dirty; },
        () => (textoEst(res && res.estado) || 'Listo') + (pend.tt && res && (res.estado === 'anotado' || res.estado === 'suplente') ? ' · 🍖🍺 Y te quedás al tercer tiempo' : ''));
      break;
    }
    case 'colorSel': {   // color personal: solo en este celular ('' = el del grupo)
      try { b.dataset.c ? localStorage.setItem(COLOR, b.dataset.c) : localStorage.removeItem(COLOR); } catch (e) {}
      aplicarTema(D && D.config ? D.config.tema : TEMA.id); render();
      break;
    }
    case 'seccSel': {   // recuadros con fondo simple o con color: solo en este celular
      const on = b.dataset.s === 'color';
      try { localStorage.setItem(SECC, on ? 'color' : 'simple'); } catch (e) {}
      document.documentElement.classList.toggle('secc-color', on); render();
      break;
    }
    case 'modoSel': {   // modo oscuro / claro: solo en este celular
      try { localStorage.setItem(MODO, b.dataset.m === 'claro' ? 'claro' : 'oscuro'); } catch (e) {}
      aplicarTema(D && D.config ? D.config.tema : TEMA.id); render();
      break;
    }
    case 'pagar':
      S.yendoMP = true; render();
      API.pagar().then((u) => { location.href = u; }).catch((e) => { S.yendoMP = false; render(); toast(e.message); });
      break;
    case 'revisarPago': revisarPago(true); break;
    case 'irEncuesta': {
      const eid = b.dataset.e; S.tabJ = 'partido'; render();
      setTimeout(() => { const el = document.getElementById('enc-' + eid); if (el) abrirPadres(el), el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60);
      break;
    }
    case 'encOcultar': S.encOculta = true; render(); break;
    case 'irMvp':
      S.tabJ = 'partido'; render();
      setTimeout(() => { const el = document.getElementById('mvp'); if (el) abrirPadres(el), el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 60);
      break;
    case 'mvpOcultar': try { const q = mvpEnJuego(); if (q) localStorage.setItem(mvpOcultoKey(q.id), '1'); } catch (e) { /* sin almacenamiento */ } render(); break;
    case 'tabJ': S.tabJ = b.dataset.t; S.apAbierta = false; render(); scrollTo(0, 0); break;
    case 'histPrev': S.hist = Math.min((S.hist || 0) + 1, historial().length); render(); scrollTo(0, 0); break;
    case 'histNext': S.hist = Math.max((S.hist || 0) - 1, 0); render(); break;
    case 'histHoy': S.hist = 0; render(); scrollTo(0, 0); break;
    case 'histVer': S.histTodos = true; render(); break;
    case 'duenoCargar': cargarDueno(); break;
    case 'verPago': S.verPago = true; render(); scrollTo(0, 0); break;
    case 'volverPanel': S.verPago = false; render(); scrollTo(0, 0); break;
    case 'duenoExtender': {
      const id = +b.dataset.id;
      hacer(async () => { await API.duenoExtender(id, 7); S.duenoGrupos = await API.duenoGrupos(); }, '7 días más de prueba');
      break;
    }
    case 'duenoFiltro': S.duenoFiltro = b.dataset.f; render(); break;
    case 'duenoPago': {
      const id = +b.dataset.id, si = b.dataset.v === '1';
      hacer(() => cambiarDueno(id, null, si), si ? 'Marcado como pagado' : 'Pago quitado', () => cambiarDueno(id, null, !si));
      break;
    }
    case 'duenoActivo': {
      const id = +b.dataset.id, si = b.dataset.v === '1';
      if (!si && S.confirmar !== 'dact' + id) { S.confirmar = 'dact' + id; render(); break; }
      S.confirmar = null;
      hacer(() => cambiarDueno(id, si, null, si ? '' : 'baja'), si ? 'Grupo habilitado 🎁' : 'Grupo dado de baja', () => cambiarDueno(id, !si, null, si ? 'baja' : ''));
      break;
    }
    case 'reintentar': S.error = null; render(); recargar(); break;
    case 'copiar': try { navigator.clipboard.writeText(b.dataset.txt).then(() => toast('Copiado'), () => toast(b.dataset.txt)); } catch (err) { toast(b.dataset.txt); } break;
    case 'responder': {
      let r; const tt = b.dataset.r === 'voy' && !!(document.getElementById('ttVoy') || {}).checked;
      if (b.dataset.r === 'voy' && pedirPerfil({ nombre: yo.nombre, r: 'voy', tt })) break;
      hacer(async () => { r = await responderYo(yo.nombre, b.dataset.r); if (tt && r && (r.estado === 'anotado' || r.estado === 'suplente')) await sumarmeComida(yo.nombre); const c = document.getElementById('ttVoy'); if (c) delete c.dataset.dirty; },
        () => (textoEst(r && r.estado) || 'Listo') + (tt && r && (r.estado === 'anotado' || r.estado === 'suplente') ? ' · 🍖🍺 Y te quedás al tercer tiempo' : ''));
      break;
    }
    case 'bajarme':
      if (S.confirmar !== 'bajarme') { S.confirmar = 'bajarme'; render(); }
      else { S.confirmar = null; let r; hacer(async () => { r = await responderYo(yo.nombre, 'no_voy'); }, () => textoEst(r && r.estado) || 'Listo'); }
      break;
    case 'mvpVotar': {
      const el = id, n = nombre(el), mvpPid = (mvpEnJuego() || {}).id;
      const quien = S.mvpSoy ? nombre(S.mvpSoy) : yo.nombre;
      hacer(async () => {
        let r;
        try { r = await API.votarMvp(mvpPid, quien, claveDe(quien), el, miDispositivo()); }
        catch (e) { if (/otro celular/i.test(e.message || '')) { S.mvpBloq = quien; S.mvpPedido = false; S.mvpSoy = null; return; } throw e; }
        if (S.mvpSoy || (r && r.clave)) setYo(quien, r && r.clave);
        const j = (D.jugadores.find((x) => igualNom(x.nombre, quien)) || {}).id;
        try { if (j) localStorage.setItem(MVP_MIO(mvpPid), JSON.stringify({ j, e: el })); } catch (e) {}
        S.mvpCambiar = false; S.mvpSoy = null; S.mvpElegir = false;
      }, () => (S.mvpBloq ? 'Tu nombre ya está en otro celular' : `Votaste a ${n} como MVP 🏅`));
      break; }
    case 'avActivar':
      b.disabled = true;
      activarAvisos().then(() => { S.av = { st: 'on' }; toast('🔔 Listo: te van a llegar los avisos a este celular'); render(); },
        (e) => { toast(e.message || 'No se pudieron activar los avisos'); S.av = null; render(); });
      break;
    case 'avApagar':
      b.disabled = true;
      apagarAvisos().then(() => { S.av = { st: 'off' }; toast('Avisos desactivados en este celular'); render(); }, (e) => { toast(e.message); b.disabled = false; });
      break;
    case 'avProbar':
      b.disabled = true;
      API.avisos.probar().then(() => { toast(API.demo ? 'En tu grupo real te llega: «🔔 ¡Listo! Los avisos funcionan»' : '🔔 Te mandamos una prueba. Debería llegarte en unos segundos.'); b.disabled = false; }, (e) => { toast(e.message); b.disabled = false; });
      break;
    case 'compartirTercer': compartirImagen(imagenTercer, mensajeTercer(), 'tercer-tiempo.png'); break;
    case 'mvpCambiar': S.mvpCambiar = !S.mvpCambiar; render(); break;
    case 'mvpSoy': S.mvpSoy = id || null; S.mvpBloq = null; S.mvpPedido = false; setPedido(''); if (!id) S.mvpElegir = true; render(); break;
    case 'mvpPedirLink': {
      const n = S.mvpBloq; if (!n) break;
      hacer(async () => {
        await API.sugerir(`📲 ${n} pide que aceptes este celular para votar el MVP: su nombre está guardado en otro celular o navegador.`, n, miDispositivo(), await miEquipo());
        S.mvpPedido = true; setPedido(n);
      }, 'Listo, le avisamos al organizador');
      break; }
    case 'mvpElegir': S.mvpElegir = true; render(); break;
    case 'linkJug': case 'linkJugSel': {
      const j = a === 'linkJug' ? id : Number((document.querySelector('#fLiberar [name=jugador]') || {}).value);
      if (!j) break;
      const donde = b.dataset.donde || 'cel';
      API.admin.linkJugador(j).then((c) => {
        S.linkJug = { id: j, donde, url: urlPublica() + '#soy=' + j + '.' + c }; render();
        const el = document.getElementById('linkJug'); if (el) abrirPadres(el), el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, (e) => toast(e.message || 'No se pudo armar el link'));
      break; }
    case 'linkCerrar': S.linkJug = null; render(); break;
    case 'mvpCerrar': if (confirm('¿Cerrar la votación del MVP ahora? Después la podés reabrir.')) hacer(() => API.admin.mvpCerrar(+b.dataset.pid || D.partido.id, true), 'Votación del MVP cerrada 🔒'); break;
    case 'mvpReabrir': hacer(() => API.admin.mvpCerrar(+b.dataset.pid || D.partido.id, false), 'Votación reabierta por 24 horas 🔓'); break;
    case 'mvpSinFoto': if (confirm('¿Quitar la foto del MVP?')) hacer(() => API.admin.mvpFoto(+b.dataset.pid, ''), 'Foto quitada'); break;
    case 'compartirMvp': { const q = mvpEnJuego(); if (q) compartirImagen(() => imagenMvp(q), mensajeMvp(q), 'mvp-del-partido.png'); break; }
    case 'compartirMvpAnt': { const q = mvpAnterior(); if (q) compartirImagen(() => imagenMvp(q, true), mensajeMvp(q, true), 'mvp-del-partido.png'); break; }
    case 'mvpTodos': S.mvpTodos = !S.mvpTodos; render(); break;
    case 'abrirRegalo': abrirRegaloUI(); break;
    case 'statsVer': S.statsVer = b.dataset.v; render(); break;
    case 'resConv': { const r = b.dataset.r || null; hacer(async () => { await API.admin.resultadoConv(D.partido.id, r, null, null); S.statsM = undefined; }, r ? 'Resultado cargado' : 'Resultado borrado'); break; }
    case 'verRegalo': verRegalo(); break;
    case 'verImgRegalo': verFoto(b.getAttribute('src'), 'Imagen del regalo'); break;
    case 'compartirRegalo': compartirRegalo(); break;
    case 'regRecargar': cargarRegAdm(); break;
    case 'regBorrar': if (confirm('¿Borrar esta imagen del regalo?')) hacer(async () => { await API.admin.regaloBorrar(id); S.regAdm = await API.admin.regalo(); }, 'Imagen borrada'); break;
    case 'regEntregar': hacer(async () => { S.regAdm = await API.admin.regaloGuardar({ listo: true }); }, '¡Regalo entregado! Avisale al grupo 🎁'); break;
    case 'regTerminar': if (confirm('¿Terminar el regalo ya? Los que no lo abrieron no lo van a poder abrir.')) hacer(async () => { S.regAdm = await API.admin.regaloGuardar({ hasta: isoInput(new Date()) + ':00' }); }, 'Regalo terminado'); break;
    case 'modoGrupo': cambiarModo(b.dataset.m); break;
    case 'convocar': {
      const id = +b.dataset.id, rol = b.dataset.rol, n = nombre(id);
      hacer(() => API.admin.convocar(pid, id, rol), rol === 'no' ? `${n} ya no está convocado` : rol === 'titular' ? `${n}: titular ⭐` : `${n}: suplente`);
      break; }
    case 'plantelSacar': case 'plantelVolver': {
      const id = +b.dataset.id, antes = plantelFuera(), sacar = b.dataset.act === 'plantelSacar';
      hacer(() => API.admin.config({ plantel_fuera: sacar ? [...new Set(antes.concat(id))] : antes.filter((x) => x !== id) }), sacar ? `Sacaste a ${nombre(id)} del plantel` : `${nombre(id)} volvió al plantel`, () => API.admin.config({ plantel_fuera: antes }));
      break; }
    case 'formEq': S.formEq = b.dataset.k; S.formSel = null; render(); break;
    case 'formEsq': { const k = b.dataset.k, e = b.dataset.e; formacionGuardar(k, (F) => { F.e = e; const vale = new Set(puestos(e).map((x) => x.k)); Object.keys(F.p).forEach((x) => { if (!vale.has(x)) delete F.p[x]; }); }); break; }
    case 'formSacar': { const k = b.dataset.k, id = +b.dataset.id; formacionGuardar(k, (F) => { Object.keys(F.p).forEach((x) => { if (+F.p[x] === id) delete F.p[x]; }); }); break; }
    case 'formSel': S.formSel = b.dataset.id ? +b.dataset.id : null; render(); break;
    case 'compartirConv': compartirImagen(imagenConvocatoria, mensajeInvitacion(), 'convocatoria.png'); break;
    case 'compartirForm': { const auto = !!b.dataset.auto; compartirImagen(() => imagenFormacion(auto), mensajeInvitacion(), 'formacion.png'); break; }
    case 'cuSacar': case 'cuVolver': {
      const id = +b.dataset.id, antes = cumplesOcultos(), sacar = b.dataset.act === 'cuSacar';
      const nuevo = sacar ? [...new Set(antes.concat(id))] : antes.filter((x) => x !== id), n = nombre(id);
      hacer(() => API.admin.config({ cumples_ocultos: nuevo }), sacar ? `Sacaste a ${n} de cumpleaños` : `${n} volvió a cumpleaños`, () => API.admin.config({ cumples_ocultos: antes }));
      break; }
    case 'cumpleTodo': S.cumpleTodo = !S.cumpleTodo; render(); break;
    case 'msjEmo': S.msjEmo = b.dataset.e; document.querySelectorAll('.msj-emos button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.e === S.msjEmo)); previaMensaje(); break;
    case 'msjPlantilla': { const t = plantillasMsj()[b.dataset.k]; if (!t) break; S.msjEmo = t[0];
      const a = document.getElementById('mTit'), m = document.getElementById('mTxt'); a.value = t[1]; m.value = t[2]; a.dataset.dirty = m.dataset.dirty = '1';
      document.querySelectorAll('.msj-emos button').forEach((x) => x.setAttribute('aria-pressed', x.dataset.e === S.msjEmo)); previaMensaje(); break; }
    case 'msjCompartir': compartirMensaje(); break;
    case 'dirSug': elegirDir(b.dataset.x, +b.dataset.i); break;
    case 'voyNombre': S.formVoy = b.dataset.r || null; render(); if (S.formVoy) setTimeout(() => { const n = document.getElementById('nom'); if (n) { n.scrollIntoView({ behavior: 'smooth', block: 'center' }); n.focus(); } }, 50); break;
    case 'ttNo': try { localStorage.setItem(TTNO, String(D.partido.id)); } catch (e) {} render(); break;
    case 'agendar': S.agendar = !S.agendar; render(); break;
    case 'verLista': S.listaVer = !S.listaVer; render(); if (!S.listaVer) { const l = document.getElementById('lista'); if (l) abrirPadres(l), l.scrollIntoView({ block: 'nearest' }); } break;
    case 'avisoPago': { const si = b.dataset.s === '1'; hacer(async () => { const r = getYo(); await API.avisarPago(r.nombre, r.clave || claveDe(r.nombre), si); }, si ? 'Listo, le avisamos al organizador' : 'Aviso quitado'); break; }
    case 'irLista': { const l = document.getElementById('lista'); if (l) abrirPadres(l), l.scrollIntoView({ behavior: 'smooth', block: 'start' }); break; }
    case 'borrarCel': if (confirm('¿Borrar los datos de este celular? Se borra su nombre, a quién pertenece y desde dónde se anotó. Ese celular va a poder anotarse de nuevo.')) hacer(() => API.admin.borrarCelular(b.dataset.disp), () => { S.editCel = null; return 'Datos del celular borrados'; }); break;
    case 'statSinAjuste': { const j = id, s = (D.stats || []).find((x) => x.id === j) || {}, antes = { j: +(s.aj_jugados || 0), g: +(s.aj_ganados || 0), p: +(s.aj_perdidos || 0) };
      hacer(() => API.admin.ajustarStats(j, { j: 0, g: 0, p: 0 }), 'Volvió a lo que cuenta la app', () => API.admin.ajustarStats(j, antes)); break; }
    case 'reiniciarStats': {
      if (!confirm('¿Reiniciar las estadísticas? Todo queda en cero y se cuenta desde hoy. Lo podés deshacer.')) break;
      let copia; hacer(async () => { copia = await API.admin.reiniciarStats(); }, 'Estadísticas reiniciadas', () => API.admin.restaurarStats(copia)); break;
    }
    case 'statsTodo': { const antes = D.config.stats_desde; hacer(() => API.admin.restaurarStats({ desde: null, ajustes: null }), 'Ahora cuentan todos los partidos', () => API.admin.restaurarStats({ desde: antes, ajustes: null })); break; }
    case 'noSoy': olvidarYo(); S.amigoForm = false; render(); break;
    case 'amigoForm': S.amigoForm = !S.amigoForm; render(); if (S.amigoForm) { const el = document.getElementById('amNom'); if (el) el.focus(); } break;
    case 'como': hacer(async () => { const r = await API.comer(yo.nombre, true, yo.clave, miDispositivo()); setYo(yo.nombre, r && r.clave); await registrar(yo.nombre, 'come'); }, 'Te sumaste al tercer tiempo'); break;
    case 'noCome': case 'noComo': hacer(async () => { const r = await API.comer(yo.nombre, false, yo.clave, miDispositivo()); if (r && r.clave) setYo(yo.nombre, r.clave); }, 'Listo, no te quedás'); break;
    case 'amigo': hacer(() => API.amigo(yo.nombre, yo.clave, id, b.dataset.a), 'Listo'); break;
    case 'modoLogin': S.registro = b.dataset.r === '1'; S.confirmarMail = false; render(); break;
    case 'salir': hacer(async () => { await API.salir(); S.sesion = null; S.duenoGrupos = undefined; }, 'Sesión cerrada'); break;
    case 'reiniciar': olvidarYo(); hacer(() => API.reiniciar(), 'Datos de ejemplo reiniciados'); break;
    case 'sortear': hacer(() => API.admin.sortear(pid), 'Equipos sorteados de nuevo'); break;
    case 'compartirLista': compartirLista(); break;
    case 'estadoJuego': {
      const e = b.dataset.e, P = D.partido, antes = P.estado === 'cancelado' ? 'suspendido' : (P.juego || 'se_juega'), ts = P.comida_sigue;
      const txt = window.terminado(P) ? (e === 'suspendido' ? 'Marcado como no jugado' : 'Marcado como jugado') : 'Estado: ' + ESTADOS[e].join(' ').toLowerCase();
      hacer(() => API.admin.estado(pid, e), txt, antes === e ? null : async () => { await API.admin.estado(pid, antes); if (antes === 'suspendido' && ts != null) await API.admin.tercerSigue(pid, ts); });
      break;
    }
    case 'compartirEstado': compartirEstado(); break;
    case 'votar': {
      const e = +b.dataset.e, o = +b.dataset.o, inp = document.getElementById('encNombre');
      const n = (getYo().nombre || (inp && inp.value) || '').trim();
      if (n.length < 2) { toast('Poné tu nombre para votar'); if (inp) inp.focus(); break; }
      if (!getYo().nombre) setYo(n, claveDe(n));
      if (inp) delete inp.dataset.dirty;
      hacer(() => API.votar(e, o, n, miDispositivo()), 'Votaste: ' + ((D.encuestas || []).find((x) => x.id === e) || { opciones: [] }).opciones[o]); break;
    }
    case 'quitarVoto': hacer(() => API.quitarVoto(+b.dataset.e, miDispositivo()), 'Voto quitado'); break;
    case 'cerrarEnc': { const c = b.dataset.c === '1'; hacer(() => API.cerrarEncuesta(+b.dataset.e, c, miDispositivo()), c ? 'Encuesta finalizada: quedó en el historial' : 'Encuesta reabierta'); break; }
    case 'borrarEnc': if (confirm(b.dataset.h ? '¿Borrar esta encuesta del historial? Se borran también sus votos y no se puede deshacer.' : '¿Borrar la encuesta y sus votos?')) hacer(() => API.borrarEncuesta(+b.dataset.e, miDispositivo()), b.dataset.h ? 'Encuesta borrada del historial' : 'Encuesta borrada'); break;
    case 'encVer': { const e = +b.dataset.e; S.encVer = S.encVer === e ? null : e; render(); break; }
    case 'encMasOp': S.encOps = Math.min((S.encOps || 3) + 1, 8); render(); { const x = document.getElementById('encOp' + (S.encOps - 1)); if (x) x.focus(); } break;
    case 'encPlantilla': {
      const [preg, ops] = PLANTILLAS[b.dataset.k]; S.encOps = Math.max(ops.length, 2); render();
      const set = (id, v) => { const x = document.getElementById(id); if (x) { x.value = v; x.dataset.dirty = '1'; } };
      if (preg) set('encPreg', preg);
      for (let k = 0; k < S.encOps; k++) set('encOp' + k, ops[k] || '');
      const f = document.getElementById(preg ? 'encOp0' : 'encPreg'); if (f) f.focus();
      break;
    }
    case 'aceptarCel': {
      const n = nombre(id);
      if (!confirm(`¿Aceptar este celular como de ${n}? Hacelo solo si sabés que es él.`)) break;
      hacer(async () => { await API.admin.nombreCelular(b.dataset.disp, b.dataset.etq || '', id); await API.admin.sugLeida(+b.dataset.s, true); }, `Listo: ese celular quedó a nombre de ${n}. Ya puede votar.`);
      break; }
    case 'reasig': reasignarBorrado(id); break;
    case 'restaurarJug': hacer(() => API.admin.restaurarJugador(id), nombre(id) + ' volvió a la lista'); break;
    case 'respSug': S.respSug = id || null; render(); if (id) { const t = document.querySelector(`form.resp-sug[data-sug="${id}"] textarea`); if (t) t.focus(); } break;
    case 'respRapida': { const t = b.closest('form').querySelector('textarea'); t.value = b.dataset.t; t.focus(); break; }
    case 'verFoto': verFoto(b.getAttribute('src')); break;
    case 'verCara': verCara(id); break;
    case 'verEscudo': verFoto(escudoVista(), 'Escudo de ' + nombreVista(), '', 'fg-escudo'); break;
    case 'resumen': abrirResumen({ anio: +b.dataset.anio || anioResumen(), mes: +b.dataset.mes || null }); break;
    case 'irBuzon': irBuzon(); break;
    case 'escudoQuitar': hacer(() => API.admin.config({ escudo: '' }), 'Escudo quitado'); break;
    case 'charlaTodo': S.charlaTodo = !S.charlaTodo; render(); break;
    case 'borrarCom': hacer(() => API.borrarComentario(+b.dataset.id), 'Comentario borrado'); break;
    case 'charlaCerrar': { const c = b.dataset.c === '1'; hacer(() => API.admin.charla(D.partido.id, c), c ? 'Charla cerrada 🔒' : 'Charla abierta de nuevo'); break; }
    case 'avJ': { const si = b.dataset.s === '1'; hacer(async () => { if (si) await activarAvJ(); else { const sub = await miSuscripcion(); if (sub) await API.jugAvisos.desactivar(sub.endpoint); } S.avJ = si ? 'on' : 'off'; }, si ? 'Listo, te avisamos cuando comenten 🔔' : 'Ya no te avisamos de la charla'); break; }
    case 'verCharla': { const pid = +b.dataset.p; API.charla(pid).then((L) => { S.charlaH = { ...(S.charlaH || {}), [pid]: L || [] }; render(); }, (e) => toast(e.message || 'No se pudo traer la charla')); break; }
    case 'encAbrir': S.encAbierta = true; render(); { const el = document.getElementById('encuestas'); if (el) abrirPadres(el), el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } break;
    case 'verRespuestas': { marcarSugVistas(); S.sugAbierta = true; S.tabJ = 'partido'; render(); const el = document.getElementById('sugerencias'); if (el) abrirPadres(el), el.scrollIntoView({ behavior: 'smooth', block: 'start' }); break; }
    case 'sugLeida': hacer(() => API.admin.sugLeida(+b.dataset.id, b.dataset.l === '1'), b.dataset.l === '1' ? 'Marcada como leída' : 'Marcada como no leída'); break;
    case 'sugBorrar': if (confirm('¿Borrar esta sugerencia?')) hacer(() => API.admin.sugBorrar(+b.dataset.id), 'Sugerencia borrada'); break;
    case 'tercerSigue': { const s = b.dataset.s === '1', antes = D.partido.comida_sigue; hacer(() => API.admin.tercerSigue(D.partido.id, s), s ? 'El tercer tiempo sigue en pie' : 'Tercer tiempo suspendido', antes == null ? null : () => API.admin.tercerSigue(D.partido.id, antes)); break; }
    case 'compartirEquipos': compartirEquipos(); break;
    case 'resultado': { const r = b.dataset.r || null, rAntes = D.partido.resultado || null; hacer(() => API.admin.resultado(pid, r), r ? (r === 'empate' ? 'Cargado: empate' : 'Cargado: ganó ' + (r === 'a' ? 'Pecheras' : 'Sin pechera')) : 'Resultado borrado', rAntes === r ? null : () => API.admin.resultado(pid, rAntes)); break; }
    case 'borrarEquipos':
      if (S.confirmar !== 'equipos') { S.confirmar = 'equipos'; render(); }
      else { S.confirmar = null; hacer(() => API.admin.borrarEquipos(pid), 'Equipos borrados. Tocá Armar ahora cuando quieras sortear.'); }
      break;
    case 'cambiar': S.selJug = null; hacer(() => API.admin.cambiar(pid, id), nombre(id) + ' cambió de equipo'); break;
    case 'selJug': S.selJug = S.selJug === id || !id ? null : id; render(); break;
    case 'olvide': S.olvide = b.dataset.v === '1'; S.olvideOk = null; render(); break;
    case 'jugHoja': S.jugHoja = id; S.editPerf = null; S.editNom = null; S.confirmar = null; render(); setTimeout(() => { const x = document.querySelector('.hoja .hoja-x'); if (x) x.focus({ preventScroll: true }); }, 0); break;
    case 'jugHojaX': { const k = S.jugHoja; S.jugHoja = null; S.editPerf = null; S.editNom = null; S.confirmar = null; render(); const f = document.querySelector(`.jf-fila[data-id="${k}"]`); if (f) f.focus({ preventScroll: true }); break; }
    case 'titular': { const ent = Number(b.dataset.e); S.selJug = null; hacer(() => API.admin.titular(pid, id, ent), nombre(ent) + ' entra por ' + nombre(id)); break; }
    case 'editPos': S.editPos = S.editPos === id ? null : id; render(); break;
    case 'editPerf': S.editPerf = S.editPerf === id ? null : id; render(); break;
    case 'admPos': { const ps = posDe(id), k = b.dataset.p, nuevo = ps.includes(k) ? ps.filter((x) => x !== k) : [...ps, k]; hacer(() => API.admin.posiciones(id, nuevo), 'Posiciones de ' + nombre(id) + ' guardadas'); break; }
    case 'posSel': { const k = b.dataset.p, m = misPos(); setMisPos(m.includes(k) ? m.filter((x) => x !== k) : [...m, k]); b.setAttribute('aria-pressed', String(misPos().includes(k))); break; }
    case 'posMia': {
      const k = b.dataset.p, m = misPos(); setMisPos(m.includes(k) ? m.filter((x) => x !== k) : [...m, k]); S.posAbierto = true;
      hacer(() => API.posiciones(yo.nombre, yo.clave, misPos(), miDispositivo()), misPos().length ? 'Guardado: ' + posNombres(misPos()) : 'Sacaste tus posiciones');
      break;
    }
    case 'pago': { const i = D.inscripciones.find((x) => x.jugador_id === id), v = !i.pago; hacer(() => API.admin.pago(pid, id, v), v ? nombre(id) + ' pagó' : nombre(id) + ': pago quitado', () => API.admin.pago(pid, id, !v)); break; }
    case 'bajar': hacer(() => API.admin.bajar(pid, id), nombre(id) + ' se bajó', () => API.admin.volver(pid, id)); break;
    case 'volver': hacer(() => API.admin.volver(pid, id), nombre(id) + ' volvió a la lista'); break;
    case 'quitar':
      if (S.confirmar !== 'quitar' + id) { S.confirmar = 'quitar' + id; render(); }
      else { S.confirmar = null; hacer(() => API.admin.quitar(pid, id), nombre(id) + ' salió de la lista'); }
      break;
    case 'entre': { const d = division(); const n = Math.max(1, d.entre + Number(b.dataset.d)); hacer(() => API.admin.division(pid, n, null), 'Se divide entre ' + n); break; }
    case 'ics': {
      try {
        const url = URL.createObjectURL(new Blob([archivoICS()], { type: 'text/calendar;charset=utf-8' }));
        const l = document.createElement('a'); l.href = url; l.download = 'futbol-' + D.partido.fecha + '.ics';
        document.body.appendChild(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000);
        toast('Abrí el archivo para agregarlo a tu calendario');
      } catch (err) { toast('No se pudo crear el evento. Probá con Google Calendar.'); }
      break;
    }
    case 'editCel': S.editCel = b.dataset.k || null; S.editNom = null; render(); if (S.editCel) { const el = document.getElementById('celInp'); if (el) el.focus(); } break;
    case 'editNom': S.editNom = b.dataset.k ? Number(b.dataset.k) : null; S.editCel = null; render(); if (S.editNom) { const el = document.getElementById('renInp'); if (el) { el.focus(); el.select(); } } break;
    case 'divAuto': hacer(() => API.admin.division(pid, null, null), 'Se divide entre el cupo'); break;
    case 'borrarGasto': hacer(async () => { await API.borrarGasto(id, miDispositivo()); }, 'Gasto borrado'); break;
    case 'sacarComida': hacer(() => API.admin.comida(pid, null, id, false), nombre(id) + ' salió del tercer tiempo'); break;
    case 'sinFoto': { const h = document.getElementById(b.dataset.for); h.value = ''; document.getElementById(b.dataset.for + 'Prev').innerHTML = '<span>Sin foto</span>'; guardarFoto(b.dataset.for, ''); break; }
    case 'cancelar': { const c = D.partido.estado !== 'cancelado'; hacer(() => API.admin.cancelar(pid, c), c ? 'Partido suspendido' : 'Partido reactivado'); break; }
  }
});

document.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = e.target, v = (n) => (f.elements[n] ? f.elements[n].value.trim() : '');
  if (f.id === 'fCharla') { mandarComentario(f); return; }
  if (f.id === 'fResConv') {
    const gf = v('gf'), gc = v('gc');
    if (gf === '' || gc === '') { toast('Poné los goles de los dos'); return; }
    hacer(async () => { await API.admin.resultadoConv(D.partido.id, null, +gf, +gc); S.statsM = undefined; }, 'Goles guardados'); return;
  }
  if (f.id === 'fRegaloNuevo') { const h = v('hasta'); hacer(async () => { S.regAdm = await API.admin.regaloNuevo(v('titulo'), h ? h + ':00' : null); }, 'Listo: ahora subí las imágenes'); return; }
  if (f.id === 'fRegalo') {
    const h = v('hasta'), M = f.elements.mensajes.value.split('\n').map((x) => x.trim()).filter(Boolean);
    hacer(async () => { S.regAdm = await API.admin.regaloGuardar({ titulo: v('titulo'), hasta: h ? h + ':00' : null, mensajes: M }); }, 'Cambios guardados'); return;
  }
  if (f.id === 'fPerfAdm') {
    const jid = +f.dataset.id, nac = v('nac'), clubes = [];
    for (let i = 0; i < 1; i++) { const c = v('c' + i); if (clubDe(c) || c === 'otro') clubes.push({ c, o: c === 'otro' ? v('o' + i).slice(0, 40) : '' }); }
    if (nac && !/^\d{4}-\d\d-\d\d$/.test(nac)) { toast('Revisá la fecha de nacimiento'); return; }
    hacer(async () => { await API.admin.perfil(jid, nac || null, clubes); S.editPerf = null; }, 'Perfil de ' + nombre(jid) + ' guardado');
    return;
  }
  if (f.id === 'fContacto') {
    const t = v('texto');
    if (t.length < 3) { toast('Escribí tu mensaje'); return; }
    hacer(async () => {
      await API.contactarDueno(S.contTipo || 'problema', t);
      const x = document.getElementById('contTexto'); if (x) { x.value = ''; delete x.dataset.dirty; }
      S.misMsj = await API.misMensajesDueno();
    }, '¡Mensaje enviado! Te contesto por mail.');
    return;
  }
  if (f.id === 'fDiasPrueba') {
    const n = Math.round(+v('dias'));
    if (!(n >= 0 && n <= 90)) { toast('Poné entre 0 y 90 días'); return; }
    hacer(async () => { await API.duenoDiasPrueba(n); S.diasPrueba = n; }, n ? 'Los grupos nuevos tienen ' + n + (n === 1 ? ' día' : ' días') + ' de prueba' : 'Los grupos nuevos ya no tienen prueba');
    return;
  }
  const limpiar = () => f.querySelectorAll('[data-keep]').forEach((el) => delete el.dataset.dirty);
  const yo = getYo();
  if (f.classList.contains('celform')) {
    const etq = (f.elements.etiqueta.value || '').trim().slice(0, 60), dn = (f.elements.dueno.value || '').trim();
    const j = dn ? jugadorPorNombre(dn) : null;
    if (dn && !j) { toast('No hay ningún jugador llamado ' + dn + '. Agregalo primero o elegilo de la lista.'); return; }
    hacer(async () => { await API.admin.nombreCelular(f.dataset.disp, etq, j ? j.id : null); S.editCel = null; limpiar(); }, j ? 'Celular asignado a ' + j.nombre : 'Celular guardado');
    return;
  }
  if (f.id === 'fStat') {
    const jid = Number(f.elements.jugador.value), s = (D.stats || []).find((x) => x.id === jid) || {};
    const n = (k) => Math.max(0, Math.round(+f.elements[k].value || 0));
    const antes = { j: +(s.aj_jugados || 0), g: +(s.aj_ganados || 0), p: +(s.aj_perdidos || 0) };
    const base = { j: +(s.jugados || 0) - antes.j, g: +(s.ganados || 0) - antes.g, p: +(s.perdidos || 0) - antes.p };
    const nuevo = { j: n('j') - base.j, g: n('g') - base.g, p: n('p') - base.p };
    if (n('g') + n('p') > n('j')) { toast('Ganó + Perdió no puede ser más que Jugó'); return; }
    hacer(() => API.admin.ajustarStats(jid, nuevo), 'Estadísticas de ' + nombre(jid) + ' guardadas', () => API.admin.ajustarStats(jid, antes));
    return;
  }
  if (f.id === 'fBorrarNom') {
    const jid = Number(f.elements.jugador.value), n = nombre(jid);
    const st = (D.stats || []).find((s) => (s.id ?? s.jugador_id) === jid), jugo = st ? +st.jugados || 0 : 0;
    if (!confirm(`¿Archivar a ${n}? Deja de aparecer en las listas, pero ${jugo ? 'sus ' + jugo + (jugo === 1 ? ' partido' : ' partidos') + ', estadísticas e historial quedan guardados' : 'no se pierde nada'}. Lo podés restaurar cuando quieras.${jugo ? '\n\nSi es un nombre repetido, mejor cambiale el nombre por el del otro: se unen, con todos sus partidos.' : ''}`)) return;
    hacer(() => API.admin.borrarJugador(jid), n + ' archivado');
    return;
  }
  if (f.classList.contains('renform') || f.id === 'fRenombrar') {
    const jid = Number(f.dataset.jid || (f.elements.jugador && f.elements.jugador.value)), n = (f.elements.nombre.value || '').trim();
    const antes = nombre(jid);
    if (!n || n === antes) { S.editNom = null; render(); return; }
    const existe = jugadorPorNombre(n);
    hacer(async () => { await API.admin.renombrar(jid, n); S.editNom = null; limpiar(); f.reset && f.id === 'fRenombrar' && f.reset(); },
      existe && existe.id !== jid ? antes + ' quedó unido con ' + existe.nombre + ' (se suman sus partidos)' : antes + ' ahora se llama ' + n);
    return;
  }
  if (f.id === 'fResp') {
    const n = v('nombre'), r = (e.submitter && e.submitter.value) || S.ultimaRespuesta || 'voy';
    if (!n) { toast('Escribí tu nombre'); return; }
    const tt = r === 'voy' && !!(f.elements.tercer && f.elements.tercer.checked);
    if (r === 'voy' && pedirPerfil({ nombre: n, r, tt, form: true })) return;
    let res; hacer(async () => { res = await responderYo(n, r); if (tt && res && (res.estado === 'anotado' || res.estado === 'suplente')) await sumarmeComida(n); limpiar(); S.formVoy = null; },
      () => (textoEst(res && res.estado) || 'Listo') + (tt && res && (res.estado === 'anotado' || res.estado === 'suplente') ? ' · 🍖🍺 Y te quedás al tercer tiempo' : ''));
  } else if (f.id === 'fGasto') {
    const pag = v('pagador'), monto = Math.round(+v('monto')), det = v('detalle');
    if (!pag) { toast('Escribí quién puso la plata'); return; }
    if (!(monto > 0)) { toast('Poné el monto'); return; }
    hacer(async () => { const gid = await API.agregarGasto(pag, monto, det, miDispositivo()); if (gid) guardarMiGasto(Number(gid)); limpiar(); f.elements.monto.value = ''; f.elements.detalle.value = ''; }, 'Gasto agregado: ' + pag + ' puso ' + pesos(monto));
  } else if (f.id === 'fSumaComida') {
    const n = v('nombre'); if (!n) return;
    hacer(async () => { await API.sumarAComida(n); limpiar(); f.elements.nombre.value = ''; }, n + ' se suma al tercer tiempo');
  } else if (f.id === 'fEnc') {
    const preg = v('pregunta'), ops = []; for (let k = 0; k < (S.encOps || 3); k++) { const x = f.elements['op' + k]; if (x && x.value.trim()) ops.push(x.value.trim()); }
    if (ops.length < 2) { toast('Poné al menos 2 opciones'); return; }
    const autor = getYo().nombre || (f.elements.autor ? f.elements.autor.value.trim() : '');
    hacer(async () => { await API.crearEncuesta(preg, ops, autor, miDispositivo()); limpiar(); S.encOps = 3; const d = document.getElementById('dEnc'); if (d) d.open = false; }, 'Encuesta creada. Mandala al grupo con 📲');
  } else if (f.classList.contains('resp-sug')) {
    const id = Number(f.dataset.sug), t = f.elements.r.value.trim();
    hacer(async () => { await API.admin.responderSug(id, t); S.respSug = null; }, t ? 'Respuesta enviada 💬' : 'Respuesta borrada');
  } else if (f.id === 'fSug') {
    const t = v('texto');
    if (t.length < 3) { toast('Escribí tu sugerencia'); return; }
    hacer(async () => { await API.sugerir(t, v('nombre'), miDispositivo(), await miEquipo()); limpiar(); f.elements.texto.value = ''; }, '¡Gracias! Le llegó al organizador.');
  } else if (f.id === 'fComida') {
    const n = v('nombre'); if (!n) { toast('Escribí tu nombre'); return; }
    hacer(async () => { const r = await API.comer(n, true, claveDe(n), miDispositivo()); setYo(n, r && r.clave); await registrar(n, 'come'); limpiar(); }, n + ' se suma al tercer tiempo');
  } else if (f.id === 'fAmigo') {
    const n = v('amigo'), juega = f.elements.juega.checked, come = f.elements.come.checked;
    if (!n) return;
    hacer(async () => { const r = await API.sumarAmigo(yo.nombre, yo.clave, n, juega, come, miDispositivo(), await miEquipo()); setYo(yo.nombre, r && r.clave); limpiar(); S.amigoForm = false; }, n + ' quedó sumado como tu amigo');
  } else if (f.id === 'fRegistro') {
    if (f.elements.pass.value !== f.elements.pass2.value) { toast('Las contraseñas no coinciden'); return; }
    hacer(async () => {
      const r = await API.registrarse(v('email'), f.elements.pass.value);
      if (r && r.confirmar) { S.confirmarMail = true; S.registro = false; } else S.sesion = r;
    }, () => (S.confirmarMail ? 'Revisá tu mail para confirmar la cuenta' : 'Cuenta creada'));
  } else if (f.id === 'fCrearGrupo') {
    const nombre = v('nombre'), slug = slugDe(v('slug') || nombre);
    if (slug.length < 3) { toast('El link tiene que tener al menos 3 letras'); return; }
    hacer(async () => {
      const s = await API.crearGrupo(slug, nombre);
      limpiar();
      if (API.demo) return;
      location.href = linkGrupo(s) + '#admin';
    }, 'Grupo creado');
  } else if (f.id === 'fOlvide') {
    const m = v('email');
    hacer(async () => { await API.recuperarClave(m); S.olvideOk = m; });
  } else if (f.id === 'fNuevaClave') {
    const a1 = f.elements.pass.value, a2 = f.elements.pass2.value;
    if (a1.length < 6) { toast('La contraseña tiene que tener al menos 6 caracteres'); return; }
    if (a1 !== a2) { toast('Las dos contraseñas no son iguales'); return; }
    hacer(async () => { S.sesion = await API.nuevaClave(a1); S.recuperando = false; S.olvide = false; S.olvideOk = null; }, 'Listo, ya tenés tu contraseña nueva');
  } else if (f.id === 'fLogin') {
    hacer(async () => { S.sesion = await API.entrar(v('email'), f.elements.pass.value); });
  } else if (f.id === 'fAgregar') {
    const n = v('nombre'); if (!n) return;
    hacer(async () => { await API.admin.agregar(D.partido.id, n); limpiar(); }, n + ' agregado');
  } else if (f.id === 'fComidaAdm') {
    const n = v('nombre'); if (!n) return;
    hacer(async () => { await API.admin.comida(D.partido.id, n, null, true); limpiar(); }, n + ' se suma al tercer tiempo');
  } else if (f.id === 'fNuevo') {
    hacer(async () => { await API.admin.nuevo(v('fecha'), v('hora')); limpiar(); }, 'Partido abierto. Mandá el link al grupo.');
  } else if (f.id === 'fEditar') {
    const datos = { lugar: v('lugar'), direccion: v('direccion'), maps_url: urlSegura(v('maps_url')), foto_url: v('foto_url'), cupo: Math.round(+v('cupo')), precio: Math.round(+v('precio')) };
    hacer(async () => { await API.admin.editar(D.partido.id, datos); limpiar(); }, 'Partido actualizado');
  } else if (f.id === 'fDiaHora') {
    const datos = { fecha: v('fecha'), hora: v('hora') };
    hacer(async () => { await API.admin.editar(D.partido.id, datos); limpiar(); }, () => abierto() ? 'Cambiado a ' + fechaLarga(datos.fecha).toLowerCase() + ', ' + hs(datos.hora) + '. Avisá con Mandar link.' : 'Guardado. Esa fecha ya pasó, el partido quedó cerrado.');
  } else if (f.id === 'fRival') {
    const rival = normNom(v('rival')).slice(0, 40), cond = (f.querySelector('[name=condicion]:checked') || {}).value || '';
    const tipo = (f.querySelector('[name=tipo]:checked') || {}).value || D.partido.tipo || '', et = v('etapa');
    const instancia = tipo !== 'torneo' ? '' : et === 'fecha' ? ('Fecha ' + (v('fechaN') || '')).trim() : et === 'otra' ? normNom(v('otraInst')).slice(0, 40) : (ETAPAS.find(([k]) => k === et) || ['', ''])[1];
    const torneo = tipo === 'torneo' ? normNom(v('torneo')).slice(0, 40) : '';
    const cupo = Math.round(+v('cupo')), datos = { rival, condicion: cond, tipo, torneo, instancia };
    if (cupo >= 2 && cupo <= 30) datos.cupo = cupo;
    hacer(async () => { await API.admin.editar(D.partido.id, datos); limpiar(); }, 'Partido guardado' + (datos.cupo ? ' · ' + modalidadTxt(datos.cupo) : '') + (rival ? ' · vs ' + rival : ''));
  } else if (f.id === 'fEquipo') {
    const eq = normNom(v('equipo')).slice(0, 40);
    hacer(async () => { await API.admin.config({ equipo: eq }); limpiar(); }, eq ? 'Equipo: ' + eq : 'Se muestra el nombre del grupo');
  } else if (f.id === 'fPlantel') {
    const n = normNom(v('nombre'));
    if (n.length < 2) { toast('Poné el nombre del jugador'); return; }
    const conv = ((e.submitter && e.submitter.value) || 'conv') === 'conv' && abierto();
    hacer(async () => { const id = await API.admin.plantelAgregar(n); if (conv && id) await API.admin.convocar(D.partido.id, +id, grupos().tit.length < D.partido.cupo ? 'titular' : 'suplente'); limpiar(); },
      conv ? n + ' quedó anotado al partido' : n + ' se sumó al plantel');
  } else if (f.id === 'fSoy') {
    const n = v('j'); if (!n) { toast('Elegí tu nombre de la lista'); return; }
    setYo(n, claveDe(n)); toast('¡Hola, ' + n.split(' ')[0] + '!'); render();
  } else if (f.id === 'fConfig') {
    const datos = { nombre: v('nombre'), lugar: v('lugar'), direccion: v('direccion'), maps_url: urlSegura(v('maps_url')), foto_url: v('foto_url'), hora: v('hora'), cupo: Math.round(+v('cupo')), precio: Math.round(+v('precio')), alias_pago: v('alias_pago') };
    hacer(async () => {
      await API.admin.config(datos);
      if (D.partido && D.esActual) await API.admin.editar(D.partido.id, { lugar: datos.lugar, direccion: datos.direccion, maps_url: datos.maps_url, foto_url: datos.foto_url, precio: datos.precio });
      limpiar();
    }, D.esActual ? 'Guardado. También se actualizó el partido abierto.' : 'Ajustes guardados');
  } else if (f.id === 'fPrecio') {
    const precio = Math.max(0, Math.round(+v('precio')));
    if (!(precio > 0)) { toast('Poné el precio de la cancha'); return; }
    hacer(async () => { await API.admin.editar(D.partido.id, { precio }); await API.admin.config({ precio }); limpiar(); },
      () => 'Cancha a ' + pesos(precio) + ': ' + pesos(division().cu) + ' c/u. Queda para los próximos partidos.');
  } else if (f.id === 'fMonto') {
    const m = v('monto'), p = D.partido;
    const monto = m === '' ? null : Math.max(0, Math.round(+m));
    hacer(async () => { await API.admin.division(p.id, p.dividir_entre || null, monto); limpiar(); }, monto === null ? 'Se calcula solo' : pesos(monto) + ' por persona');
  } else if (f.id === 'fLiberar') {
    const j = Number(f.elements.jugador.value);
    hacer(() => API.admin.liberar(j), nombre(j) + ' puede responder desde otro celular');
  }
});

document.addEventListener('keydown', (e) => { const t = e.target; if ((e.key === 'Enter' || e.key === ' ') && t && t.getAttribute && t.getAttribute('role') === 'button' && t.dataset && t.dataset.act) { e.preventDefault(); t.click(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.jugHoja) { S.jugHoja = null; S.editPerf = null; S.editNom = null; render(); } });
window.addEventListener('hashchange', () => { S.confirmar = null; render(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && API && !ocupado && !editando()) recargar(); });
// Mientras alguien escribe o tiene cambios sin guardar, la actualización automática espera
const editando = () => {
  const el = document.activeElement;
  return (el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) || !!document.querySelector('[data-dirty]') || S.amigoForm || !!S.confirmar || !!S.editCel || !!S.editNom || !!S.perfAbierto;
};
// Cada 60 segundos pregunta si cambió algo en el grupo (un pedido mínimo) y solo entonces recarga todo
setInterval(async () => {
  if (!API || document.hidden || ocupado || editando()) return;
  let cambio = true;
  try { if (API.hayCambios) cambio = await API.hayCambios(); } catch (e) { cambio = true; }
  if (cambio && !document.hidden && !ocupado && !editando()) recargar();
}, 60000);

function cargarScript(src) {
  return new Promise((ok, mal) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = mal; document.head.appendChild(s); });
}

// Permite instalar la página como app (PWA / APK)
try { if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (e) {}

// ¿A qué grupo pertenece este celular? (para cuando entran a la dirección sola, sin ?g=)
// 1) el último grupo que abrió; 2) el grupo de sus datos guardados; 3) si es de cuando la app era de un solo grupo,
// la base lo confirma con su clave. Si no, null: nunca se abre un grupo cualquiera.
async function grupoDeEsteCelular(cliente) {
  const L = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const conNombre = (k) => { try { return !!(JSON.parse(L(k)) || {}).nombre; } catch (e) { return false; } };
  const ult = L('futbol-ultimo-grupo'); if (ult && /^[a-z0-9-]{3,40}$/.test(ult)) return ult;
  const K = []; try { for (let i = 0; i < localStorage.length; i++) K.push(localStorage.key(i)); } catch (e) { /* sin datos */ }
  const suf = (re) => K.map((k) => k.match(re)).filter(Boolean);
  const conYo = suf(/^futbol-yo-v2:([a-z0-9-]{3,40})$/).filter((m) => conNombre(m[0]));
  if (conYo.length) return conYo[0][1];
  const conClave = suf(/^futbol-claves:([a-z0-9-]{3,40})$/);
  if (conClave.length) return conClave[0][1];
  let claves = []; try { claves = Object.values(JSON.parse(L('futbol-claves')) || {}).filter((x) => typeof x === 'string').slice(0, 20); } catch (e) { /* sin claves */ }
  if (!claves.length && !conNombre('futbol-yo-v2')) return null;
  try { const r = await cliente.rpc('grupo_legado', { p_claves: claves, p_dispositivo: L('futbol-dispositivo') || '' }); return !r.error && typeof r.data === 'string' && r.data ? r.data : null; } catch (e) { return null; }
}

(async function init() {
  const cfg = window.FUTBOL_CONFIG || {};
  try {
    if (cfg.supabaseUrl && cfg.supabaseKey) {
      await cargarScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.76.0/dist/umd/supabase.js');
      // Dirección sola (sin ?g= ni #admin): va al grupo de este celular o, si no tiene, a la página de información
      if (!GRUPO && !location.search && (!location.hash || location.hash === '#')) {
        const g = await grupoDeEsteCelular(window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey));
        let sesion = false; try { sesion = Object.keys(localStorage).some((k) => /^sb-.*-auth-token$/.test(k)); } catch (e) { /* sin datos */ }
        if (g) { location.replace('?g=' + encodeURIComponent(g)); return; }
        if (!sesion) { location.replace('info/'); return; }
        history.replaceState(null, '', location.pathname + '#admin');   // organizador con la sesión abierta: a su panel
      }
      API = window.crearApiSupabase(window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, GRUPO ? { global: { headers: { 'x-grupo': GRUPO } } } : {}));
    } else {
      API = window.crearApiDemo();
    }
  } catch (e) {
    S.error = 'No se pudo conectar con la base de datos.'; render(); return;
  }
  const recup = () => { S.recuperando = true; S.olvide = false; if (location.hash !== '#admin') history.replaceState(null, '', location.pathname + location.search + '#admin'); render(); };
  if (API.alRecuperar) API.alRecuperar(recup);
  try { S.sesion = await API.sesion(); } catch (e) {}
  if (VIENE_RECUP) recup();
  // Link personal que manda el organizador: este celular queda a nombre de ese jugador
  const soy = location.hash.match(/^#soy=(\d+)\.([\w-]{6,40})$/);
  if (soy) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const n = await API.vincular(+soy[1], soy[2], miDispositivo());
      if (n) { setYo(n, soy[2]); S.bienvenida = `¡Listo, ${n}! Este celular quedó a tu nombre.`; }
    } catch (e) { S.bienvenida = e.message || 'El link no es válido. Pedile uno nuevo al organizador.'; }
  }
  // Si este celular ya tiene dueño, se completa el nombre solo
  try {
    // (también si el organizador corrigió el nombre o le asignó el celular a otra persona)
    const n = API.quienSoy ? await API.quienSoy(miDispositivo()) : null, actual = getYo().nombre || '';
    if (n && n.toLowerCase() !== actual.toLowerCase()) setYo(n, claveDe(n));
  } catch (e) {}
  await recargar();
  if (S.bienvenida) { toast(S.bienvenida); S.bienvenida = null; }
  try { const q = new URLSearchParams(location.search); if (q.get('ir') === 'charla') { q.delete('ir'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); setTimeout(irCharla, 0); }
  if (q.get('ir') === 'buzon') { q.delete('ir'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); if (esAdminVista()) irBuzon(); } } catch (e) {}
  // Recordar el grupo de este celular, para cuando abra la dirección sola (o la app instalada)
  try {
    if (GRUPO && D && !D.sinGrupo) localStorage.setItem('futbol-ultimo-grupo', GRUPO);
    else if (GRUPO && D && D.sinGrupo && localStorage.getItem('futbol-ultimo-grupo') === GRUPO) localStorage.removeItem('futbol-ultimo-grupo');
  } catch (e) { /* sin almacenamiento */ }
  arrancarPerfil(); S.yaArranco = true;
  // Primera vez en este celular: se abre el perfil para que elija su equipo y su fecha de nacimiento
  setTimeout(() => {
    let visto = false; try { visto = localStorage.getItem('futbol-perfil-visto') === '1'; } catch (e) {}
    if (!esAdminVista() && D && !D.sinGrupo && !getYo().nombre && !perfilCompleto() && !visto && !S.perfAbierto && !document.querySelector('.tjx,.rc-fondo,.wr-fondo')) {
      S.perfAbierto = true; S.perfBienvenida = true; render();
    }
  }, 900);
  cargarFeriados();
})();
}
