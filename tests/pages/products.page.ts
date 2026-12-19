import type { Page } from "@playwright/test";

export class ProductsPage {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto("/products.html");
  }

  get rows() {
    return this.page.locator("#rows tr");
  }

  get cartCount() {
    return this.page.locator("#cart-count");
  }

  async search(text: string) {
    await this.page.getByLabel("Search").fill(text);
  }

  async filterBy(category: string) {
    await this.page.getByLabel("Category").selectOption(category);
  }

  async addToCart(productName: string) {
    await this.rows
      .filter({ hasText: productName })
      .getByRole("button", { name: "Add to cart" })
      .click();
  }
}
