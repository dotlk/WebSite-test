const categoryList = document.querySelector("#category-list");
const categoryPanel = document.querySelector("#category-panel");
const categoryEmpty = document.querySelector("#category-empty");
const serviceDialog = document.querySelector("#service-dialog");
const serviceForm = document.querySelector("#service-form");
const serviceDialogTitle = document.querySelector("#service-dialog-title");
const serviceCategorySelect = serviceForm.elements.categoryId;
const serviceNumericNote = document.querySelector("#service-numeric-note");
const adminStatus = document.querySelector("#admin-status");
let content = { categories: [], carousel: [], portfolio: [] };
let activeCategoryId = null;
let statusTimer;

const iconPaths = {
  plus: "M12 5v14M5 12h14",
  grip: "M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01",
  edit: "m4 16.5-.8 4.3 4.3-.8L19.7 7.8a2 2 0 0 0-2.8-2.8L4 16.5ZM15.5 6.5l2.8 2.8",
  trash: "M3 6h18M8 6V4h8v2m-11 0 1 14h12l1-14M10 11v5m4-5v5",
  check: "m5 12 4 4L19 6",
  close: "m6 6 12 12M18 6 6 18",
};

function element(tagName, className, text) {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function iconButton(iconName, label, action, disabled = false) {
  const node = element("button", "admin-icon-button");
  node.type = "button";
  node.setAttribute("aria-label", label);
  node.title = label;
  node.disabled = disabled;

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", iconPaths[iconName]);
  svg.append(path);
  node.append(svg);
  if (action) node.addEventListener("click", action);
  return node;
}

function dragHandle() {
  const handle = element("span", "admin-drag-handle");
  handle.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", iconPaths.grip);
  svg.append(path);
  handle.append(svg);
  return handle;
}

async function request(url, options = {}) {
  const response = await fetch(url, { ...options, cache: "no-store" });
  const payload = response.status === 204 ? {} : await response.json();
  if (response.status === 401) {
    window.location.replace("/admin/");
    throw new Error("Sua sessão expirou. Entre novamente para continuar.");
  }
  if (!response.ok) throw new Error(payload.error || "Não foi possível salvar as alterações.");
  return payload;
}

function showStatus(message) {
  adminStatus.textContent = message;
  window.clearTimeout(statusTimer);
  statusTimer = window.setTimeout(() => {
    adminStatus.textContent = "";
  }, 4000);
}

function appendActionGroup(parent, actions) {
  const group = element("div", "admin-card-actions");
  actions.forEach((action) => group.append(action));
  parent.append(group);
}

async function saveOrder(section, ids, categoryId = undefined, focusSelector = "", focusId = "") {
  try {
    await request("/api/order", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section, ids, categoryId }),
    });
    await loadContent();
    if (focusSelector && focusId) {
      containerFocusTarget(focusSelector, focusId)?.focus();
    }
    showStatus("Ordem atualizada.");
  } catch (error) {
    try {
      await loadContent();
    } catch {
      // Preserve the original save error if content cannot be reloaded.
    }
    showStatus(error.message);
  }
}

function containerFocusTarget(selector, id) {
  return document.querySelector(`${selector}[data-sort-id="${id}"]`);
}

