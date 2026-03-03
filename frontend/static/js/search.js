const search = document.getElementById('search') || document.getElementById('search-input');
const hiddenContents = document.querySelectorAll('.hidden-content');
const searchBox = document.querySelector('.search-box');
const hiddenClass = 'hidden';
const hiddenClassHeader = 'hidden-header'
const searchHiddenBox = document.querySelector('.search-hidden-box');
const hiddenContentsHeader = document.querySelectorAll('.hidden-content-header');

if (search && hiddenContents.length > 0) {
    hiddenContents.forEach(hidden => {
        search.addEventListener("focus", () => {
        hidden.classList.add(hiddenClass);
        searchHiddenBox.classList.remove(hiddenClass);
        hiddenContentsHeader.forEach(header => {
            header.classList.add(hiddenClassHeader);
        });

        window.scroll({
            top: 0,
            behavior: "smooth",
        });
    });
    search.addEventListener("blur", () => {
        hidden.classList.remove(hiddenClass);
        searchHiddenBox.classList.add(hiddenClass);
        hiddenContentsHeader.forEach(header => {
            header.classList.remove(hiddenClassHeader);
        });
    });
});
}

document.addEventListener('DOMContentLoaded', function () {
    const button = document.getElementById('notificationIcon');
    const notificationWrapper = document.querySelector('.notification-wrapper');
    const hiddenContent = document.querySelector('.hidden-content-notification');
    const footer = document.querySelector('footer');
    const searchBox = document.querySelector('.search-box');

    // nullチェック
    if (!button || !notificationWrapper || !hiddenContent || !footer || !searchBox) {
        return;
    }

    notificationWrapper.classList.remove('notification-wrapper-style');

    hiddenContent.classList.remove('hidden-content-notification-style');

    footer.classList.remove('notification');

    searchBox.classList.remove('notification');

    button.addEventListener('click', function () {
        notificationWrapper.classList.toggle('notification-wrapper-none');

        notificationWrapper.classList.toggle('notification-wrapper-style');

        hiddenContent.classList.toggle('hidden-content-notification-style');

        footer.classList.toggle('notification');

        searchBox.classList.toggle('notification');
    });
});