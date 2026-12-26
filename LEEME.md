# Fútbol de los jueves

Página para que el grupo se anote con un link, y panel del organizador para manejar todo.

- **Link de los jugadores:** responden Voy / No voy / Me bajo, suman amigos (aparecen como "amigo de..."), se anotan al tercer tiempo (comer y tomar después) y ven el lugar con foto y ubicación, la lista, los equipos, cuánto paga cada uno y las estadísticas.
- Cada nombre queda atado al celular con el que respondió: nadie puede bajar a otro. Si alguien cambia de celular, lo liberás en Ajustes > Cambio de celular.
- **Panel del organizador:** el mismo link terminado en `#admin`, con mail y contraseña. Se instala en el celular como app.

## Puesta en marcha (una sola vez, unos 10 minutos)

### 1. Base de datos en Supabase (gratis)
1. Entrá a supabase.com, creá una cuenta y tocá **New project**. Nombre: `futbol-jueves`. Región: São Paulo. Guardá la contraseña de la base de datos en algún lado.
2. En el menú, **SQL Editor** → **New query**. Pegá todo el contenido de `schema.sql` y tocá **Run**.
3. **Authentication** → **Users** → **Add user** → **Create new user**. Poné tu mail y una contraseña, y marcá **Auto Confirm User**.
4. **Authentication** → **Sign In / Providers**: desactivá **Allow new users to sign up**, así nadie más puede crearse un usuario.
5. Volvé a **SQL Editor** y ejecutá esta línea con tu mail:
   ```sql
   insert into admins select id from auth.users where email = 'TU_MAIL@gmail.com';
   ```
   El mismo archivo crea el lugar para guardar las fotos de la cancha (Storage > fotos).
6. **Settings** → **API Keys**: copiá la **Publishable key** (`sb_publishable_...`). La **Project URL** está en el botón **Connect** o en **Settings** → **Data API**. Pegalas en `config.js`. Las dos son públicas: la seguridad la ponen las reglas de la base.

### 2. Página en GitHub Pages (gratis)
1. Subí todos estos archivos a un repositorio, por ejemplo `futbol-jueves`.
2. En el repositorio: **Settings** → **Pages** → **Deploy from a branch** → rama `main`, carpeta `/ (root)` → **Save**.
3. A los minutos queda en `https://futbolyamigos.github.io/futbol-jueves/`.

### 3. En tu celular
1. Abrí `https://futbolyamigos.github.io/futbol-jueves/#admin` en Chrome y entrá con tu mail.
2. Menú de Chrome (⋮) → **Agregar a la pantalla principal**. Queda como app.

## Antes del primer partido
Ya viene cargado: cancha $95.000, cupo 14 (7 contra 7) y alias nachomema.mp, así que cada uno transfiere $6.800. En **Ajustes** cargá el lugar, la dirección, el link de Google Maps (opcional), la foto de la cancha, la hora, el cupo, el precio y tu alias.

## Cómo se usa cada semana
1. En **Partido** tocá **Abrir anotación** (viene con el jueves que sigue).
2. **Mandar link por WhatsApp** al grupo.
3. Cuando se llena el cupo, los equipos se arman solos al azar. Si querés, **Sortear de nuevo** o tocá un jugador para cambiarlo de equipo.
4. Si alguien te avisa que se baja, tocá **Se bajó**: queda en sus estadísticas y entra el primer suplente en su equipo.
5. Marcá quién pagó y **Mandar equipos por WhatsApp**.

## Cuentas del tercer tiempo
En la tarjeta del tercer tiempo cualquiera carga quién puso plata, cuánto y en qué. La app suma todo, lo divide entre los que se quedan (redondeado a la centena) y muestra quién le pasa cuánto a quién. También se puede sumar a alguien que no se anotó. Queda abierto hasta 2 días después del partido. Cada gasto lo puede borrar quien lo cargó o vos.

