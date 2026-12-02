(() => {
  const serviceFilters = document.querySelector("[data-service-filters]");
  const serviceRows = document.querySelector("[data-services-list]");
  const servicesTable = document.querySelector("#servicos table");
  const servicesEmptyState = document.querySelector("[data-services-empty]");

  if (!serviceFilters || !serviceRows || !servicesTable || !servicesEmptyState) return;

  function selectServiceTab(tab, moveFocus = false) {
    const selectedCategory = tab.dataset.serviceFilter;
    serviceFilters.querySelectorAll('[role="tab"]').forEach((item) => {
      const selected = item === tab;
      item.setAttribute("aria-selected", String(selected));
      item.tabIndex = selected ? 0 : -1;
    });

    serviceRows.querySelectorAll("[data-service-category]").forEach((row) => {
      row.hidden = row.dataset.serviceCategory !== selectedCategory;
    });

    const visibleRows = serviceRows.querySelectorAll(`[data-service-category="${selectedCategory}"]`).length;
    servicesTable.hidden = visibleRows === 0;
    servicesEmptyState.hidden = visibleRows > 0;
    document.querySelector("#services-content")?.setAttribute("aria-labelledby", tab.id);
    if (moveFocus) tab.focus();
  }

  serviceFilters.addEventListener("click", (event) => {
    const filterButton = event.target instanceof Element
      ? event.target.closest("[data-service-filter]")
      : null;
    if (!filterButton) return;
    selectServiceTab(filterButton);
  });

  serviceFilters.addEventListener("keydown", (event) => {
    const tabs = Array.from(serviceFilters.querySelectorAll('[role="tab"]'));
    const currentIndex = tabs.indexOf(event.target);
    if (currentIndex < 0) return;

    let targetIndex;
    if (event.key === "ArrowRight") targetIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === "ArrowLeft") targetIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") targetIndex = 0;
    else if (event.key === "End") targetIndex = tabs.length - 1;
    else return;

    event.preventDefault();
    selectServiceTab(tabs[targetIndex], true);
  });
})();
