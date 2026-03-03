(function() {
    'use strict';

    function showOverlay(overlay) {
        overlay.classList.add('is-loading');
        overlay.classList.remove('loaded');
    }

    function hideOverlay(overlay) {
        overlay.classList.remove('is-loading');
        overlay.classList.add('loaded');
        document.documentElement.classList.remove('loading-enabled');
    }

    function getImagesToWait() {
        return Array.from(document.images).filter(img => img.loading !== 'lazy');
    }

    function waitForImages() {
        const images = getImagesToWait();
        const pending = images.filter(img => !img.complete);

        if (pending.length === 0) {
            return Promise.resolve();
        }

        return new Promise(resolve => {
            let remaining = pending.length;

            const done = () => {
                remaining -= 1;
                if (remaining <= 0) {
                    resolve();
                }
            };

            pending.forEach(img => {
                img.addEventListener('load', done, { once: true });
                img.addEventListener('error', done, { once: true });
            });
        });
    }

    function isHomePath(pathname) {
        return pathname === '/';
    }

    function isHomeUrl(url) {
        if (!url) return false;
        return url.origin === window.location.origin && isHomePath(url.pathname);
    }

    function shouldShowForLink(link) {
        if (!link || !link.href) return false;
        if (link.hasAttribute('download')) return false;
        if (link.target && link.target.toLowerCase() === '_blank') return false;

        const href = link.getAttribute('href');
        if (!href || href === '#') return false;

        try {
            const url = new URL(link.href, window.location.href);
            if (!isHomeUrl(url)) return false;
            if (url.pathname === window.location.pathname && url.search === window.location.search && url.hash) {
                return false;
            }
        } catch {
            return false;
        }

        return true;
    }

    // DOM準備完了後に初期化
    function init() {
        const overlay = document.getElementById('loading-overlay');

        if (!overlay) {
            console.warn('Loading overlay not found');
            return;
        }

        if (!isHomePath(window.location.pathname)) {
            hideOverlay(overlay);
        }

        // ページ遷移の直前にローディング表示
        document.addEventListener('click', event => {
            const link = event.target.closest('a');
            if (!shouldShowForLink(link)) return;
            showOverlay(overlay);
        });

        document.addEventListener('submit', event => {
            const form = event.target;
            if (!form || !form.action) return;

            try {
                const url = new URL(form.action, window.location.href);
                if (isHomeUrl(url)) {
                    showOverlay(overlay);
                }
            } catch {
                return;
            }
        });

        // 画像が残っている場合のみローディング表示
        const updateForImages = () => {
            if (!isHomePath(window.location.pathname)) {
                hideOverlay(overlay);
                return;
            }

            const pending = getImagesToWait().filter(img => !img.complete);
            if (pending.length === 0) {
                hideOverlay(overlay);
                return;
            }

            showOverlay(overlay);
            waitForImages().then(() => {
                setTimeout(() => hideOverlay(overlay), 200);
            });
        };

        if (document.readyState === 'complete') {
            updateForImages();
        } else {
            window.addEventListener('load', updateForImages, { once: true });
        }

        // ページ離脱時の対策（bfcache対応）
        window.addEventListener('pageshow', event => {
            if (event.persisted) {
                hideOverlay(overlay);
            }
        });
    }

    // DOMの準備を待つ
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
