const agendaDays = document.querySelector("#agenda-days");
const agendaMonth = document.querySelector("#agenda-month");
const agendaSelectedDate = document.querySelector("#agenda-selected-date");
const agendaDialog = document.querySelector("#appointment-dialog");
const appointmentForm = document.querySelector("#appointment-form");
const agenda = { isOpen: true, hours: [], blocks: [], appointments: [] };

function localDateString(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateAtOffset(date, months) {
  const result = new Date(date.getFullYear(), date.getMonth() + months, date.getDate());
  if (result.getDate() !== date.getDate()) result.setDate(0);
  return result;
}

const today = new Date();
today.setHours(0, 0, 0, 0);
const minimumDate = dateAtOffset(today, -2);
const maximumDate = dateAtOffset(today, 1);
let selectedDate = localDateString(today);
let visibleMonth = new Date(today.getFullYear(), today.getMonth(), 1);

function fmtDate(dateText, options = { weekday: "long", day: "numeric", month: "long" }) {
  return new Intl.DateTimeFormat("pt-BR", options).format(new Date(`${dateText}T12:00:00`));
}

async function agendaRequest(url, options = {}) {
  const response = await fetch(url, { ...options, cache: "no-store" });
  const body = await response.json();
  if (response.status === 401) {
    window.location.replace("/admin/");
    throw new Error("Sua sessão expirou.");
  }
  if (!response.ok) throw new Error(body.error || "Não foi possível atualizar a agenda.");
  return body;
}

function postJson(url, body, method = "POST") {
  return agendaRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function renderAgenda() {
  agendaMonth.textContent = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(visibleMonth);
  const monthStart = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
  const mondayOffset = (monthStart.getDay() + 6) % 7;
  const gridStart = new Date(monthStart);
  gridStart.setDate(gridStart.getDate() - mondayOffset);
  agendaDays.replaceChildren();

  for (let index = 0; index < 42; index += 1) {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const dateText = localDateString(date);
    const dayButton = document.createElement("button");
    dayButton.type = "button";
    dayButton.className = "agenda-day";
    const dayNumber = document.createElement("span");
    dayNumber.className = "agenda-day-number";
    dayNumber.textContent = String(date.getDate());
    dayButton.append(dayNumber);
    const dayAppointments = agenda.appointments.filter((appointment) => appointment.date === dateText);
    dayButton.setAttribute("aria-label", `${fmtDate(dateText)}${dayAppointments.length ? `, ${dayAppointments.length} agendamento(s)` : ""}`);
    dayButton.title = dayAppointments.length ? `${dayAppointments.length} agendamento(s)` : fmtDate(dateText);
    dayButton.disabled = date < minimumDate || date > maximumDate;
    if (date.getMonth() !== visibleMonth.getMonth()) dayButton.classList.add("is-other-month");
    if (date < today) dayButton.classList.add("is-past");
    if (dateText === localDateString(today)) dayButton.classList.add("is-today");
    if (dateText === selectedDate) dayButton.classList.add("is-selected");
    if (dayAppointments.length) dayButton.classList.add("has-appointments");
    dayAppointments.slice(0, 3).forEach((appointment) => {
      const preview = document.createElement("span");
      preview.className = `agenda-day-appointment is-${appointment.source}`;
      preview.textContent = `${appointment.startTime} ${appointment.clientName}`;
      dayButton.append(preview);
    });
    if (dayAppointments.length > 3) {
      const more = document.createElement("span");
      more.className = "agenda-day-more";
      more.textContent = `+${dayAppointments.length - 3} mais`;
      dayButton.append(more);
    }
    dayButton.addEventListener("click", () => {
      selectedDate = dateText;
      renderAgenda();
    });
    agendaDays.append(dayButton);
  }

  document.querySelector("#agenda-prev").disabled = visibleMonth <= new Date(minimumDate.getFullYear(), minimumDate.getMonth(), 1);
  document.querySelector("#agenda-next").disabled = visibleMonth >= new Date(maximumDate.getFullYear(), maximumDate.getMonth(), 1);
  agendaSelectedDate.textContent = fmtDate(selectedDate);
  document.querySelector("#agenda-open").checked = agenda.isOpen;
  renderIntervals("#agenda-hours-list", agenda.hours.filter((item) => item.date === selectedDate), "hours");
  renderIntervals("#agenda-blocks-list", agenda.blocks.filter((item) => item.date === selectedDate), "blocks");
  renderAppointments();
}

function renderIntervals(selector, entries, route) {
  const list = document.querySelector(selector);
  list.replaceChildren();
  entries.forEach((entry) => {
    const row = document.createElement("li");
    const text = document.createElement("span");
    text.textContent = `${entry.startTime}–${entry.endTime}${entry.label ? ` · ${entry.label}` : ""}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "admin-icon-button";
    remove.title = "Remover";
    remove.setAttribute("aria-label", "Remover intervalo");
    remove.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 12h14" /></svg>';
    remove.addEventListener("click", () => changeAgenda(`/api/agenda/${route}/${entry.id}`, {}, "DELETE"));
    row.append(text, remove);
    list.append(row);
  });
}

function renderAppointments() {
  const list = document.querySelector("#agenda-appointments");
  const empty = document.querySelector("#agenda-empty");
  list.replaceChildren();
  const entries = agenda.appointments.filter((entry) => entry.date === selectedDate);
  empty.hidden = entries.length > 0;
  entries.forEach((entry) => {
    const card = document.createElement("article");
    card.className = `agenda-appointment is-${entry.source}`;
    const info = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = `${entry.startTime}–${entry.endTime} · ${entry.clientName}`;
    const detail = document.createElement("p");
    detail.textContent = `${entry.serviceName}${entry.clientPhone ? ` · ${entry.clientPhone}` : ""}`;
    info.append(title, detail);
    if (entry.notes) {
      const notes = document.createElement("small");
      notes.textContent = entry.notes;
      info.append(notes);
    }
    const source = document.createElement("span");
    source.className = "agenda-source-label";
    source.textContent = entry.source === "manual" ? "Manual" : "Site";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "admin-icon-button";
    remove.title = "Cancelar agendamento";
    remove.setAttribute("aria-label", "Cancelar agendamento");
    remove.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2m-11 0 1 14h12l1-14" /></svg>';
    remove.addEventListener("click", () => {
      if (window.confirm(`Cancelar o agendamento de ${entry.clientName}?`)) {
        changeAgenda(`/api/agenda/appointments/${entry.id}`, {}, "DELETE");
      }
    });
    card.append(info, source, remove);
    list.append(card);
  });
}

async function loadAgenda() {
  const from = localDateString(minimumDate);
  const to = localDateString(maximumDate);
  Object.assign(agenda, await agendaRequest(`/api/agenda?from=${from}&to=${to}`));
  renderAgenda();
}

async function changeAgenda(url, body, method = "POST") {
  try {
    await postJson(url, body, method);
    await loadAgenda();
    document.querySelector("#admin-status").textContent = "Agenda atualizada.";
  } catch (error) {
    document.querySelector("#admin-status").textContent = error.message;
  }
}

document.querySelector("#agenda-prev").addEventListener("click", () => {
  visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1);
  renderAgenda();
});
document.querySelector("#agenda-next").addEventListener("click", () => {
  visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1);
  renderAgenda();
});
document.querySelector("#agenda-open").addEventListener("change", (event) => {
  changeAgenda("/api/agenda/settings", { isOpen: event.target.checked }, "PATCH");
});
document.querySelector("#agenda-close-day").addEventListener("click", () => {
  if (window.confirm(`Fechar a agenda em ${fmtDate(selectedDate)}? Os horários disponíveis deste dia serão removidos.`)) {
    changeAgenda(`/api/agenda/hours/date/${selectedDate}`, {}, "DELETE");
  }
});

document.querySelector("#agenda-hours-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  changeAgenda("/api/agenda/hours", { date: selectedDate, startTime: form.elements.startTime.value, endTime: form.elements.endTime.value });
  form.reset();
});

document.querySelector("#agenda-block-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  changeAgenda("/api/agenda/blocks", { date: selectedDate, startTime: form.elements.startTime.value, endTime: form.elements.endTime.value, label: form.elements.label.value });
  form.reset();
});

document.querySelector("#agenda-add-appointment").addEventListener("click", () => agendaDialog.showModal());
document.querySelectorAll("[data-close-appointment]").forEach((button) => button.addEventListener("click", () => agendaDialog.close()));
appointmentForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  changeAgenda("/api/agenda/appointments", {
    date: selectedDate,
    clientName: form.elements.clientName.value,
    clientPhone: form.elements.clientPhone.value,
    serviceName: form.elements.serviceName.value,
    startTime: form.elements.startTime.value,
    endTime: form.elements.endTime.value,
    notes: form.elements.notes.value,
  }).then(() => agendaDialog.close());
});

renderAgenda();
loadAgenda().catch((error) => {
  document.querySelector("#admin-status").textContent = `Não foi possível carregar a agenda: ${error.message}`;
});
