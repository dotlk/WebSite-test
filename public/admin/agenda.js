const agendaDays = document.querySelector("#agenda-days");
const agendaMonth = document.querySelector("#agenda-month");
const agendaSelectedDate = document.querySelector("#agenda-selected-date");
const agendaDayDialog = document.querySelector("#agenda-day-dialog");
const agendaOpenPanel = document.querySelector("#agenda-open-panel");
const agendaBookingPanel = document.querySelector("#agenda-booking-panel");
const agendaBookingForm = document.querySelector("#agenda-booking-form");
const bookingWindowSelect = document.querySelector("#agenda-booking-window");
const agenda = { isOpen: true, hours: [], appointments: [] };
let bookingCategories = [];
let activeBookingCategoryId = null;
const selectedBookingServiceIds = new Set();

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
  let rangeStart = agenda.workStart || "";
  let rangeEnd = agenda.workEnd || "";
  if (form.id === "agenda-work-hours-form") {
    rangeStart = "";
    rangeEnd = "";
  }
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
let dayDrag = null;
let suppressDayClick = false;
let calendarTouchGesture = null;
let touchDayGesture = null;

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

function clearDayCopyPreview() {
  document.querySelectorAll("#agenda-days .is-copy-source, #agenda-days .is-copy-target, #agenda-days .is-clear-source, #agenda-days .is-clear-target")
    .forEach((day) => day.classList.remove("is-copy-source", "is-copy-target", "is-clear-source", "is-clear-target"));
}

function updateDayCopyPreview(targetDate) {
  if (!dayDrag) return;
  const isValidDirection = dayDrag.mode === "copy"
    ? targetDate > dayDrag.sourceDate
    : targetDate < dayDrag.sourceDate;
  dayDrag.targetDate = isValidDirection ? targetDate : null;
  clearDayCopyPreview();
  dayDrag.sourceElement.classList.add(dayDrag.mode === "copy" ? "is-copy-source" : "is-clear-source");
  if (!dayDrag.targetDate) return;
  document.querySelectorAll("#agenda-days .agenda-day").forEach((day) => {
    const inCopyRange = day.dataset.date > dayDrag.sourceDate && day.dataset.date <= dayDrag.targetDate;
    const inClearRange = day.dataset.date >= dayDrag.targetDate && day.dataset.date < dayDrag.sourceDate;
    if (dayDrag.mode === "copy" && inCopyRange) day.classList.add("is-copy-target");
    if (dayDrag.mode === "clear" && inClearRange) day.classList.add("is-clear-target");
  });
}

