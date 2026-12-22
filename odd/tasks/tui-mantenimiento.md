# TUI de mantenimiento del plugin Grounded Docs

Rama `feat/tui-mantenimiento`. Objetivo: administrar la publicación con un menú mínimo y todo el control automático.

## Specs

- **S1 — Estado y actualización disponible**: "Ver estado actual publicado y si hay una actualizacion disponible". La pantalla inicial muestra versión publicada (mcp.json), versión compilada (server/), última en npm, snapshot activo, tamaño de la base y estado de git. Opción 1 = detalle de estado.
- **S2 — Actualización automática con verificación**: "Al intentar actualizar a la nueva version disponible hacer todo el flujo controlado para verificar que no se rompe nada y la integridad de la base de datos se mantiene con todos los nuevos cambios de la nueva version a instalar, si hay riesgos importantes alertar y no publicar hasta verificarlo bien y se resuelvan los riesgos, si no hay riesgos pedir confirmacion para la actualizacion de la publicacion en el plugin actual". El flujo es: respaldo, compilación, ensayo de las migraciones sobre una copia, control de riesgos (integridad, claves foráneas, conteos, migraciones destructivas, migraciones ya aplicadas editadas) y solo con veredicto limpio pide confirmación y publica. Cualquier fallo restaura el repo al estado anterior y no publica nada.
- **S3 — Dashboard web**: "Dashboard Web Grounded Docs, que al entrar a esa opcion se habilite la web para administrar y se abra automaticamente en una pestaña y dejar la TUI con la confirmacion para cerrar el proceso del dashboard levantado y continuar". Levanta `server --protocol http` en :6280, espera el ping, abre la pestaña y queda esperando Enter para cerrar el proceso y volver al menú.
- **S4 — Simplicidad**: "necesito que sea mas simple el uso de la TUI, con menos opciones manuales y mas automatico todo el proceso controlado". Menú de cuatro opciones (estado, actualizar, dashboard, instalar versión) y salir. Sin submenús ni pasos manuales.
- **S5 — Instalar una versión en limpio (pruebas)**: "Agrega en la TUI la posibilidad de instalar una version especifica de las disponibles de @arabold/docs-mcp-server con la posibilidad de ser destructiva con la base de datos para instalarla en limpio y su base de datos tambien con sus migraciones respectivas de la version". Opción 4: lista las versiones publicadas en npm (marca la publicada y la última), valida la elegida, avisa que es destructiva, exige escribir la versión para confirmar, respalda la base actual, compila esa versión, borra data/store/documents.db* y el sidecar de hashes, publica el snapshot (que crea la base nueva con las migraciones de la versión) y verifica. Cualquier fallo restaura el repo.
## Tasks

- **T1 · S1, S4** — Esqueleto de la TUI, menú de tres opciones y lectura de estado (versiones, snapshot, git, base). Route: inline. Commit: b96debb.
- **T2 · S2** — Flujo de actualización: respaldo, compilación, ensayo sobre copia, análisis de riesgos, confirmación, publicación y verificación. Route: inline. Commit: 0987aeb.
- **T3 · S3** — Dashboard web: levantar, esperar ping, abrir pestaña, esperar confirmación y cerrar el proceso. Route: inline. Commit: 0987aeb.
- **T4 · S1-S4** — Verificación con `node --test` y README. Route: inline. Commit: 0987aeb.
- **T5 · S4, S5** — Opción 4: instalar versión específica en limpio. Route: inline. Commit: pendiente.

## Log

- **L1** — "Y si creamos una TUI, que use las tools?

Para manejar de forma mas comoda la administracion del MCP, con opciones que controlen los cambios administrativos antes de hacer publicaciones nuevas o tocar la base de datos que a ido creciendo con documentacion en el tiempo, como me recomiendas manejar la TUI y con cuales opciones? Planifiquemos hacer eso"
- **L2** — "Todo eso lo veo valioso pero necesito que sea mas simple el uso de la TUI, con menos opciones manuales y mas automatico todo el proceso controlado, solo quiero que al abrir la TUI pueda:

- Ver estado actual publicado y si hay una actualizacion disponible
- Al intentar actualizar a la nueva version disponible hacer todo el flujo controlado para verificar que no se rompe nada y la integridad de la base de datos se mantiene con todos los nuevos cambios de la nueva version a instalar, si hay riesgos importantes alertar y no publicar hasta verificarlo bien y se resuelvan los riesgos, si no hay riesgos pedir confirmacion para la actualizacion de la publicacion en el plugin actual
- Dashboard Web Grounded Docs, que al entrar a esa opcion se habilite la web para administrar y se abra automaticamente en una pestaña y dejar la TUI con la confirmacion para cerrar el proceso del dashboard levantado y continuar"
- **L3** — Decisiones del usuario en el cuestionario: alcance "Guardas + lanzar admin"; mutaciones "Sí, con guardas".
- **L4** — Base actual: 21 migraciones aplicadas (000..020), tablas libraries/versions/pages/documents/documents_vec/_schema_migrations, embeddings en null (modo full-text), DB 0.8 MB, 0 vectores. `integrity_check` ok, `foreign_key_check` 0.
- **L5** — Corte de slices: b96debb (524 líneas autoradas: módulos y tests) y 0987aeb (467 líneas: entrada de la TUI, dashboard y README). Total 991 sobre main; es un solo feature branch.
- **E1** — Verificación observada: `node --test tools/tui/risks.test.mjs` 8/8 en verde tras ver el rojo inicial por módulo inexistente. `printf '1\n\nq\n' | node tools/tui.mjs` muestra estado y salud (integrity ok, 0 FK, 21 migraciones aplicadas, sin pendientes). `printf '3\n\nq\n' | node tools/tui.mjs` levanta :6280, responde ping, abre la pestaña y cierra el proceso sin dejarlo vivo. `restoreRepo()` no toca tools/, odd/, el sidecar ni el snapshot cuando el árbol está limpio. Ensayo sobre copia con 3.7.1: failure null, before == after.
- **L6** — Verificación independiente (`gentle-ai-verify`): S1-S4 PASS. Avisos atendidos en 926244a: guard ciego a conteos `null` (tabla desaparecida/renombrada) ahora bloquea; README con `node --test tools/tui/risks.test.mjs` (la forma con directorio falla en Node 22); encabezado muestra la versión compilada. Tests 10/10.
- **L7** — Review nativa `review-06e0cefb2f0e0d45` (base be05e6d47eea60c7a8731aa4b555b333ca19f1ef, candidato congelado previo a 926244a): los tres lenses completaron, el refuter falló dos veces por el proveedor (ECONNRESET y luego `refuter provider result admission incomplete: reviewer payload contains no complete JSON object`). Linaje en `reviewing`, sin aprobación ni rechazo; no se consumió el slot.
- **L8** — "Agrega en la TUI la posibilidad de instalar una version especifica de las disponibles de @arabold/docs-mcp-server con la posibilidad de ser destructiva con la base de datos para instalarla en limpio y su base de datos tambien con sus migraciones respectivas de la version, esto para hacer pruebas del flujo con versiones viejas y usar la opcion de actualizar para probar el funcionamiento, o no se si esa prueba ya la hiciste con la creacion de la TUI actual, ya que no puedo probar el actualizar porque la build instalada es la ultima version disponible"
