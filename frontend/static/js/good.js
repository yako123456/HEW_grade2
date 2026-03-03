// 分割表示を開始（既に表示中なら何もしない）
function openSplitView() {
  if (document.body.classList.contains('split-open')) return;

  const main = document.querySelector('main');
  if (!main) return;

  // main の実サイズを取得し、画面に収まるようにクランプ
  const rect = main.getBoundingClientRect();
  const padding = 24; // 画面端の余白
  const maxW = Math.min(rect.width, window.innerWidth - padding * 2);
  const maxH = Math.min(rect.height, window.innerHeight - padding * 2);

  // CSS変数を更新（:root に設定）
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--main-w', `${Math.max(240, Math.floor(maxW))}px`);
  rootStyle.setProperty('--main-h', `${Math.max(200, Math.floor(maxH))}px`);

  // 右側パネルを生成（未作成の場合）
  let panel = document.querySelector('.side-panel');
  if (!panel) {
    panel = document.createElement('div');
    panel.className = 'side-panel';
    panel.innerHTML = `
      <div style="padding:16px 18px;">
        <h3 style="margin:0 0 8px;font-size:18px;">詳細</h3>
        <p style="margin:0;color:rgba(255,255,255,.85);font-size:14px;">
          ここに右側パネルの内容を入れてください。
        </p>
      </div>`;
    document.body.appendChild(panel);
    // レイアウト確定のため強制リフロー
    panel.getBoundingClientRect();
  }

  // 分割表示を有効化
  document.body.classList.add('split-open');
}

// リサイズ時もサイズを保つ
function updateSplitSizeOnResize() {
  if (!document.body.classList.contains('split-open')) return;
  const main = document.querySelector('main');
  if (!main) return;
  const rect = main.getBoundingClientRect();
  const padding = 24;
  const maxW = Math.min(rect.width, window.innerWidth - padding * 2);
  const maxH = Math.min(rect.height, window.innerHeight - padding * 2);
  const rootStyle = document.documentElement.style;
  rootStyle.setProperty('--main-w', `${Math.max(240, Math.floor(maxW))}px`);
  rootStyle.setProperty('--main-h', `${Math.max(200, Math.floor(maxH))}px`);
}

// .content-info をクリックで開始
document.addEventListener('click', (e) => {
  const ci = e.target.closest('.content-info');
  if (ci) openSplitView();
});

// ウィンドウサイズ変化に追従
window.addEventListener('resize', updateSplitSizeOnResize);

///////////
  document.addEventListener("DOMContentLoaded", () => {
    const likeBtns = document.querySelectorAll(".like-btn");

    likeBtns.forEach((likeBtn) => {
      likeBtn.addEventListener("click", async (e) => {
        // 親要素へのクリック伝播（詳細ページへの遷移）を防止
        e.stopPropagation();

        const trackId = likeBtn.dataset.trackId;
        const isLiked = likeBtn.classList.contains("fa-solid");
        const card = likeBtn.closest(".music-card"); // 削除対象のカードを取得

        // --- UIの即時フィードバック ---
        // アニメーション
        likeBtn.classList.remove("pop-anim");
        void likeBtn.offsetWidth;
        likeBtn.classList.add("pop-anim");

        if (isLiked) {
          // いいねを外す操作
          likeBtn.classList.replace("fa-solid", "fa-regular");
          likeBtn.classList.remove("active");
          likeBtn.style.color = "#fff";

          if (card) {
            card.style.transition = "opacity 0.4s ease, transform 0.4s ease";
            card.style.opacity = "0";
            card.style.transform = "scale(0.95)";

            setTimeout(() => {
              card.remove();

              const remainingCards = document.querySelectorAll(".music-card");
              if (remainingCards.length === 0) {
                location.reload(); 
              }
            }, 400);
          }
        }

        try {
          const res = await fetch(`/like/${trackId}`, { method: "POST" });

          if (res.status === 401) {
            alert('ログインが必要です');
            location.href = "{{ url_for('auth.login') }}";
            return;
          }

          const data = await res.json();
          if (!data.success) {
            console.error(data.message);
          }
        } catch (e) {
          console.error("通信エラー:", e);
        }
      });
    });
  });