async function copyDayHours(fromDate, toDate) {
  const sourceHours = agenda.hours.filter((item) => item.date === fromDate);
  if (sourceHours.length === 0) return;
  const days = (Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86400000;
  const accepted = window.confirm(
    `Copiar ${sourceHours.length} horário(s) para os ${days} dias seguintes? Horários que coincidirem com agendamentos ou outros horários abertos serão ignorados.`,
  );
  if (!accepted) return;

  try {
    const result = await postJson("/api/agenda/copy-hours", { fromDate, toDate });
    await loadAgenda();
    const skipped = result.skipped ? ` ${result.skipped} ignorado(s) por conflito.` : "";
    document.querySelector("#admin-status").textContent = `${result.copied} horário(s) copiado(s).${skipped}`;
  } catch (error) {
    document.querySelector("#admin-status").textContent = error.message;
  }
}

async function clearDayHours(fromDate, toDate) {
  const days = (Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86400000 + 1;
  const description = days === 1
    ? `Limpar os horários livres de ${fmtDate(fromDate)}? Agendamentos serão mantidos.`
    : `Limpar os horários livres de ${fmtDate(fromDate)} até ${fmtDate(toDate)} (${days} dias)? Agendamentos serão mantidos.`;
  if (!window.confirm(description)) return;

  try {
    const params = new URLSearchParams({ from: fromDate, to: toDate });
    const result = await agendaRequest(`/api/agenda/hours/range?${params}`, { method: "DELETE" });
    await loadAgenda();
    document.querySelector("#admin-status").textContent = `${result.removed} horário(s) livre(s) removido(s).`;
  } catch (error) {
    document.querySelector("#admin-status").textContent = error.message;
  }
}

function setAgendaMode(mode) {
  const isPastDate = Boolean(selectedDate && selectedDate < localDateString(today));
  const bookingMode = mode === "book" && !isPastDate;
  const modeSwitch = document.querySelector(".agenda-mode-switch");
  const openHoursSection = document.querySelector("#agenda-open-hours-section");
  const openButton = document.querySelector("#agenda-open-mode");
  const bookingButton = document.querySelector("#agenda-book-mode");
  modeSwitch.hidden = isPastDate;
  openHoursSection.hidden = isPastDate;
  openButton.classList.toggle("is-current", !bookingMode);
  openButton.setAttribute("aria-pressed", String(!bookingMode));
  bookingButton.classList.toggle("is-current", bookingMode);
  bookingButton.setAttribute("aria-pressed", String(bookingMode));
  agendaOpenPanel.hidden = bookingMode;
  agendaBookingPanel.hidden = !bookingMode;
  if (bookingMode) renderBookingWindows();
}

function findFreeWindows(date) {
  const busy = agenda.appointments
    .filter((appointment) => appointment.date === date)
    .sort((left, right) => left.startTime.localeCompare(right.startTime));
  const free = [];
  agenda.hours.filter((interval) => interval.date === date).forEach((interval) => {
    let cursor = interval.startTime;
    busy.forEach((appointment) => {
      if (appointment.endTime <= cursor || appointment.startTime >= interval.endTime) return;
      if (appointment.startTime > cursor) {
        free.push({ startTime: cursor, endTime: appointment.startTime });
      }
      if (appointment.endTime > cursor) cursor = appointment.endTime;
    });
    if (cursor < interval.endTime) free.push({ startTime: cursor, endTime: interval.endTime });
  });
  return free.filter((interval) => interval.startTime < interval.endTime);
}

function renderBookingWindows() {
  if (!selectedDate) return;
  const previous = bookingWindowSelect.value;
  const freeWindows = findFreeWindows(selectedDate);
  bookingWindowSelect.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = freeWindows.length ? "Escolha um período livre" : "Nenhum horário livre neste dia";
  bookingWindowSelect.append(placeholder);
  freeWindows.forEach((interval) => {
    const option = document.createElement("option");
    option.value = `${interval.startTime}|${interval.endTime}`;
    option.dataset.start = interval.startTime;
    option.dataset.end = interval.endTime;
    option.textContent = `${interval.startTime}–${interval.endTime}`;
    bookingWindowSelect.append(option);
  });
  bookingWindowSelect.value = freeWindows.some((interval) => `${interval.startTime}|${interval.endTime}` === previous)
    ? previous
    : "";

  const selected = bookingWindowSelect.selectedOptions[0];
  agendaBookingForm.querySelector("[type='submit']").disabled = !selected?.dataset.start;
}

function showBookingError(message = "") {
  const error = document.querySelector("#agenda-booking-error");
  error.textContent = message;
  error.hidden = !message;
}

function renderBookingServices() {
  const categoriesNavigation = document.querySelector("#agenda-booking-categories");
  const serviceList = document.querySelector("#agenda-booking-services");
  const emptyMessage = document.querySelector("#agenda-booking-services-empty");
  categoriesNavigation.replaceChildren();
  serviceList.replaceChildren();
  const categories = bookingCategories.filter((category) => category.services.length > 0);
  emptyMessage.hidden = categories.length > 0;
  if (categories.length === 0) return;
  if (!categories.some((category) => category.id === activeBookingCategoryId)) {
    activeBookingCategoryId = categories[0].id;
  }

  categories.forEach((category) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.textContent = category.name;
    tab.setAttribute("aria-pressed", String(category.id === activeBookingCategoryId));
    tab.addEventListener("click", () => {
      activeBookingCategoryId = category.id;
      renderBookingServices();
    });
    categoriesNavigation.append(tab);
  });

  const activeCategory = categories.find((category) => category.id === activeBookingCategoryId);
  activeCategory.services.forEach((service) => {
    const label = document.createElement("label");
    label.className = "agenda-booking-service-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = service.id;
    checkbox.checked = selectedBookingServiceIds.has(service.id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) selectedBookingServiceIds.add(service.id);
      else selectedBookingServiceIds.delete(service.id);
    });
    const details = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = service.name;
    details.append(name);
    const meta = [service.duration ? `${service.duration} min` : "", service.price !== null && service.price !== undefined && service.price !== "" ? `R$ ${service.price}` : ""]
      .filter(Boolean).join(" · ");
    if (meta) {
      const extra = document.createElement("small");
      extra.textContent = meta;
      details.append(extra);
    }
    label.append(checkbox, details);
    serviceList.append(label);
  });
}

