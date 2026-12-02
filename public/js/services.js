const serviceFilters = document.querySelector("[data-service-filters]");
const serviceRows = document.querySelector("[data-services-list]");
const servicesTable = document.querySelector("#servicos table");
const servicesEmptyState = document.querySelector("[data-services-empty]");

if (serviceFilters && serviceRows && servicesTable && servicesEmptyState) {
  serviceFilters.addEventListener("click", (event) => {
    const filterButton = event.target.closest("[data-service-filter]");
    if (!filterButton) return;

    const selectedCategory = filterButton.dataset.serviceFilter;
    let visibleRows = 0;

    serviceFilters.querySelectorAll("[data-service-filter]").forEach((button) => {
      button.setAttribute("aria-pressed", String(button === filterButton));
    });

    serviceRows.querySelectorAll("[data-service-category]").forEach((row) => {
      const isVisible = selectedCategory === "todos" || row.dataset.serviceCategory === selectedCategory;
      row.hidden = !isVisible;
      visibleRows += Number(isVisible);
    });

    servicesTable.hidden = visibleRows === 0;
    servicesEmptyState.hidden = visibleRows > 0;
  });
}
