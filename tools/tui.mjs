// TUI de mantenimiento del plugin Grounded Docs.
//   node tools/tui.mjs
// Tres opciones: ver estado, actualizar y dashboard web. El resto es automático.
import fs from "node:fs";
import path from "node:path";
import * as readline from "node:readline/promises";
import { ADMIN_URL, DATA_DIR, ROOT, STORE, mb } from "./lib.mjs";
import { analyze, compareVersions, pickVersion } from "./tui/risks.mjs";
import {
  destructivePending, editedApplied, listMigrations, outOfOrder, pendingMigrations, recordApplied,
} from "./tui/migrations.mjs";
import { rehearsal, runServer } from "./tui/preflight.mjs";
import {
  backupStore, buildVersion, dropServerStash, listSnapshots, publishVersion, readManifests,
  removeNewSnapshots, resetStore, restoreManifests, restoreServer, restoreStoreFrom, stashServer,
} from "./tui/actions.mjs";
import {
  adminOpen, availableVersions, compiledVersion, latestVersion, measure, measureStoreCopy, pluginVersion,
  publishedVersion, snapshotInfo, storeSize,
} from "./tui/state.mjs";
import { dashboard } from "./tui/dashboard.mjs";

const paint = (open, close) => (s) => `\x1b[${open}m${s}\x1b[${close}m`;
const c = {
  bold: paint("1", "22"),
  dim: paint("2", "22"),
  red: paint("31", "39"),
  green: paint("32", "39"),
  yellow: paint("33", "39"),
  cyan: paint("36", "39"),
};

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: Boolean(process.stdin.isTTY),
});
const lineQueue = [];
const waiters = [];
rl.on("line", (line) => {
  const waiter = waiters.shift();
  if (waiter) waiter(line);
  else lineQueue.push(line);
});
rl.on("close", () => {
  while (waiters.length) waiters.shift()("q");
});
// Pregunta robusta: funciona en terminal interactiva y con entrada pipeada.
function ask(prompt) {
  process.stdout.write(prompt);
  if (lineQueue.length) return Promise.resolve(lineQueue.shift());
  return new Promise((resolve) => waiters.push(resolve));
}
const clear = () => process.stdout.write("\x1b[2J\x1b[3J\x1b[H");
const pause = async (msg = "Enter para volver al menú") => ask(c.dim(`\n  ${msg}… `));
const step = (label) => console.log(c.cyan("  ▸ ") + label + c.dim("…"));

let latestCache = { at: 0, value: null };
function latest(force = false) {
  if (force || Date.now() - latestCache.at > 120_000) {
    latestCache = { at: Date.now(), value: latestVersion() };
  }
  return latestCache.value;
}

async function readState() {
  const published = publishedVersion();
  const latestV = latest();
  return {
    published,
    compiled: compiledVersion(),
    latest: latestV,
    available: latestV && published && compareVersions(latestV, published) > 0 ? latestV : null,
    plugin: pluginVersion(),
    snapshot: snapshotInfo(),
    store: storeSize(),
    admin: await adminOpen(),
  };
}

function header(st) {
  const lines = [
    c.bold("  Grounded Docs · mantenimiento del plugin"),
    c.dim("  " + "─".repeat(60)),
    `  Publicado    ${st.published ? c.bold(st.published) : c.yellow("sin instalar")}${st.plugin ? c.dim(`  plugin ${st.plugin}`) : ""}${st.compiled ? c.dim(`  compilado ${st.compiled}`) : ""}`,
  ];
  if (st.available) lines.push(`  Última npm   ${c.bold(st.available)}  ${c.yellow("⬆ actualización disponible")}`);
  else if (st.latest) lines.push(`  Última npm   ${st.latest}  ${c.green("· al día")}`);
  else lines.push(`  Última npm   ${c.yellow("no se pudo consultar npm")}`);
  lines.push(
    `  Snapshot     ${
      st.snapshot.exists
        ? `data/${st.snapshot.hash}/documents.db ${c.dim(`(${mb(st.snapshot.size)} MB)`)}`
        : c.dim(st.published ? "no encontrado" : "—")
    }`,
  );
  lines.push(
    `  Base         ${
      st.store ? `data/store/documents.db ${c.dim(`(${mb(st.store)} MB)`)}` : c.dim("sin base editable")
    }` + (st.admin ? c.yellow("  · administración abierta en :6280") : ""),
  );
  return lines.join("\n");
}