## ¿Se juega?
En tu panel, la tarjeta **¿Se juega?** cambia el cartel grande del recuadro: SE JUEGA, CONSULTANDO A LA CANCHA SI SE JUEGA o SUSPENDIDO. Si lo suspendés, desde la misma tarjeta lo volvés a activar. Al suspender aparece **¿Y el tercer tiempo?**: elegí **Sigue en pie** (se pueden seguir anotando para comer y cargar gastos) o **También se suspende**. Hasta que elijas, los jugadores ven "a confirmar". Con **📣 Compartir estado** mandás una imagen al grupo.

## Precio de la cancha
En tu panel, en la tarjeta **La cancha**, cambiás el precio con **Precio de la cancha $ … Cambiar**. Se recalcula lo que paga cada uno al instante y queda guardado para los próximos partidos.

## Encuestas
En la página de jugadores (y en tu panel) hay una tarjeta **📊 Encuestas**. Cualquiera arma una con **➕ Nueva encuesta** (hay ideas rápidas: qué comemos, qué día, a qué hora, sí/no) y hasta 8 opciones. Se vota tocando una opción: un voto por celular, que se puede cambiar. Se ve quién votó cada cosa. **📲 Mandar al grupo** la manda por WhatsApp con el link. Quien la creó y vos pueden cerrarla, reabrirla o borrarla.

## Sugerencias
Al final de la página de jugadores hay un buzón **💡 Sugerencias**. Lo que escriben solo te llega a vos: lo ves en tu panel, pestaña **Estadísticas**, y en la pestaña Partido aparece un aviso cuando hay nuevas.

## Pago de la cancha
Los jugadores transfieren al alias y tocan **✅ Ya transferí**. En la lista les aparece "⏳ Avisó que pagó" y en tu panel un aviso naranja arriba. Fijate en Mercado Pago y tocá **✅ Confirmar pago** en la lista: ahí queda "Pagó". (Mercado Pago no avisa solo las transferencias al alias, por eso la confirmación es tuya.)

## Borrar datos
- **Celular:** en la lista, "Editar celular" > **🗑️ Borrar datos de este celular** borra su nombre, a quién pertenece y desde dónde se anotó. Ese celular puede anotarse de nuevo.
- **Nombres:** en Ajustes > **Borrar nombres** borrás un nombre inventado con sus partidos y estadísticas. Si es la misma persona, mejor unila con "Corregir nombres".
- **Sugerencias:** cada una muestra desde qué celular la mandaron y avisa si firmaron con otro nombre.

## Editar estadísticas
En tu panel, pestaña **Estadísticas** > **✏️ Editar estadísticas**: elegís un jugador y ponés cuántos jugó, ganó y perdió. **Reiniciar estadísticas** pone todo en cero y cuenta desde hoy (no borra nada). Casi todo lo que hacés en el panel tiene **Deshacer** en el cartel de abajo durante 10 segundos.

## ¿Se jugó?
Cuando ya pasó la hora del partido, la tarjeta **¿Se jugó?** te deja marcar que al final no se jugó, así no cuenta en las estadísticas.

## Varios grupos (actualización 12)
La app ya maneja varios grupos con una sola base de datos. Cada grupo tiene sus propios jugadores, partidos, celulares, estadísticas, encuestas, sugerencias y ajustes, y nadie ve los datos de otro grupo.
- **Tu grupo** se llama `jueves` y sigue andando con el link de siempre, sin nada al final.
- **Un organizador nuevo** entra a `…/futbol-jueves/#admin`, toca **Creá tu cuenta**, confirma el mail, entra y arma su grupo (nombre y link). Su link queda `…/futbol-jueves/?g=su-link`.
- **Un mail = un grupo.**
- En Supabase, **Authentication → Sign In / Providers → Email** tiene que estar activado (lo está por defecto) para que se puedan registrar.
- Cada vez que corras una actualización nueva de la base, al final va `select arreglar_duenos();` (ya viene incluido).

## Cobro con Mercado Pago (actualización 15)
Los grupos nuevos arrancan **sin activar**. El organizador ve la pantalla "Activá tu grupo" ($20.000, pago único, un grupo por mail) y paga con Mercado Pago. Cuando el pago queda aprobado, el grupo se activa solo y aparece como "Pagó" en el panel del dueño. Mientras no paga, sus jugadores ven "Este grupo todavía no está activo".