function enableDragSort(container, selector, section, categoryId = undefined, axis = "vertical") {
  let draggedItem = null;
  const items = Array.from(container.querySelectorAll(selector));

  items.forEach((item) => {
    item.draggable = true;
    if (!item.hasAttribute("tabindex")) item.tabIndex = 0;
    item.addEventListener("dragstart", (event) => {
      const control = event.target instanceof Element
        ? event.target.closest("input, textarea, select, a, button")
        : null;
      if (control && control !== item && !control.matches(".admin-category-tab")) {
        event.preventDefault();
        return;
      }
      draggedItem = item;
      item.classList.add("is-dragging");
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", item.dataset.sortId);
    });
    item.addEventListener("dragend", () => {
      item.classList.remove("is-dragging");
      container.querySelectorAll(".is-drop-target").forEach((target) => target.classList.remove("is-drop-target"));
      draggedItem = null;
    });
    item.addEventListener("keydown", (event) => {
      if (!event.altKey) return;
      const keyDirection = axis === "horizontal"
        ? (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0)
        : (event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0);
      if (keyDirection === 0) return;

      const siblings = Array.from(container.querySelectorAll(selector));
      const currentIndex = siblings.indexOf(item);
      const neighbor = siblings[currentIndex + keyDirection];
      if (!neighbor) return;
      event.preventDefault();
      container.insertBefore(item, keyDirection < 0 ? neighbor : neighbor.nextElementSibling);
      const ids = Array.from(container.querySelectorAll(selector), (entry) => Number(entry.dataset.sortId));
      saveOrder(section, ids, categoryId, selector, item.dataset.sortId);
    });
  });

  container.ondragover = (event) => {
    if (!draggedItem) return;
    const target = event.target instanceof Element ? event.target.closest(selector) : null;
    if (target === draggedItem) return;
    if (!target || !container.contains(target)) {
      if (axis !== "horizontal" || !(event.target instanceof Element) || !container.contains(event.target)) return;

      const items = Array.from(container.querySelectorAll(selector));
      const lastItem = items[items.length - 1];
      const addButton = Array.from(container.children).find((child) => child.matches(".admin-icon-button"));
      const overAddButton = event.target.closest(".admin-icon-button");
      const afterLastItem = lastItem && event.clientX >= lastItem.getBoundingClientRect().right;
      if (!overAddButton && !afterLastItem) return;

      event.preventDefault();
      container.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
      container.insertBefore(draggedItem, addButton || null);
      addButton?.classList.add("is-drop-target");
      return;
    }

    event.preventDefault();
    container.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
    const bounds = target.getBoundingClientRect();
    const pointer = axis === "horizontal" ? event.clientX : event.clientY;
    const midpoint = axis === "horizontal"
      ? bounds.left + bounds.width / 2
      : bounds.top + bounds.height / 2;
    const insertAfter = pointer > midpoint;
    container.insertBefore(draggedItem, insertAfter ? target.nextElementSibling : target);
    target.classList.add("is-drop-target");
  };

  container.ondrop = async (event) => {
    if (!draggedItem) return;
    event.preventDefault();
    const ids = Array.from(container.querySelectorAll(selector), (item) => Number(item.dataset.sortId));
    await saveOrder(section, ids, categoryId);
  };
}

