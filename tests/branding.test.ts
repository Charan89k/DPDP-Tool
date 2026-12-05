/**
 * CloudE5 — Branding regression tests: the product is CloudE5.
 *
 * Identifiers that keep the CloudE5 prefix on purpose, because renaming them would break stored data or
 * server configuration: the TLI_* role names, the TLI_ASSESSOR_EMAIL setting and the "TLI" platform
 * tenant type. The canonical questionnaire title comes from its source document and is not checked.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOTS = ["app", "components", "lib"];
// "TLI" as a word (not TLI_ROLE, isTliRole or the quoted "TLI" tenant type), or the former full name.
const OLD_BRAND = /Truth Labs|(?<![\w"'])TLI(?![\w"'-])/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.(tsx?|svg|css)$/.test(entry.name) ? [full] : [];
  });
}

describe("CloudE5 branding", () => {
  it("leaves no Truth Labs / TLI brand text in the application source", () => {
    const offenders = ROOTS.flatMap(sourceFiles).flatMap((file) =>
      fs
        .readFileSync(file, "utf8")
        .split("\n")
        .map((line, i) => ({ file, line: i + 1, text: line }))
        .filter(({ text }) => OLD_BRAND.test(text))
    );
    assert.deepEqual(offenders, [], offenders.map((o) => `${o.file}:${o.line}`).join("\n"));
  });

  it("names CloudE5 in page metadata, emails and the brand mark", () => {
    assert.match(fs.readFileSync("app/layout.tsx", "utf8"), /CloudE5/);
    assert.match(fs.readFileSync("lib/email/templates.ts", "utf8"), /const BRAND = "CloudE5"/);
    assert.match(fs.readFileSync("components/ui/brand-mark.tsx", "utf8"), /CloudE5/);
  });

  it("keeps the MFA key-derivation labels unchanged so enrolled authenticators keep working", () => {
    const mfa = fs.readFileSync("lib/auth/mfa.ts", "utf8");
    assert.match(mfa, /"cloude5:mfa-secret-encryption:v1"/);
    assert.match(mfa, /"cloude5:mfa-recovery-codes:v1"/);
  });
});
