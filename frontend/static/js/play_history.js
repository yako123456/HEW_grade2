document.addEventListener("DOMContentLoaded", (a) => {
        // いいね機能 (即時反映)
        const likeBtns = document.querySelectorAll(".like-btn");
        likeBtns.forEach((likeBtn) => {
            likeBtn.addEventListener("click", async () => {
                // UI即時更新
                const isLiked = likeBtn.classList.contains("fa-solid");

                // アニメーション
                likeBtn.classList.remove("pop-anim");
                void likeBtn.offsetWidth; // trigger reflow
                likeBtn.classList.add("pop-anim");

                if (isLiked) {
                    likeBtn.classList.remove("fa-solid", "active");
                    likeBtn.classList.add("fa-regular");
                    likeBtn.style.color = "";
                } else {
                    likeBtn.classList.remove("fa-regular");
                    likeBtn.classList.add("fa-solid", "active");
                    likeBtn.style.color = "#ff0088";
                }

                // サーバー通信
                try {
                    const trackId = likeBtn.dataset.trackId;
                    const res = await fetch(`/like/${trackId}`, { method: "POST" });
                    if (res.status === 401) {
                        alert('ログインが必要です');
                        // 元に戻す
                        location.href = "{{ url_for('auth.login') }}";
                        return;
                    }
                    const data = await res.json();
                    if (!data.success) {
                        // 失敗したら戻す処理などを入れるが、今回は簡略化
                        console.error(data.message);
                    }
                } catch (e) {
                    console.error(e);
                }
            });
        });
    });