function enablePointerSort(container, selector, section, categoryId, axis = "horizontal") {
  let pointerDrag = null;
  const items = Array.from(container.querySelectorAll(selector));

  items.forEach((item) => {
    item.draggable = false;
    item.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const control = event.target instanceof Element
        ? event.target.closest("input, textarea, select, a, button")
        : null;
      if (control && !control.matches(".admin-category-tab")) return;

      pointerDrag = {
        item,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        moved: false,
      };
    });
    item.addEventListener("keydown", (event) => {
      if (!event.altKey) return;
      const direction = axis === "horizontal"
        ? (event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0)
        : (event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0);
      if (!direction) return;

      const siblings = Array.from(container.querySelectorAll(selector));
      const currentIndex = siblings.indexOf(item);
      const neighbor = siblings[currentIndex + direction];
      if (!neighbor) return;
      event.preventDefault();
      container.insertBefore(item, direction < 0 ? neighbor : neighbor.nextElementSibling);
      const ids = Array.from(container.querySelectorAll(selector), (entry) => Number(entry.dataset.sortId));
      saveOrder(section, ids, categoryId, selector, item.dataset.sortId);
    });
  });

  function finishPointerDrag(event, shouldSave) {
    if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) return;
    const { item, moved } = pointerDrag;
    item.classList.remove("is-dragging");
    container.querySelectorAll(".is-drop-target").forEach((target) => target.classList.remove("is-drop-target"));
    pointerDrag = null;
    if (container.hasPointerCapture(event.pointerId)) container.releasePointerCapture(event.pointerId);
    if (!shouldSave) {
      if (moved) loadContent().catch((error) => showStatus(error.message));
      return;
    }
    if (!moved) return;

    event.preventDefault();
    const ids = Array.from(container.querySelectorAll(selector), (entry) => Number(entry.dataset.sortId));
    saveOrder(section, ids, categoryId);
  }

  container.onpointermove = (event) => {
    if (!pointerDrag || pointerDrag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - pointerDrag.startX;
    const deltaY = event.clientY - pointerDrag.startY;
    if (!pointerDrag.moved && Math.hypot(deltaX, deltaY) < 6) return;
    if (!pointerDrag.moved) {
      pointerDrag.moved = true;
      pointerDrag.item.classList.add("is-dragging");
      container.setPointerCapture(event.pointerId);
    }
    event.preventDefault();

    const hovered = document.elementFromPoint(event.clientX, event.clientY);
    const target = hovered instanceof Element ? hovered.closest(selector) : null;
    if (target === pointerDrag.item) return;

    if (target && container.contains(target)) {
      const bounds = target.getBoundingClientRect();
      const pointer = axis === "horizontal" ? event.clientX : event.clientY;
      const midpoint = axis === "horizontal"
        ? bounds.left + bounds.width / 2
        : bounds.top + bounds.height / 2;
      const insertAfter = pointer > midpoint;
      container.insertBefore(pointerDrag.item, insertAfter ? target.nextElementSibling : target);
      container.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
      target.classList.add("is-drop-target");
      return;
    }

    if (axis !== "horizontal") return;
    const sortableItems = Array.from(container.querySelectorAll(selector));
    const lastItem = sortableItems[sortableItems.length - 1];
    const addButton = Array.from(container.children).find((child) => child.matches(".admin-icon-button"));
    const overAddButton = hovered instanceof Element && hovered.closest(".admin-icon-button");
    const afterLastItem = lastItem && event.clientX >= lastItem.getBoundingClientRect().right;
    if (!overAddButton && !afterLastItem) return;

    container.insertBefore(pointerDrag.item, addButton || null);
    container.querySelectorAll(".is-drop-target").forEach((item) => item.classList.remove("is-drop-target"));
    addButton?.classList.add("is-drop-target");
  };

  container.onpointerup = (event) => finishPointerDrag(event, true);
  container.onpointercancel = (event) => finishPointerDrag(event, false);
}

function getActiveCategory() {
  return content.categories.find((category) => category.id === activeCategoryId) || content.categories[0];
}

