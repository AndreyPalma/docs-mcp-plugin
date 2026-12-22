// Pruebas de las acciones que tocan el store.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { clearSidecar, resetStore } from "./actions.mjs";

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

test("resetStore crea el directorio si no existe", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "reset2-")), "store");
  try {
    resetStore(dir);
    assert.equal(fs.existsSync(dir), true);
  } finally {
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
  }
});
