# docs-mcp-plugin

Plugin portable [Agent Plugins 1.1.0](https://agent-plugins.org/) que empaqueta
[Grounded Docs](https://grounded.tools/) (`@arabold/docs-mcp-server`) con su build
y dependencias listas para usar. Los desarrolladores que lo reciben no ejecutan
`npm install`: el cliente MCP inicia `server/<versión>/dist/server.js` con Node.

## Requisitos

- Node.js `>= 22.14` en la máquina de quien consume el plugin.
- Build actual: Windows x64 (dependencias nativas vendorizadas).
- Para mantener el plugin: acceso a npm (solo al compilar una versión nueva).

## Estructura

```text
plugin.json              manifiesto Agent Plugins (1.1.0)
mcp.json                 servidor MCP "grounded-docs" (stdio, read-only)
server/<versión>/        build vendorizado de @arabold/docs-mcp-server
  dist/server.js         entrada del MCP
  node_modules/          solo paquetes nativos / que leen archivos propios
  db/, public/           migraciones y UI de administración
data/config.yaml         configuración del equipo (se lee, no se modifica)
data/<hash>/             snapshot inmutable de la base que usa el MCP
data/store/              base editable (documents.db e installation.id versionados en Git)
tools/                   scripts de mantenimiento (admin, publish, build)
build.mjs                compila una versión de Grounded Docs
```

## Consumir el plugin

Un cliente compatible con Agent Plugins lee `plugin.json` y `mcp.json`, y arranca
el servidor `grounded-docs` con `${PLUGIN_ROOT}` apuntando a la raíz del plugin.
No requiere red ni instalación de dependencias.

## Administrar la documentación

1. Levantar la web de administración:

   ```bash
   node tools/admin.mjs
   ```

   Queda en <http://localhost:6280> con la base `data/store/documents.db`.
   Indexá, actualizá o borrá documentación desde ahí y cerrá con `Ctrl+C`
   antes de commitear o publicar.

2. Publicar el snapshot para los compañeros:

   ```bash
   node tools/publish.mjs
   ```

   - Si hay una versión nueva de `@arabold/docs-mcp-server` en npm, primero la
     compila en `server/<versión>/` (se puede forzar con `node tools/publish.mjs 3.7.1`).
   - Aplica migraciones, ejecuta un `wal_checkpoint(TRUNCATE)` para que
     `data/store/documents.db` contenga todos los cambios, genera
     `data/<hash>/documents.db` con `VACUUM INTO`, actualiza `mcp.json` y sube
     el `patch` de `plugin.json`.
   - Luego queda pendiente tu `git add`, `commit` y `push`.

`data/store/documents.db` y `data/store/installation.id` se versionan en Git, así
que la base editable no se pierde y se puede recuperar con
`git checkout -- data/store/documents.db data/store/installation.id`. Los archivos
transitorios de SQLite (`documents.db-wal`, `documents.db-shm`), los respaldos
`respaldo-*` y `snapshot.db` siguen ignorados.

Cerrá la administración con `Ctrl+C` antes de hacer commit o publicar; `publish`
ejecuta el checkpoint del WAL para que los cambios queden consolidados en
`data/store/documents.db`.

## TUI de mantenimiento

```bash
node tools/tui.mjs
```

Abre un menú de cinco opciones:

1. **Ver estado**: versión publicada, última en npm, snapshot activo, tamaño de la base y
   salud (`integrity_check`, `foreign_key_check`, conteos y migraciones aplicadas).
2. **Actualizar**: solo aparece cuando ya hay una versión instalada y hay una más nueva en
   npm. Respaldá la base,
   compila la versión nueva, aplica las migraciones sobre una **copia** de
   `data/store/documents.db` y verifica integridad, claves foráneas, conteos y vectores.
   Si algo no cuadra no publica nada y vuelve atrás el servidor, la base y los manifiestos
   por su cuenta (no usa git). Con el ensayo limpio pide confirmación y recién
   entonces corre `tools/publish.mjs`. Si el ensayo reporta riesgos (migración destructiva,
   migración ya aplicada que cambió de contenido, migración nueva fuera de orden) frena y
   exige escribir `ENTIENDO` para continuar.
3. **Dashboard web**: levanta la administración en <http://localhost:6280>, abre la pestaña
   y espera Enter para cerrar el proceso y volver al menú.
4. **Instalar versión**: lista las versiones publicadas de `@arabold/docs-mcp-server`,
   pide una y la instala **en limpio**: respalda la base actual (si existe), compila esa
   versión, borra `data/store/documents.db`, publica el snapshot con la base nueva creada
   con las migraciones de esa versión. Sirve tanto para la **primera instalación** (cuando
   el plugin no tiene nada publicado: el menú muestra `sin instalar` y la opción 2 queda
   deshabilitada) como para bajar a una versión vieja y probar la opción 2 contra ella.
   Es destructiva con la base editable: exige escribir la versión para confirmar y
   cualquier fallo vuelve atrás el servidor, la base y los manifiestos.

5. **Actualizar documentación (indexar y publicar)**: abre la administración para agregar o
   actualizar documentación y, al cerrarla, publica el snapshot nuevo para el MCP (no
   recompila si la versión ya está compilada), lo verifica y avisa si la base no cambió.
   Es el camino para que los compañeros vean la documentación nueva.

Los respaldos quedan en `data/store/respaldo-<versión>-<fecha>/` y el registro de hashes de
migraciones aplicadas en `data/store/.migration-hashes.json`.

Pruebas: `node --test tools/tui/*.test.mjs`.

## Compilar / actualizar Grounded Docs

```bash
node build.mjs <versión>
```

Descarga `@arabold/docs-mcp-server@<versión>`, fusiona el JavaScript en
`dist/server.js` con esbuild y copia a `server/<versión>/` los paquetes que no se
pueden fusionar (nativos como `better-sqlite3`, `sqlite-vec`, `tree-sitter`,
`@xberg-io/xberg`). El resultado es autocontenido salvo por Node, que lo ejecuta.
