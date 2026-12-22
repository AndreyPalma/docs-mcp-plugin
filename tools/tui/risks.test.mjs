// Pruebas de la lógica pura del control de riesgos de una actualización.
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyze, compareVersions, destructiveStatements, docsChanged, pickVersion } from "./risks.mjs";

const ok = (counts) => ({ counts, integrity: "ok", fk: 0 });
const counts = { libraries: 1, versions: 1, pages: 18, documents: 155, vectors: 0, embeddings: 0 };

test("compareVersions ordena semver y detecta actualización", () => {
  assert.equal(compareVersions("3.7.1", "3.8.0") < 0, true);
  assert.equal(compareVersions("3.8.0", "3.8.0"), 0);
  assert.equal(compareVersions("3.9.0", "3.8.0") > 0, true);
  assert.equal(compareVersions("3.8.0", "3.8.0-beta.1") > 0, true);
});

test("destructiveStatements nombra lo que cada migración destruye", () => {
  const sql = `
    -- comentario que menciona DROP TABLE inventada
    DELETE FROM libraries WHERE id NOT IN (SELECT library_id FROM versions);
    CREATE TABLE libraries_new (id TEXT);
    INSERT INTO libraries_new SELECT * FROM libraries;
    DROP TABLE libraries;
    DELETE FROM sqlite_sequence;
    UPDATE documents SET embedding = vec_f32(embedding) WHERE typeof(embedding) = 'text';
  `;
  const found = destructiveStatements(sql);
  assert.deepEqual(found, [
    "DELETE FROM libraries",
    "DELETE FROM sqlite_sequence",
    "DROP TABLE libraries",
    "UPDATE documents SET embedding (re-encodea vectores)",
  ]);
});

test("destructiveStatements no marca migraciones aditivas", () => {
  const sql = "ALTER TABLE pages ADD COLUMN chunk_count INTEGER; CREATE INDEX IF NOT EXISTS idx_x ON pages(chunk_count);";
  assert.deepEqual(destructiveStatements(sql), []);
});

test("analyze da error cuando integrity_check no está ok", () => {
  const after = { counts, integrity: "*** in database main ***", fk: 0 };
  const { errors } = analyze({ before: ok(counts), after });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /integrity_check/);
});

test("analyze da error cuando se pierden filas o vectores", () => {
  const after = { counts: { ...counts, pages: 17, vectors: 4 }, integrity: "ok", fk: 0 };
  const { errors } = analyze({ before: ok({ ...counts, vectors: 5 }), after });
  assert.equal(errors.length, 2);
  assert.match(errors.join("\n"), /páginas bajaron: 18 → 17/);
  assert.match(errors.join("\n"), /vectores bajaron: 5 → 4/);
});

test("analyze da error cuando hay violaciones de claves foráneas", () => {
  const { errors } = analyze({ before: ok(counts), after: { counts, integrity: "ok", fk: 2 } });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /foreign_key_check/);
});

test("analyze alerta riesgos por migración destructiva, editada o fuera de orden", () => {
  const { errors, risks } = analyze({
    before: ok(counts),
    after: ok(counts),
    pending: ["021-drop.sql"],
    destructive: { "021-drop.sql": ["DROP TABLE libraries"] },
    edited: ["014-rebuild-vector-partition-keys.sql"],
    outOfOrder: ["000-late.sql"],
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /editada/);
  assert.equal(risks.length, 2);
  assert.match(risks.join("\n"), /021-drop\.sql: DROP TABLE libraries/);
  assert.match(risks.join("\n"), /fuera de orden: 000-late\.sql/);
});

test("analyze bloquea cuando una tabla desaparece o no se puede medir", () => {
  const before = ok(counts);
  const after = { counts: { ...counts, pages: null }, integrity: "ok", fk: 0 };
  const { errors } = analyze({ before, after });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /no se pudo medir páginas/);
});

test("compareVersions maneja dos dígitos y betas", () => {
  assert.ok(compareVersions("3.7.1", "3.7.10") < 0);
  assert.ok(compareVersions("3.8.0-beta.1", "3.8.0-beta.2") < 0);
  assert.ok(compareVersions("3.8.0", "3.8.0-beta.2") > 0);
});

test("pickVersion acepta versiones exactas, con v y 'latest'", () => {
  const versions = ["3.2.0", "3.7.1", "2.9.0"];
  assert.equal(pickVersion(versions, "3.2.0"), "3.2.0");
  assert.equal(pickVersion(versions, " v3.2.0 "), "3.2.0");
  assert.equal(pickVersion(versions, "latest"), "3.7.1");
  assert.equal(pickVersion(versions, "3.9.9"), null);
  assert.equal(pickVersion(versions, ""), null);
});

test("pickVersion rechaza parciales, betas no publicadas y listas vacías", () => {
  const versions = ["2.9.0", "3.2.0", "3.7.1"];
  assert.equal(pickVersion(versions, "LATEST"), "3.7.1");
  assert.equal(pickVersion(versions, "última"), "3.7.1");
  assert.equal(pickVersion(versions, "3.2"), null);
  assert.equal(pickVersion(versions, "3.7.1-beta.1"), null);
  assert.equal(pickVersion(versions, null), null);
  assert.equal(pickVersion([], "latest"), null);
});

test("docsChanged compara huella y conteos contra el snapshot publicado", () => {
  const base = { fingerprint: "a", counts: { libraries: 1, pages: 2, documents: 3 } };
  assert.equal(docsChanged(base, { ...base }), false);
  assert.equal(docsChanged({ ...base, fingerprint: "b" }, base), true);
  assert.equal(docsChanged({ ...base, counts: { ...base.counts, documents: 4 } }, base), true);
  assert.equal(docsChanged(base, null), true);
});

test("analyze limpio no reporta nada", () => {
  const { errors, risks } = analyze({ before: ok(counts), after: ok(counts), pending: [], destructive: {}, edited: [], outOfOrder: [] });
  assert.deepEqual([errors, risks], [[], []]);
});
