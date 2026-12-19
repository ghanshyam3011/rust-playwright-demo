async function refreshCount() {
  const res = await fetch("/api/cart");
  if (!res.ok) return;
  const { items } = await res.json();
  document.getElementById("cart-count").textContent = items.length;
}
refreshCount();
