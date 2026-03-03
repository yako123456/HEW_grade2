document.addEventListener('DOMContentLoaded', function () {
    console.log('Swiper initializing...');
    
    if (typeof Swiper === 'undefined') {
        console.error('Swiper library not loaded!');
        return;
    }
    
    const swiperElement = document.querySelector('.swiper');
    if (!swiperElement) {
        console.error('Swiper element not found');
        return;
    }
    
    const slideCount = swiperElement.querySelectorAll('.swiper-slide').length;
    console.log('Slide count:', slideCount);
    
    const swiper = new Swiper('.swiper', {
        slidesPerView: 5,
        pagination: {
            el: '.swiper-pagination',
            clickable: true,
        },
        navigation: {
            nextEl: '.swiper-button-next',
            prevEl: '.swiper-button-prev'
        },
        loop: true,
        initialSlide: 1,
        loopAdditionalSlides: 10,
        centeredSlides: true,
        speed: 1000,
        autoplay: {
            delay: 1000,
            disableOnInteraction: false,
            pauseOnMouseEnter: true,
        },
        spaceBetween: 10,
        allowTouchMove: true,
        simulateTouch: true,
        grabCursor: true,
    });
    
    console.log('Swiper initialized:', swiper);
});