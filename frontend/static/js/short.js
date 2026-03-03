let currentCommentTrackId = null;
let audioContext = null;
let analyser = null;
let dataArray = null;
let sourceNodeMap = new WeakMap();
let animationId = null;
let currentActiveCard = null;
const shortMeta = document.getElementById("short-meta");
const currentUserId = Number(shortMeta?.dataset?.currentUserId || 0);
const currentUsername = (shortMeta?.dataset?.currentUsername || "").trim();
const loginUrl = shortMeta?.dataset?.loginUrl || "/login";

function createShortCommentElement(comment) {
  const el = document.createElement("div");
  el.className = "comment-item";
  el.dataset.commentId = comment.comment_id;

  const canDelete =
    Number(comment.user_id) === currentUserId ||
    (currentUsername && comment.username === currentUsername);
  const deleteButtonHtml = canDelete
    ? '<button type="button" class="comment-delete-btn">削除</button>'
    : "";

  el.innerHTML = `
    <div class="comment-user">${comment.username}</div>
    <div class="comment-content">${comment.content}</div>
    ${deleteButtonHtml}
    <div class="comment-date">${comment.created_at}</div>
  `;

  return el;
}

function initAudioContext() {
  if (!audioContext) {
    try {
      audioContext = new (window.AudioContext || window.webkitAudioContext)();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.9;
      dataArray = new Uint8Array(analyser.frequencyBinCount);
    } catch (e) {
      console.error("AudioContext initialization failed:", e);
    }
  }
  if (audioContext && audioContext.state === "suspended") {
    audioContext.resume();
  }
}

function connectAudio(audioElement) {
  if (!audioContext) return;

  if (sourceNodeMap.has(audioElement)) return;

  try {
    const source = audioContext.createMediaElementSource(audioElement);
    source.connect(analyser);
    analyser.connect(audioContext.destination);
    sourceNodeMap.set(audioElement, source);
  } catch (e) {
    console.error("Error connecting audio source:", e);
  }
}

