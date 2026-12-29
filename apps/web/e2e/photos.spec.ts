import { expect, test } from "@playwright/test";
import { newHotel } from "./hotel";

// A 60×40 bitmap: like the AVIF files people save from the web, the browser can
// show it but the API doesn't take it.
function bitmap(): Buffer {
  const [w, h] = [60, 40];
  const b = Buffer.alloc(54 + w * h * 3, 0x99);
  b.fill(0, 0, 54);
  b.write("BM", 0);
  b.writeUInt32LE(b.length, 2);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  b.writeInt32LE(w, 18);
  b.writeInt32LE(h, 22);
  b.writeUInt16LE(1, 26);
  b.writeUInt16LE(24, 28);
  return b;
}

test("a banner photo in an unusual format is converted and saved", async ({
  page,
  request,
}) => {
  const token = await newHotel(request);
  await page.goto("/login");
  await page.evaluate((t) => localStorage.setItem("alojaneo.token", t), token);
  await page.goto("/settings#booking");
  const input = page.locator('input[type="file"]');

  await input.setInputFiles({
    name: "notes.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("not a photo"),
  });
  await expect(page.getByRole("alert")).toContainText("couldn't open that file");

  await input.setInputFiles({
    name: "beach.jpg",
    mimeType: "image/jpeg",
    buffer: bitmap(),
  });
  await expect(page.getByRole("alert")).toHaveCount(0);
  const saving = page.waitForResponse(
    (r) => r.url().endsWith("/hotel/profile") && r.request().method() === "PATCH",
  );
  await page.getByRole("button", { name: "Save changes" }).click();
  const saved = await saving;
  expect(saved.status()).toBe(200);
  expect((await saved.json()).banner_url).toMatch(/^data:image\/jpeg;base64,/);
});