function menu(st) {
  const lines = ["", `   ${c.bold("1")}  Ver estado`];
  if (st.available) lines.push(`   ${c.bold("2")}  ${c.green(`Actualizar a ${st.available}`)}`);
  else if (!st.published) lines.push(`   ${c.dim("2")}  ${c.dim("Actualizar · no hay nada instalado (usá 4)")}`);
  else if (st.latest) lines.push(`   ${c.dim("2")}  ${c.dim(`Actualizar · ya estás en la última (${st.published})`)}`);
  else lines.push(`   ${c.dim("2")}  ${c.dim("Actualizar · no se pudo consultar npm")}`);
  lines.push(
    `   ${c.bold("3")}  ${st.published ? "Instalar versión" : c.green("Instalar versión (primera instalación)")}`,
  );
  lines.push(`   ${c.bold("4")}  Actualizar documentación (indexar y publicar)`);
  lines.push(`   ${c.bold("q")}  Salir`);
  lines.push("");
  return lines.join("\n");
}

async function showStatus(st) {
  clear();
  console.log(c.bold("  Estado del plugin\n"));
  console.log(
    `  Publicado      ${st.published ?? "sin instalar"}  ·  plugin ${st.plugin}  ·  compilado ${st.compiled ?? "—"}`,
  );
  console.log(`  Última npm     ${st.latest ?? "no se pudo consultar"}`);
  console.log(`  Snapshot       ${st.snapshot.exists ? `data/${st.snapshot.hash}/documents.db  (${mb(st.snapshot.size)} MB)` : "—"}`);
  console.log(`  Base editable  ${st.store ? `data/store/documents.db  (${mb(st.store)} MB)` : "sin base"}`);

  try {
    const m = measureStoreCopy();
    if (!m) {
      console.log(c.dim("\n  Sin base editable todavía (data/store/documents.db)."));
      await pause();
      return;
    }
    console.log();
    console.log(c.bold("  Salud de la base editable"));
    console.log(`    integrity_check    ${m.integrity === "ok" ? c.green("ok") : c.red(m.integrity)}`);
    console.log(`    foreign_key_check  ${m.fk === 0 ? c.green("0 violaciones") : c.red(`${m.fk} violaciones`)}`);
    console.log(
      `    librerías ${m.counts.libraries} · versiones ${m.counts.versions} · páginas ${m.counts.pages}` +
        ` · documentos ${m.counts.documents} · vectores ${m.counts.vectors} · embeddings ${m.counts.embeddings}`,
    );
    const pending = pendingMigrations(st.compiled ?? st.published, m.applied);
    console.log(
      `    migraciones aplicadas ${m.applied.length}` +
        (pending.length ? c.yellow(`  ·  pendientes: ${pending.join(", ")}`) : "  ·  sin pendientes"),
    );
  } catch (e) {
    console.log(c.red("  No pude medir la base: " + e.message));
  }
  await pause();
}

