// Compila Grounded Docs a server/<versión>/dist/server.js.
//   node tools/build-server.mjs 3.8.0
// El JavaScript se fusiona en server.js. En node_modules quedan solo los paquetes
// que no se pueden fusionar: los nativos y los que leen archivos de su carpeta.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { PKG, SERVER_DIR, mb, npmCli } from "./lib.mjs";

// Nativos o que se cargan por ruta. El resto se detecta al compilar.
const EXTERNAL = new Set(["better-sqlite3", "sqlite-vec", "tree-sitter", "playwright", "playwright-core"]);
const USES_OWN_FILES = /\b__dirname\b|\b__filename\b|\bimport\.meta\.(url|dirname|filename)\b|\brequire\.resolve\b|\bnode-gyp-build\b|\.node\b['"]/;
const [version, platform = process.platform, arch = process.arch] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? "")) {
  console.error("Uso: node tools/build-server.mjs <versión exacta>");
  process.exit(1);
}
if (platform !== "win32") console.warn(`AVISO: compilando para ${platform}-${arch}, no para Windows.`);

function npmInstall(dir, ...args) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "package.json"), "{}");
  execFileSync(process.execPath, [
    npmCli(), "install", ...args, "--ignore-scripts", "--no-audit", "--no-fund", "--loglevel=error",
  ], { stdio: "inherit", cwd: dir });
}

