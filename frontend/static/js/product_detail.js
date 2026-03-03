document.addEventListener("DOMContentLoaded", (a) => {
    const meta = document.getElementById("product-detail-meta");
    const trackId = meta?.dataset?.trackId;
    const loginUrl = meta?.dataset?.loginUrl || "/login";
    const logPlayUrl = meta?.dataset?.logPlayUrl;
    const commentsUrl = meta?.dataset?.commentsUrl;

    // 再生ログ
    const audio = document.querySelector("audio");
    if (audio && logPlayUrl) {
        let sent = false;
        audio.addEventListener("play", () => {
            if (sent) return;
            sent = true;
            fetch(logPlayUrl, { method: "POST" }).catch(
                () => { }
            );
        });
    }

    // いいね機能 (即時反映)
    const likeBtn = document.getElementById("like-btn");
    if (likeBtn && trackId) {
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
                    location.href = loginUrl;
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
    }

    // コメントスクロール
    const commentIcon = document.getElementById("comment-icon");
    const commentSection = document.getElementById("comment-section");
    if (commentIcon && commentSection) {
        commentIcon.addEventListener("click", () => {
            commentSection.scrollIntoView({ behavior: "smooth", block: "center" });
        });
    }

    // コメント送信
    const commentSubmit = document.getElementById("comment-submit");
    const commentInput = document.getElementById("comment-input");
    const commentList = document.getElementById("comment-list");

    function createCommentElement(comment, canDelete) {
        const item = document.createElement("div");
        item.className = "comment-item";
        item.dataset.commentId = comment.comment_id;

        const deleteButtonHtml = canDelete
            ? '<button type="button" class="comment-delete-btn">削除</button>'
            : "";

        item.innerHTML = `
            <div class="comment-user">${comment.username}</div>
            <div class="comment-content">${comment.content}</div>
            ${deleteButtonHtml}
            <div class="comment-date">${comment.created_at || "Just now"}</div>
        `;

        return item;
    }

    if (commentSubmit && commentInput && commentList && commentsUrl) {
        commentInput.addEventListener("keydown", (event) => {
            if (event.ctrlKey && event.key === "Enter") {
                event.preventDefault();
                commentSubmit.click();
            }
        });

        commentSubmit.addEventListener("click", async () => {
            const content = commentInput.value.trim();
            if (!content) return;

            try {
                const res = await fetch(commentsUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ content: content }),
                });

                if (res.status === 401) {
                    alert('ログインが必要です');
                    location.href = loginUrl;
                    return;
                }

                const data = await res.json();
                if (data.success) {
                    // リストの先頭に追加
                    const item = createCommentElement(data, true);
                    commentList.prepend(item);
                    commentInput.value = "";
                } else {
                    alert(data.message || "Error");
                }
            } catch (e) {
                console.error(e);
            }
        });

        commentList.addEventListener("click", async (event) => {
            const deleteBtn = event.target.closest(".comment-delete-btn");
            if (!deleteBtn) return;

            const commentItem = deleteBtn.closest(".comment-item");
            const commentId = commentItem?.dataset?.commentId;
            if (!commentId || !trackId) return;

            if (!confirm("このコメントを削除しますか？")) return;

            try {
                const res = await fetch(`/api/comments/${trackId}/${commentId}`, {
                    method: "DELETE",
                });

                if (res.status === 401) {
                    alert("ログインが必要です");
                    location.href = loginUrl;
                    return;
                }

                const data = await res.json();
                if (data.success) {
                    commentItem.remove();
                } else {
                    alert(data.message || "削除に失敗しました");
                }
            } catch (e) {
                console.error(e);
                alert("削除に失敗しました");
            }
        });
    }
    // フォロー機能 (非同期)
    const followBtn = document.getElementById("follow-btn");
    if (followBtn) {
        followBtn.addEventListener("click", async () => {
            // アニメーションクラスの付与（再生用）
            followBtn.classList.remove("pop-anim");
            void followBtn.offsetWidth; // リフロー発生
            followBtn.classList.add("pop-anim");

            // UIの楽観的更新
            const isActive = followBtn.classList.contains("is-active");
            const pText = followBtn.querySelector("p");

            if (isActive) {
                // フォロー解除
                followBtn.classList.remove("is-active");
                pText.textContent = "フォローする";
                // スタイル変更はCSSクラス(.is-activeの有無)に依存
            } else {
                // フォローする
                followBtn.classList.add("is-active");
                pText.textContent = "フォロー中";
            }

            try {
                const creatorId = followBtn.dataset.userId;
                const res = await fetch(`/toggle_follow/${creatorId}`, { method: "POST" });

                if (res.status === 401) {
                    alert("ログインが必要です");
                    location.href = loginUrl;
                    return;
                }

                const data = await res.json();
                if (!data.success) {
                    alert(data.message || "エラーが発生しました");
                    // 失敗時はロールバック
                    if (isActive) {
                        followBtn.classList.add("is-active");
                        pText.textContent = "フォロー中";
                    } else {
                        followBtn.classList.remove("is-active");
                        pText.textContent = "フォローする";
                    }
                }
            } catch (e) {
                console.error(e);
            }
        });
    }
});