async function loadBookingServices() {
  try {
    const content = await agendaRequest("/api/content");
    bookingCategories = content.categories || [];
    renderBookingServices();
  } catch (error) {
    document.querySelector("#agenda-booking-services-empty").hidden = false;
    document.querySelector("#agenda-booking-services-empty").textContent = `Não foi possível carregar os serviços: ${error.message}`;
  }
}

document.addEventListener("pointermove", (event) => {
  if (!dayDrag || event.pointerId !== dayDrag.pointerId) return;
  if (!dayDrag.moved && Math.hypot(event.clientX - dayDrag.startX, event.clientY - dayDrag.startY) < 7) return;
  if (!dayDrag.moved) {
    dayDrag.moved = true;
    dayDrag.sourceElement.classList.add(dayDrag.mode === "copy" ? "is-copy-dragging" : "is-clear-dragging");
    dayDrag.sourceElement.setPointerCapture(event.pointerId);
  }
  event.preventDefault();
  const hovered = document.elementFromPoint(event.clientX, event.clientY);
  const target = hovered instanceof Element ? hovered.closest("#agenda-days .agenda-day") : null;
  updateDayCopyPreview(target && !target.classList.contains("is-out-of-range") ? target.dataset.date : "");
});

document.addEventListener("pointerup", (event) => finishDayDrag(event, true));
document.addEventListener("pointercancel", (event) => finishDayDrag(event, false));

function finishDayDrag(event, copy) {
  if (!dayDrag || event.pointerId !== dayDrag.pointerId) return;
  event.preventDefault();
  completeDayDrag(copy);
}

function completeDayDrag(copy) {
  if (!dayDrag) return;
  const drag = dayDrag;
  dayDrag = null;
  drag.sourceElement.classList.remove("is-copy-dragging", "is-clear-dragging");
  clearDayCopyPreview();
  if (!drag.moved) return;
  suppressDayClick = true;
  window.setTimeout(() => { suppressDayClick = false; }, 500);
  if (!copy || !drag.targetDate) return;
  if (drag.mode === "copy") copyDayHours(drag.sourceDate, drag.targetDate);
  else clearDayHours(drag.targetDate, drag.sourceDate);
}

function cancelTouchDayGesture() {
  if (touchDayGesture?.timer) window.clearTimeout(touchDayGesture.timer);
  touchDayGesture = null;
}

function findTouch(touches, identifier) {
  return Array.from(touches).find((touch) => touch.identifier === identifier);
}

function startTouchDayGesture(event, touch) {
  const clearButton = event.target instanceof Element ? event.target.closest(".agenda-day-clear") : null;
  const dayCell = event.target instanceof Element ? event.target.closest("#agenda-days .agenda-day") : null;
  if (!dayCell || dayCell.classList.contains("is-out-of-range")) return;
  const clearMode = Boolean(clearButton);
  const daySelect = dayCell.querySelector(".agenda-day-select");
  if (clearMode ? clearButton.disabled : daySelect.disabled || dayCell.classList.contains("is-past")) return;
  if (!clearMode && dayCell.querySelectorAll(".agenda-day-appointment.is-available").length === 0) return;

  const dateText = dayCell.dataset.date;
  touchDayGesture = {
    identifier: touch.identifier,
    mode: clearMode ? "clear" : "copy",
    sourceDate: dateText,
    sourceElement: dayCell,
    startX: touch.clientX,
    startY: touch.clientY,
    timer: window.setTimeout(() => {
      if (!touchDayGesture || touchDayGesture.identifier !== touch.identifier) return;
      dayDrag = {
        mode: touchDayGesture.mode,
        sourceDate: touchDayGesture.sourceDate,
        sourceElement: touchDayGesture.sourceElement,
        startX: touchDayGesture.startX,
        startY: touchDayGesture.startY,
        pointerId: null,
        targetDate: null,
        moved: false,
      };
      dayCell.classList.add(dayDrag.mode === "copy" ? "is-copy-dragging" : "is-clear-dragging");
      touchDayGesture.active = true;
    }, 380),
  };
}

