import { expect, test } from "./fixtures";

const CATEGORIES = ["books", "games", "garden", "kitchen", "laptops", "phones", "shoes", "toys"];

test.describe("products", () => {
  test.beforeEach(async ({ productsPage }) => {
    await productsPage.goto();
  });

  test("lists all 120 products by default", async ({ productsPage }) => {
    await expect(productsPage.rows).toHaveCount(120);
  });

  for (const category of CATEGORIES) {
    test(`filters by category: ${category}`, async ({ productsPage }) => {
      await productsPage.filterBy(category);
      await expect(productsPage.rows).toHaveCount(15);
      for (const cell of await productsPage.rows.locator("td:nth-child(2)").allTextContents()) {
        expect(cell).toBe(category);
      }
    });
  }

  for (const term of ["Product 001", "Product 050", "Product 120", "Product 07"]) {
    test(`search finds "${term}"`, async ({ productsPage }) => {
      await productsPage.search(term);
      await expect(productsPage.rows.first()).toContainText(term);
    });
  }

  test("search with no match shows the empty state", async ({ page, productsPage }) => {
    await productsPage.search("zzzz-no-such-product");
    await expect(productsPage.rows).toHaveCount(0);
    await expect(page.getByText("No products found")).toBeVisible();
  });

  test("search and category filter combine", async ({ productsPage }) => {
    await productsPage.filterBy("books");
    await productsPage.search("Product 001");
    await expect(productsPage.rows).toHaveCount(1);
  });
});