function printVerdict({ errors, risks }, { pending, before, after }) {
  console.log();
  console.log(`  Migraciones pendientes: ${pending.length ? pending.join(", ") : "ninguna"}`);
  const rows = [
    ["librerías", "libraries"],
    ["versiones", "versions"],
    ["páginas", "pages"],
    ["documentos", "documents"],
    ["vectores", "vectors"],
    ["embeddings", "embeddings"],
  ];
  for (const [label, key] of rows) {
    const b = before.counts[key];
    const a = after.counts[key];
    const mark = a === b ? c.dim("=") : a < b ? c.red("▼") : c.green("▲");
    console.log(
      `    ${label.padEnd(11)} ${String(b).padStart(5)} → ${String(a).padStart(5)}  ${mark}`,
    );
  }
  console.log(
    `    integrity_check    ${after.integrity === "ok" ? c.green("ok") : c.red(after.integrity)}`,
  );
  console.log(`    foreign_key_check  ${after.fk === 0 ? c.green("0") : c.red(String(after.fk))}`);
  if (errors.length) {
    console.log();
    for (const e of errors) console.log(c.red("    ✖ " + e));
  }
  if (risks.length) {
    console.log();
    for (const r of risks) console.log(c.yellow("    ! " + r));
  }
  console.log();
}

function verifyPublished(version, expected) {
  const errors = [];
  let mcp = {};
  try {
    mcp = JSON.parse(fs.readFileSync(path.join(ROOT, "mcp.json"), "utf8"));
  } catch {
    errors.push("no pude leer mcp.json");
  }
  const args = mcp.mcpServers?.["grounded-docs"]?.args ?? [];
  if (!args.some((a) => String(a).includes(`server/${version}/`))) {
    errors.push(`mcp.json no apunta a server/${version}/`);
  }
  const hash = String(args.find((a) => String(a).includes("/data/")) ?? "").match(/data\/([0-9a-f]{12})/)?.[1];
  const file = hash ? path.join(DATA_DIR, hash, "documents.db") : null;
  if (!file || !fs.existsSync(file)) {
    errors.push(`no encuentro el snapshot nuevo en data/${hash ?? "?"}`);
    return { errors, hash: hash ?? null, size: 0 };
  }
  const snap = measure(file, { readonly: true });
  if (snap.integrity !== "ok") errors.push(`snapshot: integrity_check ${snap.integrity}`);
  if (snap.fk > 0) errors.push(`snapshot: foreign_key_check ${snap.fk}`);
  for (const [key, label] of Object.entries({
    libraries: "librerías",
    versions: "versiones",
    pages: "páginas",
    documents: "documentos",
    vectors: "vectores",
    embeddings: "embeddings",
  })) {
    const a = expected.counts[key];
    const s = snap.counts[key];
    if (typeof a === "number" && typeof s === "number" && s < a) {
      errors.push(`snapshot: las ${label} bajaron (${s} < ${a})`);
    }
  }
  return { errors, hash, size: snap.size };
}

let inFlight = null; // { manifests, stash, version, backup } mientras un flujo toca el proyecto

function beginMutation(backup, { stash = true } = {}) {
  const compiled = compiledVersion();
  inFlight = {
    manifests: readManifests(),
    // Solo se aparta el server cuando el flujo va a compilar: quien solo publica no lo toca.
    stash: stash && compiled ? stashServer(compiled) : null,
    version: compiled,
    backup,
    snapshots: listSnapshots(),
  };
}

function endMutation() {
  if (!inFlight) return;
  const dropped = dropServerStash(inFlight.stash);
  if (!dropped) console.log(c.yellow(`  Aviso: no pude borrar ${inFlight.stash}; borralo a mano.`));
  inFlight = null;
}