function renderCategories() {
  categoryList.replaceChildren();
  categoryPanel.replaceChildren();
  categoryEmpty.hidden = content.categories.length > 0;
  serviceCategorySelect.replaceChildren();

  const addSectionButton = iconButton("plus", "Adicionar seção", addCategory);

  if (content.categories.length === 0) {
    activeCategoryId = null;
    categoryList.append(addSectionButton);
    return;
  }

  const activeCategory = getActiveCategory();
  activeCategoryId = activeCategory.id;

  content.categories.forEach((category, index) => {
    const option = element("option", "", category.name);
    option.value = category.id;
    serviceCategorySelect.append(option);

    const item = element("div", "admin-category-item");
    item.dataset.sortId = category.id;
    item.tabIndex = -1;
    item.classList.toggle("is-active", category.id === activeCategoryId);

    const tab = element("button", "admin-category-tab", category.name);
    tab.type = "button";
    tab.id = `category-tab-${category.id}`;
    tab.setAttribute("aria-pressed", String(category.id === activeCategoryId));
    tab.tabIndex = category.id === activeCategoryId ? 0 : -1;
    tab.addEventListener("click", () => {
      activeCategoryId = category.id;
      renderCategories();
    });
    tab.addEventListener("keydown", (event) => handleTabKeydown(event, index));
    item.append(dragHandle(), tab);
    appendActionGroup(item, [
      iconButton("edit", `Editar seção ${category.name}`, () => renameCategory(category)),
      iconButton("trash", `Remover seção ${category.name}`, () => deleteCategory(category)),
    ]);
    categoryList.append(item);
  });
  categoryList.append(addSectionButton);
  enablePointerSort(categoryList, ".admin-category-item", "categories", undefined, "horizontal");

  const panel = element("section", "admin-category-card");
  panel.id = "category-panel";
  panel.setAttribute("aria-labelledby", `category-tab-${activeCategory.id}`);
  panel.tabIndex = 0;

  const heading = element("div", "admin-service-heading");
  heading.append(element("h3", "", "Serviços"));
  appendActionGroup(heading, [
    iconButton("plus", `Adicionar serviço em ${activeCategory.name}`, () => openServiceDialog(activeCategory.id)),
  ]);
  panel.append(heading);

  const list = element("ul", "admin-service-list");
  if (activeCategory.services.length === 0) {
    list.append(element("li", "admin-empty", "Ainda não há serviços nesta seção."));
  }

  activeCategory.services.forEach((service) => {
    const row = element("li", "admin-service-row");
    row.dataset.sortId = service.id;
    const summary = element("div", "admin-service-summary");
    summary.append(element("strong", "", service.name));
    if (service.description) summary.append(element("p", "", service.description));
    const details = [formatDuration(service.duration), formatPrice(service.price)].filter(Boolean).join(" · ");
    if (details) summary.append(element("small", "", details));
    row.append(dragHandle(), summary);

    appendActionGroup(row, [
      iconButton("edit", "Editar serviço", () => openServiceDialog(activeCategory.id, service)),
      iconButton("trash", "Remover serviço", () => deleteService(service)),
    ]);
    list.append(row);
  });
  enableDragSort(list, ".admin-service-row", "services", activeCategory.id);

  panel.append(list);
  categoryPanel.append(panel);
}

function handleTabKeydown(event, index) {
  if (event.altKey) return;
  let targetIndex = index;
  if (event.key === "ArrowRight") targetIndex = (index + 1) % content.categories.length;
  else if (event.key === "ArrowLeft") targetIndex = (index - 1 + content.categories.length) % content.categories.length;
  else if (event.key === "Home") targetIndex = 0;
  else if (event.key === "End") targetIndex = content.categories.length - 1;
  else return;

  event.preventDefault();
  activeCategoryId = content.categories[targetIndex].id;
  renderCategories();
  document.querySelector(`#category-tab-${activeCategoryId}`).focus();
}

function formatDuration(value) {
  if (value === "" || value === null || value === undefined) return "";
  const duration = Number(value);
  return Number.isFinite(duration) ? `${duration} min` : String(value);
}

function formatPrice(value) {
  if (value === "" || value === null || value === undefined) return "";
  const price = Number(value);
  return Number.isFinite(price)
    ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(price)
    : String(value);
}

function renderImages(section, containerId, emptyId) {
  const images = content[section];
  const container = document.querySelector(containerId);
  const sectionLabel = section === "carousel" ? "carrossel" : "trabalhos e exposições";
  container.replaceChildren();
  document.querySelector(emptyId).hidden = images.length > 0;

  images.forEach((image, index) => {
    const card = element("figure", "admin-image-card");
    card.dataset.sortId = image.id;
    const preview = element("img");
    preview.src = image.url;
    preview.alt = image.caption || "Foto adicionada ao site";
    preview.loading = "lazy";
    preview.draggable = false;
    const caption = element("input", "admin-image-caption");
    caption.type = "text";
    caption.maxLength = 50;
    caption.placeholder = "Adicionar legenda...";
    caption.value = image.caption || "";
    caption.dataset.savedValue = caption.value;
    caption.setAttribute("aria-label", `Legenda da foto ${index + 1} em ${sectionLabel}`);
    caption.addEventListener("change", () => saveImageCaption(image.id, caption));
    caption.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        caption.blur();
      } else if (event.key === "Escape") {
        caption.value = caption.dataset.savedValue;
        caption.blur();
      }
    });

    const tools = element("div", "admin-image-tools");
    tools.append(dragHandle());
    appendActionGroup(tools, [
      iconButton("trash", "Remover foto", () => deleteImage(image)),
    ]);
    card.append(preview, caption, tools);
    container.append(card);
  });
  enableDragSort(container, ".admin-image-card", section);
}

