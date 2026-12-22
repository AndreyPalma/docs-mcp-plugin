# TUI de mantenimiento del plugin Grounded Docs

Rama `feat/tui-mantenimiento`. Objetivo: administrar la publicación con tres opciones y todo el control automático.

## Specs

- **S1 — Estado y actualización disponible**: "Ver estado actual publicado y si hay una actualizacion disponible". La pantalla inicial muestra versión publicada (mcp.json), versión compilada (server/), última en npm, snapshot activo, tamaño de la base y estado de git. Opción 1 = detalle de estado.
- **S2 — Actualización automática con verificación**: "Al intentar actualizar a la nueva version disponible hacer todo el flujo controlado para verificar que no se rompe nada y la integridad de la base de datos se mantiene con todos los nuevos cambios de la nueva version a instalar, si hay riesgos importantes alertar y no publicar hasta verificarlo bien y se resuelvan los riesgos, si no hay riesgos pedir confirmacion para la actualizacion de la publicacion en el plugin actual". El flujo es: respaldo, compilación, ensayo de las migraciones sobre una copia, control de riesgos (integridad, claves foráneas, conteos, migraciones destructivas, migraciones ya aplicadas editadas) y solo con veredicto limpio pide confirmación y publica. Cualquier fallo restaura el repo al estado anterior y no publica nada.
- **S3 — Dashboard web**: "Dashboard Web Grounded Docs, que al entrar a esa opcion se habilite la web para administrar y se abra automaticamente en una pestaña y dejar la TUI con la confirmacion para cerrar el proceso del dashboard levantado y continuar". Levanta `server --protocol http` en :6280, espera el ping, abre la pestaña y queda esperando Enter para cerrar el proceso y volver al menú.
- **S4 — Simplicidad**: "necesito que sea mas simple el uso de la TUI, con menos opciones manuales y mas automatico todo el proceso controlado". Menú de tres opciones (estado, actualizar, dashboard) y salir. Sin submenús ni pasos manuales.

## Tasks

- **T1 · S1, S4** — Esqueleto de la TUI, menú de tres opciones y lectura de estado (versiones, snapshot, git, base). Route: inline. Commit: pendiente.
- **T2 · S2** — Flujo de actualización: respaldo, compilación, ensayo sobre copia, análisis de riesgos, confirmación, publicación y verificación. Route: inline. Commit: pendiente.
- **T3 · S3** — Dashboard web: levantar, esperar ping, abrir pestaña, esperar confirmación y cerrar el proceso. Route: inline. Commit: pendiente.
- **T4 · S1-S4** — Verificación con `node --test` y README. Route: inline. Commit: pendiente.

## Log

- **L1** — "Y si creamos una TUI, que use las tools?

Para manejar de forma mas comoda la administracion del MCP, con opciones que controlen los cambios administrativos antes de hacer publicaciones nuevas o tocar la base de datos que a ido creciendo con documentacion en el tiempo, como me recomiendas manejar la TUI y con cuales opciones? Planifiquemos hacer eso"
- **L2** — "Todo eso lo veo valioso pero necesito que sea mas simple el uso de la TUI, con menos opciones manuales y mas automatico todo el proceso controlado, solo quiero que al abrir la TUI pueda:

- Ver estado actual publicado y si hay una actualizacion disponible
- Al intentar actualizar a la nueva version disponible hacer todo el flujo controlado para verificar que no se rompe nada y la integridad de la base de datos se mantiene con todos los nuevos cambios de la nueva version a instalar, si hay riesgos importantes alertar y no publicar hasta verificarlo bien y se resuelvan los riesgos, si no hay riesgos pedir confirmacion para la actualizacion de la publicacion en el plugin actual
- Dashboard Web Grounded Docs, que al entrar a esa opcion se habilite la web para administrar y se abra automaticamente en una pestaña y dejar la TUI con la confirmacion para cerrar el proceso del dashboard levantado y continuar"
- **L3** — Decisiones del usuario en el cuestionario: alcance "Guardas + lanzar admin"; mutaciones "Sí, con guardas".
- **L4** — Base actual: 21 migraciones aplicadas (000..020), tablas libraries/versions/pages/documents/documents_vec/_schema_migrations, embeddings en null (modo full-text), DB 0.8 MB, 0 vectores. `integrity_check` ok, `foreign_key_check` 0.