/** Vuelve servidor, base y manifiestos a como estaban y dice la verdad sobre lo que logró. */
function rollback(message) {
  const ctx = inFlight;
  inFlight = null;
  if (!ctx) {
    console.log(c.yellow(`  ${message}.`));
    return;
  }
  const problems = [];
  try {
    const current = compiledVersion();
    if (current && current !== ctx.version) {
      fs.rmSync(path.join(ROOT, "server", current), { recursive: true, force: true });
    }
    const r = restoreServer(ctx.stash, ctx.version);
    if (!r.ok) problems.push(...r.problems.map((p) => `server: ${p}`));
  } catch (e) {
    problems.push(`server: ${(e.message ?? String(e)).split("\n")[0]}`);
  }
  try {
    if (ctx.backup) {
      const r = restoreStoreFrom(ctx.backup);
      if (!r.ok) problems.push(...r.problems.map((p) => `base: ${p}`));
    } else {
      resetStore(); // no había base antes del intento: se borra la que creó
    }
  } catch (e) {
    problems.push(`base: ${(e.message ?? String(e)).split("\n")[0]}`);
  }
  try {
    const r = restoreManifests(ctx.manifests);
    if (!r.ok) problems.push(...r.problems.map((p) => `manifiestos: ${p}`));
  } catch (e) {
    problems.push(`manifiestos: ${(e.message ?? String(e)).split("\n")[0]}`);
  }
  try {
    const r = removeNewSnapshots(ctx.snapshots ?? []);
    if (!r.ok) problems.push(...r.problems.map((p) => `${p}`));
  } catch (e) {
    problems.push(`snapshots: ${(e.message ?? String(e)).split("\n")[0]}`);
  }
  if (problems.length === 0) {
    const base = ctx.backup ? "base restaurada del respaldo" : "se borró la base creada por el intento";
    console.log(c.yellow(`  ${message}: se volvió al estado anterior (servidor, ${base}, manifiestos).`));
  } else {
    console.log(c.red(`  ${message}; no se pudo dejar todo como estaba: ${problems.join(" | ")}`));
  }
}

async function updateFlow(st) {
  if (!st.published) {
    console.log(c.yellow("\n  No hay ninguna versión instalada todavía."));
    console.log("  Usá la opción 3 para instalar la primera versión.");
    return pause();
  }
  if (!st.available) {
    console.log(c.green(`\n  Ya estás en la última versión (${st.published}).`));
    return pause();
  }
  if (st.admin) {
    console.log(c.red(`\n  La administración está abierta en ${ADMIN_URL}.`));
    console.log("  Cerrá la administración y volvé a intentar.");
    return pause();
  }
  if (!st.snapshot.exists) {
    console.log(c.red("\n  No encuentro el snapshot actual; revisá data/ y mcp.json antes de actualizar."));
    return pause();
  }
  if (!st.store) {
    console.log(c.red("\n  No hay base editable en data/store: no puedo ensayar las migraciones."));
    return pause();
  }

  console.log(`\n  Actualizar Grounded Docs ${c.bold(st.published)} → ${c.bold(st.available)}\n`);
  console.log(c.dim("   1. respalda la base editable"));
  console.log(c.dim("   2. compila la versión nueva en server/"));
  console.log(c.dim("   3. aplica las migraciones sobre una COPIA de la base"));
  console.log(c.dim("   4. verifica integridad, claves foráneas, conteos y vectores"));
  console.log(c.dim("   5. si hay riesgos frena; si todo está limpio, pide confirmación y publica"));
  console.log(c.dim("   Cualquier fallo vuelve atrás el servidor, la base y los manifiestos."));
  const start = (await ask(c.dim("\n  ¿Empezar? [s/N] "))).trim().toLowerCase();
  if (start !== "s" && start !== "si" && start !== "sí") return;

  let backup = null;
  try {
    step("Respaldando la base");
    backup = backupStore(st.published);
    console.log(c.dim("    " + path.relative(ROOT, backup)));

    step("Anotando el hash de las migraciones ya aplicadas");
    const before = measureStoreCopy();
    recordApplied(st.compiled ?? st.published, before.applied);

    beginMutation(backup);

    step(`Compilando Grounded Docs ${st.available}`);
    buildVersion(st.available);

    step("Ensayando las migraciones sobre una copia");
    const run = rehearsal(st.available);
    if (run.failure) {
      console.log(c.red("\n  Las migraciones fallaron en el ensayo:\n    " + run.failure.replace(/\n/g, "\n    ")));
      rollback("No se publicó nada");
      return pause();
    }

    step("Analizando riesgos");
    const pending = pendingMigrations(st.available, run.before.applied);
    const verdict = analyze({
      before: run.before,
      after: run.after,
      destructive: destructivePending(st.available, pending),
      edited: editedApplied(st.available, run.before.applied),
      outOfOrder: outOfOrder(pending, run.before.applied),
    });
    printVerdict(verdict, { pending, before: run.before, after: run.after });

    if (verdict.errors.length) {
      rollback("Hay errores: no se publicó nada");
      return pause();
    }
    if (verdict.risks.length) {
      const word = (await ask(c.yellow("  Hay riesgos. Escribí ENTIENDO para continuar: "))).trim().toUpperCase();
      if (word !== "ENTIENDO") {
        rollback("No se publicó nada");
        return pause();
      }
    }

    const confirm = (await ask(`  ¿Publicar Grounded Docs ${c.bold(st.available)} en el plugin? [s/N] `))
      .trim()
      .toLowerCase();
    if (confirm !== "s" && confirm !== "si" && confirm !== "sí") {
      rollback("No se publicó nada");
      return pause();
    }

    step("Publicando");
    publishVersion(st.available);

    step("Verificando el snapshot publicado");
    const check = verifyPublished(st.available, run.after);
    if (check.errors.length) {
      for (const e of check.errors) console.log(c.red("    ✖ " + e));
      rollback("La verificación final falló");
      return pause();
    }

    endMutation();
    console.log(c.green(`\n  ✔ Grounded Docs ${st.available} publicado`));
    console.log(`    snapshot  data/${check.hash}/documents.db  (${mb(check.size)} MB)`);
    console.log(`    plugin    ${pluginVersion()}`);
    if (backup) console.log(c.dim(`    respaldo  ${path.relative(ROOT, backup)}`));
    console.log(c.dim("\n    mcp.json ya apunta a la versión nueva."));
    return pause();
  } catch (e) {
    console.log(c.red("\n  " + (e.message ?? String(e)).split("\n").slice(0, 8).join("\n  ")));
    rollback("Falló la actualización");
    if (backup) console.log(c.dim("  Respaldo de la base: " + path.relative(ROOT, backup)));
    return pause();
  }
}

