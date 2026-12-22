// Operaciones de mantenimiento: compilar, publicar, respaldar y volver atrás.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, STORE } from "../lib.mjs";

/** Ejecuta un script de tools/ mostrando su salida tal cual. */
export function runNode(script, args = []) {
  return execFileSync(process.execPath, [path.join(ROOT, "tools", script), ...args], {
    cwd: ROOT,
    stdio: "inherit",
  });
}

export const buildVersion = (version) => runNode("build-server.mjs", [version]);
export const publishVersion = (version) => runNode("publish.mjs", [version]);

/** Copia la base editable (con -wal y -shm) a data/store/respaldo-<versión>-<fecha>. */
export function backupStore(version) {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "").replace("T", "-");
  const dir = path.join(STORE, `respaldo-${version}-${stamp}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(STORE)) {
    if (name.startsWith("documents.db")) {
      fs.copyFileSync(path.join(STORE, name), path.join(dir, name));
    }
  }
  return dir;
}

/** Borra la base editable y el sidecar de hashes: la próxima apertura la crea desde cero. */
export function resetStore(dir = STORE) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith("documents.db") || name === ".migration-hashes.json") {
      fs.rmSync(path.join(dir, name), { force: true });
    }
  }
}

/** Borra el sidecar de hashes de migraciones aplicadas de un store. */
export function clearSidecar(dir = STORE) {
  fs.rmSync(path.join(dir, ".migration-hashes.json"), { force: true });
}

/** Lee mcp.json y plugin.json para poder volver atrás si algo falla a mitad de camino. */
export function readManifests(root = ROOT) {
  const saved = {};
  for (const name of ["mcp.json", "plugin.json"]) {
    try {
      saved[name] = { ok: true, content: fs.readFileSync(path.join(root, name), "utf8") };
    } catch (e) {
      saved[name] = { ok: false, missing: e?.code === "ENOENT" };
    }
  }
  return saved;
}

/**
 * Vuelve mcp.json y plugin.json al contenido guardado. Devuelve qué pudo y qué no.
 * Solo borra un manifiesto si consta que no existía; si no se pudo leer, no lo toca.
 */
export function restoreManifests(saved, root = ROOT) {
  const problems = [];
  for (const [name, entry] of Object.entries(saved ?? {})) {
    try {
      const file = path.join(root, name);
      if (entry?.ok) fs.writeFileSync(file, entry.content);
      else if (entry?.missing) fs.rmSync(file, { force: true });
    } catch (e) {
      problems.push(`${name}: ${(e.message ?? String(e)).split("\n")[0]}`);
    }
  }
  return { ok: problems.length === 0, problems };
}

/** Nombres de los snapshots data/<hash> presentes. */
export function listSnapshots(dir = path.join(ROOT, "data")) {
  try {
    return fs.readdirSync(dir).filter((n) => /^[0-9a-f]{12}$/.test(n));
  } catch {
    return [];
  }
}

/** Borra los snapshots que no estaban antes del intento. */
export function removeNewSnapshots(before, dir = path.join(ROOT, "data")) {
  const problems = [];
  for (const name of listSnapshots(dir)) {
    if (before.includes(name)) continue;
    try {
      fs.rmSync(path.join(dir, name), { recursive: true, force: true });
    } catch (e) {
      problems.push(`snapshot ${name}: ${(e.message ?? String(e)).split("\n")[0]}`);
    }
  }
  return { ok: problems.length === 0, problems };
}

/** Vuelve la base editable al contenido de un respaldo (data/store/respaldo-*). */
export function restoreStoreFrom(backupDir, dir = STORE) {
  if (!backupDir || !fs.existsSync(backupDir)) {
    return { ok: false, problems: [`no existe el respaldo ${backupDir}`] };
  }
  const problems = [];
  try {
    const files = fs.readdirSync(backupDir).filter((n) => n.startsWith("documents.db"));
    if (files.length === 0) return { ok: false, problems: [`el respaldo ${backupDir} no tiene base`] };
    fs.mkdirSync(dir, { recursive: true });
    clearSidecar(dir);
    // Los -wal/-shm que dejó el intento fallido no pueden sobrevivir: se reaplicarían sobre la base restaurada.
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith("documents.db")) fs.rmSync(path.join(dir, name), { force: true });
    }
    for (const name of files) {
      fs.copyFileSync(path.join(backupDir, name), path.join(dir, name));
    }
  } catch (e) {
    problems.push((e.message ?? String(e)).split("\n")[0]);
  }
  return { ok: problems.length === 0, problems };
}

/** Aparta server/<versión> a .server-anterior-<versión> para poder volver atrás. */
export function stashServer(version, root = ROOT) {
  const from = path.join(root, "server", version);
  const to = path.join(root, `.server-anterior-${version}`);
  if (!fs.existsSync(from)) return null;
  fs.rmSync(to, { recursive: true, force: true });
  fs.renameSync(from, to);
  return to;
}

/** Devuelve el server apartado a server/<versión>. */
export function restoreServer(stash, version, root = ROOT) {
  if (!stash) return { ok: true, problems: [] };
  try {
    const dir = path.join(root, "server", version);
    fs.rmSync(dir, { recursive: true, force: true });
    if (fs.existsSync(stash)) {
      fs.mkdirSync(path.join(root, "server"), { recursive: true });
      fs.renameSync(stash, dir);
    }
    return { ok: true, problems: [] };
  } catch (e) {
    return { ok: false, problems: [(e.message ?? String(e)).split("\n")[0]] };
  }
}

/** Borra el server apartado cuando la publicación salió bien. */
export function dropServerStash(stash) {
  if (!stash) return true;
  try {
    fs.rmSync(stash, { recursive: true, force: true });
    return true;
  } catch {
    return false; // si quedó tomado, se puede borrar a mano después
  }
}
