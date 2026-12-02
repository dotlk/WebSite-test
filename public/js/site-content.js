const serviceFiltersList = document.querySelector("[data-service-filters]");
const servicesList = document.querySelector("[data-services-list]");
const servicesTable = document.querySelector("#servicos table");
const servicesEmpty = document.querySelector("[data-services-empty]");
const servicesPanel = document.querySelector("#services-content");
const portfolioList = document.querySelector("[data-portfolio-list]");
const portfolioEmpty = document.querySelector("[data-portfolio-empty]");
const portfolioIntro = document.querySelector("[data-portfolio-intro]");
const carouselTrack = document.querySelector("[data-carousel-track]");
const portfolioLightbox = document.querySelector("#portfolio-lightbox");
const portfolioLightboxImage = document.querySelector("#portfolio-lightbox-image");
const portfolioLightboxCaption = document.querySelector("#portfolio-lightbox-caption");
const portfolioLightboxClose = document.querySelector("#portfolio-lightbox-close");

portfolioLightboxClose.addEventListener("click", () => portfolioLightbox.close());
portfolioLightbox.addEventListener("click", (event) => {
  if (event.target === portfolioLightbox) portfolioLightbox.close();
});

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

  categories.forEach((category, index) => {
    const control = textElement("button", category.name);
    control.type = "button";
    control.id = `service-tab-${category.id}`;
    control.dataset.serviceFilter = String(category.id);
    control.setAttribute("role", "tab");
    control.setAttribute("aria-controls", "services-content");
    control.setAttribute("aria-selected", String(index === 0));
    control.tabIndex = index === 0 ? 0 : -1;
    serviceFiltersList.append(control);
  });

  const activeTab = serviceFiltersList.querySelector('[role="tab"][aria-selected="true"]');
  if (activeTab) servicesPanel.setAttribute("aria-labelledby", activeTab.id);

  categories.forEach((category) => {
    category.services.forEach((service) => {
      const row = document.createElement("tr");
      row.dataset.serviceCategory = String(category.id);
      row.hidden = String(category.id) !== activeTab?.dataset.serviceFilter;
      [service.name, service.description || "—", displayDuration(service.duration), displayPrice(service.price)].forEach((value) => {
        row.append(textElement("td", value));
      });
      servicesList.append(row);
    });
  });

  updateServicesPanel(activeTab?.dataset.serviceFilter);
}

function updateServicesPanel(selectedCategory) {
  const visibleRows = Array.from(servicesList.querySelectorAll("[data-service-category]"))
    .filter((row) => !row.hidden).length;
  servicesTable.hidden = visibleRows === 0;
  servicesEmpty.hidden = visibleRows > 0;
  if (selectedCategory) {
    servicesPanel.setAttribute("aria-labelledby", `service-tab-${selectedCategory}`);
  } else {
    servicesPanel.removeAttribute("aria-labelledby");
  }
}

function renderImages(images, container, emptyMessage) {
  container.replaceChildren();
  images.forEach((image) => {
    const caption = typeof image.caption === "string" ? image.caption.trim() : "";
    const figure = document.createElement("figure");
    const trigger = document.createElement("button");
    const preview = document.createElement("img");

    trigger.type = "button";
    trigger.className = "portfolio-image-trigger";
    trigger.setAttribute("aria-label", caption ? `Ampliar imagem: ${caption}` : "Ampliar imagem");
    preview.src = image.url;
    preview.alt = caption || "Trabalho de beleza";
    preview.loading = "lazy";
    trigger.append(preview);
    trigger.addEventListener("click", () => {
      portfolioLightboxImage.src = image.url;
      portfolioLightboxImage.alt = caption || "Trabalho de beleza ampliado";
      portfolioLightboxCaption.textContent = caption;
      portfolioLightboxCaption.hidden = !caption;
      portfolioLightbox.showModal();
    });
    figure.append(trigger);
    if (caption) {
      const captionElement = textElement("figcaption", caption);
      captionElement.setAttribute("aria-hidden", "true");
      figure.append(captionElement);
    }
    container.append(figure);
  });
  if (emptyMessage) emptyMessage.hidden = images.length > 0;
}

async function loadSiteContent() {
  try {
    const response = await fetch("/api/content", { cache: "no-store" });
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
      const caption = typeof image.caption === "string" ? image.caption.trim() : "";
      if (caption) {
        slide.append(textElement("figcaption", caption, "hero-slide-caption"));
      }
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