Las dos funciones de Supabase están en la carpeta `supabase-funciones`:
- `pagar-grupo`: arma el pago y revisa si ya pagó.
- `aviso-mp`: recibe el aviso de Mercado Pago (tiene que tener **Verify JWT desactivado**).

Secretos en Supabase → Edge Functions → Secrets:
- `MP_ACCESS_TOKEN` (obligatorio): Access Token de producción de la aplicación de Mercado Pago.
- `PRECIO_GRUPO` (opcional): para probar con un monto chico. Si no está, cobra 20000.

Cada pago se revisa directamente con Mercado Pago antes de activar el grupo. Si se devuelve la plata o hay contracargo, el grupo vuelve a quedar sin activar.

## Avisos al celular (actualización 27)
Al organizador le llega una notificación al celular cuando un jugador avisa que le transfirió o le manda una sugerencia. Al dueño de la app (la cuenta que está en `admins`) también le llega cuando otro organizador le escribe desde el recuadro de contacto o cuando pagan un grupo.

Para que funcione:
1. Corré `actualizacion-27.sql` en Supabase → SQL Editor.
2. En Supabase → Edge Functions creá una función nueva llamada **avisar** y pegá `supabase-funciones/avisar/index.ts`. Tiene que tener **Verify JWT desactivado** (los jugadores la llaman sin cuenta). **No hace falta cargar ningún secreto**: la primera vez crea sus propias claves y las guarda en la base, donde solo ella las puede leer.
3. Volvé a pegar `aviso-mp` y `pagar-grupo` (ahora avisan cuando pagan un grupo).
4. Cada organizador entra a **Ajustes → 🔔 Avisos al celular → Activar** y toca **Permitir**. Con **🔔 Probar** se ve si llega.

En iPhone los avisos funcionan solo con la app agregada a la pantalla de inicio (Compartir → Agregar a inicio, iOS 16.4 o más nuevo). En la APK de Android, si el botón no anda, generala de nuevo en PWABuilder con las notificaciones activadas.

## Menos carga para el servidor (actualización 28)
Antes, con la app abierta, cada celular le pedía todo a la base cada 20 segundos (unas 20 consultas por vez). Ahora:
- Todo lo que necesita la pantalla viene en **un solo pedido** (`cargar_todo`), con los mismos permisos de antes: cada uno ve exactamente lo mismo.
- Cada grupo tiene un **número de cambios** que sube cuando alguien toca algo. Cada 60 segundos la app pregunta ese número (un pedido mínimo) y recarga solo si cambió. Igual recarga todo cada 5 minutos y al volver a la app.

Corré `actualizacion-28.sql` en Supabase → SQL Editor. Si todavía no la corriste, la app sigue andando como antes.

## Panel del dueño (actualización 14)
Si entrás como organizador con tu cuenta (la que está en `admins`), aparece la pestaña **Dueño**. Ahí ves todos los grupos, el mail de quien lo creó, cuántos jugadores y partidos tiene y si pagó. Podés **marcar pagado**, **quitar el pago** y **desactivar** o **activar** un grupo. Cuando se conecte Mercado Pago, el pago se va a marcar solo.

## Colores de la app
En **Ajustes → Colores de la app** cada organizador elige entre 6 opciones: verde agua (el original), azul a celeste, rojo a blanco, negro y gris (con detalles en verde), celeste a blanco y rosa a violeta. Los ven todos los de su grupo, y también las imágenes que se comparten por WhatsApp.

## Clima
El recuadro de arriba muestra el pronóstico del día del partido a la hora en que se juega (Open-Meteo, gratis y sin clave). Aparece cuando faltan menos de dos semanas. Cuando el partido ya pasó o se suspendió, muestra el clima del próximo jueves a la hora de siempre. Si el link de Google Maps de la cancha trae coordenadas, usa esas; si no, usa Córdoba. La página de jugadores y tu panel (tarjeta **¿Se juega?**) muestran el clima hora por hora y, si hay 50% o más de lluvia, un aviso con un botón para pasar a "Consultando a la cancha".