const agendaCalendar = document.querySelector(".agenda-calendar");
agendaCalendar.addEventListener("touchstart", (event) => {
  if (event.touches.length !== 1) return;
  const touch = event.touches[0];
  calendarTouchGesture = {
    identifier: touch.identifier,
    startX: touch.clientX,
    startY: touch.clientY,
    dragCandidate: Boolean(
      (event.target instanceof Element && event.target.closest(".agenda-day-clear"))
      || (event.target instanceof Element && event.target.closest("#agenda-days .agenda-day.has-open-hours")),
    ),
    handled: false,
  };
  startTouchDayGesture(event, touch);
}, { passive: true });

agendaCalendar.addEventListener("touchmove", (event) => {
  const touch = calendarTouchGesture && findTouch(event.touches, calendarTouchGesture.identifier);
  if (!touch) return;
  const deltaX = touch.clientX - calendarTouchGesture.startX;
  const deltaY = touch.clientY - calendarTouchGesture.startY;

  if (touchDayGesture && !touchDayGesture.active && Math.hypot(deltaX, deltaY) > 8) {
    cancelTouchDayGesture();
  }

  if (!calendarTouchGesture.dragCandidate && !calendarTouchGesture.handled && !dayDrag
    && Math.abs(deltaX) >= 48 && Math.abs(deltaX) > Math.abs(deltaY) * 1.25) {
    calendarTouchGesture.handled = true;
    cancelTouchDayGesture();
    event.preventDefault();
    shiftAgendaMonth(deltaX < 0 ? 1 : -1);
    return;
  }

  if (!dayDrag || !touchDayGesture?.active) return;
  event.preventDefault();
  if (!dayDrag.moved && Math.hypot(deltaX, deltaY) < 7) return;
  dayDrag.moved = true;
  const hovered = document.elementFromPoint(touch.clientX, touch.clientY);
  const target = hovered instanceof Element ? hovered.closest("#agenda-days .agenda-day") : null;
  updateDayCopyPreview(target && !target.classList.contains("is-out-of-range") ? target.dataset.date : "");
}, { passive: false });

agendaCalendar.addEventListener("touchend", (event) => {
  if (!calendarTouchGesture) return;
  const endedTouch = Array.from(event.changedTouches)
    .find((touch) => touch.identifier === calendarTouchGesture.identifier);
  if (!endedTouch) return;
  const completedDrag = Boolean(touchDayGesture?.active && dayDrag?.moved);
  cancelTouchDayGesture();
  calendarTouchGesture = null;
  if (dayDrag?.pointerId === null) completeDayDrag(completedDrag);
}, { passive: true });

agendaCalendar.addEventListener("touchcancel", () => {
  cancelTouchDayGesture();
  calendarTouchGesture = null;
  if (dayDrag?.pointerId === null) completeDayDrag(false);
}, { passive: true });

