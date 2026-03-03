    document.addEventListener("DOMContentLoaded", () => {
        // Follow Buttons on Home
        const followBtns = document.querySelectorAll(".follow-btn");
        followBtns.forEach(btn => {
            btn.addEventListener("click", async (e) => {
                e.preventDefault(); // Prevent any parent link action if exists

                // Animation
                btn.classList.remove("pop-anim");
                void btn.offsetWidth;
                btn.classList.add("pop-anim");

                // Toggle Logic
                const isActive = btn.classList.contains("is-active");
                const pText = btn.querySelector("p");

                if (isActive) {
                    // Unfollow
                    btn.classList.remove("is-active");
                    pText.textContent = "フォロー";
                } else {
                    // Follow
                    btn.classList.add("is-active");
                    pText.textContent = "フォロー中";
                }

                try {
                    const userId = btn.dataset.userId;
                    const res = await fetch(`/toggle_follow/${userId}`, { method: "POST" });

                    if (res.status === 401) {
                        alert("ログインが必要です");
                        return;
                    }

                    const data = await res.json();
                    if (!data.success) {
                        // Rollback
                        if (isActive) {
                            btn.classList.add("is-active");
                            pText.textContent = "フォロー中";
                        } else {
                            btn.classList.remove("is-active");
                            pText.textContent = "フォロー";
                        }
                    }
                } catch (e) {
                    console.error(e);
                }
            });
        });
    });