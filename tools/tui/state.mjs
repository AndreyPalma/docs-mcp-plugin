// Lectura del estado del plugin: versiones, git, snapshot y salud de la base.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { ADMIN_URL, DATA_DIR, PKG, ROOT, STORE, currentVersion, npmCli, serverJs } from "../lib.mjs";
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

export function git(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

export function gitBranch() {
  try {
    return git(["branch", "--show-current"]) || "(sin rama)";
  } catch {
    return "?";
  }
}

export function gitDirtyList() {
  try {
    return git(["status", "--porcelain"]).split("\n").filter(Boolean);
  } catch {
    return [];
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
  for (const name of fs.readdirSync(STORE)) {
    if (name.startsWith("documents.db") || name === "installation.id") {
      fs.copyFileSync(path.join(STORE, name), path.join(dest, name));
    }
  }
}

export function dbClass(version = compiledVersion() ?? publishedVersion()) {
  return createRequire(serverJs(version))("better-sqlite3");
}

/** Mediciones de salud y contenido de una base SQLite. */
export function measure(file, { readonly = false } = {}) {
  const Database = dbClass();
  let db;
  try {
    db = new Database(file, { readonly });
  } catch {
    db = new Database(file);
  }
  const count = (sql) => {
    try {
      return db.prepare(sql).pluck().get() ?? 0;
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
    integrity = String(db.pragma("integrity_check", { simple: true }) ?? "error");
  } catch (e) {
    integrity = "error: " + e.message;
  }
  let fk = 0;
  try {
    fk = db.pragma("foreign_key_check").length;
  } catch {
    fk = 0;
  }
  let applied = [];
  try {
    applied = db.prepare("select id from _schema_migrations order by id").pluck().all();
  } catch {
    applied = [];
  }
  db.close();
  return { counts, integrity, fk, applied, size: fs.statSync(file).size };
}

/** Mide la base editable sin tocar el original: trabaja sobre una copia. */
export function measureStoreCopy() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "gdocs-estado-"));
  try {
    copyStore(tmp);
    return measure(path.join(tmp, "documents.db"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