function renderAgenda() {
  const compactCalendar = window.matchMedia("(max-width: 420px)").matches;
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
    const dayCell = document.createElement("div");
    dayCell.className = "agenda-day";
    dayCell.dataset.date = dateText;
    const dayButton = document.createElement("button");
    dayButton.type = "button";
    dayButton.className = "agenda-day-select";
    const dayNumber = document.createElement("span");
    dayNumber.className = "agenda-day-number";
    dayNumber.textContent = String(date.getDate());
    dayButton.append(dayNumber);
    const isPastDate = dateText < localDateString(today);
    const dayAppointments = agenda.appointments.filter((appointment) => appointment.date === dateText);
    const dayHours = agenda.hours.filter((item) => item.date === dateText);
    const dayItems = [
      ...(!isPastDate ? dayHours.map((item) => ({ ...item, kind: "available", label: "Disponível" })) : []),
      ...dayAppointments.map((item) => ({ ...item, kind: item.source, label: item.clientName })),
    ].sort((left, right) => left.startTime.localeCompare(right.startTime)
      || left.endTime.localeCompare(right.endTime));
    dayButton.setAttribute("aria-label", `${fmtDate(dateText)}${dayItems.length ? `, ${dayItems.length} item(ns) na agenda` : ""}`);
    dayButton.title = isPastDate
      ? dayAppointments.length ? `${dayAppointments.length} agendamento(s) anterior(es)` : `Nenhum agendamento em ${fmtDate(dateText)}`
      : dayHours.length
      ? `${dayItems.length} item(ns) na agenda. Segure e arraste para copiar horários para dias futuros.`
      : dayItems.length ? `${dayItems.length} item(ns) na agenda` : fmtDate(dateText);
    dayButton.disabled = date < minimumDate || date > maximumDate;
    if (date.getMonth() !== visibleMonth.getMonth()) dayCell.classList.add("is-other-month");
    if (date > new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + 1, 0)) {
      dayCell.classList.add("is-next-month");
    }
    if (date < today && date >= minimumDate) dayCell.classList.add("is-past");
    if (date < minimumDate || date > maximumDate) dayCell.classList.add("is-out-of-range");
    if (dateText === localDateString(today)) dayCell.classList.add("is-today");
    if (dayItems.length) dayCell.classList.add("has-agenda-items");
    if (!isPastDate && dayHours.length) dayCell.classList.add("has-open-hours");
    const dayItemList = document.createElement("span");
    dayItemList.className = "agenda-day-times";
    dayItems.slice(0, 3).forEach((item) => {
      const preview = document.createElement("span");
      preview.className = `agenda-day-appointment is-${item.kind}`;
      preview.textContent = compactCalendar ? item.startTime : `${item.startTime}–${item.endTime}`;
      preview.title = `${item.startTime}–${item.endTime}`;
      dayItemList.append(preview);
    });
    dayCell.append(dayButton);
    if (dayItems.length) dayCell.append(dayItemList);
    const appointmentSources = ["manual", "website"]
      .filter((source) => dayAppointments.some((appointment) => appointment.source === source));
    if (appointmentSources.length) {
      const markers = document.createElement("span");
      markers.className = "agenda-day-booking-markers";
      markers.setAttribute("aria-hidden", "true");
      appointmentSources.forEach((source) => {
        const marker = document.createElement("span");
        marker.className = `agenda-day-booking-dot is-${source}`;
        marker.title = source === "manual" ? "Agendamento manual" : "Agendamento pelo site";
        markers.append(marker);
      });
      dayCell.append(markers);
      const sourceNames = appointmentSources.map((source) => source === "manual" ? "manual" : "pelo site");
      dayButton.setAttribute("aria-label", `${fmtDate(dateText)}, ${dayItems.length} item(ns) na agenda, agendamentos ${sourceNames.join(" e ")}`);
    }
    if (dayItems.length > 3) {
      const more = document.createElement("span");
      more.className = "agenda-day-more";
      more.textContent = `+${dayItems.length - 3} mais`;
      dayCell.classList.add("has-more-items");
      dayCell.append(more);
      const lastVisibleItem = dayItemList.lastElementChild;
      requestAnimationFrame(() => {
        const cellBounds = dayCell.getBoundingClientRect();
        const itemBounds = lastVisibleItem.getBoundingClientRect();
        const moreHeight = more.getBoundingClientRect().height;
        const freeSpace = Math.max(0, cellBounds.bottom - itemBounds.bottom);
        const top = itemBounds.bottom - cellBounds.top - dayCell.clientTop
          + Math.max(0, (freeSpace - moreHeight) / 2);
        more.style.top = `${top}px`;
      });
    }
    dayCell.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "touch") return;
      if (event.button !== 0 || isPastDate || dayHours.length === 0 || dayButton.disabled || event.target.closest(".agenda-day-clear")) return;
      dayDrag = {
        mode: "copy",
        sourceDate: dateText,
        sourceElement: dayCell,
        startX: event.clientX,
        startY: event.clientY,
        pointerId: event.pointerId,
        targetDate: null,
        moved: false,
      };
    });
    dayButton.addEventListener("click", (event) => {
      if (suppressDayClick) {
        event.preventDefault();
        suppressDayClick = false;
        return;
      }
      selectedDate = dateText;
      renderAgenda();
      setAgendaMode("open");
      agendaDayDialog.showModal();
    });

    if (dayHours.length && !isPastDate) {
      const clearButton = document.createElement("button");
      clearButton.type = "button";
      clearButton.className = "agenda-day-clear";
      const clearIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      clearIcon.setAttribute("viewBox", "0 0 24 24");
      clearIcon.setAttribute("aria-hidden", "true");
      const clearPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
      clearPath.setAttribute("d", "M5 12h14");
      clearIcon.append(clearPath);
      clearButton.append(clearIcon);
      clearButton.disabled = dayButton.disabled;
      clearButton.setAttribute("aria-label", `Limpar horários livres de ${fmtDate(dateText)}`);
      clearButton.title = "Limpar horários livres; segure e arraste para trás para limpar vários dias";
      clearButton.addEventListener("pointerdown", (event) => {
        event.stopPropagation();
        if (event.pointerType === "touch") return;
        if (event.button !== 0 || clearButton.disabled) return;
        dayDrag = {
          mode: "clear",
          sourceDate: dateText,
          sourceElement: dayCell,
          startX: event.clientX,
          startY: event.clientY,
          pointerId: event.pointerId,
          targetDate: null,
          moved: false,
        };
      });
      clearButton.addEventListener("click", (event) => {
        event.stopPropagation();
        if (suppressDayClick) {
          event.preventDefault();
          suppressDayClick = false;
          return;
        }
        clearDayHours(dateText, dateText);
      });
      dayCell.append(clearButton);
    }
    agendaDays.append(dayCell);
  }

  document.querySelector("#agenda-prev").disabled = visibleMonth <= new Date(minimumDate.getFullYear(), minimumDate.getMonth(), 1);
  document.querySelector("#agenda-next").disabled = visibleMonth >= maximumMonth;
  agendaSelectedDate.textContent = selectedDate ? fmtDate(selectedDate) : "Selecione um dia no calendário";
  document.querySelector("#agenda-open").checked = agenda.isOpen;
  const workForm = document.querySelector("#agenda-work-hours-form");
  configureTimePicker(workForm, "start");
  refreshEndTimePicker(workForm);
  if (agenda.workStart) setTimePicker(workForm, "start", agenda.workStart);
  if (agenda.workEnd) setTimePicker(workForm, "end", agenda.workEnd);
  const hasWorkHours = Boolean(agenda.workStart && agenda.workEnd && agenda.workStart < agenda.workEnd);
  document.querySelectorAll("#agenda-days .agenda-day").forEach((day) => {
    day.classList.toggle("is-no-work-hours", !hasWorkHours);
  });
  document.querySelector("#agenda-work-hours-hint").textContent = hasWorkHours
    ? `Você pode abrir vários intervalos entre ${agenda.workStart} e ${agenda.workEnd}.`
    : "Preencha os dois horários acima para habilitar os dias da agenda.";
  const hoursForm = document.querySelector("#agenda-hours-form");
  configureTimePicker(hoursForm, "start", agenda.workStart, agenda.workEnd);
  refreshEndTimePicker(hoursForm);
  renderIntervals("#agenda-hours-list", agenda.hours.filter((item) => item.date === selectedDate), "hours");
  renderAppointments();
  if (agendaBookingPanel && !agendaBookingPanel.hidden) renderBookingWindows();
  document.querySelectorAll("#agenda-hours-form select, #agenda-hours-form button")
    .forEach((control) => { control.disabled = !selectedDate || !hasWorkHours; });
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
  const isPastDate = Boolean(selectedDate && selectedDate < localDateString(today));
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
    const sourceLabel = entry.source === "manual" ? "Manual" : "Site";
    const statusLabel = entry.status === "pending" ? "Pendente" : entry.status === "confirmed" ? "Confirmado" : entry.status;
    source.textContent = `${sourceLabel} · ${statusLabel}`;
    card.append(info, source);
    if (!isPastDate) {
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
      card.append(remove);
    }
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
    if (url === "/api/agenda/hours") {
      const inlineError = document.querySelector("#agenda-hours-error");
      inlineError.textContent = error.message;
      inlineError.hidden = false;
      if (/sobrepõe/i.test(error.message)) {
        document.querySelectorAll("#agenda-hours-form .agenda-time-picker").forEach((picker) => {
          picker.classList.add("is-conflict");
          picker.classList.remove("is-shaking");
          void picker.offsetWidth;
          picker.classList.add("is-shaking");
          picker.addEventListener("animationend", () => picker.classList.remove("is-shaking"), { once: true });
        });
      }
      return false;
    }
    document.querySelector("#admin-status").textContent = error.message;
    return false;
  }
}

