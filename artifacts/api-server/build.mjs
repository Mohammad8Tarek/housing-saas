import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { rm } from "node:fs/promises";

// Plugins (e.g. 'esbuild-plugin-pino') may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  const distDir = path.resolve(artifactDir, "dist");
  await rm(distDir, { recursive: true, force: true });

  await esbuild({
    entryPoints: [
      path.resolve(artifactDir, "src/index.ts"),
      path.resolve(artifactDir, "src/run-migration.ts"),
    ],
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    // Some packages may not be bundleable, so we externalize them, we can add more here as needed.
    // Some of the packages below may not be imported or installed, but we're adding them in case they are in the future.
    // Examples of unbundleable packages:
    // - uses native modules and loads them dynamically (e.g. sharp)
    // - use path traversal to read files (e.g. @google-cloud/secret-manager loads sibling .proto files)
    external: [
      "*.node",
      "sharp",
      "better-sqlite3",
      "sqlite3",
      "canvas",
      "bcrypt",
      "argon2",
      "fsevents",
      "re2",
      "farmhash",
      "xxhash-addon",
      "bufferutil",
      "utf-8-validate",
      "ssh2",
      "cpu-features",
      "dtrace-provider",
      "isolated-vm",
      "lightningcss",
      "pg-native",
      "oracledb",
      "mongodb-client-encryption",
      "nodemailer",
      "handlebars",
      "knex",
      "typeorm",
      "protobufjs",
      "onnxruntime-node",
      "@tensorflow/*",
      "@prisma/client",
      "@mikro-orm/*",
      "@grpc/*",
      "@swc/*",
      "@aws-sdk/*",
      "@azure/*",

      "@google-cloud/*",
      "@google/*",
      "googleapis",
      "firebase-admin",
      "@parcel/watcher",
      "@sentry/profiling-node",
      "@opentelemetry/*",
      "@tree-sitter/*",
      "aws-sdk",
      "classic-level",
      "dd-trace",
      "ffi-napi",
      "grpc",
      "hiredis",
      "kerberos",
      "leveldown",
      "miniflare",
      "mysql2",
      "newrelic",
      "odbc",
      "piscina",
      "realm",
      "ref-napi",
      "rocksdb",
      "sass-embedded",
      "sequelize",
      "serialport",
      "snappy",
      "tinypool",
      "usb",
      "workerd",
      "wrangler",
      "zeromq",
      "zeromq-prebuilt",
      "playwright",
      "puppeteer",
      "puppeteer-core",
      "electron",
      "connect-pg-simple",
      "ioredis",
      "bullmq",
      "@whiskeysockets/baileys",
      "qrcode",
    ],
    sourcemap: "linked",
    plugins: [
      // pino relies on workers to handle logging, instead of externalizing it we use a plugin to handle it
      esbuildPluginPino({ transports: ["pino-pretty"] }),
    ],
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';
globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);

// Load .env before any bundled code runs (ESM hoisting workaround)
(function loadEnvEarly() {
  const fs = globalThis.require('fs');
  const dir = globalThis.__dirname;
  for (const rel of ['..', '../..', '../../..']) {
    const fp = __bannerPath.resolve(dir, rel, '.env');
    if (!fs.existsSync(fp)) continue;
    const raw = fs.readFileSync(fp, 'utf-8');
    for (const line of raw.split('\\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i === -1) continue;
      const k = t.slice(0, i).trim();
      if (!(k in process.env)) {
        process.env[k] = t.slice(i + 1).trim().replace(/^["'\`]|["'\`]$/g, '');
      }
    }
    break;
  }
})();
    `,
    },
  });
}

/**
 * Write the marker healthz reports.
 *
 * The commit comes from the checkout being compiled - git when the binary is
 * there, otherwise .git/HEAD read directly - never from an environment variable
 * that a service setting can pin to an older value. If neither is available the
 * marker is simply not written, and healthz reports no build instead of a
 * stale one.
 */
async function writeBuildInfo(distDir) {
  const { execFileSync } = await import("node:child_process");
  const { readFile, writeFile } = await import("node:fs/promises");
  const repoRoot = path.resolve(artifactDir, "../..");
  let commit = "";
  try {
    commit = execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: repoRoot,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    try {
      const head = (
        await readFile(path.join(repoRoot, ".git/HEAD"), "utf-8")
      ).trim();
      commit = head.startsWith("ref: ")
        ? (
            await readFile(path.join(repoRoot, ".git", head.slice(5)), "utf-8")
          ).trim()
        : head;
    } catch {
      commit = "";
    }
  }
  if (!commit) return;
  await writeFile(
    path.join(distDir, "build-info.json"),
    JSON.stringify({ commit, builtAt: new Date().toISOString() }, null, 2),
  );
}

buildAll()
  .then(() => writeBuildInfo(path.resolve(artifactDir, "dist")))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