## Resultado
Al terminar el partido, en tu panel tocá en la tarjeta **Resultado** quién ganó (Pecheras, Sin pechera o Empate). A cada integrante se le suma un partido ganado o perdido en las estadísticas. El empate no suma a ninguno.

## Si falta alguno
En la tarjeta **La cancha** de tu panel cambiás entre cuántos se divide (− / +) o ponés un monto fijo por persona. Todos ven el monto nuevo en el link.

## Control de celulares
- Desde cada celular se anota una sola persona por partido, y puede sumar un solo amigo. Si alguien trae más, lo agregás vos desde tu panel.
- En tu panel, debajo de cada nombre ves desde qué celular se anotó (modelo y un código). Con "Ponerle nombre" le agregás, por ejemplo, el número de teléfono, y queda guardado para los próximos partidos. Si alguien borra los datos del navegador o usa modo incógnito, el celular aparece con otro código: lo vas a notar porque se repite el modelo.

## Tercer tiempo sin jugar
El que no juega pero va a comer pone su nombre en la tarjeta del tercer tiempo y toca "Me quedo a comer y tomar".

## Bueno saber
- Si se anota con un nombre mal escrito, usá **Quitar**: lo saca sin contarlo como baja.
- En el plan gratis, Supabase puede pausar el proyecto si pasa una semana sin que nadie entre. Se reactiva desde su panel con un botón.
- Para cambiar cupo, precio u horario de un partido ya abierto: **Editar partido**. Para los próximos: **Ajustes**.

## Actualización 31: cierre de la votación del MVP
- La votación del MVP se cierra sola 24 horas después de que empieza el partido, o apenas votan todos los que jugaron.
- El organizador ve quién votó, quién falta y a quién votó cada uno; puede cerrarla antes o reabrirla por 24 horas más.
- Botones para mandar al grupo la imagen del MVP (o el resultado como texto).
- Correr `actualizacion-31.sql` en Supabase (SQL Editor). Se puede correr más de una vez.

## Actualización 32: el celular de los que anota el organizador
- El jugador que anotó el organizador elige su nombre en la tarjeta del MVP y vota; su celular queda a su nombre.
- El organizador puede mandarle a cada jugador un link personal (desde "Faltan votar" en el MVP o desde Ajustes → Cambio de celular). Al abrirlo, ese celular queda a su nombre.
- El link del grupo siempre lleva el código (?g=...), aunque el organizador entre por la dirección sola.
- Correr `actualizacion-32.sql` en Supabase (después de la 31). Se puede correr más de una vez.

## Actualización 33: foto del MVP y MVP del partido anterior
- El organizador le pone una foto al MVP; sale en la tarjeta y en la imagen para el grupo.
- Al abrir el partido siguiente, queda la tarjeta "MVP del partido anterior" con los botones para mandarlo.
- Correr `actualizacion-33.sql` en Supabase (después de la 31). Se puede correr más de una vez.

## Actualización 34: varios amigos y respuestas a sugerencias
- Desde un celular se pueden sumar hasta 5 amigos por partido.
- El organizador responde cada sugerencia; el jugador ve la respuesta (y un aviso) cuando vuelve a entrar.
- El perfil (equipos y fecha de nacimiento) se trae siempre de lo guardado, aunque el jugador entre desde otro navegador.
- Íconos de notificación: `badge-96.png` (silueta blanca para la barra de Android) e íconos `monochrome` en el manifest.
- Correr `actualizacion-34.sql` en Supabase (después de la 33). Se puede correr más de una vez.

## Actualización 35: jugadores borrados y votos del MVP privados
- En el historial, los jugadores borrados aparecen como "Jugador borrado". El organizador los toca y elige quién era: se le suman esos partidos, victorias y derrotas.
- Los votos del MVP: a quién votó cada uno lo ve solo el organizador (y cada uno su propio voto). La tabla mvp_votos ya no se puede leer desde el link.
- Correr `actualizacion-35.sql` en Supabase (después de la 34). Se puede correr más de una vez.