function shiftAgendaMonth(amount) {
  const nextMonth = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + amount, 1);
  const minimumMonth = new Date(minimumDate.getFullYear(), minimumDate.getMonth(), 1);
  if (nextMonth < minimumMonth || nextMonth > maximumMonth) return;
  visibleMonth = nextMonth;
  loadAgenda().catch((error) => {
    document.querySelector("#admin-status").textContent = `Não foi possível carregar a agenda: ${error.message}`;
  });
}

document.querySelector("#agenda-prev").addEventListener("click", () => shiftAgendaMonth(-1));
document.querySelector("#agenda-next").addEventListener("click", () => shiftAgendaMonth(1));
document.querySelector("#agenda-open").addEventListener("change", (event) => {
  changeAgenda("/api/agenda/settings", { isOpen: event.target.checked }, "PATCH");
});
document.querySelector("#agenda-hours-form").addEventListener("change", () => {
  document.querySelector("#agenda-hours-error").hidden = true;
  document.querySelectorAll("#agenda-hours-form .agenda-time-picker")
    .forEach((picker) => picker.classList.remove("is-conflict", "is-shaking"));
});

document.querySelector("#agenda-hours-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const saved = await changeAgenda("/api/agenda/hours", {
    date: selectedDate,
    startTime: readTimePicker(form, "start"),
    endTime: readTimePicker(form, "end"),
  });
  if (saved) {
    form.reset();
    document.querySelector("#agenda-hours-error").hidden = true;
  }
});

