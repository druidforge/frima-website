#!/usr/bin/env node
/**
 * Prints every stored contact-form lead, newest first.
 *
 * This site has no admin page, and building one for a form that takes a
 * handful of enquiries a week would be more surface than it is worth. The
 * leads live in the same Vercel Blob store as the invitations project, so
 * this reads them straight out of it.
 *
 *   BLOB_READ_WRITE_TOKEN=... node scripts/read-leads.mjs
 *   BLOB_READ_WRITE_TOKEN=... node scripts/read-leads.mjs --json
 *
 * The token is the one from the Vercel project's environment
 * (Storage > the blob store > .env.local tab). `vercel env pull` writes it
 * into .env.local, which this reads if no token is in the environment.
 */

import { readFile } from "node:fs/promises";
import { list } from "@vercel/blob";

const PREFIX = "leads/";

async function token() {
  if (process.env.BLOB_READ_WRITE_TOKEN) return process.env.BLOB_READ_WRITE_TOKEN;
  for (const file of [".env.local", ".env"]) {
    try {
      const text = await readFile(new URL(`../${file}`, import.meta.url), "utf8");
      const match = text.match(/^BLOB_READ_WRITE_TOKEN=["']?([^"'\n]+)/m);
      if (match) return match[1];
    } catch {
      /* next candidate */
    }
  }
  return null;
}

const rwToken = await token();
if (!rwToken) {
  console.error(
    "No BLOB_READ_WRITE_TOKEN found.\n" +
      "Connect a blob store to this Vercel project, then run `vercel env pull`,\n" +
      "or pass the token inline:\n\n" +
      "  BLOB_READ_WRITE_TOKEN=vercel_blob_rw_... node scripts/read-leads.mjs\n",
  );
  process.exit(1);
}

const blobs = [];
let cursor;
for (;;) {
  const page = await list({ prefix: PREFIX, cursor, limit: 1000, token: rwToken });
  blobs.push(...page.blobs);
  if (!page.hasMore || !page.cursor) break;
  cursor = page.cursor;
}

const leads = (
  await Promise.all(
    blobs.map(async (blob) => {
      try {
        const response = await fetch(blob.url, { cache: "no-store" });
        return response.ok ? await response.json() : null;
      } catch {
        return null;
      }
    }),
  )
)
  .filter(Boolean)
  .sort((a, b) => String(b.receivedAt).localeCompare(String(a.receivedAt)));

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(leads, null, 2));
  process.exit(0);
}

if (!leads.length) {
  console.log(`No leads stored yet (prefix "${PREFIX}").`);
  process.exit(0);
}

for (const lead of leads) {
  const when = new Date(lead.receivedAt).toLocaleString("hr-HR");
  // A lead that was stored but never notified is the one that needs chasing,
  // so it is the only thing shouted about here.
  const flag = lead.emailed ? "" : "  ⚠ NIJE POSLAN E-MAIL";
  console.log(`\n── ${lead.id}  ${when}  [${lead.locale}]${flag}`);
  console.log(`   ${lead.name}  <${lead.email}>`);
  if (lead.company) console.log(`   ${lead.company}`);
  const shape = [lead.service, lead.budget].filter(Boolean).join(" · ");
  if (shape) console.log(`   ${shape}`);
  if (lead.message) console.log(`\n   ${String(lead.message).replace(/\n/g, "\n   ")}`);
}

console.log(`\n${leads.length} lead(s).\n`);
