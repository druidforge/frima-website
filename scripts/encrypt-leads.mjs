#!/usr/bin/env node
/**
 * Encrypts every stored lead that is still in plain text.
 *
 * Records written before encryption existed are readable by anyone holding
 * their URL. This rewrites each one through the same envelope the application
 * now uses, and deletes the plaintext blob it replaced - the point of the
 * exercise, since leaving it behind would make the encryption decorative.
 *
 *   RECORD_ENCRYPTION_KEY=... BLOB_READ_WRITE_TOKEN=... node scripts/encrypt-leads.mjs --dry-run
 *   RECORD_ENCRYPTION_KEY=... BLOB_READ_WRITE_TOKEN=... node scripts/encrypt-leads.mjs
 *
 * Both values are read from .env.local when absent from the
 * environment. Safe to run more than once: an already-encrypted record is
 * recognised and skipped.
 */

import { readFile } from "node:fs/promises";
import { createCipheriv, randomBytes } from "node:crypto";
import { del, list, put } from "@vercel/blob";

const PREFIXES = ["leads/"];
const DRY_RUN = process.argv.includes("--dry-run");

async function fromEnvFile(name) {
  for (const file of [".env.local", ".env"]) {
    try {
      const text = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
      const match = text.match(new RegExp(`^${name}=["']?([^"'\\n]+)`, "m"));
      if (match) return match[1];
    } catch {
      /* next candidate */
    }
  }
  return null;
}

const token = process.env.BLOB_READ_WRITE_TOKEN || (await fromEnvFile("BLOB_READ_WRITE_TOKEN"));
const keyRaw = process.env.RECORD_ENCRYPTION_KEY || (await fromEnvFile("RECORD_ENCRYPTION_KEY"));

if (!token) {
  console.error("No BLOB_READ_WRITE_TOKEN found.");
  process.exit(1);
}
if (!keyRaw) {
  console.error(
    "No RECORD_ENCRYPTION_KEY found. Generate one with:\n" +
      '  node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64\'))"\n' +
      "then set it in Vercel and in .env.local before running this.",
  );
  process.exit(1);
}

const key = Buffer.from(keyRaw, "base64");
if (key.length !== 32) {
  console.error(`RECORD_ENCRYPTION_KEY must be 32 bytes of base64; got ${key.length}.`);
  process.exit(1);
}

function seal(json) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(json, "utf8"), cipher.final()]);
  return JSON.stringify({
    v: 1,
    alg: "A256GCM",
    iv: iv.toString("base64"),
    ct: ct.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  });
}

let converted = 0;
let skipped = 0;
let failed = 0;

for (const prefix of PREFIXES) {
  const blobs = [];
  let cursor;
  for (;;) {
    const page = await list({ prefix, cursor, limit: 1000, token });
    blobs.push(...page.blobs);
    if (!page.hasMore || !page.cursor) break;
    cursor = page.cursor;
  }

  for (const blob of blobs) {
    if (!blob.pathname.endsWith(".json")) continue;

    let text;
    try {
      const response = await fetch(blob.url, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      text = await response.text();
    } catch (error) {
      console.error(`  ✗ ${blob.pathname} — could not read: ${error.message}`);
      failed += 1;
      continue;
    }

    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      console.error(`  ✗ ${blob.pathname} — not JSON, left alone`);
      failed += 1;
      continue;
    }

    if (parsed && parsed.v === 1 && parsed.alg === "A256GCM") {
      skipped += 1;
      continue;
    }

    if (DRY_RUN) {
      console.log(`  → would encrypt ${blob.pathname}`);
      converted += 1;
      continue;
    }

    try {
      // Written to the same pathname first, so the record exists encrypted
      // before the plaintext one is removed. A failure in between leaves two
      // readable copies, never none.
      const written = await put(blob.pathname, seal(text), {
        access: "public",
        contentType: "application/json",
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge: 60,
        token,
      });
      if (written.url !== blob.url) await del(blob.url, { token });
      console.log(`  ✓ ${blob.pathname}`);
      converted += 1;
    } catch (error) {
      console.error(`  ✗ ${blob.pathname} — ${error.message}`);
      failed += 1;
    }
  }
}

console.log(
  `\n${DRY_RUN ? "[dry run] " : ""}${converted} encrypted, ${skipped} already encrypted, ${failed} failed.`,
);
if (failed) process.exit(1);
