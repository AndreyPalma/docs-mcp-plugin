// Operaciones de mantenimiento: compilar, publicar, respaldar y restaurar el repo.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ROOT, STORE } from "../lib.mjs";
import { git } from "./state.mjs";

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

/**
 * Devuelve el repo (servidor, datos y manifiestos) al estado del último commit.
 * El sidecar de hashes está gitignoreado y describe la base que se está descartando:
 * se borra para que no quede un hash viejo que después simule una migración editada.
 */
export function restoreRepo() {
  try {
    git(["checkout", "--", "server", "data", "mcp.json", "plugin.json"]);
  } catch {}
  try {
    git(["clean", "-fd", "server", "data"]);
  } catch {}
  clearSidecar();
}
