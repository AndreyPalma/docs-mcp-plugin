// Lógica pura del control de riesgos de una actualización.
// Se prueba en tools/tui/risks.test.mjs (node --test tools/tui).

const COUNT_LABELS = {
  libraries: "librerías",
  versions: "versiones",
  pages: "páginas",
  documents: "documentos",
  vectors: "vectores",
  embeddings: "embeddings",
};

/** Compara dos versiones semver. Devuelve <0, 0 o >0. */
export function compareVersions(a, b) {
  const part = (v) => {
    const [core, pre] = String(v).split("-");
    return { nums: core.split(".").map((n) => Number(n) || 0), pre: pre ?? "" };
  };
  const pa = part(a);
  const pb = part(b);
  for (let i = 0; i < 3; i++) {
    const d = (pa.nums[i] ?? 0) - (pb.nums[i] ?? 0);
    if (d !== 0) return d;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1; // 3.8.0 > 3.8.0-beta.1
  if (!pb.pre) return -1;
  return pa.pre < pb.pre ? -1 : 1;
}

/** Elige una versión de la lista de npm. Devuelve la versión exacta o null. */
export function pickVersion(versions, input) {
  const want = String(input ?? "").trim().replace(/^v/i, "");
  if (!want) return null;
  if (/^(latest|ultima|última)$/i.test(want)) return [...versions].sort(compareVersions).pop() ?? null;
  return versions.includes(want) ? want : null;
}

/** ¿La base editable difiere del snapshot publicado? (sin snapshot publicado, siempre sí) */
export function docsChanged(after, published) {
  if (!published) return true;
  return (
    after.fingerprint !== published.fingerprint ||
    after.counts.libraries !== published.counts.libraries ||
    after.counts.pages !== published.counts.pages ||
    after.counts.documents !== published.counts.documents
  );
}

/** Sentencias de una migración que pueden destruir datos o reescribirlos. */
export function destructiveStatements(sql) {
  const clean = String(sql)
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ");
  const found = [];
  const scan = (re, label) => {
    for (const m of clean.matchAll(re)) found.push(label(m));
  };
  scan(/\bDELETE\s+FROM\s+["`]?(\w+)/gi, (m) => `DELETE FROM ${m[1]}`);
  scan(/\bDROP\s+TABLE\s+(?:IF\s+EXISTS\s+)?["`]?(\w+)/gi, (m) => `DROP TABLE ${m[1]}`);
  scan(/\bDROP\s+COLUMN\s+["`]?(\w+)/gi, (m) => `DROP COLUMN ${m[1]}`);
  scan(
    /\bUPDATE\s+["`]?(\w+)["`]?\s+SET\s+embedding\b/gi,
    (m) => `UPDATE ${m[1]} SET embedding (re-encodea vectores)`,
  );
  return [...new Set(found)];
}

/**
 * Veredicto del ensayo.
 * errors: bloquean la publicación (no hay forma de seguir).
 * risks: alertas que exigen una confirmación explícita del usuario.
 */
export function analyze({ before, after, destructive = {}, edited = [], outOfOrder = [] }) {
  const errors = [];
  const risks = [];

  if (after.integrity !== "ok") errors.push(`integrity_check: ${after.integrity}`);
  if (after.fk > 0) errors.push(`foreign_key_check: ${after.fk} violación(es) de claves foráneas`);

  for (const [key, label] of Object.entries(COUNT_LABELS)) {
    const b = before.counts?.[key];
    const a = after.counts?.[key];
    if (typeof b === "number" && typeof a === "number" && a < b) {
      errors.push(`las ${label} bajaron: ${b} → ${a}`);
    }
    if (typeof b === "number" && typeof a !== "number") {
      errors.push(`no se pudo medir ${label} después de migrar (¿la tabla desapareció o cambió de nombre?)`);
    }
  }

  for (const file of edited) errors.push(`migración ya aplicada fue editada en la versión nueva: ${file}`);
  for (const file of outOfOrder) risks.push(`migración nueva fuera de orden: ${file}`);
  for (const [file, list] of Object.entries(destructive)) {
    if (list?.length) risks.push(`${file}: ${list.join(", ")}`);
  }

  return { errors, risks };
}