function printVersionGrid(versions, published, latest) {
  const cell = (v) => `${v}${v === published ? "*" : " "}${v !== published && v === latest ? "^" : " "}`;
  const cols = 4;
  for (let i = 0; i < versions.length; i += cols) {
    console.log("   " + versions.slice(i, i + cols).map((v) => cell(v).padEnd(16)).join(""));
  }
}

function verifyInstalled(version) {
  const errors = [];
  const base = verifyPublished(version, { counts: {} });
  errors.push(...base.errors);
  let applied = 0;
  try {
    const m = measureStoreCopy();
    if (!m) {
      errors.push("no hay base editable en data/store después de publicar");
    } else {
      applied = m.applied.length;
      const expected = listMigrations(version).length;
      if (applied !== expected) errors.push(`la base tiene ${applied} migraciones aplicadas y ${version} trae ${expected}`);
      if (m.integrity !== "ok") errors.push(`base: integrity_check ${m.integrity}`);
      if (m.fk > 0) errors.push(`base: foreign_key_check ${m.fk}`);
    }
  } catch (e) {
    errors.push("no pude medir la base: " + e.message);
  }
  return { errors, hash: base.hash, size: base.size, applied };
}

async function installFlow(st) {
  if (st.admin) {
    console.log(c.red(`\n  La administración está abierta en ${ADMIN_URL}.`));
    console.log("  Cerrá la administración y volvé a intentar.");
    return pause();
  }
  const versions = availableVersions();
  if (!versions?.length) {
    console.log(c.red("\n  No pude consultar las versiones publicadas en npm."));
    return pause();
  }

  clear();
  console.log(c.bold("\n  Instalar una versión de @arabold/docs-mcp-server en limpio\n"));
  console.log(c.dim("  * = publicada ahora   ^ = última en npm   (últimas 16; podés escribir cualquier publicada)\n"));
  printVersionGrid(versions.slice(-16), st.published, st.latest);
  const input = (await ask(c.dim("\n  versión (o 'q' para volver) › "))).trim();
  if (!input || input.toLowerCase() === "q") return;
  const version = pickVersion(versions, input);
  if (!version) {
    console.log(c.red(`\n  "${input}" no es una versión publicada de @arabold/docs-mcp-server.`));
    return pause();
  }

  console.log(`\n  Instalar Grounded Docs ${c.bold(version)} ${c.red("EN LIMPIO")} — destructivo con la base\n`);
  console.log(c.dim(`   · compila ${version} en server/ (reemplaza ${st.compiled ?? "lo que haya"})`));
  console.log(
    c.dim(
      st.store
        ? `   · borra data/store/documents.db y crea una base NUEVA vacía con las migraciones de ${version}`
        : `   · crea data/store/documents.db (base NUEVA vacía) con las migraciones de ${version}`,
    ),
  );
  console.log(c.dim(`   · publica el snapshot y repunta mcp.json a ${version}`));
  console.log(
    c.dim(
      st.store
        ? "   Antes respalda la base actual en data/store/respaldo-…"
        : "   No hay base editable todavía: no hay datos que perder.",
    ),
  );
  const confirm = (await ask(`\n  Escribí ${c.bold(version)} para confirmar (otra cosa cancela): `)).trim();
  if (confirm !== version) {
    console.log(c.yellow("\n  No coincide: no se hizo nada."));
    return pause();
  }

  let backup = null;
  try {
    if (st.store) {
      step("Respaldando la base actual");
      backup = backupStore(st.published ?? "actual");
      console.log(c.dim("    " + path.relative(ROOT, backup)));
    }

    beginMutation(backup);

    step(`Compilando Grounded Docs ${version}`);
    buildVersion(version);

    step("Reseteando la base editable");
    resetStore();

    step(`Creando la base vacía con las migraciones de ${version}`);
    runServer(version, STORE);

    step("Publicando el snapshot de la base nueva");
    publishVersion(version);

    step("Verificando");
    const check = verifyInstalled(version);
    if (check.errors.length) {
      for (const e of check.errors) console.log(c.red("    ✖ " + e));
      rollback("La verificación falló");
      return pause();
    }

    endMutation();
    console.log(c.green(`\n  ✔ Grounded Docs ${version} instalada en limpio`));
    console.log(`    base       ${check.applied} migraciones aplicadas  (data/store/documents.db)`);
    console.log(`    snapshot   data/${check.hash}/documents.db  (${mb(check.size)} MB)`);
    console.log(`    plugin     ${pluginVersion()}`);
    if (backup) console.log(c.dim(`    respaldo   ${path.relative(ROOT, backup)}`));
    if (st.latest && version !== st.latest) {
      console.log(c.dim(`\n    Volvé al menú: la opción 2 va a ofrecer actualizar a ${st.latest}.`));
    }
    return pause();
  } catch (e) {
    console.log(c.red("\n  " + (e.message ?? String(e)).split("\n").slice(0, 8).join("\n  ")));
    rollback("Falló la instalación");
    if (backup) console.log(c.dim("  Respaldo de la base: " + path.relative(ROOT, backup)));
    return pause();
  }
}

