// Pruebas del preflight: correr el servidor contra un store vacío (primera instalación).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { serverJs } from "../lib.mjs";
import { listMigrations } from "./migrations.mjs";
import { runServer } from "./preflight.mjs";
import { measure } from "./state.mjs";

const VERSION = "3.7.1"; // la versión compilada que vive en server/

test(
  "runServer crea la base vacía con TODAS las migraciones de la versión (primera instalación)",
  { skip: !fs.existsSync(serverJs(VERSION)) },
  () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "first-install-"));
    try {
      runServer(VERSION, dir);
      const m = measure(path.join(dir, "documents.db"));
      assert.equal(m.integrity, "ok");
      assert.equal(m.fk, 0);
      assert.equal(m.applied.length, listMigrations(VERSION).length);
      assert.equal(fs.existsSync(path.join(dir, "installation.id")), true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);
