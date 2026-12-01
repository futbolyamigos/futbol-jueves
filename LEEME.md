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
3. A los minutos queda en `https://nachomema.github.io/futbol-jueves/`.

### 3. En tu celular
1. Abrí `https://nachomema.github.io/futbol-jueves/#admin` en Chrome y entrá con tu mail.
2. Menú de Chrome (⋮) → **Agregar a la pantalla principal**. Queda como app.

## Antes del primer partido
Ya viene cargado: cancha $95.000, cupo 14 (7 contra 7) y alias nachomema.mp, así que cada uno transfiere $6.800. En **Ajustes** cargá el lugar, la dirección, el link de Google Maps (opcional), la foto de la cancha, la hora, el cupo, el precio y tu alias.

## Cómo se usa cada semana
1. En **Partido** tocá **Abrir anotación** (viene con el jueves que sigue).
2. **Mandar link por WhatsApp** al grupo.
3. Cuando se llena el cupo, los equipos se arman solos al azar. Si querés, **Sortear de nuevo** o tocá un jugador para cambiarlo de equipo.
4. Si alguien te avisa que se baja, tocá **Se bajó**: queda en sus estadísticas y entra el primer suplente en su equipo.
5. Marcá quién pagó y **Mandar equipos por WhatsApp**.

## Si falta alguno
En la tarjeta **La cancha** de tu panel cambiás entre cuántos se divide (− / +) o ponés un monto fijo por persona. Todos ven el monto nuevo en el link.

## Bueno saber
- Si se anota con un nombre mal escrito, usá **Quitar**: lo saca sin contarlo como baja.
- En el plan gratis, Supabase puede pausar el proyecto si pasa una semana sin que nadie entre. Se reactiva desde su panel con un botón.
- Para cambiar cupo, precio u horario de un partido ya abierto: **Editar partido**. Para los próximos: **Ajustes**.
