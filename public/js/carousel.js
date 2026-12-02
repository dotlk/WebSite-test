(() => {
  const carousel = document.querySelector("[data-carousel]");

  if (!carousel) return;

  function initializeCarousel() {
    const track = carousel.querySelector("[data-carousel-track]");
    const indicatorList = carousel.querySelector("[data-carousel-indicators]");
    const controls = carousel.querySelector(".hero-carousel-controls");
    const previousButton = carousel.querySelector("[data-carousel-previous]");
    const nextButton = carousel.querySelector("[data-carousel-next]");
    const toggleButton = carousel.querySelector("[data-carousel-toggle]");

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
      indicator.addEventListener("click", () => showSlide(index));
      item.append(indicator);
      indicatorList.append(item);
    });

    const indicators = Array.from(indicatorList.querySelectorAll("[data-carousel-slide]"));
    const hasMultipleSlides = slides.length > 1;
    previousButton.hidden = !hasMultipleSlides;
    nextButton.hidden = !hasMultipleSlides;
    toggleButton.hidden = !hasMultipleSlides;
    controls.hidden = !hasMultipleSlides;

    function showSlide(index) {
      activeIndex = (index + slides.length) % slides.length;
      slides.forEach((slide, slideIndex) => {
        const isActive = slideIndex === activeIndex;
        slide.classList.toggle("is-active", isActive);
        slide.setAttribute("aria-hidden", String(!isActive));
      });
      indicators.forEach((indicator, slideIndex) => {
        if (slideIndex === activeIndex) indicator.setAttribute("aria-current", "true");
        else indicator.removeAttribute("aria-current");
      });
    }

    function updateToggle() {
      const label = isPaused ? "Retomar apresentação" : "Pausar apresentação";
      const iconPath = toggleButton.querySelector("svg path");
      toggleButton.setAttribute("aria-label", label);
      iconPath.setAttribute("d", isPaused ? "M8 5l11 7-11 7z" : "M8 5v14M16 5v14");
    }

    previousButton.addEventListener("click", () => showSlide(activeIndex - 1));
    nextButton.addEventListener("click", () => showSlide(activeIndex + 1));
    toggleButton.addEventListener("click", () => {
      isPaused = !isPaused;
      updateToggle();
    });
    reduceMotion.addEventListener("change", (event) => {
      if (event.matches) {
        isPaused = true;
        updateToggle();
      }
    });

    window.setInterval(() => {
      if (hasMultipleSlides && !isPaused && !document.hidden) showSlide(activeIndex + 1);
    }, 7000);

    showSlide(0);
    updateToggle();
  }

  window.addEventListener("site:content-loaded", initializeCarousel, { once: true });
})();
