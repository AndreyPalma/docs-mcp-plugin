// Pruebas de las mediciones: no deben cargar el binario nativo del server.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { STORE_DB, measure, measureStoreCopy } from "./state.mjs";

test("measure mide una base y usa node:sqlite (sin better-sqlite3 del server)", { skip: !fs.existsSync(STORE_DB) }, () => {
  const m = measureStoreCopy();
  assert.equal(m.integrity, "ok");
  assert.equal(m.fk, 0);
  assert.ok(m.applied.length > 0);
  assert.equal(typeof m.counts.libraries, "number");
  assert.doesNotMatch(process.moduleLoadList.join(","), /better.?sqlite3/i);
  assert.match(m.fingerprint, /^[0-9a-f]{40}$/);
  assert.equal(measureStoreCopy().fingerprint, m.fingerprint);
});

test("measure sobre una base vacía informa integridad ok y conteos en cero", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "medir-"));
  const file = path.join(dir, "documents.db");
  try {
    const m = measure(file);
    assert.equal(m.integrity, "ok");
    assert.equal(m.counts.libraries, null);
    assert.deepEqual(m.applied, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
