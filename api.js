// Acceso a datos: Supabase de verdad, o modo demo en memoria con la misma lógica que la base.
(function () {
  const TZ = 'America/Argentina/Cordoba';
  window.hoyAR = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  // Hora de Córdoba como número comparable, y fin de un partido (2 h después de que empieza)
  window.ahoraAR = () => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute);
  };
  window.inicioPartido = (p) => {
    const [y, m, d] = p.fecha.split('-').map(Number), [h, mi] = String(p.hora || '21:00').split(':').map(Number);
    return Date.UTC(y, m - 1, d, h || 0, mi || 0);
  };
  const HORA = 3600000;
  // Se cierra la anotación 2 h después de empezar; se sigue mostrando 2 días para cobrar
  window.rangoMes = (a, m) => { const d = new Date(Date.UTC(a, m, 0)).getUTCDate(); return [`${a}-${String(m).padStart(2, '0')}-01`, `${a}-${String(m).padStart(2, '0')}-${d}`]; };
  window.terminado = (p) => window.inicioPartido(p) + 2 * HORA <= window.ahoraAR();
  window.reciente = (p) => window.ahoraAR() < window.inicioPartido(p) + 48 * HORA;
  // Hasta cuándo se vota el MVP: 24 h después del inicio, salvo que el organizador la cierre o la reabra
  window.finMvp = (p) => {
    const m = p && p.mvp_hasta && String(p.mvp_hasta).match(/(\d+)-(\d+)-(\d+)[T ](\d+):(\d+)/);
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) : window.inicioPartido(p) + 24 * HORA;
  };
  // Hora de Córdoba como texto "AAAA-MM-DDTHH:MM" (para la demo)
  window.tsAR = (ms) => new Date(ms).toISOString().slice(0, 16);

  /* ---------------- Supabase ---------------- */
  window.crearApiSupabase = function (sb) {
    // Llama a una función de Supabase (Edge Function) y devuelve un mensaje claro si falla
    async function funcion(nombre, body) {
      const { data, error } = await sb.functions.invoke(nombre, { body });
      if (error) {
        let m = '';
        try { m = (await error.context.json()).error; } catch (e) { /* sin detalle */ }
        if (!m) m = 'No se pudo conectar con el cobro. Probá de nuevo en un rato.';
        throw new Error(m);
      }
      if (data && data.error) throw new Error(data.error);
      return data || {};
    }
    const q = async (pr) => { const { data, error } = await pr; if (error) throw new Error(error.message); return data; };
    // Avisa al celular del organizador (función "avisar"). Si la función no está creada, no pasa nada.
    const avisar = () => { try { sb.functions.invoke('avisar', { body: {} }).catch(() => {}); } catch (e) { /* sin avisos */ } };
    let conTodo = true, cargado = null;
    return {
      demo: false,
      // Todo en un solo pedido (actualización 28). Si la base todavía no la tiene, usa la forma vieja.
      async cargar() {
        const disp = (window.miDispositivo && window.miDispositivo()) || '';
        if (conTodo) {
          const r = await sb.rpc('cargar_todo', { p_hoy: window.hoyAR(), p_dispositivo: disp });
          if (!r.error) {
            const d = r.data || {};
            cargado = { v: d.version ?? null, t: Date.now() };
            if (d.sinGrupo) return { sinGrupo: true, grupo: d.grupo };
            const cfg = d.config, partido = d.partido || null;
            const jugados = (d.pasados || []).filter((p) => window.terminado(p) && (!cfg.stats_desde || p.fecha >= cfg.stats_desde));
            return {
              mvp: d.mvp || [], mvpPrevio: d.mvpPrevio || null, perfiles: d.perfiles || [], grupo: d.grupo, historial: d.historial || [], config: cfg, partido, esActual: !!d.esActual,
              reciente: !d.esActual && !!partido && window.reciente(partido), jugadores: d.jugadores || [], stats: d.stats || [],
              inscripciones: d.inscripciones || [], comida: d.comida || [], registros: d.registros || [], celulares: d.celulares || [], gastos: d.gastos || [],
              totalJugados: jugados.length, encuestas: d.encuestas || [], votos: d.votos || [], mis: d.mis || { votos: {}, creadas: [] },
              sugerencias: d.sugerencias || [], misSugerencias: d.misSugerencias || [], posiciones: d.posiciones || [],
              charla: d.charla || [], charlaCuenta: d.charlaCuenta || {}, tarjetas: d.tarjetas || [], miTarjeta: d.miTarjeta || null
            };
          }
          if (!/cargar_todo|function|schema cache/i.test(r.error.message || '')) throw new Error(r.error.message);
          conTodo = false;                                  // la base no tiene la actualización 28
        }
        cargado = { v: null, t: Date.now() };
        return this.cargarViejo();
      },
      // ¿Cambió algo en el grupo desde la última carga? (un pedido mínimo; cada 5 minutos recarga igual)
      async hayCambios() {
        if (!conTodo || !cargado || cargado.v === null || Date.now() - cargado.t > 5 * 60000) return true;
        const r = await sb.rpc('version_grupo').then((x) => x, () => ({ error: true }));
        return !!r.error || r.data !== cargado.v;
      },
      async cargarViejo() {
        const hoy = window.hoyAR();
        // El grupo de este link (sin la actualización 12, sigue andando como un solo grupo)
        const grupo = await sb.rpc('mi_grupo').then((r) => (r.error ? null : r.data), () => null);
        if (grupo && !grupo.slug) return { sinGrupo: true, grupo };
        const [config, actualId, jugadores, stats, pasados, historial] = await Promise.all([
          q(sb.from('config').select('*').eq('id', 1).single()),
          q(sb.rpc('partido_actual')),
          q(sb.from('jugadores').select('id,nombre')),
          q(sb.from('estadisticas').select('*')),
          q(sb.from('partidos').select('id,fecha,hora').neq('estado', 'cancelado').lte('fecha', hoy)),
          // Historial: los últimos partidos con equipos y resultado
          sb.from('partidos').select('id,fecha,hora,estado,equipos,resultado,lugar,maps_url').lte('fecha', hoy).order('fecha', { ascending: false }).order('id', { ascending: false }).limit(40)
            .then((r) => (r.error ? [] : r.data || []), () => [])
        ]);
        let partido = null;
        if (actualId) partido = (await q(sb.from('partidos').select('*').eq('id', actualId)))[0] || null;
        const esActual = !!partido;
        if (!partido) {
          const ult = await q(sb.from('partidos').select('*').order('fecha', { ascending: false }).order('id', { ascending: false }).limit(1));
          partido = ult[0] || null;
        }
        const jugados = pasados.filter((p) => window.terminado(p) && (!config.stats_desde || p.fecha >= config.stats_desde));
        const reciente = !esActual && !!partido && window.reciente(partido);
        let inscripciones = [], comida = [], registros = [], gastos = [];
        const celulares = await sb.from('celulares').select('dispositivo,etiqueta,jugador_id').then((r) => r.data || [], () => []);
        if (partido) {
          [inscripciones, comida, registros, gastos] = await Promise.all([
            q(sb.from('inscripciones').select('jugador_id,estado,pago,creado,invitado_por,aviso_pago').eq('partido_id', partido.id).order('creado').order('jugador_id'))
              .catch(() => q(sb.from('inscripciones').select('jugador_id,estado,pago,creado,invitado_por').eq('partido_id', partido.id).order('creado').order('jugador_id'))),
            q(sb.from('comida').select('jugador_id,invitado_por,creado').eq('partido_id', partido.id).order('creado')),
            // Solo el organizador recibe estos datos (las reglas de la base se los ocultan a los demás)
            sb.from('registros').select('jugador_id,dispositivo,equipo,accion,creado').eq('partido_id', partido.id).order('creado').then((r) => r.data || [], () => []),
            sb.from('gastos').select('id,jugador_id,monto,detalle,creado').eq('partido_id', partido.id).order('creado').then((r) => r.data || [], () => [])
          ]);
        }
        // Encuestas: las abiertas y el historial de las finalizadas (las últimas 30). Las sugerencias solo le llegan al organizador.
        const disp = (window.miDispositivo && window.miDispositivo()) || '';
        const COLS = 'id,pregunta,opciones,creado_por,cerrada,cerrada_en,creado';
        const [abiertas, finalizadas] = await Promise.all([
          sb.from('encuestas').select(COLS).eq('cerrada', false).order('creado', { ascending: false }).limit(10).then((r) => r.data || [], () => []),
          sb.from('encuestas').select(COLS).eq('cerrada', true).order('cerrada_en', { ascending: false }).limit(30).then((r) => r.data || [], () => [])
        ]);
        const encuestas = abiertas.concat(finalizadas);
        const [votos, mis, sugerencias] = await Promise.all([
          encuestas.length ? sb.from('votos').select('encuesta_id,jugador_id,opcion,creado').in('encuesta_id', encuestas.map((e) => e.id)).order('creado').then((r) => r.data || [], () => []) : [],
          sb.rpc('mis_encuestas', { p_dispositivo: disp }).then((r) => r.data || { votos: {}, creadas: [] }, () => ({ votos: {}, creadas: [] })),
          sb.rpc('sugerencias_admin').then((r) => (r.error ? sb.from('sugerencias').select('id,texto,nombre,leida,creado').order('creado', { ascending: false }).limit(100).then((x) => x.data || [], () => []) : r.data || []), () => [])
        ]);
        // MVP: votos del último partido y del historial (actualización 26; si no está, vacío)
        const idsMvp = [...new Set([partido && partido.id].concat(historial.map((h) => h.id)).filter(Boolean))];
        const mvp = idsMvp.length ? await sb.from('mvp_votos').select('partido_id,votante,elegido').in('partido_id', idsMvp).then((r) => (r.error ? [] : r.data || []), () => []) : [];
        // Posiciones de juego: la base solo se las da al organizador
        const posiciones = await sb.from('posiciones').select('jugador_id,pos').then((r) => (r.error ? [] : r.data || []), () => []);
        // Perfiles (edad y equipos): los ve todo el grupo (actualización 18; si no está, vacío)
        const perfiles = await sb.from('perfiles').select('jugador_id,nacimiento,clubes,actualizado').then((r) => (r.error ? [] : r.data || []), () => []);
        return { mvp, perfiles, grupo, historial, config, partido, esActual, reciente, jugadores, stats, inscripciones, comida, registros, celulares, gastos, totalJugados: jugados.length, encuestas, votos, mis: mis || { votos: {}, creadas: [] }, sugerencias, posiciones };
      },
      votarMvp: (pid, nombre, clave, elegido, disp) => q(sb.rpc('votar_mvp', { p_partido: pid, p_nombre: nombre, p_clave: clave || null, p_elegido: elegido, p_dispositivo: disp || '' })),
      vincular: (j, clave, disp) => q(sb.rpc('vincular_celular', { p_jugador: j, p_clave: clave, p_dispositivo: disp || '' })),
      resumen: (anio, mes) => { const disp = (window.miDispositivo && window.miDispositivo()) || '';
        return mes ? q(sb.rpc('resumen_rango', { p_desde: window.rangoMes(anio, mes)[0], p_hasta: window.rangoMes(anio, mes)[1], p_dispositivo: disp }))
          : q(sb.rpc('resumen_anio', { p_anio: anio, p_dispositivo: disp })); },
      responder: (nombre, respuesta, clave, disp, equipo) => q(sb.rpc('responder_cel', { p_nombre: nombre, p_respuesta: respuesta, p_clave: clave || null, p_dispositivo: disp, p_equipo: equipo || '' })),
      sumarAmigo: (nombre, clave, amigo, juega, come, disp, equipo) => q(sb.rpc('sumar_amigo_cel', { p_nombre: nombre, p_clave: clave || null, p_amigo: amigo, p_juega: juega, p_come: come, p_dispositivo: disp, p_equipo: equipo || '' })),
      amigo: (nombre, clave, amigoId, accion) => q(sb.rpc('gestionar_amigo', { p_nombre: nombre, p_clave: clave || null, p_amigo: amigoId, p_accion: accion })),
      // Con el celular (actualización 16); si la base todavía no la tiene, usa la versión anterior
      comer: async (nombre, si, clave, disp) => {
        const r = await sb.rpc('comer_cel', { p_nombre: nombre, p_si: si, p_clave: clave || null, p_dispositivo: disp || '' });
        if (r.error && /comer_cel/.test(r.error.message || '')) return q(sb.rpc('comer', { p_nombre: nombre, p_si: si, p_clave: clave || null }));
        if (r.error) throw new Error(r.error.message);
        return r.data;
      },
      avisarPago: async (nombre, clave, si) => { const r = await q(sb.rpc('avisar_pago', { p_nombre: nombre, p_clave: clave || null, p_si: si })); if (si) avisar(); return r; },
      sumarAComida: (nombre) => q(sb.rpc('sumar_a_comida', { p_nombre: nombre })),
      // Nombre actual del jugador de esta clave (por si el organizador se lo corrigió)
      miNombre: (clave, disp) => sb.rpc('mi_nombre', { p_clave: clave || null, p_dispositivo: disp || '' }).then((r) => (r.error ? null : r.data), () => null),
      // El jugador guarda sus posiciones (si la base todavía no tiene la actualización 17, no hace nada)
      posiciones: (nombre, clave, pos, disp) => sb.rpc('mis_posiciones', { p_nombre: nombre, p_clave: clave || null, p_pos: pos, p_dispositivo: disp || '' })
        .then((r) => { if (r.error && !/mis_posiciones/.test(r.error.message || '')) throw new Error(r.error.message); }),
      // El jugador guarda su perfil (si la base todavía no tiene la actualización 18, no hace nada)
      perfil: (nombre, clave, nac, clubes, disp) => sb.rpc('mi_perfil', { p_nombre: nombre, p_clave: clave || null, p_nacimiento: nac || null, p_clubes: clubes || [], p_dispositivo: disp || '' })
        .then((r) => { if (r.error && !/mi_perfil|perfiles|schema cache/.test(r.error.message || '')) throw new Error(r.error.message); }),
      agregarGasto: (pagador, monto, detalle, disp) => q(sb.rpc('agregar_gasto', { p_pagador: pagador, p_monto: monto, p_detalle: detalle || '', p_dispositivo: disp })),
      borrarGasto: (id, disp) => q(sb.rpc('borrar_gasto', { p_gasto: id, p_dispositivo: disp })),
      crearEncuesta: (preg, ops, nombre, disp) => q(sb.rpc('crear_encuesta', { p_pregunta: preg, p_opciones: ops, p_nombre: nombre || '', p_dispositivo: disp })),
      votar: (e, op, nombre, disp) => q(sb.rpc('votar', { p_encuesta: e, p_opcion: op, p_nombre: nombre, p_dispositivo: disp })),
      quitarVoto: (e, disp) => q(sb.rpc('quitar_voto', { p_encuesta: e, p_dispositivo: disp })),
      cerrarEncuesta: (e, c, disp) => q(sb.rpc('cerrar_encuesta', { p_encuesta: e, p_cerrada: c, p_dispositivo: disp || '' })),
      borrarEncuesta: (e, disp) => q(sb.rpc('borrar_encuesta', { p_encuesta: e, p_dispositivo: disp || '' })),
      sugerir: async (texto, nombre, disp, equipo) => { const r = await q(sb.rpc('enviar_sugerencia', { p_texto: texto, p_nombre: nombre || '', p_dispositivo: disp, p_equipo: equipo || '' })); avisar(); return r; },
      // Charla del partido (actualización 39)
      comentar: async (pid, nombre, texto) => { const r = await q(sb.rpc('comentar', { p_partido: pid, p_nombre: nombre || '', p_texto: texto, p_dispositivo: window.miDispositivo() })); avisar(); return r; },
      borrarComentario: (id) => q(sb.rpc('borrar_comentario', { p_id: id, p_dispositivo: window.miDispositivo() })),
      charla: (pid) => q(sb.rpc('charla_publica', { p_partido: pid, p_dispositivo: window.miDispositivo() })),
      jugAvisos: {
        activar: (e, p, a) => q(sb.rpc('jugador_avisos', { p_dispositivo: window.miDispositivo(), p_endpoint: e, p_p256dh: p, p_auth: a, p_si: true })),
        desactivar: (e) => q(sb.rpc('jugador_avisos', { p_dispositivo: window.miDispositivo(), p_endpoint: e, p_p256dh: '', p_auth: '', p_si: false })),
        estado: (e) => sb.rpc('jugador_avisos_estado', { p_endpoint: e }).then((r) => !r.error && !!r.data, () => false),
      },
      // Estadísticas por modo (actualización 43)
      statsModos: () => q(sb.rpc('stats_modos')),
      // Regalo para el grupo (actualización 42)
      miRegalo: () => q(sb.rpc('mi_regalo', { p_dispositivo: window.miDispositivo() })),
      abrirRegalo: () => q(sb.rpc('abrir_regalo', { p_dispositivo: window.miDispositivo() })),
      // Tarjetas del grupo (actualización 39)
      abrirSobre: () => q(sb.rpc('abrir_sobre', { p_dispositivo: window.miDispositivo() })),
      ponerFoto: (url) => q(sb.rpc('poner_foto', { p_dispositivo: window.miDispositivo(), p_url: url || '' })),
      async subirFotoTarjeta(blob, slug) {
        const path = String(slug || 'grupo').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.jpg';
        const { error } = await sb.storage.from('tarjetas').upload(path, blob, { contentType: 'image/jpeg' });
        if (error) throw new Error(/size|large|grande/i.test(error.message || '') ? 'La foto es muy pesada' : 'No se pudo subir la foto');
        return sb.storage.from('tarjetas').getPublicUrl(path).data.publicUrl;
      },
      quienSoy: (disp) => sb.rpc('quien_soy', { p_dispositivo: disp }).then((r) => r.data || null, () => null),
      registrar: (nombre, accion, disp, equipo) => sb.rpc('registrar', { p_nombre: nombre, p_accion: accion, p_dispositivo: disp, p_equipo: equipo }).then(() => {}, () => {}),
      async sesion() {
        const { data } = await sb.auth.getSession();
        if (!data.session) return null;
        const [admin, g, dueno] = await Promise.all([
          q(sb.rpc('es_admin')),
          sb.rpc('mi_grupo').then((r) => (r.error ? null : r.data), () => null),
          sb.rpc('es_dueno').then((r) => !r.error && !!r.data, () => false)
        ]);
        return { email: data.session.user.email, admin: !!admin, mio: g ? g.mio : null, multi: !!g, dueno };
      },
      async registrarse(email, pass) {
        const { data, error } = await sb.auth.signUp({ email, password: pass, options: { emailRedirectTo: location.href.split('#')[0] + '#admin' } });
        if (error) throw new Error(/registered|exists/i.test(error.message) ? 'Ese mail ya tiene cuenta. Entrá con tu contraseña.' : /password/i.test(error.message) ? 'La contraseña tiene que tener al menos 6 caracteres.' : 'No se pudo crear la cuenta: ' + error.message);
        if (!data.session) return { confirmar: true };
        return this.sesion();
      },
      crearGrupo: (slug, nombre) => q(sb.rpc('crear_grupo', { p_slug: slug, p_nombre: nombre })),
      async pagar() { return (await funcion('pagar-grupo', { accion: 'crear', volver: location.origin + location.pathname })).url; },
      async verificarPago(pago) { return !!(await funcion('pagar-grupo', { accion: 'verificar', pago: pago || '' })).activo; },
      duenoGrupos: async () => (await q(sb.rpc('dueno_grupos'))) || [],
      duenoGrupo: (id, activo, pagado, nota) => q(sb.rpc('dueno_grupo', { p_id: id, p_activo: activo, p_pagado: pagado, p_nota: nota === undefined ? null : nota })),
      // Prueba gratis (actualización 19)
      diasPrueba: () => sb.rpc('dias_prueba').then((r) => (r.error ? null : r.data), () => null),
      duenoDiasPrueba: (n) => q(sb.rpc('dueno_dias_prueba', { p_dias: n })),
      duenoExtender: (id, dias) => q(sb.rpc('dueno_extender_prueba', { p_id: id, p_dias: dias })),
      // Mensajes de los organizadores al dueño (actualización 21)
      contactarDueno: async (tipo, texto) => { const r = await q(sb.rpc('contactar_dueno', { p_tipo: tipo, p_texto: texto })); avisar(); return r; },
      // Avisos al celular del organizador
      avisos: {
        clave: async () => {
          const { data, error } = await sb.functions.invoke('avisar', { method: 'GET' });
          if (error || !data || !data.publica) throw new Error('Los avisos todavía no están listos: falta crear la función «avisar» en Supabase.');
          return data.publica;
        },
        activar: (e, p, a) => q(sb.rpc('avisos_activar', { p_endpoint: e, p_p256dh: p, p_auth: a })),
        desactivar: (e) => q(sb.rpc('avisos_desactivar', { p_endpoint: e })),
        estado: (e) => q(sb.rpc('avisos_estado', { p_endpoint: e })),
        probar: async () => { await q(sb.rpc('avisos_probar')); await sb.functions.invoke('avisar', { body: {} }); },
      },
      misMensajesDueno: () => sb.rpc('mis_mensajes_dueno').then((r) => (r.error ? null : r.data || []), () => null),
      duenoMensajes: () => sb.rpc('dueno_mensajes').then((r) => (r.error ? null : r.data || []), () => null),
      duenoMensajeLeido: (id, leido) => q(sb.rpc('dueno_mensaje_leido', { p_id: id, p_leido: leido })),
      slugLibre: (slug) => q(sb.rpc('slug_libre', { p_slug: slug })),
      async entrar(email, pass) {
        const { error } = await sb.auth.signInWithPassword({ email, password: pass });
        if (error) throw new Error('Mail o contraseña incorrectos');
        return this.sesion();
      },
      salir: () => sb.auth.signOut(),
      // ¿Se olvidó la contraseña? Le llega un mail con un link para elegir una nueva
      async recuperarClave(email) {
        const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.href.split('#')[0] });
        if (error) throw new Error(/rate|seconds|demasiad/i.test(error.message || '') ? 'Ya te mandamos un mail hace un ratito. Esperá un minuto y probá de nuevo.' : 'No se pudo mandar el mail. Revisá que esté bien escrito.');
      },
      async nuevaClave(pass) {
        const { error } = await sb.auth.updateUser({ password: pass });
        if (error) throw new Error(/same|different/i.test(error.message || '') ? 'Elegí una contraseña distinta a la anterior.' : /password/i.test(error.message || '') ? 'La contraseña tiene que tener al menos 6 caracteres.' : 'No se pudo cambiar la contraseña. Pedí otro link.');
        return this.sesion();
      },
      alRecuperar(cb) { try { sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') cb(); }); } catch (e) {} },
      async subirEscudo(blob) {
        const path = 'escudo-' + Date.now() + '.png';
        const { error } = await sb.storage.from('fotos').upload(path, blob, { contentType: 'image/png' });
        if (error) throw new Error('No se pudo subir el escudo');
        return sb.storage.from('fotos').getPublicUrl(path).data.publicUrl;
      },
      async subirFoto(blob, prefijo) {
        const path = (prefijo || 'lugar') + '-' + Date.now() + '.jpg';
        const { error } = await sb.storage.from('fotos').upload(path, blob, { contentType: 'image/jpeg' });
        if (error) throw new Error('No se pudo subir la foto');
        return sb.storage.from('fotos').getPublicUrl(path).data.publicUrl;
      },
      admin: {
        nuevo: (fecha, hora) => q(sb.rpc('nuevo_partido', { p_fecha: fecha, p_hora: hora || null })),
        editar: (p, datos) => q(sb.rpc('editar_partido', { p_partido: p, p_datos: datos })),
        cancelar: (p, c) => q(sb.rpc('cancelar_partido', { p_partido: p, p_cancelado: c })),
        agregar: (p, n) => q(sb.rpc('agregar_jugador', { p_partido: p, p_nombre: n })),
        bajar: (p, j) => q(sb.rpc('bajar_jugador', { p_partido: p, p_jugador: j })),
        volver: (p, j) => q(sb.rpc('volver_a_anotar', { p_partido: p, p_jugador: j })),
        quitar: (p, j) => q(sb.rpc('quitar_jugador', { p_partido: p, p_jugador: j })),
        pago: (p, j, v) => q(sb.rpc('marcar_pago', { p_partido: p, p_jugador: j, p_pago: v })),
        sortear: (p) => q(sb.rpc('sortear', { p_partido: p })),
        borrarEquipos: (p) => q(sb.rpc('borrar_equipos', { p_partido: p })),
        resultado: (p, r) => q(sb.rpc('cargar_resultado', { p_partido: p, p_resultado: r || null })),
        resultadoConv: (p, r, gf, gc) => q(sb.rpc('cargar_resultado_conv', { p_partido: p, p_resultado: r || null, p_gf: gf ?? null, p_gc: gc ?? null })),
        estado: (p, e) => q(sb.rpc('estado_juego', { p_partido: p, p_estado: e })),
        mvpCerrar: (p, c) => q(sb.rpc('mvp_cerrar', { p_partido: p, p_cerrar: c })),
        mvpFoto: (p, url) => q(sb.rpc('mvp_foto', { p_partido: p, p_url: url || '' })),
        regalo: () => q(sb.rpc('admin_regalo')),
        regaloNuevo: (titulo, hasta) => q(sb.rpc('admin_regalo_nuevo', { p_titulo: titulo || '', p_hasta: hasta })),
        regaloGuardar: (d) => q(sb.rpc('admin_regalo_guardar', { p_titulo: d.titulo ?? null, p_hasta: d.hasta ?? null, p_listo: d.listo ?? null, p_mensajes: d.mensajes ?? null })),
        regaloSubir: (img) => q(sb.rpc('admin_regalo_subir', { p_imagen: img })),
        regaloBorrar: (id) => q(sb.rpc('admin_regalo_borrar', { p_id: id })),
        charla: (p, cerrada) => q(sb.rpc('admin_charla', { p_partido: p, p_cerrada: cerrada })),
        fotoJugador: (j, url) => q(sb.rpc('admin_foto_jugador', { p_jugador: j, p_url: url || '' })),
        linkJugador: (j) => q(sb.rpc('admin_link_jugador', { p_jugador: j })),
        tercerSigue: (p, s) => q(sb.rpc('tercer_tiempo_sigue', { p_partido: p, p_sigue: s })),
        sugLeida: (id, l) => q(sb.from('sugerencias').update({ leida: l }).eq('id', id)),
        responderSug: (id, t) => q(sb.rpc('responder_sugerencia', { p_id: id, p_texto: t || '' })),
        borrarCelular: (d) => q(sb.rpc('borrar_celular', { p_dispositivo: d })),
        ajustarStats: (j, aj) => q(sb.rpc('ajustar_stats', { p_jugador: j, p_jugados: aj.j, p_ganados: aj.g, p_perdidos: aj.p })),
        reiniciarStats: () => q(sb.rpc('reiniciar_stats')),
        restaurarStats: (copia) => q(sb.rpc('restaurar_stats', { p_copia: copia })),
        borrarJugador: (j) => q(sb.rpc('borrar_jugador', { p_jugador: j })),
        reasignarBorrado: (viejo, j) => q(sb.rpc('reasignar_borrado', { p_viejo: viejo, p_jugador: j })),
        restaurarJugador: (j) => q(sb.rpc('restaurar_jugador', { p_jugador: j })),
        sugBorrar: (id) => q(sb.from('sugerencias').delete().eq('id', id)),
        cambiar: (p, j) => q(sb.rpc('cambiar_de_equipo', { p_partido: p, p_jugador: j })),
        posiciones: (j, pos) => q(sb.rpc('admin_posiciones', { p_jugador: j, p_pos: pos })),
        titular: (p, sale, entra) => q(sb.rpc('cambiar_titular', { p_partido: p, p_sale: sale, p_entra: entra })),
        comida: (p, nombre, j, si) => q(sb.rpc('comida_admin', { p_partido: p, p_nombre: nombre || null, p_jugador: j || null, p_si: si })),
        liberar: (j) => q(sb.rpc('liberar_celular', { p_jugador: j })),
        division: (p, entre, monto) => q(sb.rpc('ajustar_division', { p_partido: p, p_entre: entre, p_monto: monto })),
        nombreCelular: (disp, etiqueta, jugadorId) => q(sb.rpc('asignar_celular', { p_dispositivo: disp, p_etiqueta: etiqueta || '', p_jugador: jugadorId || null })),
        renombrar: (j, nombre) => q(sb.rpc('renombrar_jugador', { p_jugador: j, p_nombre: nombre })),
        perfil: (jid, nac, clubes) => q(sb.rpc('admin_perfil', { p_jugador: jid, p_nacimiento: nac || null, p_clubes: clubes || [] })),
        convocar: (p, j, rol) => q(sb.rpc('convocar', { p_partido: p, p_jugador: j, p_rol: rol })),
        plantelAgregar: (nombre) => q(sb.rpc('plantel_agregar', { p_nombre: nombre })),
        formacion: (p, f) => q(sb.rpc('guardar_formacion', { p_partido: p, p_formacion: f })),
        config: (c) => q(sb.from('config').update(c).eq('id', 1))
      }
    };
  };

  /* ---------------- Modo demo ---------------- */
  window.crearApiDemo = function () {
    const hace = (d) => new Date(Date.now() - d * 864e5).toISOString();
    const DUENO = [
      { id: 1, slug: 'demo', nombre: 'Fútbol del barrio', email: 'demo@ejemplo.com', activo: true, pagado_en: hace(60), creado: hace(60), mio: true, jugadores: 18, partidos: 9, ultimo: hace(1).slice(0, 10) },
      { id: 4, slug: 'los-pibes-del-sur', nombre: 'Los pibes del sur', email: 'martin.sur@gmail.com', activo: false, pagado_en: null, creado: hace(1), prueba_hasta: hace(-6), en_prueba: true, mio: false, jugadores: 3, partidos: 0, ultimo: null },
      { id: 3, slug: 'martes-f5', nombre: 'Martes F5', email: 'lucas.f5@hotmail.com', activo: true, pagado_en: hace(6), creado: hace(7), mio: false, jugadores: 12, partidos: 2, ultimo: hace(3).slice(0, 10) },
      { id: 2, slug: 'veteranos', nombre: 'Veteranos del barrio', email: 'carlos.vet@gmail.com', activo: false, pagado_en: null, creado: hace(25), prueba_hasta: hace(18), en_prueba: false, mio: false, jugadores: 1, partidos: 0, ultimo: null }
    ];
    const DIAS_PRUEBA_DEMO = { n: 7 };
    // Mensajes de ejemplo que los organizadores le mandan al dueño
    const MSJ = [
      { id: 3, tipo: 'sugerencia', texto: 'Estaría bueno poder cargar quién hizo los goles en cada partido.', creado: hace(0), leido: false, email: 'martin.sur@gmail.com', grupo: 'Los pibes del sur', slug: 'los-pibes-del-sur' },
      { id: 2, tipo: 'problema', texto: 'A un jugador no le aparece el botón para anotarse desde el iPhone.', creado: hace(1), leido: false, email: 'lucas.f5@hotmail.com', grupo: 'Martes F5', slug: 'martes-f5' },
      { id: 1, tipo: 'otro', texto: '¡Gracias! Al grupo le encantó lo de los equipos parejos.', creado: hace(4), leido: true, email: 'carlos.vet@gmail.com', grupo: 'Veteranos del barrio', slug: 'veteranos' }
    ];
    const KEY = 'futbol-demo-v5';
    const NOMBRES = ['Nacho', 'Juan', 'Pedro', 'Lucas', 'Martín', 'Diego', 'Seba', 'Fede', 'Rodri', 'Tincho', 'Gonza', 'Pablo', 'Leo', 'Mati', 'Facu', 'Santi', 'Agus', 'Nico', 'Tomi'];
    const pad = (n) => String(n).padStart(2, '0');
    const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    const mezclar = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; };
    const nuevaClave = () => 'demo-' + Math.random().toString(36).slice(2, 12);
    let DB = null, logueado = false;
    try { DB = JSON.parse(localStorage.getItem(KEY)); logueado = localStorage.getItem(KEY + '-s') === '1'; } catch (e) {}
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch (e) {} };
    const sello = () => { DB.t = (DB.t || 0) + 1; return new Date(Date.UTC(2026, 0, 1) + DB.t * 1000).toISOString(); };
    const part = (id) => DB.partidos.find((p) => p.id === id);
    const porLlegada = (x, y) => x.creado.localeCompare(y.creado) || x.jugador_id - y.jugador_id;
    const insDe = (pid, j) => DB.ins.find((i) => i.partido_id === pid && i.jugador_id === j);

    function actual() {
      return DB.partidos.filter((p) => p.estado === 'abierto' && !window.terminado(p)).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.id - b.id)[0] || null;
    }
    // Tercer tiempo: el partido abierto o el último jugado hace menos de 2 días
    function partidoComida() {
      const a = actual(); if (a) return a.id;
      const r = DB.partidos.filter((p) => (p.estado !== 'cancelado' || p.comida_sigue === true) && window.reciente(p)).sort((x, y) => y.fecha.localeCompare(x.fecha) || y.id - x.id)[0];
      if (!r) throw new Error('No hay un tercer tiempo abierto');
      return r.id;
    }
    function exigirPartido() { const p = actual(); if (!p) throw new Error('Todavía no hay partido abierto'); return p.id; }
    // Desde el link (sin sesión del organizador), el tercer tiempo solo acepta nombres del grupo
    function delGrupo(nombre) {
      if (logueado) return;
      const n = String(nombre || '').trim().replace(/\s+/g, ' ');
      if (!DB.jugadores.some((j) => !j.archivado && j.nombre.toLowerCase() === n.toLowerCase())) throw new Error(n + ' no está en el grupo. Elegí un nombre de la lista o pedile al organizador que lo agregue.');
    }
    function jugadorPorNombre(nombre) {
      const n = String(nombre || '').trim().replace(/\s+/g, ' ');
      if (n.length < 2 || n.length > 30) throw new Error('Poné un nombre de 2 a 30 letras');
      let j = DB.jugadores.find((x) => x.nombre.toLowerCase() === n.toLowerCase());
      if (j && j.archivado) j.archivado = false;   // si vuelve, deja de estar archivado
      if (!j) { j = { id: ++DB.seq, nombre: n }; DB.jugadores.push(j); }
      return j.id;
    }
    function identificar(nombre, clave) {
      const id = jugadorPorNombre(nombre), v = DB.claves[id];
      if (!v) { DB.claves[id] = nuevaClave(); return { id, clave: DB.claves[id], valido: true }; }
      if (v === clave) return { id, clave: v, valido: true };
      return { id, clave: null, valido: false };
    }
    // Sorteo parejo por posición (igual que en la base): un arquero por lado y cada posición mitad y mitad
    function sortearI(pid) {
      const p = part(pid), ids = mezclar(DB.ins.filter((i) => i.partido_id === pid && i.estado === 'anotado').map((i) => i.jugador_id));
      if (!ids.length) { p.equipos = null; return; }
      const P = (j) => (DB.pos || {})[j] || [], cnt = {};
      ids.forEach((j) => P(j).forEach((x) => { if (x !== 'arquero') cnt[x] = (cnt[x] || 0) + 1; }));
      const arqs = ids.filter((j) => P(j).includes('arquero')).sort((x, y) => (P(y).length === 1) - (P(x).length === 1)).slice(0, 2);
      const rol = {};
      ids.forEach((j) => {
        const ps = P(j);
        if (arqs.includes(j) || (ps.length === 1 && ps[0] === 'arquero')) { rol[j] = 'arquero'; return; }
        const op = mezclar(ps.filter((x) => x !== 'arquero'));
        rol[j] = op.length ? op.reduce((m, x) => ((cnt[x] || 0) < (cnt[m] || 0) ? x : m), op[0]) : 'libre';
      });
      const a = [], b = [];
      ['arquero', 'defensor', 'delantero', 'medio', 'libre'].forEach((g) => mezclar(ids.filter((j) => rol[j] === g)).forEach((j) => {
        const ra = a.filter((x) => rol[x] === g).length, rb = b.filter((x) => rol[x] === g).length;
        (ra < rb || (ra === rb && (a.length < b.length || (a.length === b.length && Math.random() < 0.5))) ? a : b).push(j);
      }));
      while (a.length - b.length > 1) b.push(a.pop());
      while (b.length - a.length > 1) a.push(b.pop());
      p.equipos = { a, b };
    }
    function reacomodar(pid) {
      const p = part(pid), I = DB.ins.filter((i) => i.partido_id === pid);
      I.filter((i) => i.estado === 'anotado').sort(porLlegada).slice(p.cupo).forEach((i) => (i.estado = 'suplente'));
      if (DB.config.modo === 'convocatoria') return;   // el organizador elige a los titulares
      const hay = I.filter((i) => i.estado === 'anotado').length;
      I.filter((i) => i.estado === 'suplente').sort(porLlegada).slice(0, Math.max(p.cupo - hay, 0)).forEach((i) => (i.estado = 'anotado'));
      const ids = I.filter((i) => i.estado === 'anotado').sort(porLlegada).map((i) => i.jugador_id);
      if (!p.equipos) { if (ids.length >= p.cupo) sortearI(pid); return; }
      if (!ids.length) { p.equipos = null; return; }
      const a = p.equipos.a.filter((x) => ids.includes(x)), b = p.equipos.b.filter((x) => ids.includes(x));
      ids.filter((x) => !a.includes(x) && !b.includes(x)).forEach((x) => (a.length <= b.length ? a : b).push(x));
      p.equipos = { a, b };
    }
    function inscribir(pid, j, invitado) {
      const p = part(pid);
      if (!p || p.estado !== 'abierto') throw new Error('No hay un partido abierto');
      let i = insDe(pid, j);
      if (i && (i.estado === 'anotado' || i.estado === 'suplente')) return i.estado;
      // Convocatoria: si el organizador la cerró, solo convoca él; si está abierta, el que se anota entra de titular si hay lugar
      let est = 'suplente';
      if (DB.config.modo === 'convocatoria' && !logueado) {
        if (DB.config.conv_abierta === false) throw new Error('En este equipo convoca el organizador. Pedile que te sume a la convocatoria.');
        if (DB.ins.filter((x) => x.partido_id === pid && x.estado === 'anotado').length < p.cupo) est = 'anotado';
      }
      if (i) Object.assign(i, { estado: est, creado: sello(), pago: false, invitado_por: invitado || i.invitado_por || null });
      else { i = { partido_id: pid, jugador_id: j, estado: est, pago: false, creado: sello(), invitado_por: invitado || null }; DB.ins.push(i); }
      reacomodar(pid);
      return i.estado;
    }
    function dejar(pid, j) {
      const p = part(pid);
      if (!p || p.estado !== 'abierto') throw new Error('No hay un partido abierto');
      const i = insDe(pid, j);
      if (!i) { DB.ins.push({ partido_id: pid, jugador_id: j, estado: 'no_va', pago: false, creado: sello(), invitado_por: null }); return 'no_va'; }
      if (i.estado === 'anotado') { i.estado = 'bajado'; i.pago = false; DB.bajas.push({ partido_id: pid, jugador_id: j }); reacomodar(pid); return 'bajado'; }
      if (i.estado === 'suplente') { i.estado = 'no_va'; return 'no_va'; }
      return i.estado;
    }
    const esMiAmigo = (pid, yo, a) => DB.ins.some((i) => i.partido_id === pid && i.jugador_id === a && i.invitado_por === yo) || DB.comida.some((c) => c.partido_id === pid && c.jugador_id === a && c.invitado_por === yo);
    const sumarComida = (pid, j, inv) => { if (!DB.comida.some((c) => c.partido_id === pid && c.jugador_id === j)) DB.comida.push({ partido_id: pid, jugador_id: j, invitado_por: inv || null, creado: sello() }); };

    function semilla() {
      DB = { seq: 0, t: 0, claves: {}, config: { id: 1, nombre: 'Fútbol del barrio', lugar: 'Cancha El Potrero', direccion: 'Dirección de ejemplo, Córdoba', maps_url: '', foto_url: '', hora: '20:00', cupo: 14, precio: 95000, alias_pago: 'nachomema.mp' }, jugadores: [], partidos: [], ins: [], bajas: [], comida: [] };
      NOMBRES.forEach((n) => DB.jugadores.push({ id: ++DB.seq, nombre: n }));
      const hoy = new Date(window.hoyAR() + 'T12:00:00');
      const prox = new Date(hoy); prox.setDate(prox.getDate() + 1 + ((2 - prox.getDay() - 1 + 14) % 7));   // la demo juega los martes
      const c = DB.config;
      for (let w = 6; w >= 0; w--) {
        const d = new Date(prox); d.setDate(d.getDate() - 7 * w);
        const p = { id: ++DB.seq, fecha: iso(d), hora: c.hora, lugar: c.lugar, direccion: c.direccion, maps_url: '', foto_url: '', comida_nota: '', cupo: 14, precio: 95000, estado: 'abierto', equipos: null };
        DB.partidos.push(p);
        const orden = mezclar(DB.jugadores);
        orden.slice(0, w ? 15 : 10).forEach((j) => inscribir(p.id, j.id, null));
        orden.slice(w ? 15 : 10, w ? 17 : 12).forEach((j) => dejar(p.id, j.id));
        if (!w) { const amigo = jugadorPorNombre('Carlos'); inscribir(p.id, amigo, orden[0].id); orden.slice(0, 4).forEach((j) => sumarComida(p.id, j.id, null)); sumarComida(p.id, amigo, orden[0].id); }
        if (w && Math.random() < 0.6) {
          const t = DB.ins.filter((i) => i.partido_id === p.id && i.estado === 'anotado');
          dejar(p.id, t[Math.floor(Math.random() * t.length)].jugador_id);
        }
        DB.ins.filter((i) => i.partido_id === p.id && i.estado === 'anotado').forEach((i, k) => (i.pago = w ? true : k < 3));
        if (w && p.equipos) p.resultado = ['a', 'b', 'a', 'b', 'empate'][Math.floor(Math.random() * 5)];
      }
      save();
    }
    if (!DB || !DB.partidos || !DB.claves) semilla();
    function completar() {
      if (!DB.registros) DB.registros = [];
      if (!DB.celulares) DB.celulares = {};
      if (!DB.gastos) DB.gastos = [];
      if (!DB.perfiles) {   // perfiles de ejemplo (uno cumple hoy)
        const md = window.hoyAR().slice(4), cl = [['boca'], ['river'], ['talleres', 'barcelona'], ['belgrano'], ['instituto'], ['racing', 'real-madrid'], ['independiente'], ['san-lorenzo'], ['talleres'], ['boca', 'barcelona'], ['belgrano'], ['river']];
        const nac = ['1991' + md, '1988-03-15', '1995-07-02', '1990-11-23', '1986-01-30', '1993-09-09', '1999-05-18', '1984-12-28', '1992-12-05', '1994-01-12', '1989-02-20', '1997-12-21'];
        DB.perfiles = {};
        DB.jugadores.slice(0, 12).forEach((j, k) => { DB.perfiles[j.id] = { nacimiento: nac[k], clubes: cl[k].map((c) => ({ c, o: '' })) }; });
      }
      if (!DB.pos) {   // posiciones de ejemplo
        DB.pos = {};
        const ej = [['arquero'], ['arquero', 'defensor'], ['defensor'], ['defensor', 'medio'], ['medio'], ['medio', 'delantero'], ['delantero'], ['delantero'], ['defensor'], ['medio'], ['arquero'], ['delantero', 'medio']];
        DB.jugadores.forEach((j, k) => { if (ej[k]) DB.pos[j.id] = ej[k]; });
      }
      if (!DB.encuestas) {
        DB.encuestas = []; DB.votos = []; DB.sugerencias = [];
        const e = { id: ++DB.seq, pregunta: '¿Qué comemos en el tercer tiempo?', opciones: ['Asado', 'Pizza', 'Hamburguesas', 'Empanadas'], creado_por: (DB.jugadores[0] || {}).id || null, dispositivo: 'demo-otro', cerrada: false, cerrada_en: null, creado: sello() };
        DB.encuestas.push(e);
        DB.jugadores.slice(0, 6).forEach((j, k) => DB.votos.push({ encuesta_id: e.id, dispositivo: 'demo-' + j.id, jugador_id: j.id, opcion: [0, 0, 1, 0, 3, 1][k], creado: sello() }));
        DB.sugerencias.push({ id: ++DB.seq, texto: 'Estaría bueno comprar pecheras nuevas, las naranjas ya están rotas.', nombre: (DB.jugadores[1] || {}).nombre || '', dispositivo: 'demo-otro', leida: false, creado: new Date(Date.now() - 5 * 3600e3).toISOString() });
      }
    }
    completar();
    Object.keys(DB.celulares).forEach((k) => { if (typeof DB.celulares[k] === 'string') DB.celulares[k] = { etiqueta: DB.celulares[k], jugador_id: null }; });
    const nombreNorm = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();

    function stats() {
      const desde = DB.config.stats_desde || '0000-00-00', AJ = DB.ajustes || {};
      const vale = (p) => p.estado !== 'cancelado' && p.fecha >= desde;
      const jugadosP = DB.partidos.filter((p) => vale(p) && window.terminado(p));
      const ids = new Set(jugadosP.map((p) => p.id));
      return DB.jugadores.map((j) => {
        const mis = DB.ins.filter((i) => i.jugador_id === j.id && ids.has(i.partido_id)).map((i) => ({ ...i, fecha: part(i.partido_id).fecha }));
        const jug = mis.filter((i) => i.estado === 'anotado');
        const primera = mis.map((i) => i.fecha).sort()[0];
        const aj = AJ[j.id] || { jugados: 0, ganados: 0, perdidos: 0 };
        return {
          id: j.id, nombre: j.nombre, jugados: jug.length + aj.jugados, no_fue: mis.filter((i) => i.estado === 'no_va').length,
          bajas: DB.bajas.filter((b) => b.jugador_id === j.id && vale(part(b.partido_id) || {})).length,
          ultimo: jug.map((i) => i.fecha).sort().pop() || null,
          posibles: (primera ? jugadosP.filter((p) => p.fecha >= primera).length : 0) + aj.jugados,
          ganados: DB.partidos.filter((p) => vale(p) && (p.resultado === 'a' || p.resultado === 'b') && p.equipos && p.equipos[p.resultado].includes(j.id)).length + aj.ganados,
          perdidos: DB.partidos.filter((p) => vale(p) && (p.resultado === 'a' || p.resultado === 'b') && p.equipos && p.equipos[p.resultado === 'a' ? 'b' : 'a'].includes(j.id)).length + aj.perdidos,
          aj_jugados: aj.jugados, aj_ganados: aj.ganados, aj_perdidos: aj.perdidos
        };
      });
    }
    // Estadísticas por modo (igual que stats_modos en la base)
    const modoDe = (p) => p.modo || (p.rival || p.tipo || p.torneo ? 'convocatoria'
      : (DB.config.modo === 'convocatoria' && !(p.equipos && (p.equipos.a || []).length) ? 'convocatoria' : 'amigos'));
    function statsModos() {
      const desde = DB.config.stats_desde || '0000-00-00', AJ = DB.ajustes || {}, mg = DB.config.modo === 'convocatoria' ? 'convocatoria' : 'amigos';
      const jug = DB.partidos.filter((p) => p.estado !== 'cancelado' && p.fecha >= desde && window.terminado(p));
      const de = (m) => jug.filter((p) => modoDe(p) === m), A = de('amigos'), C = de('convocatoria');
      const mvpDe = (L) => { const c = {}; L.forEach((p) => { if (window.ahoraAR() < window.finMvp(p)) return; const V = (DB.mvp || []).filter((v) => v.partido_id === p.id), n = {};
        V.forEach((v) => (n[v.elegido] = (n[v.elegido] || 0) + 1)); const mx = Math.max(0, ...Object.values(n)); Object.keys(n).forEach((k) => { if (mx && n[k] === mx) c[k] = (c[k] || 0) + 1; }); }); return c; };
      const mA = mvpDe(A), mC = mvpDe(C), aIds = new Set(A.map((p) => p.id)), cIds = new Set(C.map((p) => p.id));
      const filasA = DB.jugadores.map((j) => { const aj = mg === 'amigos' ? AJ[j.id] || { jugados: 0, ganados: 0, perdidos: 0 } : { jugados: 0, ganados: 0, perdidos: 0 };
        return { id: j.id, nombre: j.nombre, jugados: DB.ins.filter((i) => i.jugador_id === j.id && i.estado === 'anotado' && aIds.has(i.partido_id)).length + aj.jugados,
          ganados: A.filter((p) => (p.resultado === 'a' || p.resultado === 'b') && p.equipos && p.equipos[p.resultado].includes(j.id)).length + aj.ganados,
          perdidos: A.filter((p) => (p.resultado === 'a' || p.resultado === 'b') && p.equipos && p.equipos[p.resultado === 'a' ? 'b' : 'a'].includes(j.id)).length + aj.perdidos, mvp: mA[j.id] || 0 }; })
        .filter((f) => f.jugados || f.ganados || f.perdidos).sort((x, y) => y.jugados - x.jugados || y.ganados - x.ganados || x.nombre.localeCompare(y.nombre, 'es'));
      const filasC = DB.jugadores.map((j) => { const I = DB.ins.filter((i) => i.jugador_id === j.id && cIds.has(i.partido_id));
        return { id: j.id, nombre: j.nombre, convocado: I.filter((i) => ['anotado', 'suplente', 'no_va'].includes(i.estado)).length, titular: I.filter((i) => i.estado === 'anotado').length,
          suplente: I.filter((i) => i.estado === 'suplente').length, no_pudo: I.filter((i) => i.estado === 'no_va').length, mvp: mC[j.id] || 0 }; })
        .filter((f) => f.convocado).sort((x, y) => y.convocado - x.convocado || y.titular - x.titular || x.nombre.localeCompare(y.nombre, 'es'));
      const cuenta = (L) => ({ pj: L.length, g: L.filter((p) => p.resultado === 'ganamos').length, e: L.filter((p) => p.resultado === 'empate').length, p: L.filter((p) => p.resultado === 'perdimos').length });
      const T = {}; C.forEach((p) => { const n = p.tipo === 'torneo' ? (p.torneo || 'Torneo') : p.tipo === 'amistoso' ? 'Amistosos' : 'Otros'; (T[n] = T[n] || []).push(p); });
      const conG = C.filter((p) => p.goles_favor != null);
      return { modo: mg, amigos: { total: A.length, filas: filasA },
        convocatoria: { total: C.length, equipo: { ...cuenta(C), sin: C.filter((p) => !p.resultado).length, gf: conG.reduce((a, p) => a + p.goles_favor, 0), gc: conG.reduce((a, p) => a + (p.goles_contra || 0), 0), con_goles: conG.length },
          tipos: Object.entries(T).map(([nombre, L]) => ({ nombre, ...cuenta(L) })).sort((x, y) => y.pj - x.pj), filas: filasC } };
    }
    const ok = (v) => new Promise((r) => setTimeout(() => r(v === undefined ? null : JSON.parse(JSON.stringify(v))), 60));
    const run = (fn) => { try { const v = fn(); save(); return ok(v); } catch (e) { return Promise.reject(e); } };
    const adm = (fn) => run(() => { if (!logueado) throw new Error('Solo el organizador puede hacer esto'); return fn(); });

    // ---- Regalo (demo): igual que en la base, con la hora del celular ----
    const isoL = (d) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 19); };
    const MSJ_REGALO = ['¡Corré más, burro!', '¡Hacé más goles, perro!', '¡Pasala alguna vez, morfón!', '¡Volvé a defender, vago!', '¡Dejá de tirarte, que acá no hay VAR!', '¡Pateá al arco, que no muerde!', '¡Menos lujos y más pases, Messi de Temu!', '¡Bajá la panza para el año que viene, crack!'];
    function regDB() {
      const c = DB.config; if (c.regalo_n == null) Object.assign(c, { regalo_n: 0, regalo_titulo: 'Regalo de Navidad', regalo_hasta: null, regalo_listo: false, regalo_mensajes: MSJ_REGALO.slice() });
      DB.regalos = DB.regalos || []; DB.regalosAb = DB.regalosAb || [];
      const ya = isoL(new Date()), hace4 = isoL(new Date(Date.now() - 4 * 864e5)), fin = c.regalo_listo && c.regalo_hasta && c.regalo_hasta < ya;
      DB.regalosAb.forEach((a) => { if (a.regalo_id && a.abierto < hace4) a.regalo_id = null; });
      DB.regalos = DB.regalos.filter((r) => DB.regalosAb.some((a) => a.regalo_id === r.id) || (r.campana === c.regalo_n && !fin));
      return c;
    }
    const regActivo = () => { const c = regDB(); return c.regalo_n > 0 && c.regalo_listo && c.regalo_hasta > isoL(new Date()) && DB.regalos.some((r) => r.campana === c.regalo_n); };
    function miRegaloDe(disp) {
      const c = regDB(); if (!c.regalo_n) return { activo: false };
      const j = quienSync(disp), a = j && DB.regalosAb.find((x) => x.campana === c.regalo_n && x.jugador_id === j.id);
      const vig = a && a.abierto >= isoL(new Date(Date.now() - 4 * 864e5)), r = vig && DB.regalos.find((x) => x.id === a.regalo_id);
      return { activo: regActivo(), titulo: c.regalo_titulo, hasta: c.regalo_hasta, identificado: !!j, abierto: a ? a.abierto : null,
        vence: a ? isoL(new Date(new Date(a.abierto).getTime() + 4 * 864e5)) : null, imagen: r ? r.imagen : null, mensaje: vig ? a.mensaje : null };
    }
    const menosUsado = (L, cuenta) => { const m = Math.min(...L.map(cuenta)), T = L.filter((x) => cuenta(x) === m); return T[Math.floor(Math.random() * T.length)]; };
    function regAdmin() {
      const c = regDB(), ya = isoL(new Date());
      return { n: c.regalo_n, titulo: c.regalo_titulo, hasta: c.regalo_hasta, listo: c.regalo_listo, mensajes: c.regalo_mensajes, activo: regActivo(),
        terminado: !!(c.regalo_listo && c.regalo_hasta && c.regalo_hasta <= ya),
        imagenes: DB.regalos.filter((r) => r.campana === c.regalo_n).map((r) => ({ id: r.id, imagen: r.imagen, veces: DB.regalosAb.filter((a) => a.regalo_id === r.id).length })),
        abrieron: DB.regalosAb.filter((a) => a.campana === c.regalo_n).map((a) => ({ jugador_id: a.jugador_id, abierto: a.abierto, mensaje: a.mensaje, regalo_id: a.regalo_id })) };
    }

    // ---- Charla y tarjetas (demo) ----
    const TIPOS_T = [['bronce', 0, 33], ['plata', 5, 27], ['oro', 10, 22], ['fuego', 20, 9], ['noche', 30, 6], ['leyenda', 50, 3]];
    const ORDEN_T = Object.fromEntries(TIPOS_T.map((t, i) => [t[0], i]));
    function quienSync(disp) {
      const c = DB.celulares[disp];
      if (c && c.jugador_id) return DB.jugadores.find((j) => j.id === c.jugador_id) || null;
      const r = [...DB.registros].reverse().find((x) => x.dispositivo === disp && x.accion === 'voy');
      return r ? DB.jugadores.find((j) => j.id === r.jugador_id) || null : null;
    }
    const pjDe = (jid) => DB.ins.filter((i) => i.jugador_id === jid && i.estado === 'anotado' && (() => { const p = part(i.partido_id); return p && p.estado !== 'cancelado' && (window.terminado(p) || p.resultado); })()).length;
    const hitosDe = (pj) => (pj < 1 ? [] : [1, ...Array.from({ length: Math.floor(pj / 5) }, (_, i) => (i + 1) * 5)]);
    const sortearT = (hito, rnd = Math.random()) => { const L = TIPOS_T.filter((t) => t[1] <= hito), tot = L.reduce((a, t) => a + t[2], 0); let x = rnd * tot; for (const t of L) { if ((x -= t[2]) < 0) return t[0]; } return L[0][0]; };
    function semillaCharla() {
      if (DB.tarjetas && DB.comentarios) return;
      DB.tarjetas = DB.tarjetas || []; DB.comentarios = DB.comentarios || []; DB.avisosJ = DB.avisosJ || [];
      // tarjetas ya abiertas por varios jugadores del ejemplo (el sorteo fijo, para que se vea igual siempre)
      DB.jugadores.forEach((j, n) => { if (n % 3 === 2) return; hitosDe(pjDe(j.id)).forEach((h, k) => DB.tarjetas.push({ jugador_id: j.id, hito: h, tipo: sortearT(h, ((j.id * 37 + k * 53) % 100) / 100), creado: sello() })); });
      const a = actual(), L = a ? DB.ins.filter((i) => i.partido_id === a.id && i.estado === 'anotado').map((i) => DB.jugadores.find((j) => j.id === i.jugador_id)).filter(Boolean) : [];
      [['¿Quién lleva la pelota? La mía está pinchada 😅'], ['Yo la llevo 👍'], ['Hoy no me gana nadie, vengo afilado 🔥']].forEach(([t], k) => {
        if (L[k]) DB.comentarios.push({ id: ++DB.seq, partido_id: a.id, jugador_id: L[k].id, nombre: L[k].nombre, texto: t, dispositivo: 'demo-otro-' + k, organizador: false, creado: new Date(Date.now() - (95 - k * 40) * 60000).toISOString() });
      });
      save();
    }
    const charlaDe = (pid, disp) => (DB.comentarios || []).filter((c) => c.partido_id === pid).map((c) => ({ id: c.id, jugador_id: c.jugador_id, nombre: c.nombre, texto: c.texto, organizador: c.organizador, creado: c.creado, mio: !!disp && disp.length >= 8 && c.dispositivo === disp }));
    function miTarjetaDe(disp) {
      const j = quienSync(disp); if (!j) return null;
      const pj = pjDe(j.id), T = (DB.tarjetas || []).filter((t) => t.jugador_id === j.id).sort((a, b) => a.hito - b.hito);
      return { jugador_id: j.id, pj, pos: ((DB.pos || {})[j.id] || [])[0] || null, pendientes: hitosDe(pj).filter((h) => !T.some((t) => t.hito === h)).length, proximo: pj < 1 ? 1 : (Math.floor(pj / 5) + 1) * 5, tarjetas: T.map(({ tipo, hito, creado }) => ({ tipo, hito, creado })) };
    }
    const tarjetasPub = () => { const M = {}; (DB.tarjetas || []).forEach((t) => { const b = M[t.jugador_id]; if (!b || ORDEN_T[t.tipo] > ORDEN_T[b.tipo] || (ORDEN_T[t.tipo] === ORDEN_T[b.tipo] && t.hito > b.hito)) M[t.jugador_id] = t; });
      return Object.values(M).map((t) => ({ jugador_id: t.jugador_id, tipo: t.tipo, cantidad: DB.tarjetas.filter((u) => u.jugador_id === t.jugador_id).length, pos: ((DB.pos || {})[t.jugador_id] || [])[0] || null })); };

    return {
      demo: true,
      cargar() {
        semillaCharla();
        let partido = actual();
        const esActual = !!partido;
        if (!partido) partido = [...DB.partidos].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id)[0] || null;
        return ok({
          historial: [...DB.partidos].filter((x) => x.fecha <= window.hoyAR()).sort((x, y) => y.fecha.localeCompare(x.fecha) || y.id - x.id).slice(0, 40).map((x) => ({ ...x })),
          grupo: { slug: 'demo', nombre: DB.config.nombre, activo: true, admin: logueado, mio: logueado ? 'demo' : null },
          config: DB.config, partido, esActual, reciente: !esActual && !!partido && window.reciente(partido), jugadores: DB.jugadores, stats: stats(),
          mvpPrevio: (() => {
            const hoy = window.hoyAR(), desde = new Date(Date.parse(hoy + 'T00:00:00Z') - 3 * 86400000).toISOString().slice(0, 10);
            const q = [...DB.partidos].filter((x) => (!partido || x.id !== partido.id) && x.estado !== 'cancelado' && x.fecha >= desde && x.fecha <= hoy
              && window.ahoraAR() >= window.inicioPartido(x) && window.ahoraAR() < window.finMvp(x)).sort((x, y) => y.fecha.localeCompare(x.fecha) || y.id - x.id)[0];
            return q ? { id: q.id, jugaron: DB.ins.filter((i) => i.partido_id === q.id && (i.estado === 'anotado' || (i.estado === 'suplente' && DB.config.modo === 'convocatoria'))).map((i) => i.jugador_id).sort((a, b) => a - b) } : null;
          })(),
          inscripciones: partido ? DB.ins.filter((i) => i.partido_id === partido.id).sort(porLlegada) : [],
          comida: partido ? DB.comida.filter((c) => c.partido_id === partido.id) : [],
          gastos: partido ? DB.gastos.filter((g) => g.partido_id === partido.id).map(({ dispositivo, ...g }) => g) : [],
          registros: partido && logueado ? DB.registros.filter((r) => r.partido_id === partido.id) : [],
          celulares: logueado ? Object.entries(DB.celulares).map(([dispositivo, c]) => ({ dispositivo, etiqueta: c.etiqueta || '', jugador_id: c.jugador_id || null })) : [],
          totalJugados: DB.partidos.filter((p) => p.estado !== 'cancelado' && window.terminado(p) && p.fecha >= (DB.config.stats_desde || '0000-00-00')).length,
          ...(() => {
            const disp = (window.miDispositivo && window.miDispositivo()) || '';
            const E = DB.encuestas.filter((e) => !e.cerrada).sort((x, y) => y.id - x.id).slice(0, 10)
              .concat(DB.encuestas.filter((e) => e.cerrada).sort((x, y) => String(y.cerrada_en).localeCompare(String(x.cerrada_en))).slice(0, 30));
            const ids = E.map((e) => e.id), mv = {};
            DB.votos.filter((v) => v.dispositivo === disp).forEach((v) => (mv[v.encuesta_id] = v.opcion));
            return {
              encuestas: E.map(({ dispositivo, ...e }) => e),
              votos: DB.votos.filter((v) => ids.includes(v.encuesta_id)).map(({ dispositivo, ...v }) => v),
              mis: { votos: mv, creadas: DB.encuestas.filter((e) => e.dispositivo === disp).map((e) => e.id) },
              mvp: (DB.mvp || []).map((v) => ({ partido_id: v.partido_id, votante: logueado || (DB.celulares[disp] || {}).jugador_id === v.votante ? v.votante : null, elegido: v.elegido })),
              perfiles: Object.entries(DB.perfiles || {}).map(([k, v]) => {
                const dueno = (DB.celulares[disp] || {}).jugador_id === +k, n = v.nacimiento || null;
                const edad = n ? (() => { const h = window.hoyAR(); let e = +h.slice(0, 4) - +n.slice(0, 4); if (h.slice(5) < n.slice(5)) e--; return e; })() : null;
                return { jugador_id: +k, nacimiento: logueado || dueno ? n : null, edad, cumple: n ? n.slice(5) : null, clubes: v.clubes || [], actualizado: v.actualizado || '2026-01-01T00:00:00Z' };
              }),
              posiciones: logueado ? Object.entries(DB.pos || {}).map(([k, v]) => ({ jugador_id: +k, pos: v })) : [],
              charla: partido ? charlaDe(partido.id, disp) : [],
              charlaCuenta: (() => { const c = {}; (DB.comentarios || []).forEach((x) => (c[x.partido_id] = (c[x.partido_id] || 0) + 1)); return c; })(),
              tarjetas: tarjetasPub(), miTarjeta: miTarjetaDe(disp),
              misSugerencias: (() => {
                const dj = (DB.celulares[disp] || {}).jugador_id, mios = Object.keys(DB.celulares).filter((k) => dj && DB.celulares[k].jugador_id === dj);
                return [...DB.sugerencias].filter((x) => disp && (x.dispositivo === disp || mios.includes(x.dispositivo))).sort((x, y) => y.id - x.id).slice(0, 20)
                  .map((x) => ({ id: x.id, texto: x.texto, creado: x.creado, respuesta: x.respuesta || '', respondida: x.respondida || null }));
              })(),
              sugerencias: logueado ? [...DB.sugerencias].sort((x, y) => y.id - x.id).map(({ dispositivo, ...s }) => {
                const c = DB.celulares[dispositivo] || {}, regs = (DB.registros || []).filter((r) => r.dispositivo === dispositivo && r.accion !== 'amigo');
                const nn = [...new Set(regs.map((r) => (DB.jugadores.find((j) => j.id === r.jugador_id) || {}).nombre).filter(Boolean))];
                return { ...s, cel_disp: dispositivo || '', cel_etiqueta: c.etiqueta || null, cel_dueno: c.jugador_id ? (DB.jugadores.find((j) => j.id === c.jugador_id) || {}).nombre : null, cel_nombres: nn.join(', ') || null };
              }) : []
            };
          })()
        });
      },
      votarMvp: (pid, nombre, clave, elegido, disp) => run(() => {
        const p = part(pid), H = 3600000;
        if (!p || p.estado === 'cancelado' || window.ahoraAR() < window.inicioPartido(p) || window.ahoraAR() >= window.finMvp(p)) throw new Error('La votación del MVP de este partido está cerrada');
        const j = DB.jugadores.find((x) => x.nombre.toLowerCase() === String(nombre || '').replace(/\s+/g, ' ').trim().toLowerCase());
        const jugo = (id) => DB.ins.some((i) => i.partido_id === pid && i.jugador_id === id && (i.estado === 'anotado' || (i.estado === 'suplente' && DB.config.modo === 'convocatoria')));
        if (!j || !jugo(j.id)) throw new Error('Solo votan los que jugaron este partido');
        let nueva = null; const cel = disp && DB.celulares[disp];
        if (!(DB.claves[j.id] && DB.claves[j.id] === clave) && !(cel && cel.jugador_id === j.id)) {
          if (DB.claves[j.id]) throw new Error('Este nombre ya está en otro celular. Pedile al organizador el link para votar desde este.');
          DB.claves[j.id] = nueva = nuevaClave();
        }
        if (elegido === j.id) throw new Error('No te podés votar a vos mismo');
        if (!jugo(elegido)) throw new Error('Ese jugador no jugó este partido');
        if (disp && disp.length >= 8) { const c = DB.celulares[disp] || (DB.celulares[disp] = { etiqueta: '' }); if (!c.jugador_id) c.jugador_id = j.id; }
        DB.mvp = (DB.mvp || []).filter((v) => !(v.partido_id === pid && v.votante === j.id));
        DB.mvp.push({ partido_id: pid, votante: j.id, elegido });
        // Si ya votaron todos, se cierra (salvo que el organizador la haya reabierto)
        const J = DB.ins.filter((i) => i.partido_id === pid && jugo(i.jugador_id)).map((i) => i.jugador_id);
        if (!p.mvp_hasta && J.every((id) => DB.mvp.some((v) => v.partido_id === pid && v.votante === id))) p.mvp_hasta = window.tsAR(window.ahoraAR());
        return { clave: nueva };
      }),
      // Resumen del año (lo mismo que resumen_anio() en la base)
      resumen: (anio, mes) => run(() => {
        const disp = (window.miDispositivo && window.miDispositivo()) || '', nom = (id) => (DB.jugadores.find((j) => j.id === id) || {}).nombre || 'Jugador';
        const [r0, r1] = mes ? window.rangoMes(anio, mes) : [anio + '-01-01', anio + '-12-31'];
        const P = DB.partidos.filter((p) => p.estado !== 'cancelado' && p.fecha >= r0 && p.fecha <= r1 && (window.terminado(p) || p.resultado));
        const ids = new Set(P.map((p) => p.id)), J = DB.ins.filter((i) => ids.has(i.partido_id) && i.estado === 'anotado');
        const cuenta = (L) => { const c = {}; L.forEach((x) => (c[x] = (c[x] || 0) + 1)); return c; };
        const top = (c) => Object.entries(c).map(([k, n]) => ({ id: +k, nombre: nom(+k), n })).sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, 'es'));
        const asis = cuenta(J.map((i) => i.jugador_id)), gan = {}, per = {}, emp = {}, mvp = {};
        P.forEach((p) => { const e = p.equipos; if (!e) return; ['a', 'b'].forEach((k) => (e[k] || []).forEach((id) => {
          if (p.resultado === k) gan[id] = (gan[id] || 0) + 1; else if (p.resultado === 'a' || p.resultado === 'b') per[id] = (per[id] || 0) + 1; else if (p.resultado === 'empate') emp[id] = (emp[id] || 0) + 1; })); });
        P.forEach((p) => { if (window.ahoraAR() < window.finMvp(p)) return; const c = cuenta((DB.mvp || []).filter((v) => v.partido_id === p.id).map((v) => v.elegido)), m = Math.max(0, ...Object.values(c));
          Object.entries(c).forEach(([k, n]) => { if (m && n === m) mvp[k] = (mvp[k] || 0) + 1; }); });
        const top5 = (L) => L.filter((x, i) => i < 5 || x.n === L[0].n); // los empatados en el 1° vienen todos
        const meses = cuenta(P.map((p) => +p.fecha.slice(5, 7))), mesTop = Object.entries(meses).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
        const com = P.map((p) => DB.comida.filter((c) => c.partido_id === p.id).length).filter((n) => n > 0);
        const yoId = (DB.celulares[disp] || {}).jugador_id || (() => { try { const n = JSON.parse(localStorage.getItem('futbol-yo-v2') || '{}').nombre; const j = n && DB.jugadores.find((x) => x.nombre.toLowerCase() === n.toLowerCase()); return j ? j.id : null; } catch (e) { return null; } })();
        let yo = null;
        if (yoId) {
          const comp = {}; P.forEach((p) => { const e = p.equipos; if (!e) return; ['a', 'b'].forEach((k) => { if ((e[k] || []).includes(yoId)) e[k].forEach((o) => { if (o !== yoId) comp[o] = (comp[o] || 0) + 1; }); }); });
          const c0 = top(comp)[0], mio = asis[yoId] || 0;
          yo = { nombre: nom(yoId), jugados: mio, ganados: gan[yoId] || 0, perdidos: per[yoId] || 0, empates: emp[yoId] || 0, mvp: mvp[yoId] || 0,
            puesto: Object.values(asis).filter((n) => n > mio).length + 1, companero: c0 ? c0.nombre : null, companeroVeces: c0 ? c0.n : null };
        }
        return { anio, partidos: P.length, jugadores: Object.keys(asis).length, presencias: J.length,
          asistencia: top5(top(asis)), mvp: top5(top(mvp)), ganadores: top5(top(gan)),
          pecheras: P.filter((p) => p.resultado === 'a').length, sinPechera: P.filter((p) => p.resultado === 'b').length, empates: P.filter((p) => p.resultado === 'empate').length,
          mes: mesTop ? +mesTop[0] : null, mesPartidos: mesTop ? mesTop[1] : null, asados: com.length, comensales: com.length ? Math.round(com.reduce((a, b) => a + b, 0) / com.length) : 0, yo };
      }),
      vincular: (jid, clave, disp) => run(() => {
        if (!DB.claves[jid] || DB.claves[jid] !== clave) throw new Error('El link no es válido. Pedile uno nuevo al organizador.');
        if (disp && disp.length >= 8) { const c = DB.celulares[disp] || (DB.celulares[disp] = { etiqueta: '' }); c.jugador_id = jid; }
        return (DB.jugadores.find((x) => x.id === jid) || {}).nombre || null;
      }),
      responder: (nombre, respuesta, clave, disp, equipo) => run(() => {
        const pid = exigirPartido();
        if (!disp || disp.length < 8) throw new Error('Actualizá la página e intentá de nuevo.');
        const n = nombreNorm(nombre), jExist = DB.jugadores.find((j) => j.nombre.toLowerCase() === n);
        const dueno = DB.celulares[disp] && DB.celulares[disp].jugador_id;
        if (respuesta === 'voy') {
          if (dueno && (!jExist || jExist.id !== dueno)) throw new Error('Este celular es de ' + DB.jugadores.find((j) => j.id === dueno).nombre + '. Si no sos vos, pedile al organizador que te anote.');
          if (!dueno) {
            const otro = DB.registros.find((r) => r.partido_id === pid && r.dispositivo === disp && r.accion === 'voy' && (!jExist || r.jugador_id !== jExist.id));
            if (otro) throw new Error('Desde este celular ya se anotó ' + DB.jugadores.find((j) => j.id === otro.jugador_id).nombre + '. Para anotar a otra persona, pedíselo al organizador.');
          }
        }
        if (dueno && jExist && dueno === jExist.id) clave = DB.claves[jExist.id] || clave;
        const yo = identificar(nombre, clave);
        let estado;
        if (respuesta === 'voy') estado = inscribir(pid, yo.id, null);
        else {
          const i = insDe(pid, yo.id);
          if (i && (i.estado === 'anotado' || i.estado === 'suplente') && !yo.valido) throw new Error('Solo te podés bajar desde el celular con el que te anotaste. Pedíselo al organizador.');
          estado = dejar(pid, yo.id);
        }
        DB.registros.push({ partido_id: pid, jugador_id: yo.id, dispositivo: disp, equipo: equipo || '', accion: respuesta, creado: new Date().toISOString() });
        if (respuesta === 'voy') { DB.celulares[disp] = DB.celulares[disp] || { etiqueta: '', jugador_id: null }; if (!DB.celulares[disp].jugador_id) DB.celulares[disp].jugador_id = yo.id; }
        return { estado, clave: yo.clave, jugador: yo.id };
      }),
      sumarAmigo: (nombre, clave, amigo, juega, come, disp, equipo) => run(() => {
        const pid = exigirPartido();
        if (!disp || disp.length < 8) throw new Error('Actualizá la página e intentá de nuevo.');
        if (DB.registros.filter((r) => r.partido_id === pid && r.dispositivo === disp && r.accion === 'amigo').length >= 5) throw new Error('Ya sumaste 5 amigos. Si traés a alguien más, pedile al organizador que lo agregue.');
        const yo = identificar(nombre, clave);
        if (!yo.valido) throw new Error('Para sumar amigos usá el celular con el que te anotaste.');
        const a = jugadorPorNombre(amigo);
        if (a === yo.id) throw new Error('Ese sos vos');
        if (!juega && !come) throw new Error('Elegí si juega, si come o las dos');
        let estado = null;
        if (juega) estado = inscribir(pid, a, yo.id);
        if (come) sumarComida(pid, a, yo.id);
        DB.registros.push({ partido_id: pid, jugador_id: a, dispositivo: disp, equipo: equipo || '', accion: 'amigo', creado: new Date().toISOString() });
        return { estado, clave: yo.clave, amigo: a };
      }),
      amigo: (nombre, clave, a, accion) => run(() => {
        const pid = exigirPartido(), yo = identificar(nombre, clave);
        if (!yo.valido || !esMiAmigo(pid, yo.id, a)) throw new Error('Solo quien sumó a ese amigo lo puede cambiar.');
        if (accion === 'voy') inscribir(pid, a, yo.id);
        else if (accion === 'no_voy') dejar(pid, a);
        else if (accion === 'come') sumarComida(pid, a, yo.id);
        else if (accion === 'no_come') DB.comida = DB.comida.filter((c) => !(c.partido_id === pid && c.jugador_id === a));
        return {};
      }),
      perfil: (nombre, clave, nac, clubes) => run(() => {
        const n = String(nombre || '').trim().toLowerCase(), j = DB.jugadores.find((x) => x.nombre.toLowerCase() === n);
        if (!j) throw new Error('Anotate a un partido para que el grupo vea tu perfil.');
        DB.perfiles = DB.perfiles || {}; DB.perfiles[j.id] = { nacimiento: nac || null, clubes: (clubes || []).slice(0, 3), actualizado: new Date().toISOString() };
      }),
      posiciones: (nombre, clave, pos) => run(() => { const j = jugadorPorNombre(nombre); DB.pos = DB.pos || {}; DB.pos[j] = [...new Set(pos)]; }),
      sumarAComida: (nombre) => run(() => { const pid = partidoComida(); delGrupo(nombre); sumarComida(pid, jugadorPorNombre(nombre), null); }),
      miNombre: async (clave) => { const id = Object.keys(DB.claves || {}).find((k) => DB.claves[k] === clave); const j = id && DB.jugadores.find((x) => String(x.id) === String(id)); return j ? { nombre: j.nombre, clave } : null; },
      crearEncuesta: (preg, ops, nombre, disp) => run(() => {
        const q = String(preg || '').trim(); if (q.length < 3) throw new Error('Escribí la pregunta');
        const o = (ops || []).map((x) => String(x).trim().slice(0, 60)).filter(Boolean);
        if (o.length < 2) throw new Error('Poné al menos 2 opciones'); if (o.length > 8) throw new Error('Máximo 8 opciones');
        if (DB.encuestas.filter((e) => !e.cerrada).length >= 10) throw new Error('Hay muchas encuestas abiertas. Cerrá alguna primero.');
        const e = { id: ++DB.seq, pregunta: q.slice(0, 120), opciones: o, creado_por: String(nombre || '').trim().length >= 2 ? jugadorPorNombre(nombre) : null, dispositivo: disp, cerrada: false, cerrada_en: null, creado: sello() };
        DB.encuestas.push(e); return e.id;
      }),
      votar: (eid, op, nombre, disp) => run(() => {
        const e = DB.encuestas.find((x) => x.id === eid); if (!e) throw new Error('Esa encuesta ya no existe');
        if (e.cerrada) throw new Error('La encuesta está cerrada'); if (!(op >= 0 && op < e.opciones.length)) throw new Error('Opción inválida');
        const j = jugadorPorNombre(nombre), v = DB.votos.find((x) => x.encuesta_id === eid && x.dispositivo === disp);
        if (v) Object.assign(v, { opcion: op, jugador_id: j, creado: sello() }); else DB.votos.push({ encuesta_id: eid, dispositivo: disp, jugador_id: j, opcion: op, creado: sello() });
      }),
      quitarVoto: (eid, disp) => run(() => { const e = DB.encuestas.find((x) => x.id === eid); if (e && !e.cerrada) DB.votos = DB.votos.filter((v) => !(v.encuesta_id === eid && v.dispositivo === disp)); }),
      cerrarEncuesta: (eid, c, disp) => run(() => {
        const e = DB.encuestas.find((x) => x.id === eid); if (!e || !(logueado || (disp && e.dispositivo === disp))) throw new Error('Solo quien la creó o el organizador');
        e.cerrada = c; e.cerrada_en = c ? new Date().toISOString() : null;
      }),
      borrarEncuesta: (eid, disp) => run(() => {
        const e = DB.encuestas.find((x) => x.id === eid); if (!e || !(logueado || (disp && e.dispositivo === disp))) throw new Error('Solo quien la creó o el organizador');
        DB.encuestas = DB.encuestas.filter((x) => x.id !== eid); DB.votos = DB.votos.filter((v) => v.encuesta_id !== eid);
      }),
      sugerir: (texto, nombre, disp, equipo) => run(() => {
        const t = String(texto || '').trim(); if (t.length < 3) throw new Error('Escribí tu sugerencia');
        DB.sugerencias.push({ id: ++DB.seq, texto: t.slice(0, 500), nombre: String(nombre || '').trim().slice(0, 40), dispositivo: disp, equipo: String(equipo || '').slice(0, 80), leida: false, creado: new Date().toISOString() });
      }),
      agregarGasto: (pagador, monto, detalle, disp) => run(() => {
        const pid = partidoComida(), m = Math.round(+monto);
        if (!(m >= 1 && m <= 10000000)) throw new Error('Poné un monto válido');
        delGrupo(pagador); const j = jugadorPorNombre(pagador); sumarComida(pid, j, null);
        const g = { id: ++DB.seq, partido_id: pid, jugador_id: j, monto: m, detalle: String(detalle || '').trim().slice(0, 60), dispositivo: disp || '', creado: new Date().toISOString() };
        DB.gastos.push(g); return g.id;
      }),
      borrarGasto: (id, disp) => run(() => {
        const g = DB.gastos.find((x) => x.id === id);
        if (!g || !(logueado || (disp && g.dispositivo === disp))) throw new Error('Solo quien cargó ese gasto o el organizador lo puede borrar.');
        DB.gastos = DB.gastos.filter((x) => x.id !== id);
      }),
      avisarPago: (nombre, clave, si) => run(() => {
        const j = (DB.jugadores.find((x) => x.nombre.toLowerCase() === String(nombre).trim().toLowerCase()) || {}).id;
        const P = DB.partidos.filter((p) => p.estado !== 'cancelado' && (p.estado === 'abierto' || window.reciente(p))).sort((x, y) => y.id - x.id)[0];
        const i = P && j && DB.ins.find((x) => x.partido_id === P.id && x.jugador_id === j);
        if (!i || i.estado !== 'anotado' || i.pago) throw new Error('No estás anotado o ya figura como pagado');
        i.aviso_pago = si;
      }),
      comer: (nombre, si, clave) => run(() => {
        if (si) delGrupo(nombre);
        const pid = partidoComida(), yo = identificar(nombre, clave);
        if (si) sumarComida(pid, yo.id, null);
        else {
          if (!yo.valido) throw new Error('Solo te podés sacar desde el celular con el que te anotaste.');
          DB.comida = DB.comida.filter((c) => !(c.partido_id === pid && c.jugador_id === yo.id));
        }
        return { clave: yo.clave, jugador: yo.id };
      }),
      // Charla del partido
      comentar: (pid, nombre, texto) => run(() => {
        semillaCharla(); const p = part(pid), disp = window.miDispositivo();
        if (!p || p.estado === 'cancelado') throw new Error('Ese partido no está disponible');
        if (p.charla_cerrada && !logueado) throw new Error('El organizador cerró la charla de este partido');
        if (!logueado && window.ahoraAR() > window.inicioPartido(p) + (2 + 7 * 24) * 3600000) throw new Error('La charla de este partido ya cerró');
        const t = String(texto || '').replace(/[ \t]+/g, ' ').trim(), n = String(nombre || '').trim().replace(/\s+/g, ' ');
        if (!t) throw new Error('Escribí algo para comentar');
        if (t.length > 200) throw new Error('El comentario puede tener hasta 200 letras');
        if (logueado) { DB.comentarios.push({ id: ++DB.seq, partido_id: pid, jugador_id: null, nombre: n || 'Organizador', texto: t, dispositivo: disp, organizador: true, creado: new Date().toISOString() }); return; }
        if (!n) throw new Error('Poné tu nombre para comentar');
        delGrupo(n);
        const q = quienSync(disp);
        if (q && q.nombre.toLowerCase() !== n.toLowerCase()) throw new Error('Este celular es de ' + q.nombre + '. Comentá con tu nombre.');
        const ult = DB.comentarios.filter((c) => c.dispositivo === disp).slice(-1)[0];
        if (ult && Date.now() - new Date(ult.creado).getTime() < 6000) throw new Error('Esperá unos segundos antes de comentar de nuevo');
        const j = DB.jugadores.find((x) => x.nombre.toLowerCase() === n.toLowerCase());
        DB.comentarios.push({ id: ++DB.seq, partido_id: pid, jugador_id: j ? j.id : null, nombre: j ? j.nombre : n, texto: t, dispositivo: disp, organizador: false, creado: new Date().toISOString() });
      }),
      borrarComentario: (id) => run(() => {
        const disp = window.miDispositivo(), c = (DB.comentarios || []).find((x) => x.id === id);
        if (!c || !(logueado || c.dispositivo === disp)) throw new Error('No podés borrar ese comentario');
        DB.comentarios = DB.comentarios.filter((x) => x.id !== id);
      }),
      charla: (pid) => run(() => charlaDe(pid, window.miDispositivo())),
      jugAvisos: {
        activar: (e) => run(() => { DB.avisosJ = (DB.avisosJ || []).filter((x) => x !== e).concat(e); }),
        desactivar: (e) => run(() => { DB.avisosJ = (DB.avisosJ || []).filter((x) => x !== e); }),
        estado: (e) => run(() => (DB.avisosJ || []).includes(e)),
      },
      statsModos: () => run(() => statsModos()),
      // Regalo para el grupo
      miRegalo: () => run(() => miRegaloDe(window.miDispositivo())),
      abrirRegalo: () => run(() => {
        const c = regDB(); if (!regActivo()) throw new Error('Este regalo ya no está disponible');
        const disp = window.miDispositivo(), j = quienSync(disp);
        if (!j) throw new Error('Anotate a un partido desde este celular para abrir tu regalo');
        if (DB.regalosAb.some((a) => a.campana === c.regalo_n && a.jugador_id === j.id)) throw new Error('Ya abriste tu regalo');
        const r = menosUsado(DB.regalos.filter((x) => x.campana === c.regalo_n), (x) => DB.regalosAb.filter((a) => a.regalo_id === x.id).length);
        const M = (c.regalo_mensajes || []).filter((m) => m.trim()), m = M.length ? menosUsado(M, (x) => DB.regalosAb.filter((a) => a.campana === c.regalo_n && a.mensaje === x).length) : '';
        DB.regalosAb.push({ campana: c.regalo_n, jugador_id: j.id, regalo_id: r.id, mensaje: m, abierto: isoL(new Date()) });
        return miRegaloDe(disp);
      }),
      // Tarjetas del grupo
      abrirSobre: () => run(() => {
        semillaCharla(); const disp = window.miDispositivo(), j = quienSync(disp);
        if (!j) throw new Error('Anotate a un partido desde este celular para recibir tu tarjeta');
        const T = DB.tarjetas.filter((t) => t.jugador_id === j.id), h = hitosDe(pjDe(j.id)).find((x) => !T.some((t) => t.hito === x));
        if (!h) throw new Error('Todavía no tenés sobres para abrir. Te llega uno cada 5 partidos.');
        const tipo = sortearT(h);
        DB.tarjetas.push({ jugador_id: j.id, hito: h, tipo, creado: new Date().toISOString() });
        return { tipo, hito: h, tarjeta: miTarjetaDe(disp) };
      }),
      ponerFoto: (url) => run(() => {
        const j = quienSync(window.miDispositivo());
        if (!j) throw new Error('Anotate a un partido desde este celular para poner tu foto');
        j.foto = url || '';
      }),
      subirFotoTarjeta: (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('No se pudo leer la foto')); r.readAsDataURL(blob); }),
      quienSoy: (disp) => run(() => {
        const c = DB.celulares[disp];
        if (c && c.jugador_id) return (DB.jugadores.find((j) => j.id === c.jugador_id) || {}).nombre || null;
        const r = [...DB.registros].reverse().find((x) => x.dispositivo === disp && x.accion === 'voy');
        return r ? (DB.jugadores.find((j) => j.id === r.jugador_id) || {}).nombre || null : null;
      }).catch(() => null),
      registrar: (nombre, accion, disp, equipo) => run(() => {
        const p = actual(); if (!p || !disp) return;
        const j = DB.jugadores.find((x) => x.nombre.toLowerCase() === String(nombre || '').trim().replace(/\s+/g, ' ').toLowerCase());
        if (j) DB.registros.push({ partido_id: p.id, jugador_id: j.id, dispositivo: disp, equipo: equipo || '', accion, creado: new Date().toISOString() });
      }).catch(() => {}),
      sesion: () => ok(logueado ? { email: 'demo@ejemplo.com', admin: true, mio: 'demo', multi: true, dueno: true } : null),
      duenoGrupos: () => ok(JSON.parse(JSON.stringify(DUENO))),
      diasPrueba: () => ok(DIAS_PRUEBA_DEMO.n),
      duenoDiasPrueba: (n) => { DIAS_PRUEBA_DEMO.n = n; return ok(); },
      duenoExtender: (id, dias) => { const g = DUENO.find((x) => x.id === id); if (g) { const base = Math.max(Date.now(), g.prueba_hasta ? new Date(g.prueba_hasta).getTime() : 0); g.prueba_hasta = new Date(base + dias * 864e5).toISOString(); g.en_prueba = !g.activo; } return ok(); },
      hayCambios: () => Promise.resolve(true),
      avisos: {
        clave: () => ok('demo'),
        activar: (e) => run(() => { DB.avisos = [...new Set([...(DB.avisos || []), e])]; }),
        desactivar: (e) => run(() => { DB.avisos = (DB.avisos || []).filter((x) => x !== e); }),
        estado: (e) => ok((DB.avisos || []).includes(e)),
        probar: () => run(() => { if (!(DB.avisos || []).length) throw new Error('Primero activá los avisos en este celular'); }),
      },
      contactarDueno: (tipo, texto) => { if (String(texto || '').trim().length < 3) return Promise.reject(new Error('Escribí tu mensaje')); MSJ.unshift({ id: Date.now(), tipo, texto: String(texto).trim(), creado: new Date().toISOString(), leido: false, email: 'demo@ejemplo.com', grupo: 'Fútbol del barrio', slug: 'demo', mio: true }); return ok(); },
      misMensajesDueno: () => ok(MSJ.filter((m) => m.mio).map((m) => ({ ...m }))),
      duenoMensajes: () => ok(MSJ.map((m) => ({ ...m }))),
      duenoMensajeLeido: (id, leido) => { const m = MSJ.find((x) => x.id === id); if (m) m.leido = leido !== false; return ok(); },
      duenoGrupo: (id, activo, pagado, nota) => {
        const g = DUENO.find((x) => x.id === id); if (!g) return Promise.reject(new Error('No encontré ese grupo'));
        if (activo !== null) g.activo = activo;
        if (pagado !== null) g.pagado_en = pagado ? (g.pagado_en || new Date().toISOString()) : null;
        if (nota !== undefined && nota !== null) g.nota = nota;
        if (activo === false && g.en_prueba) g.en_prueba = false;
        return ok(null);
      },
      registrarse: () => ok({ confirmar: true }),
      pagar: () => Promise.reject(new Error('En el modo demo no se cobra nada.')),
      verificarPago: () => ok(true),
      crearGrupo: (slug) => ok(slug),
      slugLibre: () => ok(true),
      entrar(email, pass) {
        if (!email || !pass) return Promise.reject(new Error('Completá mail y contraseña'));
        logueado = true; try { localStorage.setItem(KEY + '-s', '1'); } catch (e) {}
        return this.sesion();
      },
      salir() { logueado = false; try { localStorage.removeItem(KEY + '-s'); } catch (e) {} return ok(); },
      recuperarClave: (email) => (email ? ok() : Promise.reject(new Error('Escribí tu mail'))),
      nuevaClave(pass) { if (!pass || pass.length < 6) return Promise.reject(new Error('La contraseña tiene que tener al menos 6 caracteres.')); logueado = true; try { localStorage.setItem(KEY + '-s', '1'); } catch (e) {} return this.sesion(); },
      alRecuperar() {},
      reiniciar() { semilla(); completar(); save(); return ok(); },
      subirEscudo: (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('No se pudo leer la imagen')); r.readAsDataURL(blob); }),
      subirFoto: (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(new Error('No se pudo leer la foto')); r.readAsDataURL(blob); }),
      admin: {
        nuevo: (fecha, hora) => adm(() => { const c = DB.config; const p = { id: ++DB.seq, modo: c.modo === 'convocatoria' ? 'convocatoria' : 'amigos', fecha, hora: hora || c.hora, lugar: c.lugar, direccion: c.direccion, maps_url: c.maps_url, foto_url: c.foto_url, comida_nota: '', cupo: c.cupo, precio: c.precio, estado: 'abierto', equipos: null }; DB.partidos.push(p); return p.id; }),
        editar: (pid, d) => adm(() => { const p = part(pid); Object.keys(d).forEach((k) => { if (d[k] !== undefined && d[k] !== null) p[k] = d[k]; }); reacomodar(pid); }),
        cancelar: (pid, c) => adm(() => { part(pid).estado = c ? 'cancelado' : 'abierto'; }),
        agregar: (pid, n) => adm(() => inscribir(pid, jugadorPorNombre(n), null)),
        bajar: (pid, j) => adm(() => { if (insDe(pid, j)) dejar(pid, j); }),
        volver: (pid, j) => adm(() => {
          const i = insDe(pid, j); if (!i) return;
          if (i.estado === 'bajado') { const k = DB.bajas.map((b) => b.partido_id === pid && b.jugador_id === j).lastIndexOf(true); if (k >= 0) DB.bajas.splice(k, 1); }
          if (i.estado === 'bajado' || i.estado === 'no_va') inscribir(pid, j, null);
        }),
        quitar: (pid, j) => adm(() => { DB.ins = DB.ins.filter((x) => !(x.partido_id === pid && x.jugador_id === j)); reacomodar(pid); }),
        pago: (pid, j, v) => adm(() => { const i = insDe(pid, j); if (i) i.pago = v; }),
        sortear: (pid) => adm(() => sortearI(pid)),
        borrarEquipos: (pid) => adm(() => { part(pid).equipos = null; }),
        linkJugador: (j) => adm(() => DB.claves[j] || (DB.claves[j] = nuevaClave())),
        mvpFoto: (pid, url) => adm(() => { part(pid).mvp_foto = url || ''; }),
        regalo: () => adm(() => regAdmin()),
        regaloNuevo: (titulo, hasta) => adm(() => {
          const c = regDB(); if (!hasta || hasta <= isoL(new Date())) throw new Error('Elegí hasta qué día se puede abrir');
          Object.assign(c, { regalo_n: c.regalo_n + 1, regalo_titulo: (titulo || '').trim().slice(0, 40) || 'Regalo de Navidad', regalo_hasta: hasta, regalo_listo: false });
          return regAdmin();
        }),
        regaloGuardar: (d) => adm(() => {
          const c = regDB(); if (!c.regalo_n) throw new Error('Primero prepará un regalo');
          if (d.listo && !DB.regalos.some((r) => r.campana === c.regalo_n)) throw new Error('Subí al menos una imagen antes de entregarlo');
          if (d.titulo) c.regalo_titulo = d.titulo.trim().slice(0, 40) || c.regalo_titulo;
          if (d.hasta) c.regalo_hasta = d.hasta;
          if (d.listo != null) c.regalo_listo = !!d.listo;
          if (d.mensajes) c.regalo_mensajes = d.mensajes.map((m) => m.trim().slice(0, 120)).filter(Boolean);
          return regAdmin();
        }),
        regaloSubir: (img) => adm(() => {
          const c = regDB(); if (!c.regalo_n) throw new Error('Primero prepará un regalo');
          if (!/^data:image\/jpeg;base64,/.test(img || '')) throw new Error('Esa imagen no se puede usar');
          if (DB.regalos.filter((r) => r.campana === c.regalo_n).length >= 30) throw new Error('Podés subir hasta 30 imágenes');
          const id = ++DB.seq; DB.regalos.push({ id, campana: c.regalo_n, imagen: img }); return id;
        }),
        regaloBorrar: (id) => adm(() => { regDB(); DB.regalos = DB.regalos.filter((r) => r.id !== id); DB.regalosAb.forEach((a) => { if (a.regalo_id === id) a.regalo_id = null; }); }),
        charla: (pid, c) => adm(() => { part(pid).charla_cerrada = !!c; }),
        fotoJugador: (jid, url) => adm(() => { const j = DB.jugadores.find((x) => x.id === jid); if (!j) throw new Error('No se encontró el jugador'); j.foto = url || ''; }),
        mvpCerrar: (pid, c) => adm(() => { const p = part(pid); p.mvp_hasta = window.tsAR(window.ahoraAR() + (c ? 0 : 24 * 3600000)); }),
        estado: (pid, e) => adm(() => { const p = part(pid); p.comida_sigue = null; if (e === 'suspendido') p.estado = 'cancelado'; else { p.estado = 'abierto'; p.juego = e; } }),
        sugLeida: (id, l) => adm(() => { const s = DB.sugerencias.find((x) => x.id === id); if (s) s.leida = l; }),
        responderSug: (id, t) => adm(() => { const s = DB.sugerencias.find((x) => x.id === id); if (!s) throw new Error('No se encontró la sugerencia'); const v = String(t || '').trim().slice(0, 500); s.respuesta = v; s.respondida = v ? new Date().toISOString() : null; s.leida = true; }),
        ajustarStats: (j, aj) => adm(() => { DB.ajustes = DB.ajustes || {}; if (!aj.j && !aj.g && !aj.p) delete DB.ajustes[j]; else DB.ajustes[j] = { jugados: aj.j, ganados: aj.g, perdidos: aj.p }; }),
        reiniciarStats: () => adm(() => { const c = { desde: DB.config.stats_desde || null, ajustes: Object.entries(DB.ajustes || {}).map(([k, v]) => ({ jugador_id: +k, ...v })) }; const h = window.hoyAR(), yaJugo = DB.partidos.some((p) => p.fecha === h && p.estado !== 'cancelado' && window.terminado(p)); DB.config.stats_desde = yaJugo ? new Date(Date.parse(h + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10) : h; DB.ajustes = {}; return c; }),
        restaurarStats: (c) => adm(() => { DB.config.stats_desde = c.desde || null; if (Array.isArray(c.ajustes)) { DB.ajustes = {}; c.ajustes.forEach((x) => { if (DB.jugadores.some((j) => j.id === x.jugador_id)) DB.ajustes[x.jugador_id] = { jugados: +x.jugados, ganados: +x.ganados, perdidos: +x.perdidos }; }); } }),
        borrarCelular: (d) => adm(() => { delete DB.celulares[d]; DB.registros = (DB.registros || []).filter((r) => r.dispositivo !== d); }),
        reasignarBorrado: (viejo, j) => adm(() => {
          if (DB.jugadores.some((x) => x.id === viejo)) throw new Error('Ese jugador no está borrado');
          let n = 0;
          DB.partidos.forEach((p) => {
            if (!p.equipos || !(p.equipos.a.includes(viejo) || p.equipos.b.includes(viejo))) return;
            if (p.equipos.a.includes(j) || p.equipos.b.includes(j)) throw new Error('Ese jugador ya estaba en uno de esos partidos. Elegí a otro.');
            const a = [...new Set(p.equipos.a.map((x) => (x === viejo ? j : x)))], b = [...new Set(p.equipos.b.map((x) => (x === viejo ? j : x)))].filter((x) => !a.includes(x));
            p.equipos = { a, b }; n++;
            if (p.estado !== 'cancelado') { const i = DB.ins.find((x) => x.partido_id === p.id && x.jugador_id === j); if (i) i.estado = 'anotado'; else DB.ins.push({ partido_id: p.id, jugador_id: j, estado: 'anotado', pago: false, creado: new Date().toISOString() }); }
          });
          if (!n) throw new Error('No se encontró ese jugador borrado en los equipos');
          return n;
        }),
        borrarJugador: (j) => adm(() => { const x = DB.jugadores.find((y) => y.id === j); if (!x) throw new Error('Ese nombre ya no existe'); x.archivado = true; }),
        restaurarJugador: (j) => adm(() => { const x = DB.jugadores.find((y) => y.id === j); if (!x) throw new Error('Ese nombre ya no existe'); x.archivado = false; }),
        sugBorrar: (id) => adm(() => { DB.sugerencias = DB.sugerencias.filter((x) => x.id !== id); }),
        tercerSigue: (pid, s) => adm(() => { const p = part(pid); if (p.estado !== 'cancelado') throw new Error('Primero suspendé el partido'); p.comida_sigue = s; }),
        resultado: (pid, r) => adm(() => { const p = part(pid); if (r && !p.equipos) throw new Error('Primero tienen que estar armados los equipos'); p.resultado = r || null; }),
        resultadoConv: (pid, r, gf, gc) => adm(() => {
          const p = part(pid), g = gf != null && gc != null ? (gf > gc ? 'ganamos' : gf < gc ? 'perdimos' : 'empate') : null, v = r || g;
          if (g && v !== g) throw new Error('Los goles no coinciden con el resultado');
          p.resultado = v || null; p.goles_favor = v ? gf ?? null : null; p.goles_contra = v ? gc ?? null : null;
        }),
        posiciones: (j, pos) => adm(() => { DB.pos = DB.pos || {}; DB.pos[j] = [...new Set(pos)]; }),
        titular: (pid, sale, entra) => adm(() => {
          const I = DB.ins.filter((i) => i.partido_id === pid), s = I.find((i) => i.jugador_id === sale && i.estado === 'anotado'), e = I.find((i) => i.jugador_id === entra && i.estado === 'suplente');
          if (!s || !e) throw new Error('No se pudo hacer el cambio');
          const primero = I.filter((i) => i.estado === 'suplente').map((i) => i.creado).sort()[0];
          const cs = s.creado; s.estado = 'suplente'; s.pago = false; s.creado = new Date(new Date(primero).getTime() - 1000).toISOString();
          e.estado = 'anotado'; e.creado = cs;
          const p = part(pid); if (p.equipos) p.equipos = { a: p.equipos.a.map((x) => (x === sale ? entra : x)), b: p.equipos.b.map((x) => (x === sale ? entra : x)) };
        }),
        cambiar: (pid, j) => adm(() => {
          const e = part(pid).equipos; if (!e) return;
          if (e.a.includes(j)) { e.a = e.a.filter((x) => x !== j); e.b.push(j); }
          else if (e.b.includes(j)) { e.b = e.b.filter((x) => x !== j); e.a.push(j); }
        }),
        comida: (pid, nombre, j, si) => adm(() => { if (si) sumarComida(pid, jugadorPorNombre(nombre), null); else DB.comida = DB.comida.filter((c) => !(c.partido_id === pid && c.jugador_id === j)); }),
        liberar: (j) => adm(() => { delete DB.claves[j]; }),
        nombreCelular: (disp, etiqueta, jugadorId) => adm(() => { DB.celulares[disp] = { etiqueta: etiqueta || '', jugador_id: jugadorId || null }; }),
        renombrar: (jid, nuevo) => adm(() => {
          const n = String(nuevo || '').trim().replace(/\s+/g, ' ');
          if (n.length < 2 || n.length > 30) throw new Error('Poné un nombre de 2 a 30 letras');
          const yo = DB.jugadores.find((j) => j.id === jid); if (!yo) throw new Error('Ese jugador ya no existe');
          const otro = DB.jugadores.find((j) => j.id !== jid && j.nombre.toLowerCase() === n.toLowerCase());
          if (!otro) { yo.nombre = n; return 'renombrado'; }
          const orden = ['anotado', 'suplente', 'bajado', 'no_va'];
          DB.ins.filter((i) => i.jugador_id === jid).forEach((i) => {
            const t = DB.ins.find((x) => x.partido_id === i.partido_id && x.jugador_id === otro.id);
            if (t) { if (orden.indexOf(i.estado) < orden.indexOf(t.estado)) t.estado = i.estado; t.pago = t.pago || i.pago; i.borrar = true; }
            else i.jugador_id = otro.id;
          });
          DB.ins = DB.ins.filter((i) => !i.borrar);
          DB.ins.forEach((i) => { if (i.invitado_por === jid) i.invitado_por = otro.id; if (i.invitado_por === i.jugador_id) i.invitado_por = null; });
          DB.comida = DB.comida.filter((c) => !(c.jugador_id === jid && DB.comida.some((o) => o.partido_id === c.partido_id && o.jugador_id === otro.id)));
          DB.comida.forEach((c) => { if (c.jugador_id === jid) c.jugador_id = otro.id; if (c.invitado_por === jid) c.invitado_por = otro.id; });
          DB.bajas.forEach((b) => { if (b.jugador_id === jid) b.jugador_id = otro.id; });
          DB.registros.forEach((r) => { if (r.jugador_id === jid) r.jugador_id = otro.id; });
          Object.values(DB.celulares).forEach((c) => { if (c.jugador_id === jid) c.jugador_id = otro.id; });
          DB.partidos.forEach((p) => { if (!p.equipos) return; const f = (arr) => [...new Set(arr.map((x) => (x === jid ? otro.id : x)))]; p.equipos.a = f(p.equipos.a); p.equipos.b = f(p.equipos.b).filter((x) => !p.equipos.a.includes(x)); });
          delete DB.claves[jid];
          DB.jugadores = DB.jugadores.filter((j) => j.id !== jid);
          const act = actual(); if (act) reacomodar(act.id);
          return 'unido';
        }),
        division: (pid, entre, monto) => adm(() => { const p = part(pid); p.dividir_entre = entre || null; p.monto_cada = monto == null ? null : monto; }),
        perfil: (jid, nac, clubes) => adm(() => {
          if (!DB.jugadores.find((j) => j.id === jid)) throw new Error('No encontré ese jugador');
          DB.perfiles = DB.perfiles || {}; DB.perfiles[jid] = { nacimiento: nac || null, clubes: (clubes || []).slice(0, 3), actualizado: new Date().toISOString() };
        }),
        config: (c) => adm(() => { Object.assign(DB.config, c); }),
        convocar: (pid, j, rol) => adm(() => {
          const p = part(pid); if (!p) throw new Error('No hay partido');
          const i = insDe(pid, j);
          if (rol === 'no') { DB.ins = DB.ins.filter((x) => !(x.partido_id === pid && x.jugador_id === j)); return; }
          if (rol === 'titular' && DB.ins.filter((x) => x.partido_id === pid && x.estado === 'anotado' && x.jugador_id !== j).length >= p.cupo) throw new Error('Ya tenés ' + p.cupo + ' titulares. Pasá uno a suplente primero.');
          const e = rol === 'titular' ? 'anotado' : 'suplente';
          if (i) i.estado = e; else DB.ins.push({ partido_id: pid, jugador_id: j, estado: e, pago: false, creado: sello(), invitado_por: null });
        }),
        plantelAgregar: (n) => adm(() => { const id = jugadorPorNombre(n); DB.config.plantel_fuera = (DB.config.plantel_fuera || []).filter((x) => x !== id); return id; }),
        formacion: (pid, f) => adm(() => { const p = part(pid); if (!p) throw new Error('No hay partido'); p.formacion = JSON.parse(JSON.stringify(f || {})); })
      }
    };
  };
})();
