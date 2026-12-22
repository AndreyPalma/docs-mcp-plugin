// Lectura del estado del plugin: versiones, snapshot y salud de la base.
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { ADMIN_URL, DATA_DIR, PKG, ROOT, STORE, currentVersion, npmCli } from "../lib.mjs";

// node:sqlite avisa que es experimental al cargarse; el aviso no aporta nada acá.
const emitWarning = process.emitWarning;
process.emitWarning = () => {};
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
process.emitWarning = emitWarning;
import { compareVersions } from "./risks.mjs";

export const STORE_DB = path.join(STORE, "documents.db");

export function pluginVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, "plugin.json"), "utf8")).version;
  } catch {
    return null;
  }
}

export function mcpArgs() {
  try {
    const mcp = JSON.parse(fs.readFileSync(path.join(ROOT, "mcp.json"), "utf8"));
    return mcp.mcpServers?.["grounded-docs"]?.args ?? [];
  } catch {
    return [];
  }
}

/** Versión que usa el plugin publicado: la que apunta mcp.json. */
export function publishedVersion() {
  for (const a of mcpArgs()) {
    const m = String(a).match(/server\/([^/]+)\/dist\/server\.js$/);
    if (m) return m[1];
  }
  return null;
}

/** Versión compilada en server/ (la que se usará en la próxima publicación). */
export function compiledVersion() {
  try {
    return currentVersion();
  } catch {
    return null;
  }
}

export function latestVersion() {
  try {
    const out = execFileSync(process.execPath, [npmCli(), "view", PKG, "version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 30_000,
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

/** Todas las versiones publicadas en npm, ordenadas por semver. */
export function availableVersions() {
  try {
    const out = execFileSync(process.execPath, [npmCli(), "view", PKG, "versions", "--json"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 30_000,
    });
    const list = JSON.parse(out);
    const arr = Array.isArray(list) ? list : [list];
    return arr.filter((v) => /^\d+\.\d+\.\d+/.test(v)).sort(compareVersions);
  } catch {
    return null;
  }
}

export async function adminOpen() {
  try {
    const r = await fetch(`${ADMIN_URL}/api/ping`, { signal: AbortSignal.timeout(800) });
    return r.ok;
  } catch {
    return false;
  }
}

export function snapshotInfo() {
  const arg = mcpArgs().find((a) => String(a).includes("/data/"));
  const hash = String(arg ?? "").match(/data\/([0-9a-f]{12})/)?.[1] ?? null;
  const file = hash ? path.join(DATA_DIR, hash, "documents.db") : null;
  const exists = Boolean(file) && fs.existsSync(file);
  return { hash, file, exists, size: exists ? fs.statSync(file).size : 0 };
}

export function storeSize() {
  try {
    return fs.statSync(STORE_DB).size;
  } catch {
    return 0;
  }
}

/** Copia documents.db (+ -wal y -shm, y installation.id) a un directorio. */
export function copyStore(dest) {
  fs.mkdirSync(dest, { recursive: true });
  if (!fs.existsSync(STORE)) return;
  for (const name of fs.readdirSync(STORE)) {
    if (name.startsWith("documents.db") || name === "installation.id") {
      fs.copyFileSync(path.join(STORE, name), path.join(dest, name));
    }
  }
}

/**
 * Mediciones de salud y contenido de una base SQLite.
 * Usa el node:sqlite incorporado: no carga el binario nativo del server, así no deja
 * bloqueado server/<versión> cuando después hay que recompilarlo (Windows).
 */
export function measure(file, { readonly = false } = {}) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: readonly });
  } catch {
    db = new DatabaseSync(file);
  }
  const count = (sql) => {
    try {
      const row = db.prepare(sql).get();
      return row ? Number(Object.values(row)[0]) : null;
    } catch {
      return null;
    }
  };
  const counts = {
    libraries: count("select count(*) from libraries"),
    versions: count("select count(*) from versions"),
    pages: count("select count(*) from pages"),
    documents: count("select count(*) from documents"),
    vectors: count("select count(*) from documents_vec_rowids"),
    embeddings: count("select count(*) from documents where embedding is not null"),
  };
  let integrity = "no se pudo verificar";
  try {
    const rows = db.prepare("PRAGMA integrity_check").all();
    integrity = rows.length === 1 ? String(Object.values(rows[0])[0]) : JSON.stringify(rows).slice(0, 160);
  } catch (e) {
    integrity = "error: " + e.message;
  }
  let fk = 0;
  try {
    fk = db.prepare("PRAGMA foreign_key_check").all().length;
  } catch {
    fk = 0;
  }
  let applied = [];
  try {
    applied = db.prepare("select id from _schema_migrations order by id").all().map((r) => r.id);
  } catch {
    applied = [];
  }
  // Huella de TODA la base: esquema + todas las tablas legibles, fila por fila.
  // Cubre cualquier cambio (contenido, descripciones, metadatos, embeddings, índices FTS).
  let fingerprint = "";
  try {
    const hash = crypto.createHash("sha256");
    const asText = (r) => JSON.stringify(r, (k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("base64") : v));
    try {
      for (const o of db.prepare("select type, name, sql from sqlite_master where name not like 'sqlite_%' order by name").all()) {
        hash.update(`S|${o.type}|${o.name}|${o.sql ?? ""}\n`);
      }
    } catch {}
    let tables = [];
    try {
      tables = db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' order by name").all().map((r) => r.name);
    } catch {}
    for (const name of tables) {
      try {
        const rows = db.prepare(`select * from "${String(name).replace(/"/g, '""')}"`).all().map(asText);
        rows.sort();
        hash.update(`T|${name}|${rows.length}\n`);
        for (const row of rows) hash.update(row + "\n");
      } catch {
        // tablas virtuales que necesitan una extensión (p. ej. documents_vec): se omiten;
        // sus tablas sombra sí se leen y cubren los vectores.
      }
    }
    fingerprint = hash.digest("hex");
  } catch {
    fingerprint = "";
  }
  db.close();
  return { counts, integrity, fk, applied, fingerprint, size: fs.statSync(file).size };
}

/** Mide la base editable sin tocar el original: trabaja sobre una copia. null si no hay base. */
export function measureStoreCopy() {
  if (!fs.existsSync(STORE_DB)) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gdocs-estado-"));
  try {
    copyStore(tmp);
    return measure(path.join(tmp, "documents.db"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