function render() {
  renderCategories();
  renderImages("carousel", "#carousel-images", "#carousel-empty");
  renderImages("portfolio", "#portfolio-images", "#portfolio-empty");
}

async function loadContent() {
  content = await request("/api/content");
  render();
}

async function renameCategory(category) {
  const name = window.prompt("Nome da seção", category.name);
  if (name === null || !name.trim()) return;
  try {
    await request(`/api/categories/${category.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    await loadContent();
    showStatus("Seção atualizada.");
  } catch (error) {
    showStatus(error.message);
  }
}

async function deleteCategory(category) {
  const count = category.services.length;
  const detail = count ? ` Isso também removerá ${count} serviço(s) desta seção.` : "";
  if (!window.confirm(`Remover a seção “${category.name}”?${detail}`)) return;
  try {
    await request(`/api/categories/${category.id}`, { method: "DELETE" });
    await loadContent();
    showStatus("Seção removida.");
  } catch (error) {
    showStatus(error.message);
  }
}

function openServiceDialog(categoryId, service = null) {
  serviceForm.reset();
  serviceForm.elements.id.value = service?.id || "";
  serviceForm.elements.categoryId.value = String(categoryId);
  serviceForm.elements.name.value = service?.name || "";
  serviceForm.elements.description.value = service?.description || "";
  setNumericField(serviceForm.elements.duration, service?.duration);
  setNumericField(serviceForm.elements.price, service?.price);
  const legacyValues = ["duration", "price"]
    .filter((field) => service?.[field] && numericValue(service[field]) === "")
    .map((field) => `${field === "duration" ? "Duração" : "Preço"}: ${service[field]}`);
  serviceNumericNote.textContent = legacyValues.length
    ? `Valores antigos mantidos até você alterar o campo: ${legacyValues.join(" · ")}.`
    : "";
  serviceNumericNote.hidden = legacyValues.length === 0;
  serviceDialogTitle.textContent = service ? "Editar serviço" : "Adicionar serviço";
  serviceDialog.showModal();
  serviceForm.elements.name.focus();
}

function numericValue(value) {
  if (value === "" || value === null || value === undefined) return "";
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : "";
}

function setNumericField(input, value) {
  const rawValue = value === null || value === undefined ? "" : String(value);
  input.value = numericValue(rawValue);
  input.dataset.originalValue = rawValue;
  input.dataset.changed = "false";
}

[serviceForm.elements.duration, serviceForm.elements.price].forEach((input) => {
  input.addEventListener("input", () => {
    input.dataset.changed = "true";
  });
});

async function deleteService(service) {
  if (!window.confirm(`Remover o serviço “${service.name}”?`)) return;
  try {
    await request(`/api/services/${service.id}`, { method: "DELETE" });
    await loadContent();
    showStatus("Serviço removido.");
  } catch (error) {
    showStatus(error.message);
  }
}

async function deleteImage(image) {
  const label = image.caption || "esta foto";
  if (!window.confirm(`Remover ${label}?`)) return;
  try {
    await request(`/api/images/${image.id}`, { method: "DELETE" });
    await loadContent();
    showStatus("Foto removida.");
  } catch (error) {
    showStatus(error.message);
  }
}

async function saveImageCaption(imageId, input) {
  const caption = input.value.trim();
  input.value = caption;
  if (caption === input.dataset.savedValue) return;

  try {
    await request(`/api/images/${imageId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ caption }),
    });
    input.dataset.savedValue = caption;
    await loadContent();
    showStatus(caption ? "Legenda salva." : "Legenda removida.");
  } catch (error) {
    input.value = input.dataset.savedValue;
    showStatus(error.message);
  }
}