function draw() {
  requestAnimationFrame(draw);

  if (!currentActiveCard || !analyser) return;

  const canvas = currentActiveCard.querySelector(".visualizer-canvas");
  if (!canvas) return;

  if (
    canvas.width !== canvas.offsetWidth ||
    canvas.height !== canvas.offsetHeight
  ) {
    canvas.width = canvas.offsetWidth;
    canvas.height = canvas.offsetHeight;
  }

  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;

  analyser.getByteFrequencyData(dataArray);
  ctx.clearRect(0, 0, width, height);

  let sum = 0;
  let bassSum = 0;
  const bassLimit = Math.floor(dataArray.length * 0.2);

  for (let i = 0; i < dataArray.length; i++) {
    sum += dataArray[i];
    if (i < bassLimit) bassSum += dataArray[i];
  }

  const bassAvg = bassSum / bassLimit || 0;

  const colorStr = currentActiveCard.dataset.color || "hsl(0, 0%, 0%)";
  let baseHue = 0;
  const match = colorStr.match(/hsl\((\d+)/);
  if (match) {
    baseHue = parseInt(match[1]);
  }

  const compHue = (baseHue + 60) % 360;

  const lightness = 10 + (bassAvg / 255) * 40;

  const colorMain = `hsl(${baseHue}, 100%, ${lightness}%)`;
  const colorComp = `hsl(${compHue}, 100%, ${lightness}%)`;

  currentActiveCard.style.setProperty("--bg-main", colorMain);
  currentActiveCard.style.setProperty("--bg-complement", colorComp);

  const barCount = dataArray.length;
  const barWidth = (width / barCount) * 0.8;

  let x = (width - barCount * barWidth) / 2;
  const cy = height / 2;

  for (let i = 0; i < barCount; i++) {
    const v = dataArray[i];
    const barHeight = (v / 255) * (height * 0.1);

    ctx.fillStyle = "white";
    ctx.fillRect(x, cy - barHeight / 2, barWidth - 1, barHeight);

    x += barWidth;
  }
}

function triggerPoyo(element) {
  element.classList.remove("poyo-active");
  void element.offsetWidth;
  element.classList.add("poyo-active");
  setTimeout(() => element.classList.remove("poyo-active"), 600);
}

window.toggleLike = async function (btn, trackId) {
  const icon = btn.querySelector("i");
  triggerPoyo(icon);

  try {
    const response = await fetch(`/like/${trackId}`, { method: "POST" });
    if (response.status === 401) {
      alert("ログインが必要です");
      window.location.href = "/login";
      return;
    }
    const data = await response.json();
    if (data.success) {
      const countSpan = btn.querySelector(".action-count");
      if (data.action === "liked") {
        icon.classList.remove("fa-regular");
        icon.classList.add("fa-solid");
        icon.style.color = "#ff0088";
      } else {
        icon.classList.remove("fa-solid");
        icon.classList.add("fa-regular");
        icon.style.color = "white";
      }
      countSpan.textContent = data.new_count;
    }
  } catch (e) {
    console.error("Like error:", e);
  }
};

window.triggerComment = function (btn, trackId) {
  const icon = btn.querySelector("i");
  triggerPoyo(icon);
  openCommentModal(trackId);
};

async function openCommentModal(trackId) {
  currentCommentTrackId = trackId;
  const overlay = document.getElementById("commentModalOverlay");
  const list = document.getElementById("commentList");
  overlay.classList.add("open");
  list.innerHTML =
    '<div style="text-align: center; color: #888; margin-top: 20px;">Loading...</div>';

  try {
    const res = await fetch(`/api/comments/${trackId}`);
    if (!res.ok) {
      list.innerText = "コメントの取得に失敗しました。";
      return;
    }
    const comments = await res.json();
    list.innerHTML = "";
    if (comments.length === 0) {
      list.innerHTML =
        '<div style="text-align: center; color: #888; margin-top: 20px;">コメントはまだありません</div>';
    } else {
      comments.forEach((c) => {
        const el = createShortCommentElement(c);
        list.appendChild(el);
      });
    }
  } catch (e) {
    list.innerText = "Error loading comments.";
  }
}

window.closeCommentModal = function (e) {
  document.getElementById("commentModalOverlay").classList.remove("open");
  currentCommentTrackId = null;
};

window.submitComment = async function () {
  if (!currentCommentTrackId) return;
  const input = document.getElementById("commentInput");
  const content = input.value.trim();
  if (!content) return;

  try {
    const res = await fetch(`/api/comments/${currentCommentTrackId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: content }),
    });
    if (res.status === 401) {
      alert("ログインが必要です");
      window.location.href = loginUrl;
      return;
    }
    if (!res.ok) {
      alert("コメントの送信に失敗しました");
      return;
    }
    const data = await res.json();
    if (data.success) {
      const list = document.getElementById("commentList");
      if (list.innerText.includes("No comments yet")) list.innerHTML = "";
      const el = createShortCommentElement(data);
      el.style.animation = "fadeIn 0.5s";
      list.prepend(el);
      input.value = "";

      const card = document.querySelector(
        `.short-card[data-track-id="${currentCommentTrackId}"]`,
      );
      if (card) {
        const countSpan = card.querySelector(".comment-count");
        if (countSpan) {
          const currentCount = parseInt(countSpan.innerText) || 0;
          countSpan.innerText = currentCount + 1;
          triggerPoyo(countSpan);
        }
      }
    } else {
      alert(data.message || "Error");
    }
  } catch (e) {
    console.error(e);
  }
};

document.addEventListener("DOMContentLoaded", function () {
  const commentInput = document.getElementById("commentInput");
  if (commentInput) {
    commentInput.addEventListener("keydown", (event) => {
      if (event.ctrlKey && event.key === "Enter") {
        event.preventDefault();
        window.submitComment();
      }
    });
  }
});

document.addEventListener("DOMContentLoaded", function () {
  const commentList = document.getElementById("commentList");
  if (commentList) {
    commentList.addEventListener("click", async (event) => {
      const deleteBtn = event.target.closest(".comment-delete-btn");
      if (!deleteBtn) return;
      if (!currentCommentTrackId) return;

      const commentItem = deleteBtn.closest(".comment-item");
      const commentId = commentItem?.dataset?.commentId;
      if (!commentId) return;

      if (!confirm("このコメントを削除しますか？")) return;

      try {
        const res = await fetch(
          `/api/comments/${currentCommentTrackId}/${commentId}/delete`,
          { method: "POST" },
        );

        if (res.status === 401) {
          alert("ログインが必要です");
          window.location.href = loginUrl;
          return;
        }

        const data = await res.json();
        if (data.success) {
          commentItem.remove();
        } else {
          alert(data.message || "削除に失敗しました");
        }
      } catch (e) {
        console.error("Delete comment error:", e);
        alert("削除に失敗しました");
      }
    });
  }

  const container = document.getElementById("feedContainer");
  const startOverlay = document.getElementById("startOverlay");
  const shortScreenBg = document.getElementById("shortScreenBg");
  let hasInteracted = false;
  let isScrolling = false;
  let autoScrollEnabled = true; // 自動スクロール有効フラグ
  let hasBackgroundFadedIn = false;

  function updateScreenBackground(card, options = {}) {
    if (!shortScreenBg || !card) return;

    const shouldFadeIn = Boolean(options.fadeIn);

    const thumbnailUrl = card.dataset.thumbnailUrl;
    if (thumbnailUrl) {
      shortScreenBg.style.backgroundImage = `url("${thumbnailUrl}")`;

      if (shouldFadeIn && !hasBackgroundFadedIn) {
        shortScreenBg.classList.add("fade-in-on-start");
        requestAnimationFrame(() => {
          shortScreenBg.classList.add("has-image");
        });
        hasBackgroundFadedIn = true;
        setTimeout(() => {
          shortScreenBg.classList.remove("fade-in-on-start");
        }, 600);
      } else {
        shortScreenBg.classList.add("has-image");
      }
    } else {
      shortScreenBg.style.backgroundImage = "";
      shortScreenBg.classList.remove("has-image");
    }
  }

  if (startOverlay) {
    startOverlay.addEventListener("click", function () {
      startOverlay.style.display = "none";
      hasInteracted = true;
      initAudioContext();
      playVisibleCard();
      draw();
    });
  }

  // カードクリックで一時停止/再生トグル機能
  function setupPlayPauseToggle(card) {
    // 既に設定済みの場合はスキップ
    if (card.dataset.toggleSetup === "true") return;
    card.dataset.toggleSetup = "true";
    
    const audio = card.querySelector("audio");
    
    card.addEventListener("click", function(e) {
      // アクションボタン（いいね、コメント、カート）のクリックは除外
      if (e.target.closest(".action-btn")) return;
      if (e.target.closest("a")) return;
      
      if (audio.paused) {
        audio.play().catch(e => console.log("Play error:", e));
      } else {
        audio.pause();
      }
    });
  }

  // 曲終了時に自動的に次の曲へスクロール
  function setupAutoScroll(card) {
    // 既に設定済みの場合はスキップ
    if (card.dataset.autoScrollSetup === "true") return;
    card.dataset.autoScrollSetup = "true";
    
    const audio = card.querySelector("audio");
    
    audio.addEventListener("ended", function() {
      console.log("曲終了 - 自動スワイプ開始");
      
      if (!autoScrollEnabled) {
        console.log("自動スクロールが無効");
        return;
      }
      
      const nextCard = card.nextElementSibling;
      if (nextCard && nextCard.classList.contains("short-card")) {
        console.log("次の曲へスクロール");
        isScrolling = true;
        nextCard.scrollIntoView({ behavior: "smooth" });
        setTimeout(() => (isScrolling = false), 500);
      } else {
        // 最後の曲の場合、最初の曲に戻る
        console.log("最初の曲に戻る");
        const firstCard = document.querySelector(".short-card");
        if (firstCard) {
          isScrolling = true;
          firstCard.scrollIntoView({ behavior: "smooth" });
          setTimeout(() => (isScrolling = false), 500);
        }
      }
    });
  }

  const observer = new IntersectionObserver(
    (entries) => {
      if (!hasInteracted) return;
      entries.forEach((entry) => {
        const card = entry.target;
        const audio = card.querySelector("audio");
        if (entry.isIntersecting) {
          currentActiveCard = card;
          updateScreenBackground(card, { fadeIn: false });

          if (audioContext && audioContext.state === "suspended") {
            audioContext.resume().catch((e) => console.log("Resume err:", e));
          }

          document.querySelectorAll("audio").forEach((a) => {
            if (a !== audio) {
              a.pause();
              a.currentTime = 0;
            }
          });

          connectAudio(audio);
          
          // 再生履歴を送信
          const trackId = card.dataset.trackId;
          fetch(`/api/log_play/${trackId}`, { method: "POST" }).catch(() => {});

          audio
            .play()
            .catch((e) => console.log("Autoplay prevented or interrupted", e));
        } else {
          if (audio) {
            audio.pause();
            audio.currentTime = 0;
          }
        }
      });
    },
    { root: container, threshold: 0.6 },
  );

  const scrollObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const existing = document.querySelectorAll(".short-card");
          const clones = Array.from(existing).slice(0, 5);

          clones.forEach((orig) => {
            const clone = orig.cloneNode(true);
            const a = clone.querySelector("audio");
            if (a) {
              a.pause();
              a.currentTime = 0;
            }

            container.appendChild(clone);
            observer.observe(clone);
            // 新しく追加されたカードにも機能を適用
            setupPlayPauseToggle(clone);
            setupAutoScroll(clone);
          });

          scrollObserver.unobserve(entry.target);
          const newCards = document.querySelectorAll(".short-card");
          scrollObserver.observe(newCards[newCards.length - 1]);
        }
      });
    },
    { root: container, threshold: 0.1, rootMargin: "200px" },
  );

  const cards = document.querySelectorAll(".short-card");
  cards.forEach((card) => {
    observer.observe(card);
    // 初期カードに機能を適用
    setupPlayPauseToggle(card);
    setupAutoScroll(card);
  });
  if (cards.length > 0) scrollObserver.observe(cards[cards.length - 1]);

  document.addEventListener("keydown", (e) => {
    if (["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
    if (e.code === "ArrowDown" || e.code === "ArrowUp") {
      e.preventDefault();
      if (isScrolling) return;

      const center =
        container.getBoundingClientRect().top + container.clientHeight / 2;
      let closest = null,
        minDiff = Infinity;
      document.querySelectorAll(".short-card").forEach((c) => {
        const diff = Math.abs(
          c.getBoundingClientRect().top + c.offsetHeight / 2 - center,
        );
        if (diff < minDiff) {
          minDiff = diff;
          closest = c;
        }
      });

      const target =
        e.code === "ArrowDown"
          ? closest.nextElementSibling
          : closest.previousElementSibling;
      if (target && target.classList.contains("short-card")) {
        isScrolling = true;
        target.scrollIntoView({ behavior: "smooth" });
        setTimeout(() => (isScrolling = false), 500);
      }
    }
  });

function playVisibleCard() {
  const center =
    container.getBoundingClientRect().top + container.clientHeight / 2;
  let closest = null,
    minDiff = Infinity;

  document.querySelectorAll(".short-card").forEach((c) => {
    const diff = Math.abs(
      c.getBoundingClientRect().top + c.offsetHeight / 2 - center
    );
    if (diff < minDiff) {
      minDiff = diff;
      closest = c;
    }
  });

  if (closest) {
    currentActiveCard = closest;
    updateScreenBackground(closest, { fadeIn: !hasBackgroundFadedIn });
    const audio = closest.querySelector("audio");
    connectAudio(audio);

    const trackId = closest.dataset.trackId;

    if (!audio.dataset.historyBound) {
      audio.dataset.historyBound = "1";
      audio.addEventListener("play", () => {
        fetch(`/api/log_play/${trackId}`, { method: "POST" });
      });
    }

    audio.play();
  }
}
});
