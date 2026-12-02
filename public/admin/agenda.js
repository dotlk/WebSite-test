const agendaDays = document.querySelector("#agenda-days");
const agendaMonth = document.querySelector("#agenda-month");
const agendaSelectedDate = document.querySelector("#agenda-selected-date");
const agendaDayDialog = document.querySelector("#agenda-day-dialog");
const agenda = { isOpen: true, hours: [], appointments: [] };

function localDateString(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateAtOffset(date, months) {
  const result = new Date(date.getFullYear(), date.getMonth() + months, date.getDate());
  if (result.getDate() !== date.getDate()) result.setDate(0);
  return result;
}

function minuteValue(time) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function timeFromMinuteValue(value) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

function setOptions(select, values, placeholder) {
  const previous = select.value;
  select.replaceChildren();
  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = placeholder;
  select.append(empty);
  values.forEach((value) => {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.append(option);
  });
  select.value = values.includes(previous) ? previous : "";
}

function configureTimePicker(form, prefix, startBound = "", endBound = "") {
  const hour = form.elements[`${prefix}Hour`];
  const minute = form.elements[`${prefix}Minute`];
  if (!hour || !minute) return;
  const lower = startBound ? minuteValue(startBound) : 0;
  const upper = endBound ? minuteValue(endBound) : 1439;
  const hours = [];
  for (let value = 0; value < 24; value += 1) {
    if (value * 60 <= upper && value * 60 + 59 >= lower) hours.push(String(value).padStart(2, "0"));
  }
  setOptions(hour, hours, "Hora");

  const updateMinutes = () => {
    if (!hour.value) {
      setOptions(minute, [], "Min");
      return;
    }
    const hourNumber = Number(hour.value);
    const values = new Set();
    for (let value = 0; value < 60; value += 5) values.add(value);
    [startBound, endBound].filter(Boolean).forEach((time) => {
      if (Number(time.slice(0, 2)) === hourNumber) values.add(Number(time.slice(3, 5)));
    });
    const minutes = Array.from(values)
      .filter((value) => {
        const total = hourNumber * 60 + value;
        return total >= lower && total <= upper;
      })
      .sort((left, right) => left - right)
      .map((value) => String(value).padStart(2, "0"));
    setOptions(minute, minutes, "Min");
  };

  hour.onchange = updateMinutes;
  updateMinutes();
}

function readTimePicker(form, prefix) {
  const hour = form.elements[`${prefix}Hour`].value;
  const minute = form.elements[`${prefix}Minute`].value;
  return hour && minute ? `${hour}:${minute}` : "";
}

function refreshEndTimePicker(form) {
  const isWorkHoursForm = form.id === "agenda-work-hours-form";
  const rangeStart = isWorkHoursForm ? "" : agenda.workStart;
  const rangeEnd = isWorkHoursForm ? "" : agenda.workEnd;
  const selectedStart = readTimePicker(form, "start");
  const afterStart = selectedStart ? timeFromMinuteValue(minuteValue(selectedStart) + 1) : "";
  const lowerBound = rangeStart && afterStart
    ? (rangeStart > afterStart ? rangeStart : afterStart)
    : rangeStart || afterStart;
  configureTimePicker(form, "end", lowerBound, rangeEnd);

  if (form.dataset.endPickerBound) return;
  form.dataset.endPickerBound = "true";
  form.addEventListener("change", (event) => {
    if (event.target.name === "startHour" || event.target.name === "startMinute") {
      refreshEndTimePicker(form);
    }
  });
}

const today = new Date();
today.setHours(0, 0, 0, 0);
const minimumDate = dateAtOffset(today, -2);
const maximumMonth = new Date(today.getFullYear(), today.getMonth() + 2, 1);
const maximumDate = new Date(today.getFullYear(), today.getMonth() + 3, 0);
let selectedDate = null;
let visibleMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let workHoursSaveTimer;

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
    if (date < today && date >= minimumDate) dayButton.classList.add("is-past");
    if (date < minimumDate || date > maximumDate) dayButton.classList.add("is-out-of-range");
    if (dateText === localDateString(today)) dayButton.classList.add("is-today");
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
      agendaDayDialog.showModal();
    });
    agendaDays.append(dayButton);
  }

  document.querySelector("#agenda-prev").disabled = visibleMonth <= new Date(minimumDate.getFullYear(), minimumDate.getMonth(), 1);
  document.querySelector("#agenda-next").disabled = visibleMonth >= maximumMonth;
  agendaSelectedDate.textContent = selectedDate ? fmtDate(selectedDate) : "Selecione um dia no calendário";
  document.querySelector("#agenda-open").checked = agenda.isOpen;
  const workForm = document.querySelector("#agenda-work-hours-form");
  configureTimePicker(workForm, "start");
  refreshEndTimePicker(workForm);
  document.querySelector("#agenda-work-hours-toggle").checked = agenda.workHoursEnabled;
  if (agenda.workStart) setTimePicker(workForm, "start", agenda.workStart);
  if (agenda.workEnd) setTimePicker(workForm, "end", agenda.workEnd);
  document.querySelector("#agenda-work-hours-hint").textContent = agenda.workStart && agenda.workEnd
    ? agenda.workHoursEnabled
      ? `Você pode abrir vários intervalos entre ${agenda.workStart} e ${agenda.workEnd}.`
      : "Ative a opção acima para considerar essa faixa e abrir horários nos dias."
    : "Escolha o início e o fim da jornada para habilitar a abertura de horários.";
  const hoursForm = document.querySelector("#agenda-hours-form");
  configureTimePicker(hoursForm, "start", agenda.workStart, agenda.workEnd);
  refreshEndTimePicker(hoursForm);
  renderIntervals("#agenda-hours-list", agenda.hours.filter((item) => item.date === selectedDate), "hours");
  renderAppointments();
  document.querySelectorAll("#agenda-hours-form select, #agenda-hours-form button")
    .forEach((control) => { control.disabled = !selectedDate || !agenda.workHoursEnabled || !agenda.workStart || !agenda.workEnd; });
}

