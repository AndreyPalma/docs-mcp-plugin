// Migraciones: qué archivos trae cada versión, cuáles ya se aplicaron y con qué hash.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ROOT, STORE } from "../lib.mjs";
import { destructiveStatements } from "./risks.mjs";

const SIDECAR = path.join(STORE, ".migration-hashes.json");

export const migrationsDir = (version) => path.join(ROOT, "server", version, "db", "migrations");

export function listMigrations(version) {
  const dir = migrationsDir(version);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
}

export function migrationHashes(version) {
  const out = {};
  for (const f of listMigrations(version)) {
    const file = path.join(migrationsDir(version), f);
    out[f] = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  }
  return out;
}

export function readSidecar() {
  try {
    return JSON.parse(fs.readFileSync(SIDECAR, "utf8"));
  } catch {
    return {};
  }
}

export function writeSidecar(map) {
  fs.mkdirSync(STORE, { recursive: true });
  fs.writeFileSync(SIDECAR, JSON.stringify(map, null, 2) + "\n");
}

/** Registra el hash de las migraciones aplicadas que todavía no estaban anotadas. */
export function recordApplied(version, applied) {
  const sidecar = readSidecar();
  const current = migrationHashes(version);
  let changed = false;
  for (const id of applied) {
    if (!sidecar[id] && current[id]) {
      sidecar[id] = current[id];
      changed = true;
    }
  }
  if (changed) writeSidecar(sidecar);
  return sidecar;
}

export function pendingMigrations(version, applied) {
  const done = new Set(applied);
  return listMigrations(version).filter((f) => !done.has(f));
}

export function destructivePending(version, pending) {
  const out = {};
  for (const f of pending) {
    const sql = fs.readFileSync(path.join(migrationsDir(version), f), "utf8");
    const list = destructiveStatements(sql);
    if (list.length) out[f] = list;
  }
  return out;
}

/** Migraciones ya aplicadas cuyo archivo cambió en la versión nueva. */
export function editedApplied(version, applied) {
  const sidecar = readSidecar();
  const current = migrationHashes(version);
  return applied.filter((id) => sidecar[id] && current[id] && sidecar[id] !== current[id]);
}

export function outOfOrder(pending, applied) {
  const max = [...applied].sort().pop() ?? "";
  return pending.filter((f) => f < max);
}
