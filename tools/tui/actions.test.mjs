// Pruebas de las acciones que tocan el store.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import {
  clearSidecar, dropServerStash, readManifests, removeNewSnapshots, resetStore, restoreManifests,
  restoreServer, restoreStoreFrom, stashServer,
} from "./actions.mjs";

test("resetStore borra documents.db* y el sidecar, y conserva installation.id", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "reset-"));
  try {
    for (const f of ["documents.db", "documents.db-wal", "documents.db-shm", ".migration-hashes.json", "installation.id"]) {
      fs.writeFileSync(path.join(dir, f), "x");
    }
    fs.mkdirSync(path.join(dir, "respaldo-3.7.1-20260101-000000"));
    resetStore(dir);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["installation.id", "respaldo-3.7.1-20260101-000000"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("clearSidecar borra el sidecar de hashes que git no puede restaurar", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sidecar-"));
  try {
    fs.writeFileSync(path.join(dir, ".migration-hashes.json"), JSON.stringify({ "000-initial-schema.sql": "0".repeat(64) }));
    clearSidecar(dir);
    assert.equal(fs.existsSync(path.join(dir, ".migration-hashes.json")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readManifests y restoreManifests devuelven mcp.json y plugin.json a como estaban", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manifiestos-"));
  try {
    fs.writeFileSync(path.join(dir, "mcp.json"), '{"a":1}\n');
    fs.writeFileSync(path.join(dir, "plugin.json"), '{"version":"1.0.0"}\n');
    const saved = readManifests(dir);
    fs.writeFileSync(path.join(dir, "mcp.json"), '{"a":2}\n');
    fs.writeFileSync(path.join(dir, "plugin.json"), '{"version":"9.9.9"}\n');
    const r = restoreManifests(saved, dir);
    assert.equal(r.ok, true);
    assert.equal(fs.readFileSync(path.join(dir, "mcp.json"), "utf8"), '{"a":1}\n');
    assert.equal(fs.readFileSync(path.join(dir, "plugin.json"), "utf8"), '{"version":"1.0.0"}\n');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("restoreManifests informa el problema cuando no puede escribir", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manifiestos2-"));
  try {
    fs.mkdirSync(path.join(dir, "mcp.json"));
    const r = restoreManifests({ "mcp.json": { ok: true, content: "{}" } }, dir);
    assert.equal(r.ok, false);
    assert.equal(r.problems.length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readManifests distingue ausencia de error de lectura y restoreManifests no toca lo ilegible", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manifiestos3-"));
  try {
    fs.mkdirSync(path.join(dir, "mcp.json")); // existe pero es un directorio: no se puede leer
    const saved = readManifests(dir);
    assert.equal(saved["mcp.json"].ok, false);
    assert.equal(saved["mcp.json"].missing, false);
    assert.equal(saved["plugin.json"].missing, true);
    fs.writeFileSync(path.join(dir, "plugin.json"), "x");
    const r = restoreManifests(saved, dir);
    assert.equal(r.ok, true);
    assert.equal(fs.existsSync(path.join(dir, "plugin.json")), false);
    assert.equal(fs.existsSync(path.join(dir, "mcp.json")), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("removeNewSnapshots borra solo los snapshots que no estaban antes", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "snapshots-"));
  try {
    fs.mkdirSync(path.join(dir, "aaaaaaaaaaaa"));
    fs.mkdirSync(path.join(dir, "bbbbbbbbbbbb"));
    fs.mkdirSync(path.join(dir, "config.yaml"));
    const r = removeNewSnapshots(["aaaaaaaaaaaa"], dir);
    assert.equal(r.ok, true);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["aaaaaaaaaaaa", "config.yaml"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("restoreStoreFrom devuelve la base del respaldo y reporta si no existe", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "restaurar-"));
  try {
    const backup = path.join(tmp, "respaldo");
    const store = path.join(tmp, "store");
    fs.mkdirSync(backup);
    fs.mkdirSync(store);
    fs.writeFileSync(path.join(backup, "documents.db"), "vieja");
    fs.writeFileSync(path.join(store, "documents.db"), "nueva");
    fs.writeFileSync(path.join(store, "documents.db-wal"), "wal-viejo");
    fs.writeFileSync(path.join(store, "documents.db-shm"), "shm-viejo");
    fs.writeFileSync(path.join(store, ".migration-hashes.json"), "{}");
    const r = restoreStoreFrom(backup, store);
    assert.equal(r.ok, true);
    assert.equal(fs.readFileSync(path.join(store, "documents.db"), "utf8"), "vieja");
    assert.equal(fs.existsSync(path.join(store, "documents.db-wal")), false);
    assert.equal(fs.existsSync(path.join(store, "documents.db-shm")), false);
    assert.equal(fs.existsSync(path.join(store, ".migration-hashes.json")), false);
    assert.equal(restoreStoreFrom(path.join(tmp, "no-existe"), store).ok, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("restoreStoreFrom no borra la base viva si el respaldo no tiene archivos de base", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "restaurar2-"));
  try {
    const backup = path.join(tmp, "respaldo");
    const store = path.join(tmp, "store");
    fs.mkdirSync(backup);
    fs.mkdirSync(store);
    fs.writeFileSync(path.join(store, "documents.db"), "viva");
    const r = restoreStoreFrom(backup, store);
    assert.equal(r.ok, false);
    assert.equal(fs.readFileSync(path.join(store, "documents.db"), "utf8"), "viva");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("stashServer aparta el server y restoreServer lo devuelve borrando lo compilado", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "server-"));
  try {
    fs.mkdirSync(path.join(root, "server", "3.7.1"), { recursive: true });
    fs.writeFileSync(path.join(root, "server", "3.7.1", "marca"), "viejo");
    const stash = stashServer("3.7.1", root);
    assert.equal(fs.existsSync(path.join(root, "server", "3.7.1")), false);
    fs.mkdirSync(path.join(root, "server", "3.8.0"), { recursive: true });
    fs.writeFileSync(path.join(root, "server", "3.8.0", "marca"), "nuevo");
    const r = restoreServer(stash, "3.7.1", root);
    assert.equal(r.ok, true);
    assert.equal(fs.readFileSync(path.join(root, "server", "3.7.1", "marca"), "utf8"), "viejo");
    dropServerStash(stash);
    assert.equal(fs.existsSync(stash), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("resetStore crea el directorio si no existe", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "reset2-")), "store");
  try {
    resetStore(dir);
    assert.equal(fs.existsSync(dir), true);
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});
