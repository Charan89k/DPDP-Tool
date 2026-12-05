/**
 * Paid final report through the Razorpay payment link, end to end in the real UI: the customer pays on
 * the payment page and submits the receipt's payment id, the super administrator confirms it, the
 * report unlocks and is emailed to the customer and the CloudE5 assessor with the report attached.
 *
 * Runs only against a local installation whose database and evidence folder it can write to, because
 * an issued report normally needs the whole review cycle; the test seeds one directly:
 *
 *   E2E_DATABASE_PATH=<CLOUDE5_DATABASE_PATH> E2E_EVIDENCE_DIR=<CLOUDE5_EVIDENCE_DIR> \
 *   E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... npx playwright test e2e/payment-link.spec.ts
 *
 * The server needs RAZORPAY_PAYMENT_LINK, TLI_ASSESSOR_EMAIL and SMTP pointed at Mailpit.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { expect, test, type Page } from "@playwright/test";

const MAILPIT = process.env.E2E_MAILPIT_URL || "http://localhost:8025";
const { E2E_DATABASE_PATH, E2E_EVIDENCE_DIR, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD } = process.env;

test.skip(!E2E_DATABASE_PATH || !E2E_EVIDENCE_DIR || !E2E_ADMIN_EMAIL || !E2E_ADMIN_PASSWORD, "needs a local installation (see the file header)");

interface MailSummary {
  ID: string;
  Subject: string;
  To: { Address: string }[];
  Attachments: number;
}

async function waitForMail(query: string, count: number): Promise<MailSummary[]> {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(query)}`);
    const { messages } = (await res.json()) as { messages?: MailSummary[] };
    if ((messages?.length ?? 0) >= count) return messages!;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Expected ${count} email(s) for ${query}`);
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/login");
  await page.getByLabel("Work email").fill(email);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Registers, verifies and onboards a customer, then starts an assessment (for its framework ids). */
async function newCustomer(page: Page) {
  const email = `e2e+pay-${Date.now()}@example.com`;
  const password = `${crypto.randomBytes(12).toString("base64url")}a1`;
  await page.goto("/register");
  await page.getByLabel("Your full name").fill("E2E Payer");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Organisation name").fill(`E2E Pay Org ${Date.now()}`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  const [mail] = await waitForMail(`to:${email}`, 1);
  const text = ((await (await fetch(`${MAILPIT}/api/v1/message/${mail.ID}`)).json()) as { Text: string }).Text;
  await page.goto(text.match(/https?:\/\/\S*verify-email\?token=[A-Za-z0-9_-]+/)![0]);
  await expect(page.getByText(/verified/i).first()).toBeVisible();

  await signIn(page, email, password);
  await page.getByLabel("Organisation type").selectOption("Other");
  await page.getByLabel("Your organisation type").fill("Agritech");
  await page.getByLabel("Team size (employees)").selectOption("51-200");
  await page.getByLabel("Company phone").fill("+91 98765 43210");
  await page.getByLabel("Company email").fill("info@example.com");
  await page.getByText("No", { exact: true }).click();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.getByRole("button", { name: "Start assessment" }).click();
  await expect(page).toHaveURL(/\/questionnaire/, { timeout: 30_000 });
  return email;
}

