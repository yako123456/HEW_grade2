/**
 * URLパラメータから product_id を取得し、APIから該当商品の詳細を取得・レンダリングする
 */
const API_BASE_URL = "http://localhost:5001/api/tracks"; // 単一取得のエンドポイントを想定

// データを取得し、HTMLを生成してレンダリングする関数
async function fetchAndRenderProductDetail() {
    // テンプレートから product_id を取得
    const productIdElement = document.getElementById('product-artist-id');
    if (!productIdElement) {
        console.error("商品IDが見つかりません。");
        return;
    }
    const productId = productIdElement.textContent;

    if (!productId) {
        // IDが空の場合のエラー処理
        document.querySelector('.product-detail-wrapper').innerHTML = '<p style="color: red;">商品IDが指定されていません。</p>';
        return;
    }

    try {
        // APIからトラックの詳細データを取得 (例: http://localhost:5001/api/tracks/pnsb112v)
        const response = await fetch(`${API_BASE_URL}/${productId}`);
        
        if (!response.ok) {
            throw new Error(`HTTPエラーが発生しました。ステータス: ${response.status}`);
        }
        
        const product = await response.json();

        // 取得したデータを使って各要素に情報を挿入

        // ユーザー情報
        document.getElementById('product-artist-name').textContent = product.name || '不明なアーティスト';
        // product.id は既に `product-artist-id` スパンタグに設定されている

        // 商品情報
        document.getElementById('product-music-title').textContent = product.music || 'タイトルなし';
        
        const priceElement = document.getElementById('product-price');
        if (priceElement) {
            priceElement.textContent = product.price ? `¥${product.price.toLocaleString()}` : '¥??';
        }

        document.getElementById('product-comment').textContent = product.comment || '説明がありません。';

    } catch (error) {
        console.error("商品詳細データの取得と描画に失敗しました:", error);
        // エラーメッセージを表示
        const wrapper = document.querySelector('.product-detail-wrapper');
        if (wrapper) {
            wrapper.innerHTML = '<p style="color: red;">商品詳細データの読み込み中にエラーが発生しました。</p>';
        }
    }
}

// ページロード時に実行
document.addEventListener('DOMContentLoaded', fetchAndRenderProductDetail);