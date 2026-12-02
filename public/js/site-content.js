const serviceFiltersList = document.querySelector("[data-service-filters]");
const servicesList = document.querySelector("[data-services-list]");
const servicesTable = document.querySelector("#servicos table");
const servicesEmpty = document.querySelector("[data-services-empty]");
const portfolioList = document.querySelector("[data-portfolio-list]");
const portfolioEmpty = document.querySelector("[data-portfolio-empty]");
const portfolioIntro = document.querySelector("[data-portfolio-intro]");
const carouselTrack = document.querySelector("[data-carousel-track]");

function textElement(tagName, text, className = "") {
  const element = document.createElement(tagName);
  element.textContent = text;
  if (className) element.className = className;
  return element;
}

function displayDuration(value) {
  if (value === "" || value === null || value === undefined) return "—";
  const duration = Number(value);
  return Number.isFinite(duration) ? `${duration} min` : String(value);
}

function displayPrice(value) {
  if (value === "" || value === null || value === undefined) return "—";
  const price = Number(value);
  return Number.isFinite(price)
    ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(price)
    : String(value);
}

function renderServices(categories) {
  serviceFiltersList.replaceChildren();
  servicesList.replaceChildren();

  const filters = [{ id: "todos", name: "Todos" }, ...categories.map(({ id, name }) => ({ id: String(id), name }))];
  filters.forEach((filter, index) => {
    const item = document.createElement("li");
    const control = textElement("button", filter.name);
    control.type = "button";
    control.dataset.serviceFilter = filter.id;
    control.setAttribute("aria-pressed", String(index === 0));
    item.append(control);
    serviceFiltersList.append(item);
  });

  let serviceCount = 0;
  categories.forEach((category) => {
    category.services.forEach((service) => {
      serviceCount += 1;
      const row = document.createElement("tr");
      row.dataset.serviceCategory = String(category.id);
      [service.name, service.description || "—", displayDuration(service.duration), displayPrice(service.price)].forEach((value) => {
        row.append(textElement("td", value));
      });
      servicesList.append(row);
    });
  });

  servicesTable.hidden = serviceCount === 0;
  servicesEmpty.hidden = serviceCount > 0;
}

function renderImages(images, container, emptyMessage) {
  container.replaceChildren();
  images.forEach((image) => {
    const figure = document.createElement("figure");
    const preview = document.createElement("img");
    preview.src = image.url;
    preview.alt = image.caption || "Trabalho de beleza";
    preview.loading = "lazy";
    figure.append(preview);
    if (image.caption) figure.append(textElement("figcaption", image.caption));
    container.append(figure);
  });
  if (emptyMessage) emptyMessage.hidden = images.length > 0;
}

async function loadSiteContent() {
  try {
    const response = await fetch("/api/content");
    if (!response.ok) throw new Error("Falha ao carregar o conteúdo.");
    const content = await response.json();

    renderServices(content.categories);
    renderImages(content.portfolio, portfolioList, portfolioEmpty);
    if (content.portfolio.length > 0) portfolioIntro.hidden = true;

    content.carousel.forEach((image) => {
      const slide = document.createElement("figure");
      slide.className = "hero-slide";
      const preview = document.createElement("img");
      preview.src = image.url;
      preview.alt = image.caption || "Trabalho em destaque";
      slide.append(preview);
      if (image.caption) slide.append(textElement("figcaption", image.caption));
      carouselTrack.append(slide);
    });
  } catch (error) {
    servicesTable.hidden = true;
    servicesEmpty.hidden = false;
    servicesEmpty.textContent = "O conteúdo não pôde ser carregado. Inicie o servidor local e atualize a página.";
    portfolioIntro.textContent = "Inicie o servidor local para carregar trabalhos e exposições.";
  } finally {
    window.dispatchEvent(new Event("site:content-loaded"));
  }
}

loadSiteContent();
