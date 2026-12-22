// Deja el plugin listo para hacer commit y push.
//   node tools/publish.mjs          publica la base con la última versión oficial
//   node tools/publish.mjs 3.7.1    igual, pero con esa versión exacta
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
  ADMIN_URL, COMMON_ENV, DATA_DIR, PKG, ROOT, STORE, adminEnv, currentVersion, mb, npmCli, serverJs,
} from "./lib.mjs";

const fail = (msg) => { console.error(msg); process.exit(1); };
const pluginFile = path.join(ROOT, "plugin.json");
const plugin = JSON.parse(fs.readFileSync(pluginFile, "utf8"));
const schemaVersion = plugin.$schema?.match(/\/schemas\/([^/]+)\/plugin\.schema\.json$/)?.[1];
if (!schemaVersion) fail(`plugin.json tiene un $schema no reconocido: ${plugin.$schema}`);
const mcpSchema = `https://agent-plugins.org/schemas/${schemaVersion}/mcp.schema.json`;
const source = path.join(STORE, "documents.db");
if (!fs.existsSync(source)) fail("No hay base en data/store. Indexa primero con: node tools/admin.mjs");
if (await fetch(`${ADMIN_URL}/api/ping`).then((r) => r.ok, () => false)) {
  fail("La administración sigue abierta. Ciérrala con Ctrl+C y repite.");
}

const current = currentVersion();
let wanted = process.argv[2];
if (!wanted) {
  try {
    wanted = execFileSync(process.execPath, [npmCli(), "view", PKG, "version"], {
      encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 60_000,
    }).trim();
  } catch {
    console.warn(`AVISO: no pude consultar npm; publico con la versión actual (${current}).`);
    wanted = current;
  }
}
if (wanted === current) {
  console.log(`Grounded Docs ${current}: no hay que compilar.\n`);
} else {
  console.log(`Actualizando Grounded Docs: ${current} -> ${wanted}\n`);
  // La versión nueva migra la base y la anterior podría no abrirla después.
  const backup = path.join(STORE, `respaldo-${current}`);
  fs.rmSync(backup, { recursive: true, force: true });
  fs.mkdirSync(backup);
  for (const name of fs.readdirSync(STORE)) {
    // Incluye -wal, donde SQLite puede tener cambios aún sin consolidar.
    if (name.startsWith("documents.db")) fs.copyFileSync(path.join(STORE, name), path.join(backup, name));
  }
  try {
    execFileSync(process.execPath, [path.join(import.meta.dirname, "build-server.mjs"), wanted], { stdio: "inherit" });
  } catch {
    fail(`\nNo se pudo compilar ${wanted}; no se publicó nada. Para seguir con la actual: node tools/publish.mjs ${current}`);
  }
}
const version = currentVersion();

// Abrirla con el servidor aplica las migraciones de esta versión.
console.log("Librerías que se van a publicar:");
const libs = execFileSync(process.execPath, [serverJs(version), "list"], { env: adminEnv(), encoding: "utf8" });
for (const l of JSON.parse(libs)) {
  console.log(`- ${l.name}: ${l.versions.map((v) => `${v.version || "sin versión"} (${v.uniqueUrlCount} páginas)`).join(", ")}`);
}

// La base editable se versiona: consolida el WAL para que documents.db quede completo.
const Database = createRequire(serverJs(version))("better-sqlite3");
const store = new Database(source);
const checkpoint = store.pragma("wal_checkpoint(TRUNCATE)");
store.close();
if (checkpoint[0]?.busy) {
  fail("La base editable sigue en uso: WAL ocupado. Cierra la administración y repite.");
}

// VACUUM INTO genera una copia consistente y compacta en un solo archivo.
const snapshot = path.join(STORE, "snapshot.db");
fs.rmSync(snapshot, { force: true });
const db = new Database(source, { readonly: true });
db.prepare("VACUUM INTO ?").run(snapshot);
db.close();
const { size } = fs.statSync(snapshot);
if (size > 100 * 1024 * 1024) {
  fs.rmSync(snapshot);
  fail(`La base pesa ${mb(size)} MB y GitHub admite hasta 100 por archivo. No se publicó nada.`);
}

// Carpeta por contenido: la base nueva no pisa la que un compañero tenga abierta.
const hash = crypto.createHash("sha256").update(fs.readFileSync(snapshot)).digest("hex").slice(0, 12);
fs.mkdirSync(path.join(DATA_DIR, hash), { recursive: true });
fs.renameSync(snapshot, path.join(DATA_DIR, hash, "documents.db"));

// El servidor crea este archivo si falta; incluirlo evita que escriba en el plugin.
fs.copyFileSync(path.join(STORE, "installation.id"), path.join(DATA_DIR, hash, "installation.id"));

// Solo toca la entrada grounded-docs; conserva los demás MCP del plugin.
const mcpFile = path.join(ROOT, "mcp.json");
const existingMcp = fs.existsSync(mcpFile) ? JSON.parse(fs.readFileSync(mcpFile, "utf8")) : {};
const mcp = {
  $schema: mcpSchema,
  mcpServers: {
    ...(existingMcp.mcpServers ?? {}),
    "grounded-docs": {
      type: "stdio",
      command: "node",
      args: [
        `\${PLUGIN_ROOT}/server/${version}/dist/server.js`,
        "mcp", "--protocol", "stdio", "--read-only",
        "--store-path", `\${PLUGIN_ROOT}/data/${hash}`,
        "--config", "${PLUGIN_ROOT}/data/config.yaml",
      ],
      env: COMMON_ENV,
    },
  },
};
fs.writeFileSync(mcpFile, `${JSON.stringify(mcp, null, 2)}\n`);

for (const name of fs.readdirSync(DATA_DIR)) {
  if (!/^[0-9a-f]{12}$/.test(name) || name === hash) continue;
  try {
    fs.rmSync(path.join(DATA_DIR, name), { recursive: true });
  } catch {
    console.warn(`No pude borrar data/${name} porque está en uso. Cierra VS Code y bórrala a mano.`);
  }
}

const [major, minor, patch] = plugin.version.split(".").map(Number);
plugin.version = `${major}.${minor}.${patch + 1}`;
fs.writeFileSync(pluginFile, `${JSON.stringify(plugin, null, 2)}\n`);
console.log(`\nPlugin ${plugin.version} listo: Grounded Docs ${version}, base de ${mb(size)} MB.\nFalta: git add, commit y push.`);
