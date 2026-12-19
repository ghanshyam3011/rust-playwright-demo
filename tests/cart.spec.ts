import { expect, test } from "./fixtures";

test.describe("cart", () => {
  test("adding a product updates the cart count", async ({ productsPage }) => {
    await productsPage.goto();
    await productsPage.addToCart("Product 001");
    await expect(productsPage.cartCount).toHaveText("1");
  });

  test("added products show up in the cart with the right total", async ({
    productsPage,
    cartPage,
  }) => {
    await productsPage.goto();
    await productsPage.addToCart("Product 001"); // $5
    await productsPage.addToCart("Product 002"); // $12
    await expect(productsPage.cartCount).toHaveText("2");

    await cartPage.goto();
    await expect(cartPage.items).toHaveCount(2);
    await expect(cartPage.total).toHaveText("$17");
  });

  test("removing a product updates the total", async ({ productsPage, cartPage }) => {
    await productsPage.goto();
    await productsPage.addToCart("Product 001");
    await productsPage.addToCart("Product 002");

    await cartPage.goto();
    await cartPage.remove("Product 001");
    await expect(cartPage.items).toHaveCount(1);
    await expect(cartPage.total).toHaveText("$12");
  });

  test("a new session starts with an empty cart", async ({ page, cartPage }) => {
    await cartPage.goto();
    await expect(page.getByText("Your cart is empty")).toBeVisible();
  });
});
