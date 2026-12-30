import { chromium } from "playwright";
import assert from "node:assert/strict";
assert(process.env.QA_SERVER_MANAGER === "1");
const b = await chromium.launch({ channel: "msedge" });
const page = await b.newPage();
page.setDefaultTimeout(9000);
const url =
  "http://127.0.0.1:" +
  Number(process.env.QA_UI_PORT) +
  "/org/layatech-demo/login";
const btn = (name) => page.getByRole("button", { name, exact: true });
try {
  await page.goto(url);
  await page.locator("[name=email]").fill("assetmanager");
  await page.locator("[name=password]").fill(process.env.TEST_PASS);
  await btn("Sign in").click();
  await page.locator(".mainLinks").waitFor();
  await page.goto(url + "#it/servers/server-manager");
  const w = page.locator(".serverManager");
  const sections = w.locator("select.smSection");
  const visit = async (count) => {
    const links = sections.locator("option");
    await w.locator(".smMetrics").waitFor();
    assert.equal(await links.count(), count);
    for (let i = 0; i < count; i++) {
      await sections.selectOption(String(i));
      assert.equal(await sections.inputValue(), String(i));
      if (i)
        assert.equal(
          await w.locator("h2").innerText(),
          await links.nth(i).innerText(),
        );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "page overflow " + i,
      );
    }
    await sections.selectOption("0");
  };
  await page.setViewportSize({ width: 639, height: 536 });
  await visit(10);
  await sections.selectOption({ label: "Live Monitoring" });
  await page.screenshot({ path: ".local/compact-monitoring.png" });
  await sections.selectOption("0");
  await page.setViewportSize({ width: 1366, height: 768 });
  await visit(10);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: ".local/sm-dashboard.png", fullPage: true });
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.evaluate(() => (document.documentElement.dataset.mode = "dark"));
  await visit(10);
  await page.screenshot({ path: ".local/sm-dark.png", fullPage: true });
  await page.evaluate(() => (document.documentElement.dataset.mode = "light"));
  await page.setViewportSize({ width: 1366, height: 768 });
  await sections.selectOption("1");
  await w.getByPlaceholder("Find a server").fill("QA-SERVER");
  await w.getByText("Save filters", { exact: true }).click();
  await sections.selectOption("0");
  await sections.selectOption("1");
  assert.equal(
    await w.getByPlaceholder("Find a server").inputValue(),
    "QA-SERVER",
  );
  await w.locator('tbody input[type="checkbox"]').first().check();
  for (const format of ["CSV", "Excel"]) {
    const exported = page.waitForEvent("download");
    await w.getByRole("button", { name: new RegExp("^" + format) }).click();
    assert.match(
      (await exported).suggestedFilename(),
      /Server assets\.(csv|xlsx)$/,
    );
  }
  await w.getByText("Cards", { exact: true }).click();
  await w.getByText("Table", { exact: true }).click();
  await w.locator("tbody button.smLink").first().click();
  for (let i = 0; i < 12; i++)
    await w.locator(".card .row button[aria-pressed]").nth(i).click();
  await sections.selectOption("0");
  await w.getByText("Infrastructure overview").waitFor();
  await sections.selectOption({ label: "Configuration" });
  await w
    .locator(".smLine")
    .filter({ hasText: "QA-SERVER" })
    .getByText("Edit configuration")
    .click();
  await w.locator("fieldset").waitFor();
  assert.equal(await w.locator(".smSteps button").count(), 8);
  await page.screenshot({ path: ".local/sm-wizard.png", fullPage: true });
  await w.getByLabel("Server group").fill("QA group");
  await btn("Save draft").click();
  await w.getByText("Draft saved.").waitFor();
  await page.reload();
  await w.getByText("Infrastructure overview").waitFor();
  await sections.selectOption({ label: "Configuration" });
  await w
    .locator(".smLine")
    .filter({ hasText: "QA-SERVER" })
    .getByText("Edit configuration")
    .click();
  await w.locator("fieldset").waitFor();
  assert.equal(await w.getByLabel("Server group").inputValue(), "QA group");
  for (const width of [1440, 820, 390]) {
    await page.setViewportSize({ width, height: 880 });
    for (let i = 0; i < 8; i++) {
      await w.locator(".smSteps button").nth(i).click();
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        "overflow " + width + " " + i,
      );
    }
  }
  await btn("Save configuration").click();
  await w.getByText("Check the highlighted fields.").waitFor();
  await w.getByLabel("iDRAC IP address").fill("192.0.2.11");
  await w.getByLabel("iDRAC username").fill("test-reader");
  await w.getByLabel("iDRAC password").fill("synthetic-only");
  await btn("Next").click();
  await w.getByLabel("Server IP address").fill("192.0.2.12");
  await w.getByLabel("Hostname").fill("qa.example.invalid");
  await w.getByLabel("Operating system", { exact: false }).fill("Linux");
  await w.getByLabel("OS username").fill("test-os");
  await w.getByLabel("OS password").fill("synthetic-only");
  await w.getByLabel("Request graceful shutdown permission").check();
  const saved = page.waitForResponse(
    (r) =>
      r.url().includes("/assets/servers/") && r.request().method() === "PUT",
  );
  await btn("Save configuration").click();
  const savedResponse = await saved;
  assert(!(await savedResponse.text()).includes("synthetic-only"));
  const endpoint = savedResponse.url();
  const stale = await page.request.put(endpoint, {
    headers: { "X-Laya": "web" },
    data: { version: 0, stage: 1, values: {} },
  });
  assert.equal(stale.status(), 409);
  await w.getByText("Configuration saved. Validation required.").waitFor();
  for (const [i, name] of [
    "Test Connection",
    "Test Authentication",
    "Discover Hardware",
    "Validate Permissions",
    "Test All Connections",
  ].entries()) {
    await w
      .locator(".smSteps button")
      .nth(i === 2 ? 3 : 5)
      .click();
    const response = page.waitForResponse((r) => r.url().includes("/check/"));
    await btn(name).click();
    const result = await (await response).json();
    assert(
      result.report.results.every((r) => r.status !== "FAIL"),
      name,
    );
    await w.getByText("Download validation report").waitFor();
  }
  await w.locator(".smSteps button").nth(6).click();
  await btn("Read-only validation").click();
  await btn("Run dry simulation").click();
  await w.getByText("Graceful OS shutdown", { exact: true }).waitFor();
  const download = page.waitForEvent("download");
  await w.getByText("Download validation report").click();
  assert.match((await download).suggestedFilename(), /validation-\d+.json/);
  const revision = (await (await page.request.get(endpoint)).json()).version;
  const monitor = await page.request.put(endpoint + "/monitor", {
    headers: { "X-Laya": "web" },
    data: { version: revision, enabled: true, interval: 60 },
  });
  assert.equal(monitor.status(), 200);
  await page.goto(url + "#it/servers/power-automation");
  await w.getByText(/Live power operations are disabled/).waitFor();
  await visit(12);
  await page.setViewportSize({ width: 1366, height: 768 });
  await visit(12);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: ".local/sm-power.png", fullPage: true });
  await sections.selectOption("9");
  await w.getByLabel("Simulation target").selectOption({ label: "QA-SERVER" });
  for (const [key, val] of Object.entries({
    charge: 10,
    runtime: 600,
    duration: 300,
    margin: 60,
    recovered: 100,
    stable: 600,
  }))
    await w.locator("input[name=" + key + "]").fill(String(val));
  await btn("Simulate outage").click();
  await w.getByText(/Outage: critical.*power restored.*240 s/).waitFor();
  await sections.selectOption({ label: "Scheduler" });
  await w.getByLabel("Server asset").selectOption({ label: "QA-SERVER" });
  const stamp = (days) =>
    new Date(Date.now() + 86400000 * days).toISOString().slice(0, 16);
  await w.getByLabel("Window start").fill(stamp(1));
  await w.getByLabel("Window end").fill(stamp(2));
  await w.getByText("Submit for review").click();
  await w.getByText(/Pending review/).waitFor();
  const proposed = await (
    await page.request.get(endpoint + "/schedules")
  ).json();
  assert.equal(proposed[0].canApprove, false);
  const selfApproval = await page.request.post(
    endpoint + "/schedules/" + proposed[0].id + "/Approve",
    { headers: { "X-Laya": "web" } },
  );
  assert.equal(selfApproval.status(), 403);
  await w.getByText("Cancel", { exact: true }).click();
  await w
    .locator("[role=status]")
    .getByText("Cancelled", { exact: true })
    .or(w.locator("[role=status]").filter({ hasText: "Cancelled" }))
    .first()
    .waitFor();
  const other = await b.newPage();
  await other.goto(url);
  await other.locator("[name=email]").fill("employee");
  await other.locator("[name=password]").fill(process.env.TEST_PASS);
  await other.getByRole("button", { name: "Sign in", exact: true }).click();
  await other.locator(".mainLinks").waitFor();
  assert.equal((await other.request.get(endpoint)).status(), 403);
  assert.equal(
    (
      await other.request.post(endpoint.replace(/\d+$/, "overview/batch"), {
        headers: { "X-Laya": "web" },
        data: { ids: [Number(endpoint.split("/").at(-1))] },
      })
    ).status(),
    403,
  );
  console.log(
    "PASS two routes, eight stages, draft refresh, field validation, responsive layouts, revision conflict, simulated probes, dry run, download, submit/cancel, denied self approval and employee",
  );
} catch (e) {
  console.log(page.url(), (await page.locator("body").innerText()).slice(-440));
  throw e;
} finally {
  await b.close();
}
