import { expect, test } from "./fixtures";

// Opt-in bulk tests so sharding has something to chew on:  SCALE_TESTS=600 npx playwright test
// With SCALE_TESTS unset (the normal case) this file registers no tests.
const COUNT = Number(process.env.SCALE_TESTS || 0);

test.describe("scale (generated)", () => {
  for (let i = 0; i < COUNT; i++) {
    const name = `Product ${String((i % 120) + 1).padStart(3, "0")}`;
    test(`search finds ${name} (case ${i})`, async ({ productsPage }) => {
      await productsPage.goto();
      await productsPage.search(name);
      await expect(productsPage.rows.first()).toContainText(name);
    });
  }
});
