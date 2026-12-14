import { expect, test, type Page } from "@playwright/test";

// The important paths through the app, on a fresh install with no keys.

let pageErrors: string[] = [];

test.beforeEach(async ({ page }) => {
  pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
});

test.afterEach(() => {
  expect(pageErrors, "uncaught errors in the page").toEqual([]);
});

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });

test("every main screen opens", async ({ page }) => {
  const screens: [string, string][] = [
    ["/dashboard", "Dashboard"],
    ["/discover", "Discover"],
    ["/leads", "Leads"],
    ["/pipeline", "Pipeline"],
    ["/map", "Lead Map"],
    ["/outreach", "Outreach"],
    ["/tasks", "Tasks"],
    ["/events", "Events"],
    ["/social", "Social"],
    ["/settings", "Settings"],
  ];
  for (const [url, title] of screens) {
    await test.step(title, async () => {
      await page.goto(url);
      await expect(heading(page, title)).toBeVisible();
    });
  }
});

test("importing a CSV adds new leads once", async ({ page }) => {
  const csv = [
    "business_name,business_type,email,city,state",
    "Playwright Test Dispensary,dispensary,buyer@playwright-test.invalid,Denver,CO",
    "Playwright Test Smoke Shop,smoke_shop,,Boulder,CO",
  ].join("\n");
  const upload = () =>
    page.locator('input[type="file"][accept=".csv,text/csv"]').setInputFiles({
      name: "leads.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });

  await page.goto("/leads");
  await expect(page.getByRole("button", { name: "Import CSV" })).toBeEnabled();
  // The count shows the workspace and its leads have loaded.
  await expect(page.getByText(/[1-9]\d* of [1-9]\d* stores/)).toBeVisible();

  await upload();
  await expect(page.getByText("2 imported")).toBeVisible();

  await upload();
  await expect(page.getByText("0 imported · 2 duplicates skipped")).toBeVisible();

  await page.getByPlaceholder("Search name, email, license, tags…").fill("Playwright Test");
  await expect(page.getByText(/^2 of \d+ stores$/)).toBeVisible();
});

test("moving a lead to another stage is saved", async ({ page }) => {
  await page.goto("/pipeline");
  const first = page.getByRole("combobox", { name: /^Move .+ to stage$/ }).first();
  await expect(first).toBeVisible();
  const label = (await first.getAttribute("aria-label"))!;
  const card = page.getByRole("combobox", { name: label, exact: true });
  const next = (await card.inputValue()) === "negotiating" ? "customer" : "negotiating";

  await card.selectOption(next);
  await expect(card).toHaveValue(next);
  await page.reload();
  await expect(card).toHaveValue(next);
});

test("outreach can't send without a connected inbox", async ({ page }) => {
  await page.goto("/outreach");
  await expect(page.getByText("Connect a Gmail inbox in Settings to send outreach.")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /^Sending (blocked|unavailable|paused)/ }),
  ).toBeDisabled();
});

test("an affiliate can be added, given terms and removed", async ({ page }) => {
  await page.goto("/social");
  await page.getByRole("tab", { name: "Affiliates" }).click();

  // Instagram can't be checked, so this needs no network.
  await page.getByLabel("Name", { exact: true }).fill("Playwright Affiliate");
  await page.getByLabel("Profile link").fill("https://instagram.com/playwright.invalid");
  await page.getByRole("button", { name: "Add to list" }).click();

  const row = page.getByRole("listitem").filter({ hasText: "Playwright Affiliate" });
  await expect(row.getByText("Link not checked")).toBeVisible();
  // No offer can be drafted before the terms are set.
  await expect(row.getByRole("button", { name: "Draft pitch" })).toBeDisabled();

  await row.getByLabel("Commission %").fill("15");
  await row.getByLabel("Discount code").fill("PW15");
  await row.getByLabel("Status").selectOption("invited");
  await row.getByRole("button", { name: "Save terms" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.reload();
  await expect(row.getByLabel("Commission %")).toHaveValue("15");
  await expect(row.getByLabel("Discount code")).toHaveValue("PW15");
  await expect(row.getByLabel("Status")).toHaveValue("invited");
  await expect(row.getByRole("button", { name: "Draft pitch" })).toBeEnabled();

  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Remove Playwright Affiliate" }).click();
  await expect(row).toHaveCount(0);
});

test("V2 ranks live shops and counts only buyer-confirmed next steps", async ({ page }) => {
  const goal = page.getByRole("region", { name: "V2 prelaunch hot leads" });
  await page.goto("/dashboard");
  await expect(goal.getByText("0 / 100")).toBeVisible();

  await page.goto("/leads");
  await expect(page.getByRole("button", { name: "Import CSV" })).toBeEnabled();
  await page.locator('input[type="file"][accept=".csv,text/csv"]').setInputFiles({
    name: "v2-smoke-shop.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "business_name,business_type,email,website,tags\n" +
        "V2 Test Smoke Shop,smoke_shop,v2-counter@example.invalid,https://test.invalid,retailer-site\n" +
        "V2 License Only,smoke_shop,,https://test.invalid,license-only\n" +
        "V2 Creator,other,,https://creator.invalid,creator",
    ),
  });
  await expect(page.getByText("3 imported")).toBeVisible();
  await page.goto("/dashboard");
  const queue = page.getByRole("region", { name: "Your next five" });
  await expect(queue.getByRole("link", { name: "V2 Test Smoke Shop" })).toBeVisible();
  await expect(queue.getByRole("link", { name: "V2 License Only" })).toHaveCount(0);
  await expect(queue.getByText("Highland Provisions")).toHaveCount(0);
  await queue.getByRole("tab", { name: "Needs verification" }).click();
  await expect(queue.getByRole("link", { name: "V2 License Only" })).toBeVisible();
  await queue.getByRole("tab", { name: "Creators" }).click();
  await expect(queue.getByRole("link", { name: "V2 Creator" })).toBeVisible();
  await page.goto("/leads");
  await page.getByPlaceholder("Search name, email, license, tags…").fill("V2 Test Smoke Shop");
  await page.getByRole("button", { name: /^V2 Test Smoke Shop/ }).click();
  await page.getByRole("link", { name: /Open full page/ }).click();
  await page.getByRole("button", { name: "Confirm next step" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Save confirmation" })).toBeDisabled();
  await dialog.getByLabel("Who agreed?").fill("Sample Buyer");
  await dialog.getByLabel("Buying organization or creator name").fill("V2 Test Buying Group");
  await dialog.getByLabel("Agreed next step").fill("Preview Friday");
  await dialog.getByLabel("How did they confirm?").fill("Buyer asked to see a preview on Friday.");
  await dialog.getByLabel("They confirmed interest").check();
  await dialog.getByRole("button", { name: "Save confirmation" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByText("Preview Friday", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Preview Friday", { exact: true })).toBeVisible();
  await page.goto("/dashboard");
  await expect(goal.getByText("1 / 100")).toBeVisible();
  await expect(goal.getByText("Smoke shops", { exact: true })).toBeVisible();
});