async function addCategory() {
  const name = window.prompt("Nome da nova seção");
  if (name === null || !name.trim()) return;
  try {
    const created = await request("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    });
    activeCategoryId = created.id;
    await loadContent();
    showStatus("Seção adicionada.");
  } catch (error) {
    showStatus(error.message);
  }
}

serviceForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const formData = new FormData(serviceForm);
  const id = formData.get("id");
  const service = {
    categoryId: Number(formData.get("categoryId")),
    name: formData.get("name"),
    description: formData.get("description"),
    duration: preservedNumericValue(serviceForm.elements.duration),
    price: preservedNumericValue(serviceForm.elements.price),
  };

  try {
    await request(id ? `/api/services/${id}` : "/api/services", {
      method: id ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(service),
    });
    serviceDialog.close();
    activeCategoryId = service.categoryId;
    await loadContent();
    showStatus(id ? "Serviço atualizado." : "Serviço adicionado.");
  } catch (error) {
    showStatus(error.message);
  }
});

function preservedNumericValue(input) {
  if (input.dataset.changed !== "true" && input.value === "" && input.dataset.originalValue) {
    return input.dataset.originalValue;
  }
  return input.value;
}

document.querySelectorAll("[data-close-dialog]").forEach((closeButton) => {
  closeButton.addEventListener("click", () => serviceDialog.close());
});

document.querySelector("#admin-logout").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    await request("/api/logout", { method: "POST" });
    window.location.replace("/admin/");
  } catch (error) {
    button.disabled = false;
    showStatus(error.message);
  }
});

function setupImageUpload(section, pickerId, inputId, statusId) {
  const picker = document.querySelector(pickerId);
  const fileInput = document.querySelector(inputId);
  const status = document.querySelector(statusId);
  let uploading = false;

  async function uploadFiles(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0 || uploading) return;

    uploading = true;
    fileInput.disabled = true;
    picker.classList.add("is-uploading");
    status.textContent = files.length === 1 ? "Enviando foto…" : `Enviando ${files.length} fotos…`;

    try {
      for (const file of files) {
        const params = new URLSearchParams({ section });
        await request(`/api/images?${params}`, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: file,
        });
      }
      status.textContent = files.length === 1 ? "Foto adicionada." : `${files.length} fotos adicionadas.`;
      await loadContent();
      showStatus(files.length === 1 ? "Foto adicionada." : `${files.length} fotos adicionadas.`);
    } catch (error) {
      status.textContent = error.message;
      showStatus(error.message);
      await loadContent();
    } finally {
      fileInput.value = "";
      fileInput.disabled = false;
      picker.classList.remove("is-uploading", "is-dragover");
      uploading = false;
    }
  }

  fileInput.addEventListener("change", () => uploadFiles(fileInput.files));
  picker.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!uploading) picker.classList.add("is-dragover");
  });
  picker.addEventListener("dragleave", (event) => {
    if (!picker.contains(event.relatedTarget)) picker.classList.remove("is-dragover");
  });
  picker.addEventListener("drop", (event) => {
    event.preventDefault();
    picker.classList.remove("is-dragover");
    uploadFiles(event.dataTransfer.files);
  });
}

setupImageUpload("carousel", "#carousel-dropzone", "#carousel-files", "#carousel-upload-status");
setupImageUpload("portfolio", "#portfolio-dropzone", "#portfolio-files", "#portfolio-upload-status");

loadContent().catch((error) => showStatus(`Não foi possível carregar o painel: ${error.message}`));