async function docsFlow(st) {
  if (!st.published || !st.compiled) {
    console.log(c.yellow("\n  No hay ninguna versión instalada. Usá la opción 3 primero."));
    return pause();
  }
  if (st.admin) {
    console.log(c.red(`\n  La administración está abierta en ${ADMIN_URL}.`));
    console.log("  Cerrá la administración y volvé a intentar.");
    return pause();
  }
  if (!measureStoreCopy()) {
    console.log(c.red("\n  No hay base editable en data/store."));
    return pause();
  }

  console.log("\n  Actualizar documentación\n");
  console.log(c.dim("   Se abre la administración en :6280 para que agregues o actualices documentación."));
  console.log(c.dim("   Cuando termines, volvé a la TUI y se publica el snapshot nuevo para el MCP."));
  await ask(c.dim("\n  Enter para abrir la administración… "));
  await dashboard(ask);

  const after = measureStoreCopy();
  if (!after) {
    console.log(c.red("\n  La base editable desapareció; no hay nada para publicar."));
    return pause();
  }
  // Se compara la base editable contra el snapshot publicado: así entra cualquier cambio,
  // incluso uno que ya estaba en la base antes de abrir la administración.
  const published = st.snapshot.exists ? measure(st.snapshot.file, { readonly: true }) : null;
  const changed =
    !published ||
    after.fingerprint !== published.fingerprint ||
    after.counts.libraries !== published.counts.libraries ||
    after.counts.pages !== published.counts.pages ||
    after.counts.documents !== published.counts.documents;
  if (!changed) {
    console.log(c.dim("\n  La base editable es igual al snapshot publicado: no hay nada para publicar."));
    return pause();
  }
  const from = published?.counts ?? { libraries: 0, pages: 0, documents: 0 };
  console.log(
    `\n  Cambios para publicar: librerías ${from.libraries} → ${after.counts.libraries}, ` +
      `páginas ${from.pages} → ${after.counts.pages}, documentos ${from.documents} → ${after.counts.documents}.`,
  );
  if (!after.counts.documents) {
    console.log(c.red("  La base quedó vacía: no se publica un snapshot vacío."));
    return pause();
  }
  const go = (await ask(c.dim("\n  ¿Publicar el snapshot nuevo para el MCP? [S/n] "))).trim().toLowerCase();
  if (go === "n" || go === "no") {
    console.log(c.yellow("  No se publicó: la documentación queda solo en la base editable."));
    return pause();
  }

  let backup = null;
  try {
    step("Respaldando la base");
    backup = backupStore(st.published);
    console.log(c.dim("    " + path.relative(ROOT, backup)));

    beginMutation(backup, { stash: false });

    step("Publicando el snapshot de la base actual");
    publishVersion(compiledVersion());

    step("Verificando el snapshot publicado");
    const check = verifyPublished(compiledVersion(), after);
    if (check.errors.length) {
      for (const e of check.errors) console.log(c.red("    ✖ " + e));
      rollback("La verificación falló");
      return pause();
    }

    endMutation();
    console.log(c.green("\n  ✔ Documentación publicada"));
    console.log(`    snapshot  data/${check.hash}/documents.db  (${mb(check.size)} MB)`);
    console.log(`    plugin    ${pluginVersion()}`);
    console.log(c.dim(`    respaldo  ${path.relative(ROOT, backup)}`));
    console.log(c.dim("\n    mcp.json ya apunta a la versión nueva del snapshot."));
    return pause();
  } catch (e) {
    console.log(c.red("\n  " + (e.message ?? String(e)).split("\n").slice(0, 8).join("\n  ")));
    rollback("Falló la publicación");
    if (backup) console.log(c.dim("  Respaldo de la base: " + path.relative(ROOT, backup)));
    console.log(c.dim("  La documentación indexada sigue en data/store: se puede volver a publicar."));
    return pause();
  }
}

async function main() {
  while (true) {
    const st = await readState();
    clear();
    console.log(header(st));
    console.log(menu(st));
    const opt = (await ask(c.dim("   opción › "))).trim().toLowerCase();
    if (opt === "1") await showStatus(st);
    else if (opt === "2") await updateFlow(st);
    else if (opt === "3") await installFlow(st);
    else if (opt === "4") await docsFlow(st);
    else if (opt === "q" || opt === "0") break;
    else if (opt !== "") {
      console.log(c.yellow("  Opción no válida."));
      await pause();
    }
  }
  rl.close();
}

process.on("SIGINT", () => {
  if (inFlight) rollback("Interrumpido con Ctrl+C");
  console.log("\n  Hasta luego.");
  process.exit(0);
});

await main();
