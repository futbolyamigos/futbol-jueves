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