document.querySelector("#agenda-day-close").addEventListener("click", () => agendaDayDialog.close());

document.querySelector("#agenda-open-mode").addEventListener("click", () => setAgendaMode("open"));
document.querySelector("#agenda-book-mode").addEventListener("click", () => setAgendaMode("book"));
bookingWindowSelect.addEventListener("change", () => {
  showBookingError();
  renderBookingWindows();
});
agendaBookingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  showBookingError();
  const selectedWindow = bookingWindowSelect.selectedOptions[0];
  if (!selectedDate || !selectedWindow?.dataset.start || !selectedWindow?.dataset.end) {
    showBookingError("Escolha um horário livre para o agendamento.");
    return;
  }

  const submit = agendaBookingForm.querySelector("[type='submit']");
  submit.disabled = true;
  try {
    await postJson("/api/agenda/appointments", {
      date: selectedDate,
      clientName: agendaBookingForm.elements.clientName.value.trim(),
      startTime: selectedWindow.dataset.start,
      endTime: selectedWindow.dataset.end,
      serviceIds: [...selectedBookingServiceIds],
    });
    await loadAgenda();
    agendaBookingForm.reset();
    selectedBookingServiceIds.clear();
    renderBookingServices();
    showBookingError();
    setAgendaMode("open");
    agendaDayDialog.close();
    document.querySelector("#admin-status").textContent = "Agendamento manual criado.";
  } catch (error) {
    showBookingError(error.message);
    await loadAgenda().catch(() => {});
    renderBookingWindows();
  } finally {
    submit.disabled = !bookingWindowSelect.selectedOptions[0]?.dataset.start;
  }
});

const workHoursForm = document.querySelector("#agenda-work-hours-form");
async function saveWorkHours() {
  const startTime = readTimePicker(workHoursForm, "start");
  const endTime = readTimePicker(workHoursForm, "end");
  if (!startTime && !endTime) {
    const saved = await changeAgenda("/api/agenda/work-hours", { startTime: "", endTime: "" }, "PATCH");
    if (!saved) await loadAgenda().catch(() => {});
    return saved;
  }
  if (!startTime || !endTime || startTime >= endTime) {
    return false;
  }

  const saved = await changeAgenda("/api/agenda/work-hours", { startTime, endTime }, "PATCH");
  if (!saved) await loadAgenda().catch(() => {});
  return saved;
}

workHoursForm.addEventListener("submit", (event) => event.preventDefault());
workHoursForm.addEventListener("change", () => {
  const startTime = readTimePicker(workHoursForm, "start");
  const endTime = readTimePicker(workHoursForm, "end");
  if ((!startTime && !endTime) || (startTime && endTime && startTime < endTime)) {
    window.clearTimeout(workHoursSaveTimer);
    workHoursSaveTimer = window.setTimeout(() => saveWorkHours(), 350);
    return;
  }
  if (!startTime || !endTime || startTime >= endTime) return;
  window.clearTimeout(workHoursSaveTimer);
  workHoursSaveTimer = window.setTimeout(() => saveWorkHours(), 350);
});

renderAgenda();
loadBookingServices();
loadAgenda().catch((error) => {
  document.querySelector("#admin-status").textContent = `Não foi possível carregar a agenda: ${error.message}`;
});
