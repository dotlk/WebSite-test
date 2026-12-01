(() => {
  const carousel = document.querySelector("[data-carousel]");

  if (!carousel) {
    return;
  }

  const slides = Array.from(carousel.querySelectorAll(".hero-slide"));
  const indicators = Array.from(carousel.querySelectorAll("[data-carousel-slide]"));
  const previousButton = carousel.querySelector("[data-carousel-previous]");
  const nextButton = carousel.querySelector("[data-carousel-next]");
  const toggleButton = carousel.querySelector("[data-carousel-toggle]");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  if (slides.length < 2) {
    return;
  }

  let activeIndex = slides.findIndex((slide) => slide.classList.contains("is-active"));
  let isPaused = reduceMotion.matches;

  if (activeIndex < 0) {
    activeIndex = 0;
  }

  function showSlide(index) {
    activeIndex = (index + slides.length) % slides.length;

    slides.forEach((slide, slideIndex) => {
      const isActive = slideIndex === activeIndex;
      slide.classList.toggle("is-active", isActive);
      slide.setAttribute("aria-hidden", String(!isActive));
    });

    indicators.forEach((indicator, slideIndex) => {
      if (slideIndex === activeIndex) {
        indicator.setAttribute("aria-current", "true");
      } else {
        indicator.removeAttribute("aria-current");
      }
    });
  }

  function updateToggle() {
    toggleButton.textContent = isPaused
      ? "Retomar apresentação"
      : "Pausar apresentação";
  }

  previousButton.addEventListener("click", () => showSlide(activeIndex - 1));
  nextButton.addEventListener("click", () => showSlide(activeIndex + 1));

  indicators.forEach((indicator) => {
    indicator.addEventListener("click", () => {
      showSlide(Number(indicator.dataset.carouselSlide));
    });
  });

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
    if (!isPaused && !document.hidden) {
      showSlide(activeIndex + 1);
    }
  }, 7000);

  showSlide(activeIndex);
  updateToggle();
})();