// En Windows no se puede reemplazar un servidor en uso: se comprueba antes de empezar.
for (const name of fs.existsSync(SERVER_DIR) ? fs.readdirSync(SERVER_DIR) : []) {
  const dir = path.join(SERVER_DIR, name);
  try {
    fs.renameSync(dir, `${dir}.tmp`);
    fs.renameSync(`${dir}.tmp`, dir);
  } catch {
    console.error(`server/${name} está en uso. Detén el MCP grounded-docs o cierra VS Code y repite.`);
    process.exit(1);
  }
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), "docs-mcp-build-"));
try {
  console.log(`Descargando ${PKG}@${version} para ${platform}-${arch}...`);
  const src = path.join(work, "src");
  const tool = path.join(work, "tool");
  npmInstall(src, `${PKG}@${version}`, `--os=${platform}`, `--cpu=${arch}`);
  // better-sqlite3 12.x no trae el binario en el paquete (13.x sí): lo baja su
  // script de instalación, que --ignore-scripts saltea.
  const sqliteDir = path.join(src, "node_modules", "better-sqlite3");
  const hasBinding =
    fs.existsSync(sqliteDir) &&
    fs.readdirSync(sqliteDir, { recursive: true }).some((f) => String(f).endsWith(".node"));
  if (fs.existsSync(sqliteDir) && !hasBinding) {
    console.log("Descargando el binario nativo de better-sqlite3...");
    execFileSync(process.execPath, [npmCli(), "rebuild", "better-sqlite3"], { cwd: src, stdio: "inherit" });
  }
  npmInstall(tool, "esbuild@0.28.2");
  const { build } = createRequire(path.join(tool, "package.json"))("esbuild");

  const modules = path.join(src, "node_modules");
  const pkgDir = path.join(modules, ...PKG.split("/"));
  const out = path.join(work, "out");
  const slash = (p) => p.split(path.sep).join("/");

  console.log("Compilando server.js...");
  const packageOf = (file) => slash(file).match(/.*\/?node_modules\/((?:@[^/]+\/)?[^/]+)\//)?.[1];
  const compile = () => build({
    stdin: {
      contents: [path.join(import.meta.dirname, "watchdog.mjs"), path.join(pkgDir, "dist", "index.js")]
        .map((f) => `import ${JSON.stringify(slash(f))};`).join("\n"),
      resolveDir: src,
      sourcefile: "entry.mjs",
    },
    outfile: path.join(out, "dist", "server.js"),
    absWorkingDir: src,
    bundle: true, platform: "node", format: "esm", target: "node22.14",
    external: [...EXTERNAL], metafile: true, legalComments: "eof", logLevel: "error",
    loader: { ".node": "empty" },
    banner: {
      js: 'import{createRequire as __cr}from"node:module";const require=__cr(import.meta.url);',
    },
  });
  // Se repite hasta que ningún paquete fusionado dependa de sus propios archivos.
  let metafile;
  for (;;) {
    ({ metafile } = await compile());
    const before = EXTERNAL.size;
    for (const input of Object.keys(metafile.inputs)) {
      const name = packageOf(input);
      if (!name || name === PKG) continue;
      if (USES_OWN_FILES.test(fs.readFileSync(path.join(src, input), "utf8"))) EXTERNAL.add(name);
    }
    if (EXTERNAL.size === before) break;
  }
  for (const item of ["db", "public", "package.json", "LICENSE"]) {
    fs.cpSync(path.join(pkgDir, item), path.join(out, item), { recursive: true });
  }

  // Copia los paquetes externos y todo lo que necesitan, en la misma posición.
  const keep = (rel) => {
    const base = path.posix.basename(rel);
    if (/^(test|tests|__tests__)\//.test(rel)) return false;
    if (/^(licen[sc]e|notice|copying)/i.test(base)) return true;
    if (/\.(map|md|markdown|c|cc|cpp|h|hpp|gyp|gypi|tsbuildinfo)$/i.test(base)) return false;
    if (/\.([cm]?ts|tsx)$/i.test(base) || base === ".gitignore") return false;
    const pre = rel.match(/^prebuilds\/([^/]+)/);
    return !pre || pre[1].replace(/\.node$/, "") === `${platform}-${arch}`;
  };
  const done = new Set();
  function copyPackage(name, from) {
    let dir = from;
    let found;
    for (;;) {
      found = path.join(dir, "node_modules", ...name.split("/"));
      if (fs.existsSync(path.join(found, "package.json"))) break;
      if (dir === src) return; // dependencia opcional de otra plataforma
      dir = path.dirname(dir);
    }
    if (done.has(found)) return;
    done.add(found);
    const rel = path.relative(modules, found);
    for (const e of fs.readdirSync(found, { recursive: true, withFileTypes: true })) {
      if (!e.isFile()) continue;
      const file = path.join(e.parentPath, e.name);
      const inside = slash(path.relative(found, file));
      if (inside.startsWith("node_modules/") || !keep(inside)) continue;
      const target = path.join(out, "node_modules", rel, inside);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.copyFileSync(file, target);
    }
    const meta = JSON.parse(fs.readFileSync(path.join(found, "package.json"), "utf8"));
    for (const dep of Object.keys({ ...meta.dependencies, ...meta.optionalDependencies })) {
      copyPackage(dep, found);
    }
  }
  for (const output of Object.values(metafile.outputs)) {
    for (const { path: spec, external } of output.imports) {
      const name = spec.split("/").slice(0, spec.startsWith("@") ? 2 : 1).join("/");
      if (external && EXTERNAL.has(name)) copyPackage(name, src);
    }
  }

  // Una carpeta por versión: VS Code agrega la nueva sin pisar archivos en uso.
  fs.rmSync(SERVER_DIR, { recursive: true, force: true });
  fs.cpSync(out, path.join(SERVER_DIR, version), { recursive: true });
  const files = fs.readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile());
  const sizes = files.map((e) => [fs.statSync(path.join(e.parentPath, e.name)).size, e.name]).sort((a, b) => b[0] - a[0]);
  console.log(`Listo: server/${version} (${files.length} archivos, ${mb(sizes.reduce((s, [n]) => s + n, 0))} MB)`);
  console.log(`Sin fusionar: ${[...EXTERNAL].join(", ")}`);
  console.log(`Archivo más grande: ${sizes[0][1]} (${mb(sizes[0][0])} MB; GitHub admite hasta 100)`);
  if (sizes[0][0] > 100 * 1024 * 1024) throw new Error("GitHub rechazará ese archivo.");
} finally {
  // En Windows esbuild.exe puede seguir tomado un instante: la limpieza del temporal
  // nunca puede hacer fallar un build que ya terminó bien.
  for (let i = 0; i < 4; i++) {
    try {
      fs.rmSync(work, { recursive: true, force: true });
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}