## Actualización 36: privacidad, archivados, tercer tiempo y resumen del año
- Desde el link se ve la edad y el día del cumpleaños; la fecha completa solo la ven el organizador y el propio jugador. La tabla perfiles ya no se lee directo.
- "Borrar" un jugador ahora lo archiva (columna jugadores.archivado): sale de las listas, pero no se pierde nada. Se restaura desde Ajustes.
- Tercer tiempo: desde el link solo nombres del grupo (exigir_del_grupo).
- resumen_anio(anio, dispositivo): los números del año para el resumen tipo Wrapped.
- Pestaña Partido más corta: encuestas y sugerencias plegadas, MVP cerrado compacto, clima de una hora, cumpleaños de la semana y calendario en Perfil.
- Función avisar: las notificaciones de sugerencias llevan al buzón (?ir=buzon). Hay que volver a publicar supabase-funciones/avisar/index.ts.
- Correr `actualizacion-36.sql` en Supabase (después de la 35). Se puede correr más de una vez.

## Actualización 37: resumen del año con empates
- Si varios empatan en el primer puesto (asistencia, MVP o victorias), el resumen los muestra a todos en grande, aunque sean más de 5.
- Correr `actualizacion-37.sql` en Supabase (después de la 36). Se puede correr más de una vez.

## Actualización 38: el resumen cuenta apenas se carga el resultado
- Un partido cuenta para el resumen del año apenas se carga quién ganó (antes había que esperar a que terminara el horario).
- resumen_rango(desde, hasta, dispositivo): los números para cualquier período; resumen_anio() la usa.
- En la app, el resumen del año está disponible del 20 al 31 de diciembre: arriba de Partido para todos y en Estadísticas.
- Correr `actualizacion-38.sql` en Supabase (después de la 37). Se puede correr más de una vez.

## Actualización 39: charla del partido y tarjetas del grupo
- Charla del partido: antes ("Agitá el partido") y después ("Comentá el partido"). Comentan los del grupo; el organizador borra y cierra. Queda en el historial.
- Avisos de la charla: al organizador (con sus avisos activados) y a los jugadores que tocan "Avisarme cuando comenten". Hay que volver a desplegar la función `avisar`.
- Tarjetas: un sobre en el primer partido y después cada 5. El sorteo lo hace la base (abrir_sobre). Las tarjetas raras se desbloquean con los partidos jugados.
- Fotos de las tarjetas: carpeta pública `tarjetas` (solo JPG de hasta 400 KB). El jugador pone la suya; el organizador puede poner la de cualquiera.
- Correr `actualizacion-39.sql` en Supabase (después de la 38). Se puede correr más de una vez.

## Actualización 40: convocatoria de equipo y grupos dados de baja
- Convocatoria: nombre y escudo del equipo (config.equipo, config.escudo), tipo de partido (amistoso / torneo con nombre e instancia) y "que los jugadores se anoten solos" (config.conv_abierta). Si está cerrada, un trigger en inscripciones no deja anotarse solo.
- Dueño de la app: "Habilitar gratis" (activa sin pago) y "Dar de baja" (desactiva y marca la nota 'baja'). El organizador de un grupo dado de baja ve que está pausado y no le aparece el pago.
- Correr `actualizacion-40.sql` en Supabase (después de la 39). Se puede correr más de una vez.

## Actualización 41: el MVP sigue abierto aunque abras el próximo partido
- Si abrís el partido siguiente (o cambiás de modo y abrís uno nuevo) antes de que cierre la votación del MVP del último, se sigue votando ese partido hasta que cierre (`mvp_previo`, y `cargar_todo` devuelve `mvpPrevio`).
- En "MVP del partido anterior", el organizador puede reabrir la votación por 24 horas (partidos de hasta 3 días atrás).
- Correr `actualizacion-41.sql` en Supabase (después de la 40). Se puede correr más de una vez.

