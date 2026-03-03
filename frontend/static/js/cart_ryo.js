// カートアイテムの状態管理
let cartItems = [
  {
    id: 1,
    title: "Midnight Waves",
    artist: "Luna Echo",
    price: 1200,
    quantity: 1,
    image: "./public/album-artwork-neon-blue.jpg",
  },
  {
    id: 2,
    title: "Neon Dreams",
    artist: "Synthwave Collective",
    price: 1500,
    quantity: 1,
    image: "./public/album-artwork-purple.jpg",
  },
  {
    id: 3,
    title: "Digital Horizons",
    artist: "Cyber Pulse",
    price: 2000,
    quantity: 1,
    image: "./public/album-artwork-cyan.jpg",
  },
];

// カートアイテムの更新
function updateQuantity(id, newQuantity) {
  if (newQuantity === 0) {
    removeItem(id);
  } else {
    cartItems = cartItems.map((item) =>
      item.id === id ? { ...item, quantity: newQuantity } : item
    );
    renderCart();
  }
}

// アイテムの削除
function removeItem(id) {
  cartItems = cartItems.filter((item) => item.id !== id);
  renderCart();
}

// カートの合計数を計算
function getCartCount() {
  return cartItems.reduce((sum, item) => sum + item.quantity, 0);
}

// カートアイテムのレンダリング
function renderCartItems() {
  const cartItemsContainer = document.getElementById("cart-items");
  if (!cartItemsContainer) return;

  if (cartItems.length === 0) {
    cartItemsContainer.innerHTML = "";
    return;
  }

  cartItemsContainer.innerHTML = cartItems
    .map(
      (item) => `
      <div class="cart-item">
        <div class="cart-item-content">
          <div class="cart-item-image">
            <img src="${item.image}" alt="${item.title}" />
          </div>
          <div class="cart-item-info">
            <h3 class="cart-item-title">${item.title}</h3>
            <p class="cart-item-artist">${item.artist}</p>
            <p class="cart-item-price">¥${item.price.toLocaleString()}</p>
          </div>
          <div class="cart-item-actions">
            <button class="remove-btn" onclick="removeItem(${
              item.id
            })" aria-label="削除">
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3 6h18"></path>
                <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"></path>
                <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"></path>
                <line x1="10" y1="11" x2="10" y2="17"></line>
                <line x1="14" y1="11" x2="14" y2="17"></line>
              </svg>
            </button>
                
              </button>
            </div>
          </div>
        </div>
      </div>
    `
    )
    .join("");
}

// カートサマリーのレンダリング
function renderCartSummary() {
  const cartSummaryContainer = document.getElementById("cart-summary");
  if (!cartSummaryContainer) return;

  const subtotal = cartItems.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0
  );
  const tax = Math.floor(subtotal * 0.1);
  const total = subtotal + tax;

  cartSummaryContainer.innerHTML = `
      <h2 class="cart-summary-title">注文内容</h2>
      <div class="cart-summary-details">
        <div class="cart-summary-row">
          <span class="cart-summary-label">小計</span>
          <span class="cart-summary-value">¥${subtotal.toLocaleString()}</span>
        </div>
        <div class="cart-summary-row">
          <span class="cart-summary-label">税金</span>
          <span class="cart-summary-value">¥${tax.toLocaleString()}</span>
        </div>
        <div class="cart-summary-divider"></div>
        <div class="cart-summary-row cart-summary-total">
          <span class="cart-summary-total-label">合計</span>
          <span class="cart-summary-total-value">¥${total.toLocaleString()}</span>
        </div>
      </div>
      <button class="checkout-btn">
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"></path>
          <path d="M3 6h18"></path>
          <path d="M16 10a4 4 0 0 1-8 0"></path>
        </svg>
        購入手続きへ進む
      </button>
      <p class="continue-shopping">
        <a href="#">ミュージックを引き続きチェック</a>
      </p>
    `;
}

// カートバッジの更新
function updateCartBadge() {
  const cartBadge = document.getElementById("cart-badge");
  const cartCount = document.getElementById("cart-count");
  const cartIndicator = document.getElementById("cart-indicator");

  if (cartCount) {
    const count = getCartCount();
    cartCount.textContent = count;
  }

  if (cartIndicator) {
    const count = getCartCount();
    cartIndicator.style.display = count > 0 ? "block" : "none";
  }
}

// 空のカートの表示
function renderEmptyCart() {
  const mainContent = document.getElementById("main-content");
  if (!mainContent) return;

  if (cartItems.length === 0) {
    mainContent.innerHTML = `
        <div class="empty-cart">
          <h1 class="empty-cart-title">カートは空です</h1>
          <p class="empty-cart-description">
            アルバムやシングルをカートに追加してください。
          </p>
          <button class="empty-cart-btn">買い物を続ける</button>
        </div>
      `;
  } else {
    mainContent.innerHTML = `
        <div class="container">
          <div class="cart-grid">
            <div>
              <div id="cart-items" class="cart-items"></div>
            </div>
            <div>
              <div id="cart-summary" class="cart-summary"></div>
            </div>
          </div>
        </div>
      `;
    renderCartItems();
    renderCartSummary();
  }
}

// カート全体のレンダリング
function renderCart() {
  updateCartBadge();
  renderEmptyCart();
}

// ページ読み込み時に初期化
document.addEventListener("DOMContentLoaded", () => {
  renderCart();
});
