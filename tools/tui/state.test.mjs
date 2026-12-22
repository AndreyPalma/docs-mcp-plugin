// Pruebas de las mediciones: no deben cargar el binario nativo del server.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { STORE_DB, measure, measureStoreCopy } from "./state.mjs";
import { DatabaseSync } from "node:sqlite";

test("measure mide una base y usa node:sqlite (sin better-sqlite3 del server)", { skip: !fs.existsSync(STORE_DB) }, () => {
  const m = measureStoreCopy();
  assert.equal(m.integrity, "ok");
  assert.equal(m.fk, 0);
  assert.ok(m.applied.length > 0);
  assert.equal(typeof m.counts.libraries, "number");
  assert.doesNotMatch(process.moduleLoadList.join(","), /better.?sqlite3/i);
  assert.match(m.fingerprint, /^[0-9a-f]{64}$/);
  assert.equal(measureStoreCopy().fingerprint, m.fingerprint);
});

test("measure detecta una edición del mismo largo en el contenido", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "huella-"));
  const file = path.join(dir, "documents.db");
  try {
    let db = new DatabaseSync(file);
    db.exec("create table libraries(id integer); create table versions(id integer); create table pages(id integer, url text, title text); create table documents(id integer, content text, embedding blob); insert into pages(id, url, title) values (1,'u','t'); insert into documents(id, content) values (1,'abc');");
    db.close();
    const a = measure(file);
    db = new DatabaseSync(file);
    db.exec("update documents set content = 'abd' where id = 1;");
    db.close();
    const b = measure(file);
    assert.equal(a.counts.documents, b.counts.documents);
    assert.notEqual(a.fingerprint, b.fingerprint);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("measure detecta un cambio en la descripción de una librería (mismo largo)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "huella-lib-"));
  const file = path.join(dir, "documents.db");
  try {
    let db = new DatabaseSync(file);
    db.exec("create table libraries(id integer, name text, display_name text); create table versions(id integer, library_id integer, name text, status text); create table pages(id integer, url text, title text); create table documents(id integer, content text, embedding blob); insert into libraries(id,name,display_name) values (1,'lib','Desc A'); insert into pages(id,url,title) values (1,'u','t'); insert into documents(id,content) values (1,'abc');");
    db.close();
    const a = measure(file);
    db = new DatabaseSync(file);
    db.exec("update libraries set display_name='Desc B' where id=1;");
    db.close();
    const b = measure(file);
    assert.notEqual(a.fingerprint, b.fingerprint);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("measure detecta una edición del mismo largo en el título de una página", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "huella-pag-"));
  const file = path.join(dir, "documents.db");
  try {
    let db = new DatabaseSync(file);
    db.exec("create table pages(id integer, url text, title text); create table documents(id integer, content text, embedding blob); insert into pages(id,url,title) values (1,'u','t1'); insert into documents(id,content) values (1,'abc');");
    db.close();
    const a = measure(file);
    db = new DatabaseSync(file);
    db.exec("update pages set title='t2' where id=1;");
    db.close();
    const b = measure(file);
    assert.equal(a.counts.pages, b.counts.pages);
    assert.notEqual(a.fingerprint, b.fingerprint);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("measure detecta cambios en cualquier tabla (metadata y embeddings)", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "huella-todo-"));
  const file = path.join(dir, "documents.db");
  try {
    let db = new DatabaseSync(file);
    db.exec("create table metadata(key text, value text); create table documents(id integer, content text, embedding blob); insert into metadata values ('a','1'); insert into documents(id,content,embedding) values (1,'abc', x'0102');");
    db.close();
    const a = measure(file);
    db = new DatabaseSync(file);
    db.exec("update metadata set value='2' where key='a';");
    db.close();
    const b = measure(file);
    assert.notEqual(a.fingerprint, b.fingerprint);
    db = new DatabaseSync(file);
    db.exec("update documents set embedding = x'0103' where id = 1;");
    db.close();
    const c = measure(file);
    assert.notEqual(b.fingerprint, c.fingerprint);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("measure no falla con una base mínima y tolera esquemas viejos", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "huella-min-"));
  const file = path.join(dir, "documents.db");
  try {
    let db = new DatabaseSync(file);
    db.exec("create table libraries(id integer primary key, name text); insert into libraries values (1, 'unu');");
    db.close();
    const a = measure(file);
    assert.equal(a.counts.libraries, 1);
    assert.equal(a.counts.versions, null);
    assert.match(a.fingerprint, /^[0-9a-f]{64}$/);
    db = new DatabaseSync(file);
    db.exec("update libraries set name = 'otra' where id = 1;");
    db.close();
    assert.notEqual(a.fingerprint, measure(file).fingerprint);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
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
