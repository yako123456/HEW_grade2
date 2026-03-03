document.addEventListener('DOMContentLoaded', function () {
                const orbLayer = document.querySelector('.ambient-orbs');
                if (orbLayer) {
                    const orbCount = 14;
                    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

                    const randomBetween = (min, max) => min + Math.random() * (max - min);

                    const animateOrb = (orb) => {
                        if (reduceMotion) {
                            return;
                        }

                        const moveX = randomBetween(-70, 70);
                        const moveY = randomBetween(-70, 70);
                        const scale = randomBetween(0.9, 1.2);
                        const opacity = randomBetween(0.14, 0.42);
                        const duration = Math.floor(randomBetween(4500, 11000));

                        orb.style.transitionDuration = `${duration}ms`;
                        orb.style.transform = `translate3d(${moveX}px, ${moveY}px, 0) scale(${scale})`;
                        orb.style.opacity = opacity.toFixed(2);

                        setTimeout(() => {
                            animateOrb(orb);
                        }, duration);
                    };

                    for (let i = 0; i < orbCount; i += 1) {
                        const orb = document.createElement('span');
                        orb.className = 'ambient-orb';

                        const size = 40 + Math.random() * 180;
                        const top = Math.random() * 100;
                        const left = Math.random() * 100;

                        orb.style.width = `${size}px`;
                        orb.style.height = `${size}px`;
                        orb.style.top = `${top}%`;
                        orb.style.left = `${left}%`;

                        orbLayer.appendChild(orb);
                        setTimeout(() => {
                            animateOrb(orb);
                        }, Math.floor(randomBetween(0, 2000)));
                    }
                }

                const icon = document.getElementById('notificationIcon');
                const dropdown = document.getElementById('notification-dropdown');
                const badge = document.getElementById('notification-badge');
                const list = document.getElementById('notification-list');
                const markReadAllBtn = document.getElementById('mark-read-all');
                if (!icon || !dropdown || !badge || !list || !markReadAllBtn) {
                    return;
                }
                icon.addEventListener('click', function (e) {
                    if (e.target.closest('#notification-dropdown')) return;
                    dropdown.classList.toggle('show');
                    if (dropdown.classList.contains('show')) {
                        fetchNotifications();
                    }
                });
                document.addEventListener('click', function (e) {
                    if (!icon.contains(e.target)) {
                        dropdown.classList.remove('show');
                    }
                });
                markReadAllBtn.addEventListener('click', function (e) {
                    e.preventDefault();
                    markAllRead();
                });
                async function fetchNotifications() {
                    try {
                        const res = await fetch('/api/notifications');
                        if (res.status === 401) return;
                        const data = await res.json();
                        if (data.unread_count > 0) {
                            badge.style.display = 'block';
                            badge.textContent = data.unread_count > 99 ? '99+' : data.unread_count;
                        } else {
                            badge.style.display = 'none';
                        }
                        list.innerHTML = '';
                        if (data.notifications.length === 0) {
                            list.innerHTML = '<p style="padding: 20px; font-size: 0.8rem; color: #ccc;">通知はありません</p>';
                        } else {
                            data.notifications.forEach(n => {
                                const item = document.createElement('div');
                                item.className = `notification-item ${n.is_read ? 'read' : 'unread'}`;
                                item.innerHTML = `
                                <div class="notif-content">
                                    <p>${n.message}</p>
                                    <small>${new Date(n.created_at).toLocaleString()}</small>
                                </div>
                            `;
                                item.addEventListener('click', () => {
                                    location.href = n.link;
                                });
                                list.appendChild(item);
                            });
                        }
                    } catch (e) {
                        console.error('Failed to fetch notifications', e);
                    }
                }
                async function markAllRead() {
                    try {
                        await fetch('/api/notifications/read', { method: 'POST' });
                        badge.style.display = 'none';
                        const items = list.querySelectorAll('.notification-item.unread');
                        items.forEach(i => i.classList.remove('unread'));
                    } catch (e) {
                        console.error('Failed to mark read', e);
                    }
                }
                fetchNotifications();
                setInterval(fetchNotifications, 60000);
            });