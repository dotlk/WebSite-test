(function () {
  "use strict";

  window.addEventListener("load", function () {
    const canvas = document.getElementById("canvas");
    const context = canvas && canvas.getContext("2d");

    if (!canvas || !context) {
      return;
    }

    const particleCount = 300;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let pixelRatio = 1;
    let particles = [];
    let animationFrame = null;

    function random(min, max) {
      return Math.random() * (max - min) + min;
    }

    function createParticle() {
      return {
        x: width * ((Math.random() + Math.random()) / 2),
        y: random(0, height),
        radius: random(1.2, 3.4),
        alpha: random(0.16, 0.48) ** 2,
        drift: random(0.025, 0.12),
        rise: random(0.035, 0.16),
        life: random(260, 620),
      };
    }

    function resetParticle(particle) {
      Object.assign(particle, createParticle());
      particle.y = height + particle.radius;
    }

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.round(width * pixelRatio);
      canvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      particles = Array.from({ length: particleCount }, createParticle);
      drawFrame(false);
    }

    function drawFrame(advance) {
      context.clearRect(0, 0, width, height);

      particles.forEach(function (particle) {
        context.beginPath();
        context.fillStyle = "rgb(168 138 81 / " + particle.alpha + ")";
        context.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2);
        context.fill();

        if (advance) {
          particle.x += particle.drift;
          particle.y -= particle.rise;
          particle.life -= 1;

          if (
            particle.life <= 0 ||
            particle.x - particle.radius > width ||
            particle.y + particle.radius < 0
          ) {
            resetParticle(particle);
          }
        }
      });
    }

    function animate() {
      animationFrame = null;

      if (document.hidden) {
        return;
      }

      drawFrame(!reducedMotion.matches);

      if (!reducedMotion.matches) {
        animationFrame = window.requestAnimationFrame(animate);
      }
    }

    function startAnimation() {
      if (animationFrame === null && !document.hidden && !reducedMotion.matches) {
        animationFrame = window.requestAnimationFrame(animate);
      } else if (reducedMotion.matches) {
        drawFrame(false);
      }
    }

    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", startAnimation);
    reducedMotion.addEventListener("change", startAnimation);
    resize();
    startAnimation();
  });
})();