## Diseño por sectores de color (sin cambios en la base)
- De entrada los recuadros van con color (degradado por sector). En Perfil → Apariencia → Recuadros, cada uno puede elegir "Fondo simple": el fondo de siempre, con el color del sector en títulos, íconos y botones. Colores: el partido usa el color del grupo; la plata ámbar, la previa (charla y encuestas) violeta, después del partido (MVP) dorado, el tercer tiempo naranja, el clima azul, la formación verde, el grupo (cumpleaños y sugerencias) rosa; los avisos de arriba van con degradado.
- Pantalla del jugador ordenada como el diseño minimalista: sectores "El partido" (o "La convocatoria"), "La plata", "La previa", "Después del partido" y "El grupo". Cada sección es una fila chica con ícono, título y un dato (por ejemplo "11 de 14", "3 mensajes", "Votá", "Falta pagar") que se abre al tocarla. Las filas recuerdan si estaban abiertas al cambiar de pestaña, y los avisos de arriba abren la fila a la que llevan. El formulario para anotarse sigue arriba de todo hasta que te anotás; después pasa a la fila "Tu lugar y el pago".
- La fecha del partido va adentro del cuadro principal, con un mini calendario.
- En la lista, los convocados, el MVP y la formación se ve la foto de la tarjeta de cada uno con el escudo de su equipo (sin foto, el escudo). Tocándola se ve en grande; el escudo del equipo de arriba también.
- La plata es una fila chica (el organizador tiene el resto en "Precio, división y alias").
- El organizador ve un renglón por jugador; tocándolo se abre su menú desde abajo con todas las opciones.
- La foto de las tarjetas se difumina en los cuatro bordes.

## Recuperar la contraseña del organizador
- En la pantalla para entrar hay "¿Te olvidaste la contraseña?": se escribe el mail y Supabase manda un link. Al abrirlo, la app pide la contraseña nueva y entra al panel.
- En Supabase → Authentication → URL Configuration, el "Site URL" tiene que ser https://futbolconamigos.com.ar y en "Redirect URLs" tiene que estar https://futbolconamigos.com.ar/** (si no, el link del mail no vuelve a la app).
- El mail sale con el SMTP que ya está configurado en Supabase (plantilla "Reset password").

## MVP con el diseño nuevo

- Arriba, un recuadro dorado con quién va ganando (o quién fue el MVP): su cara con el escudo, votos, equipo y edad, cuántos votaron y cuándo cierra. Si hay foto del MVP, sale grande ahí (se toca para verla entera).
- Abajo, "¿Quién fue el mejor?": cada jugador en un círculo como en la formación (foto con escudo, o escudo, o inicial), todos del mismo tamaño, con el nombre y los votos abajo. Se toca el círculo para votar; tu voto queda marcado ("Tu voto") y tocando otro lo cambiás.
- Botones "Imagen" y "Mandar al grupo" para todos cuando ya hay votos.
- La foto del MVP: el organizador la puede poner apenas empieza el partido, aunque nadie haya votado todavía. El botón está en el recuadro de arriba (ya no escondido en "Ver los votos y opciones"), y también en la página de los jugadores si el organizador entró al panel en ese celular.

## Textos siempre dentro de los recuadros

- Los nombres largos, botones y chips se parten en dos renglones en vez de salirse o cortarse (listas, cumpleaños, plantel, menú del jugador, MVP). En los círculos del MVP el nombre lleva "…" si no entra.
- El nombre en las tarjetas se achica según el largo para que entre entero.
- Los escudos solos (jugadores sin foto) van dentro de un círculo, igual que en la formación.
- Revisado a 320, 360 y 390 px de ancho, en claro y oscuro, con letra normal y con letra 20% más grande.

## Foto de la tarjeta difuminada por los cuatro lados

- Había dos reglas de estilo para la foto de la tarjeta y la vieja (que casi no difuminaba arriba) le ganaba a la nueva. Quedó una sola: la foto se funde con la tarjeta arriba, abajo y a los costados, sin ningún borde recto.
- La imagen para compartir la tarjeta usa el mismo difuminado.

## Fotos en círculo y escudos centrados

