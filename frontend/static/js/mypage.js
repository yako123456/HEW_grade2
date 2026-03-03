function switchTab(tabName) {
        document.querySelectorAll('.mypage-tab').forEach(tab => tab.classList.remove('active'));
        document.querySelectorAll('.track-section').forEach(section => section.classList.remove('active'));

        const tabs = document.querySelectorAll('.mypage-tab');
        if (tabName === 'posted') {
            tabs[0].classList.add('active');
            document.getElementById('section-posted').classList.add('active');
        } else if (tabName === 'liked') {
            tabs[1].classList.add('active');
            document.getElementById('section-liked').classList.add('active');
        } else if (tabName === 'purchased') {
            tabs[2].classList.add('active');
            document.getElementById('section-purchased').classList.add('active');
        }
    }

    document.querySelectorAll('.btn-delete-track').forEach(function (btn) {
        btn.addEventListener('click', function () {
            var trackId = this.getAttribute('data-track-id');
            var title = this.getAttribute('data-track-title') || 'この曲';
            if (!confirm('「' + title + '」を削除しますか？\n削除すると元に戻せません。')) return;
            fetch('/track/' + trackId + '/delete', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                credentials: 'same-origin'
            }).then(function (res) { return res.json().then(function (data) { return { ok: res.ok, data: data }; }); })
                .then(function (result) {
                    if (result.ok && result.data.success) {
                        var card = btn.closest('.music-card');
                        if (card) card.remove();
                    } else {
                        alert(result.data.message || '削除に失敗しました');
                    }
                }).catch(function () { alert('削除に失敗しました'); });
        });
    });

    document.addEventListener('DOMContentLoaded', function () {
        document.querySelectorAll('.like-btn').forEach(function (likeBtn) {
            likeBtn.addEventListener('click', function (e) {
                e.stopPropagation();

                var trackId = likeBtn.getAttribute('data-track-id');
                var card = likeBtn.closest('.music-card');

                likeBtn.classList.remove('pop-anim');
                void likeBtn.offsetWidth;
                likeBtn.classList.add('pop-anim');

                if (card) {
                    card.style.transition = 'opacity 0.4s ease, transform 0.4s ease';
                    card.style.opacity = '0';
                    card.style.transform = 'scale(0.95)';

                    setTimeout(function () {
                        card.remove();

                        var remainingCards = document.querySelectorAll('.music-card');
                        if (remainingCards.length === 0) {
                            location.reload();
                        }
                    }, 400);
                }

                fetch('/like/' + trackId, { method: 'POST' })
                    .then(function (res) {
                        if (res.status === 401) {
                            alert('ログインが必要です');
                            location.href = '/login';
                            return null;
                        }
                        return res.json();
                    })
                    .then(function (data) {
                        if (!data) return;
                        if (!data.success) {
                            console.error(data.message);
                        }
                    })
                    .catch(function () {
                        console.error('通信エラー');
                    });
            });
        });
    });