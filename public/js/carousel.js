(() => {
  const carousel = document.querySelector("[data-carousel]");

  if (!carousel) return;

  function initializeCarousel() {
    const track = carousel.querySelector("[data-carousel-track]");
    const indicatorList = carousel.querySelector("[data-carousel-indicators]");
    const controls = carousel.querySelector(".hero-carousel-controls");
    const previousButton = carousel.querySelector("[data-carousel-previous]");
    const nextButton = carousel.querySelector("[data-carousel-next]");

    if (track.children.length === 0) {
      const placeholder = document.createElement("figure");
      placeholder.className = "hero-slide";
      const caption = document.createElement("figcaption");
      caption.textContent = "Adicione fotos pelo painel administrativo.";
      placeholder.append(caption);
      track.append(placeholder);
    }

    const slides = Array.from(track.querySelectorAll(".hero-slide"));
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let activeIndex = 0;
    let isPaused = reduceMotion.matches;

    indicatorList.replaceChildren();
    slides.forEach((slide, index) => {
      const item = document.createElement("li");
      const indicator = document.createElement("button");
      indicator.type = "button";
      indicator.dataset.carouselSlide = String(index);
      indicator.setAttribute("aria-label", `Mostrar trabalho ${index + 1}`);
      indicator.addEventListener("click", () => showSlide(index, index >= activeIndex ? 1 : -1));
      item.append(indicator);
      indicatorList.append(item);
    });

    const indicators = Array.from(indicatorList.querySelectorAll("[data-carousel-slide]"));
    const hasMultipleSlides = slides.length > 1;
    previousButton.hidden = !hasMultipleSlides;
    nextButton.hidden = !hasMultipleSlides;
    controls.hidden = !hasMultipleSlides;

    slides.forEach((slide) => {
      slide.addEventListener("animationend", (event) => {
        if (event.target !== slide) return;
        slides.forEach((item) => item.classList.remove("is-underlay", "is-entering", "arrive-from-right", "arrive-from-left"));
      });
    });

    function showSlide(index, direction = 1) {
      const previousIndex = activeIndex;
      const nextIndex = (index + slides.length) % slides.length;
      const shouldAnimate = nextIndex !== previousIndex && !reduceMotion.matches;

      slides.forEach((slide, slideIndex) => {
        slide.classList.remove("is-active", "is-underlay", "is-entering", "arrive-from-right", "arrive-from-left");
        slide.setAttribute("aria-hidden", String(slideIndex !== nextIndex));
        if (slideIndex === previousIndex && shouldAnimate) {
          slide.classList.add("is-underlay");
        }
        if (slideIndex === nextIndex) {
          slide.classList.add("is-active");
          if (shouldAnimate) {
            slide.classList.add("is-entering", direction < 0 ? "arrive-from-left" : "arrive-from-right");
          }
        }
      });

      activeIndex = nextIndex;
      indicators.forEach((indicator, slideIndex) => {
        if (slideIndex === activeIndex) indicator.setAttribute("aria-current", "true");
        else indicator.removeAttribute("aria-current");
      });
    }

    previousButton.addEventListener("click", () => showSlide(activeIndex - 1, -1));
    nextButton.addEventListener("click", () => showSlide(activeIndex + 1, 1));
    let swipeStart = null;
    track.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "touch" || !event.isPrimary) return;
      swipeStart = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    });
    track.addEventListener("pointerup", (event) => {
      if (!swipeStart || event.pointerId !== swipeStart.pointerId) return;
      const deltaX = event.clientX - swipeStart.x;
      const deltaY = event.clientY - swipeStart.y;
      swipeStart = null;
      if (Math.abs(deltaX) < 45 || Math.abs(deltaX) < Math.abs(deltaY) * 1.2) return;
      showSlide(activeIndex + (deltaX < 0 ? 1 : -1), deltaX < 0 ? 1 : -1);
    });
    track.addEventListener("pointercancel", () => {
      swipeStart = null;
    });
    reduceMotion.addEventListener("change", (event) => {
      if (event.matches) isPaused = true;
    });

    window.setInterval(() => {
      if (hasMultipleSlides && !isPaused && !document.hidden) showSlide(activeIndex + 1, 1);
    }, 7000);

    showSlide(0);
  }

  window.addEventListener("site:content-loaded", initializeCarousel, { once: true });
})();