function setTimePicker(form, prefix, value) {
  const [hour, minute] = value.split(":");
  form.elements[`${prefix}Hour`].value = hour;
  form.elements[`${prefix}Hour`].dispatchEvent(new Event("change"));
  form.elements[`${prefix}Minute`].value = minute;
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
  const endOfVisibleRange = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 2, 0);
  const to = localDateString(endOfVisibleRange);
  Object.assign(agenda, await agendaRequest(`/api/agenda?from=${from}&to=${to}`));
  renderAgenda();
}

async function changeAgenda(url, body, method = "POST") {
  try {
    await postJson(url, body, method);
    await loadAgenda();
    document.querySelector("#admin-status").textContent = "Agenda atualizada.";
    return true;
  } catch (error) {
    document.querySelector("#admin-status").textContent = error.message;
    return false;
  }
}

document.querySelector("#agenda-prev").addEventListener("click", () => {
  visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() - 1, 1);
  loadAgenda().catch((error) => {
    document.querySelector("#admin-status").textContent = `Não foi possível carregar a agenda: ${error.message}`;
  });
});
document.querySelector("#agenda-next").addEventListener("click", () => {
  visibleMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 1);
  loadAgenda().catch((error) => {
    document.querySelector("#admin-status").textContent = `Não foi possível carregar a agenda: ${error.message}`;
  });
});
document.querySelector("#agenda-open").addEventListener("change", (event) => {
  changeAgenda("/api/agenda/settings", { isOpen: event.target.checked }, "PATCH");
});
document.querySelector("#agenda-hours-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  changeAgenda("/api/agenda/hours", {
    date: selectedDate,
    startTime: readTimePicker(form, "start"),
    endTime: readTimePicker(form, "end"),
  });
  form.reset();
});

document.querySelector("#agenda-day-close").addEventListener("click", () => agendaDayDialog.close());

const workHoursForm = document.querySelector("#agenda-work-hours-form");
const workHoursToggle = document.querySelector("#agenda-work-hours-toggle");

async function saveWorkHours(enabled = workHoursToggle.checked) {
  const startTime = readTimePicker(workHoursForm, "start");
  const endTime = readTimePicker(workHoursForm, "end");
  if (!startTime || !endTime || startTime >= endTime) {
    if (enabled) {
      workHoursToggle.checked = false;
      showStatus("Escolha um início e um fim válidos antes de ativar o horário de trabalho.");
    }
    return false;
  }

  const saved = await changeAgenda("/api/agenda/work-hours", { startTime, endTime, enabled }, "PATCH");
  if (!saved) await loadAgenda().catch(() => {});
  return saved;
}

workHoursForm.addEventListener("submit", (event) => event.preventDefault());
workHoursForm.addEventListener("change", () => {
  const startTime = readTimePicker(workHoursForm, "start");
  const endTime = readTimePicker(workHoursForm, "end");
  if (!startTime || !endTime || startTime >= endTime) return;
  window.clearTimeout(workHoursSaveTimer);
  workHoursSaveTimer = window.setTimeout(() => saveWorkHours(), 350);
});
workHoursToggle.addEventListener("change", async () => {
  const enabled = workHoursToggle.checked;
  if (!enabled) {
    window.clearTimeout(workHoursSaveTimer);
    if (agenda.workStart && agenda.workEnd) {
      await changeAgenda("/api/agenda/work-hours", {
        startTime: agenda.workStart,
        endTime: agenda.workEnd,
        enabled: false,
      }, "PATCH");
    }
    return;
  }
  if (!readTimePicker(workHoursForm, "start") || !readTimePicker(workHoursForm, "end")) {
    workHoursToggle.checked = false;
    showStatus("Configure o horário normal de trabalho antes de ativá-lo.");
    return;
  }
  await saveWorkHours(true);
});

renderAgenda();
loadAgenda().catch((error) => {
  document.querySelector("#admin-status").textContent = `Não foi possível carregar a agenda: ${error.message}`;
});