- Las fotos de los jugadores (que son más altas que anchas) se estiraban y quedaban como óvalo en las listas y en la formación. Ahora siempre se recortan en un círculo.
- Los escudos de los que no tienen foto van justo en el centro del círculo.
- En el recuadro chico de los convocados la posición dice "Medio" en vez de "Mediocampista", y la edad no se parte. Si el texto no entra (letra grande en el celular), la lista pasa a una columna.
- El escudo chiquito va en su propio circulito con borde blanco, entero dentro del círculo de la foto (abajo a la derecha, sin sobresalir) y con el escudo centrado. El escudo solo (sin foto) también es más grande dentro de su círculo, y las fotos de la lista de convocados son un poco más grandes.
- "¿Te quedás al tercer tiempo?": "Sí" y "No" (o "Ya no") son botones parejos a la derecha; en pantallas angostas pasan abajo del texto. Las palabras de los botones ya no se parten al medio.
- En la formación las fotos van sin el escudo chiquito.
- Convocados: la foto va sin el escudo chiquito encima; el escudo va al lado de la edad (pegado a ella).
- Formación: en cada línea los jugadores quedan repartidos parejo, centrados y a la misma altura (por ejemplo en 3-2-1), aunque falte alguno. La imagen para compartir la formación usa lo mismo. El organizador, al armarla, sigue viendo los lugares vacíos.

## Página info con la app de ahora

- Capturas nuevas con el diseño minimalista por colores: inicio, lista, convocatoria, convocados, formación, MVP, tercer tiempo, charla y perfil (info/pantalla-*.jpg; nueva: pantalla-convocados.jpg).
- Orden: primero cómo organizar (sección nueva "Dos formas de organizar": partido con amigos y convocatoria para amistosos o torneos), después todo lo que trae, el precio, la app y el manual. Las tarjetas y los sobres quedaron al final como "Un extra".
- MVP: para los jugadores, "Votaron X de Y" ahora cuenta bien (antes mostraba 0 porque los jugadores no ven quién votó).

## Regalo para el grupo (actualización 42)

- Correr **actualizacion-42.sql** en Supabase (SQL Editor). Ya está incluida en schema.sql para grupos nuevos.
- Organizador: Ajustes → 🎁 Regalo para el grupo. Prepara el regalo (nombre y hasta cuándo se abre), sube varias imágenes (se achican a 1280 px en JPG), escribe los mensajes (uno por renglón) y toca "Entregar el regalo". Puede avisar al grupo por WhatsApp y terminarlo antes.
- Jugador: arriba de la pestaña Partido ve "Abrí tu regalo de Navidad". Con un solo toque en el paquete (o en cualquier parte de la escena) se abre y le toca una imagen y un mensaje al azar (sorteos separados, en la base, repartidos parejo). Una sola vez. Después el paquete se va y lo puede ver 4 días en El grupo → Tu regalo, guardarlo o compartirlo.
- Las imágenes se guardan en la base (no en una carpeta pública): cada jugador recibe solo la suya. Se borran solas: a los 4 días de abierto deja de verse, y cuando el regalo termina, las imágenes que nadie está viendo se eliminan.
- Para abrirlo, el jugador tiene que haberse anotado alguna vez desde ese celular.
- Organizador: en "Lo abrieron" ve a cada jugador con la imagen y el mensaje que le tocó y cuándo lo abrió (tocando la imagen la ve grande). Para esto hay que volver a correr actualizacion-42.sql (se puede correr más de una vez).

## Estadísticas separadas: con amigos y convocatorias (actualización 43)

- Correr **actualizacion-43.sql** en Supabase (SQL Editor). Ya está en schema.sql para grupos nuevos.
- Cada partido guarda su modo (amigos o convocatoria). Los nuevos toman el modo del grupo; si el organizador cambia el modo, el partido que todavía no se jugó cambia con él. Los viejos se ordenan solos (con rival, torneo o tipo, o sin equipos en un grupo de convocatoria = convocatoria).
- Estadísticas: si el grupo jugó de los dos tipos, aparece un selector "Con amigos / Convocatorias". Con amigos: la tabla de siempre, solo con esos partidos. Convocatorias: ganados, empates, perdidos, % de puntos, goles, por torneo/amistoso, y por jugador: convocado, titular, suplente, MVP y cuántas veces fue.
- Resultado de una convocatoria: en el panel, cuando empezó el partido (y en los dos días siguientes): Ganamos / Empatamos / Perdimos y, si querés, los goles (con los goles se calcula solo).
- Los ajustes a mano de estadísticas se suman al modo actual del grupo.
