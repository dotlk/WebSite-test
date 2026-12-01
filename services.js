const serviceFilters = document.querySelectorAll("[data-service-filter]");
const serviceRows = document.querySelectorAll("[data-service-category]");
const servicesTable = document.querySelector("#servicos table");
const servicesEmptyState = document.querySelector("[data-services-empty]");

if (serviceFilters.length > 0 && serviceRows.length > 0 && servicesTable && servicesEmptyState) {
  serviceFilters.forEach((filterButton) => {
    filterButton.addEventListener("click", () => {
      const selectedCategory = filterButton.dataset.serviceFilter;
      let visibleRows = 0;

      serviceFilters.forEach((button) => {
        button.setAttribute("aria-pressed", String(button === filterButton));
      });

      serviceRows.forEach((row) => {
        const isVisible = selectedCategory === "todos" || row.dataset.serviceCategory === selectedCategory;
        row.hidden = !isVisible;
        visibleRows += Number(isVisible);
      });

      const hasVisibleRows = visibleRows > 0;
      servicesTable.hidden = !hasVisibleRows;
      servicesEmptyState.hidden = hasVisibleRows;
    });
  });
}
