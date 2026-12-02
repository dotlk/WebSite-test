(function () {
  "use strict";

  const container = document.querySelector(".triangle-container");

  if (!container) {
    return;
  }

  const triangleBase = 48;
  const triangleHeight = triangleBase * 1.733;
  const tileWidth = triangleBase * 2 + 2;
  let gridSize = "";
  let resizeFrame = null;

  function instantiateGrid() {
    resizeFrame = null;
    const columns = Math.ceil(window.innerWidth / tileWidth) + 2;
    const pageHeight = Math.max(
      document.body.scrollHeight,
      document.documentElement.scrollHeight,
      window.innerHeight
    );
    const rows = Math.ceil(pageHeight / triangleHeight) + 2;
    const nextGridSize = columns + "x" + rows;

    if (nextGridSize === gridSize) {
      return;
    }

    gridSize = nextGridSize;
    container.style.setProperty("--columns", columns);

    const triangles = document.createDocumentFragment();

    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const triangleSet = document.createElement("div");
        triangleSet.className = "triangle-set";

        if (row % 2 === 0) {
          triangleSet.classList.add("triangle-set--offset");
        }

        triangles.appendChild(triangleSet);
      }
    }

    container.replaceChildren(triangles);
  }

  function scheduleGrid() {
    if (resizeFrame === null) {
      resizeFrame = window.requestAnimationFrame(instantiateGrid);
    }
  }

  window.addEventListener("resize", scheduleGrid, { passive: true });

  if ("ResizeObserver" in window) {
    new ResizeObserver(scheduleGrid).observe(document.body);
  }

  instantiateGrid();
})();
