import { expect, test, type APIRequestContext } from "@playwright/test";

// Signs up a brand-new hotel through the API and returns its session token.
async function newHotel(request: APIRequestContext): Promise<string> {
  const email = `e2e-${Date.now()}@test.com`;
  const start = await request.post("/api/auth/signup", {
    data: { hotelName: "Hotel E2E", email, password: "password123" },
  });
  expect(start.ok()).toBe(true);
  const { ticket } = await start.json();
  const { code } = await (
    await request.get("/api/e2e/code", { params: { email } })
  ).json();
  const verify = await request.post("/api/auth/signup/verify", {
    data: { ticket, code },
  });
  expect(verify.status()).toBe(201);
  return (await verify.json()).token;
}

test("a new hotel opens the checklist, completes a step and sees its progress", async ({
  page,
  request,
}) => {
  const token = await newHotel(request);
  await page.goto("/login");
  await page.evaluate((t) => localStorage.setItem("alojaneo.token", t), token);
  await page.goto("/dashboard");

  // First login: it opens by itself, on the first step left.
  const panel = page.getByRole("dialog", { name: "Getting started" });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("0 of 6 completed")).toBeVisible();
  await expect(
    panel.getByRole("button", { name: "Personalize your booking page" }),
  ).toHaveAttribute("aria-expanded", "true");

  // Esc closes it, focus returns to the button, and a reload remembers it.
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  const button = page.getByRole("button", {
    name: "Open Getting started, steps left: 6",
  });
  await expect(button).toBeFocused();
  await page.reload();
  await expect(button).toBeVisible();
  await expect(panel).toBeHidden();

  // Follow the room types step to its screen.
  await button.click();
  await panel
    .getByRole("button", { name: "Create your room types" })
    .click();
  await panel.getByRole("button", { name: "Create a type" }).click();
  await expect(page).toHaveURL(/\/settings#rooms$/);
  await expect(panel).toBeHidden();
  await expect(page.locator(".setup-popover")).toContainText(
    "Create your room types",
  );

  // Using the highlighted button clears the highlight and opens the form.
  await page.getByRole("button", { name: "Add room type" }).click();
  await expect(page.locator(".setup-popover")).toHaveCount(0);
  const form = page.getByRole("dialog", { name: "Add room type" });
  await form.getByLabel("Name").fill("Standard Double");
  await form.getByRole("button", { name: "Add room type" }).click();

  // The save updates the badge, and the panel shows the step as done.
  const updated = page.getByRole("button", {
    name: "Open Getting started, steps left: 5",
  });
  await expect(updated).toBeAttached();
  await page.keyboard.press("Escape"); // close the room type form
  await updated.click();
  await expect(panel.getByText("1 of 6 completed")).toBeVisible();
  await expect(
    panel.getByRole("button", {
      name: "Create your room types (Completed)",
    }),
  ).toBeVisible();
});

test("a failing checklist stays out of the way of the app", async ({
  page,
  request,
}) => {
  const token = await newHotel(request);
  await page.route("**/api/onboarding", (route) =>
    route.fulfill({ status: 500, json: { error: "Server error" } }),
  );
  await page.goto("/login");
  await page.evaluate((t) => localStorage.setItem("alojaneo.token", t), token);
  const failed = page.waitForResponse("**/api/onboarding");
  await page.goto("/settings#rooms");
  await failed;
  await expect(page.getByText("Start with a room type")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Getting started/ }),
  ).toHaveCount(0);
});