/** Inserts an issued assessment with an archived customer report copy, as report issuance does. */
function seedIssuedReport(customerEmail: string): string {
  const db = new Database(E2E_DATABASE_PATH!);
  try {
    const customer = db.prepare("SELECT tenant_id FROM users WHERE email = ?").get(customerEmail) as { tenant_id: string };
    const template = db
      .prepare("SELECT framework_version_id, scoring_model_id FROM assessments WHERE tenant_id = ? LIMIT 1")
      .get(customer.tenant_id) as { framework_version_id: string; scoring_model_id: string };
    const admin = db.prepare("SELECT id FROM users WHERE email = ?").get(E2E_ADMIN_EMAIL!.toLowerCase()) as { id: string };
    const id = crypto.randomUUID();
    const code = `E2E-PAY-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const content = Buffer.from(`CloudE5 final report ${code}`);
    const key = `reports/${customer.tenant_id}/${id}/FINAL-V1.0-client.docx`;
    fs.mkdirSync(path.dirname(path.join(E2E_EVIDENCE_DIR!, key)), { recursive: true });
    fs.writeFileSync(path.join(E2E_EVIDENCE_DIR!, key), content);
    db.transaction(() => {
      // The report price must match the Razorpay payment page; keep a configured price as it is.
      db.prepare("INSERT INTO platform_settings (key, value) VALUES ('report_price_paise', '176882') ON CONFLICT(key) DO NOTHING").run();
      db.prepare(
        `INSERT INTO assessments (id, tenant_id, framework_version_id, scoring_model_id, engagement_code, title, status,
           lead_consultant_id, is_partial_assessment, issued_at)
         VALUES (?, ?, ?, ?, ?, ?, 'FINAL_ISSUED', ?, 0, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`
      ).run(id, customer.tenant_id, template.framework_version_id, template.scoring_model_id, code, `Paid report ${code}`, admin.id);
      db.prepare(
        `INSERT INTO report_snapshots (id, assessment_id, tenant_id, report_type, version_label, s3_key, file_sha256_hash,
           dataset_sha256_hash, generated_by_user_id, lead_approver_id, approved_at, is_draft, summary_metadata)
         VALUES (?, ?, ?, 'DOCX', 'FINAL-V1.0', ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 0, ?)`
      ).run(
        crypto.randomUUID(), id, customer.tenant_id, key.replace("-client", ""), "0".repeat(64), "0".repeat(64), admin.id, admin.id,
        JSON.stringify({
          clientS3Key: key,
          clientFileSha256: crypto.createHash("sha256").update(content).digest("hex"),
          fileName: `CloudE5_DPDP_Report_FINAL_${code}.docx`,
        })
      );
    })();
    return id;
  } finally {
    db.close();
  }
}

test("customer pays by link, admin confirms, report unlocks and both emails arrive with the report", async ({ page, browser }) => {
  const customerEmail = await newCustomer(page);
  const assessmentId = seedIssuedReport(customerEmail);

  // Customer: the report is locked and offers the Razorpay payment page.
  await page.goto(`/dashboard/reports/${assessmentId}`);
  await expect(page.getByRole("heading", { name: "Your final report is ready" })).toBeVisible();
  const payLink = page.getByRole("link", { name: /Pay on Razorpay/ });
  await expect(payLink).toHaveAttribute("href", /^https:\/\/(rzp\.io|[a-z.]*razorpay\.com)\//);
  await expect(page.getByRole("link", { name: /Download final report/ })).toHaveCount(0);

  const receipt = `pay_E2E${crypto.randomBytes(6).toString("hex")}`;
  await page.getByLabel(/payment ID from your Razorpay receipt/).fill(receipt);
  await page.getByRole("button", { name: "I have paid" }).click();
  await expect(page.getByText(/is awaiting confirmation by CloudE5/)).toContainText(receipt);

  // Super administrator: confirms the payment from the payments dashboard.
  const staff = await (await browser.newContext()).newPage();
  await signIn(staff, E2E_ADMIN_EMAIL!, E2E_ADMIN_PASSWORD!);
  await expect(staff).toHaveURL(/\/dashboard/);
  await staff.goto("/dashboard/payments?status=PENDING");
  staff.once("dialog", (dialog) => dialog.accept());
  const row = staff.getByRole("row").filter({ hasText: receipt });
  await row.getByRole("button", { name: "Confirm payment" }).click();
  await expect(staff.getByText("Payment confirmed. The report is unlocked and being emailed.")).toBeVisible();

  // Both report emails are sent once, each with the report attached.
  const customerMail = await waitForMail(`to:${customerEmail} subject:report`, 1);
  expect(customerMail[0].Attachments).toBe(1);
  const code = customerMail[0].Subject.match(/E2E-PAY-[0-9A-F]+/)![0];
  const assessorMail = await waitForMail(`subject:"Paid report delivered" subject:${code}`, 1);
  expect(assessorMail).toHaveLength(1);
  expect(assessorMail[0].Attachments).toBe(1);
  expect(assessorMail[0].To.map((t) => t.Address)).not.toContain(customerEmail);

  // Customer: the report is now unlocked and downloadable.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Your final report is unlocked" })).toBeVisible();
  const download = await page.request.get(`/api/assessments/${assessmentId}/reports/download?draft=false`);
  expect(download.status()).toBe(200);
});
