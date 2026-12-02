const categoryForm = document.querySelector("#category-form");
const categoryNameInput = categoryForm.elements.name;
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
  up: "m18 15-6-6-6 6",
  down: "m6 9 6 6 6-6",
  left: "m15 18-6-6 6-6",
  right: "m9 18 6-6-6-6",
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

async function request(url, options = {}) {
  const response = await fetch(url, options);
  const payload = response.status === 204 ? {} : await response.json();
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

function reorderedIds(items, index, direction) {
  const ids = items.map(({ id }) => id);
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= ids.length) return ids;
  [ids[index], ids[targetIndex]] = [ids[targetIndex], ids[index]];
  return ids;
}

function moveButton(items, index, section, direction, label, categoryId = undefined, axis = "vertical") {
  const iconName = axis === "horizontal"
    ? (direction < 0 ? "left" : "right")
    : (direction < 0 ? "up" : "down");
  return iconButton(
    iconName,
    label,
    () => saveOrder(section, reorderedIds(items, index, direction), categoryId),
    index + direction < 0 || index + direction >= items.length,
  );
}

async function saveOrder(section, ids, categoryId = undefined) {
  try {
    await request("/api/order", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ section, ids, categoryId }),
    });
    await loadContent();
    showStatus("Ordem atualizada.");
  } catch (error) {
    showStatus(error.message);
  }
}

function getActiveCategory() {
  return content.categories.find((category) => category.id === activeCategoryId) || content.categories[0];
}

function renderCategories() {
  categoryList.replaceChildren();
  categoryPanel.replaceChildren();
  categoryEmpty.hidden = content.categories.length > 0;
  serviceCategorySelect.replaceChildren();

  if (content.categories.length === 0) {
    activeCategoryId = null;
    return;
  }

  const activeCategory = getActiveCategory();
  activeCategoryId = activeCategory.id;

  content.categories.forEach((category, index) => {
    const option = element("option", "", category.name);
    option.value = category.id;
    serviceCategorySelect.append(option);

    const tab = element("button", "admin-category-tab", category.name);
    tab.type = "button";
    tab.id = `category-tab-${category.id}`;
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-selected", String(category.id === activeCategoryId));
    tab.setAttribute("aria-controls", "category-panel");
    tab.tabIndex = category.id === activeCategoryId ? 0 : -1;
    tab.addEventListener("click", () => {
      activeCategoryId = category.id;
      renderCategories();
    });
    tab.addEventListener("keydown", (event) => handleTabKeydown(event, index));
    categoryList.append(tab);
  });

  const panel = element("section", "admin-category-card");
  panel.id = "category-panel";
  panel.setAttribute("role", "tabpanel");
  panel.setAttribute("aria-labelledby", `category-tab-${activeCategory.id}`);
  panel.tabIndex = 0;

  const heading = element("div", "admin-category-heading");
  heading.append(element("h3", "", activeCategory.name));
  appendActionGroup(heading, [
    moveButton(content.categories, content.categories.indexOf(activeCategory), "categories", -1, "Mover seção para a esquerda", undefined, "horizontal"),
    moveButton(content.categories, content.categories.indexOf(activeCategory), "categories", 1, "Mover seção para a direita", undefined, "horizontal"),
    iconButton("edit", "Renomear seção", () => renameCategory(activeCategory)),
    iconButton("trash", "Remover seção", () => deleteCategory(activeCategory)),
    iconButton("plus", "Adicionar serviço", () => openServiceDialog(activeCategory.id)),
  ]);
  panel.append(heading);

  const list = element("ul", "admin-service-list");
  if (activeCategory.services.length === 0) {
    list.append(element("li", "admin-empty", "Ainda não há serviços nesta seção."));
  }

  activeCategory.services.forEach((service, index) => {
    const row = element("li", "admin-service-row");
    const summary = element("div", "admin-service-summary");
    summary.append(element("strong", "", service.name));
    if (service.description) summary.append(element("p", "", service.description));
    const details = [formatDuration(service.duration), formatPrice(service.price)].filter(Boolean).join(" · ");
    if (details) summary.append(element("small", "", details));
    row.append(summary);

    appendActionGroup(row, [
      moveButton(activeCategory.services, index, "services", -1, "Mover serviço para cima", activeCategory.id),
      moveButton(activeCategory.services, index, "services", 1, "Mover serviço para baixo", activeCategory.id),
      iconButton("edit", "Editar serviço", () => openServiceDialog(activeCategory.id, service)),
      iconButton("trash", "Remover serviço", () => deleteService(service)),
    ]);
    list.append(row);
  });

  panel.append(list);
  categoryPanel.append(panel);
}

function handleTabKeydown(event, index) {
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
  container.replaceChildren();
  document.querySelector(emptyId).hidden = images.length > 0;

  images.forEach((image, index) => {
    const card = element("figure", "admin-image-card");
    const preview = element("img");
    preview.src = image.url;
    preview.alt = image.caption || "Foto adicionada ao site";
    preview.loading = "lazy";
    card.append(preview, element("figcaption", "", image.caption || "Sem legenda"));
    appendActionGroup(card, [
      moveButton(images, index, section, -1, "Mover foto para cima"),
      moveButton(images, index, section, 1, "Mover foto para baixo"),
      iconButton("edit", "Editar legenda", () => editImageCaption(image)),
      iconButton("trash", "Remover foto", () => deleteImage(image)),
    ]);
    container.append(card);
  });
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

async function editImageCaption(image) {
  const caption = window.prompt("Legenda da foto (opcional)", image.caption || "");
  if (caption === null) return;
  try {
    await request(`/api/images/${image.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ caption }),
    });
    await loadContent();
    showStatus("Legenda atualizada.");
  } catch (error) {
    showStatus(error.message);
  }
}

categoryForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const created = await request("/api/categories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: categoryNameInput.value }),
    });
    categoryForm.reset();
    activeCategoryId = created.id;
    await loadContent();
    categoryNameInput.focus();
    showStatus("Seção adicionada.");
  } catch (error) {
    showStatus(error.message);
  }
});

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

function setupImageUpload(formId, section, inputId, captionId) {
  const form = document.querySelector(formId);
  const fileInput = document.querySelector(inputId);
  const captionInput = document.querySelector(captionId);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const files = Array.from(fileInput.files || []);
    if (files.length === 0) return;
    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;

    try {
      for (const file of files) {
        const params = new URLSearchParams({ section, caption: captionInput.value });
        await request(`/api/images?${params}`, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: file,
        });
      }
      form.reset();
      await loadContent();
      showStatus(files.length === 1 ? "Foto adicionada." : `${files.length} fotos adicionadas.`);
    } catch (error) {
      showStatus(error.message);
      await loadContent();
    } finally {
      submitButton.disabled = false;
    }
  });
}

setupImageUpload("#carousel-upload-form", "carousel", "#carousel-files", "#carousel-caption");
setupImageUpload("#portfolio-upload-form", "portfolio", "#portfolio-files", "#portfolio-caption");

loadContent().catch((error) => showStatus(`Não foi possível carregar o painel: ${error.message}`));
