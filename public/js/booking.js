const bookingDialog = document.querySelector("#booking-dialog");
const bookingDays = document.querySelector("#booking-days");
const bookingMonth = document.querySelector("#booking-month");
const bookingSelectedSlotText = document.querySelector("#booking-selected-slot");
const bookingForm = document.querySelector("#public-booking-form");
const bookingSubmit = document.querySelector("#booking-submit");
const bookingStatus = document.querySelector("#booking-status");
const bookingPhoneInput = bookingForm.elements.clientPhone;
const bookingPhoneError = document.querySelector("#booking-phone-error");
const bookingConfirmationDialog = document.querySelector("#booking-confirmation-dialog");
const bookingConfirmationDetails = document.querySelector("#booking-confirmation-details");
const bookingServices = document.querySelector("#booking-services");
const bookingCategories = document.querySelector("#booking-categories");
const bookingState = { today: "", currentTime: "", maxDate: "", isOpen: false, hours: [], appointments: [] };
let bookingVisibleMonth;
let bookingSelectedDate = "";
let bookingSelectedSlot = null;
let bookingServiceCategories = [];
let bookingActiveCategory = null;
let bookingAvailabilityRequest = 0;
const bookingSelectedServices = new Set();
const brazilianPhonePattern = /^\(\d{2}\) (?:9\d{4}|\d{4})-\d{4}$/;

function formatBrazilianPhone(value) {
  let digits = value.replace(/\D/g, "");
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) digits = digits.slice(2);
  digits = digits.slice(0, 11);
  if (digits.length === 0) return "";
  if (digits.length === 1) return `(${digits}`;
  if (digits.length === 2) return `(${digits})`;

  const areaCode = digits.slice(0, 2);
  const localNumber = digits.slice(2);
  const firstPartLength = localNumber.startsWith("9") ? 5 : 4;
  const firstPart = localNumber.slice(0, firstPartLength);
  const secondPart = localNumber.slice(firstPartLength);
  return `(${areaCode}) ${firstPart}${secondPart ? `-${secondPart}` : ""}`;
}

function phoneCaretAfterDigits(value, digitCount) {
  if (digitCount === 0) return 0;
  let seen = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (/\d/.test(value[index])) seen += 1;
    if (seen === digitCount) return index + 1;
  }
  return value.length;
}

function clearBookingPhoneError() {
  bookingPhoneError.hidden = true;
  bookingPhoneInput.classList.remove("is-invalid", "is-shaking");
  bookingPhoneInput.removeAttribute("aria-invalid");
}

function showBookingPhoneError() {
  bookingPhoneError.hidden = false;
  bookingPhoneInput.setAttribute("aria-invalid", "true");
  bookingPhoneInput.classList.remove("is-shaking");
  void bookingPhoneInput.offsetWidth;
  bookingPhoneInput.classList.add("is-invalid", "is-shaking");
  bookingPhoneInput.addEventListener("animationend", () => {
    bookingPhoneInput.classList.remove("is-shaking");
  }, { once: true });
}

bookingPhoneInput.addEventListener("input", () => {
  const previousValue = bookingPhoneInput.value;
  const caret = bookingPhoneInput.selectionStart ?? previousValue.length;
  const digitsBeforeCaret = (previousValue.slice(0, caret).match(/\d/g) || []).length;
  const rawDigits = previousValue.replace(/\D/g, "");
  const removedCountryCode = (rawDigits.length === 12 || rawDigits.length === 13) && rawDigits.startsWith("55") ? 2 : 0;
  const formatted = formatBrazilianPhone(previousValue);
  bookingPhoneInput.value = formatted;
  const targetDigitCount = Math.min(formatted.replace(/\D/g, "").length, Math.max(0, digitsBeforeCaret - removedCountryCode));
  const newCaret = phoneCaretAfterDigits(formatted, targetDigitCount);
  bookingPhoneInput.setSelectionRange(newCaret, newCaret);

  if (brazilianPhonePattern.test(formatted)) clearBookingPhoneError();
});

bookingPhoneInput.addEventListener("blur", () => {
  if (bookingPhoneInput.value && !brazilianPhonePattern.test(bookingPhoneInput.value)) showBookingPhoneError();
});

function localDateText(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function dateFromText(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function dateAtOffset(value, months) {
  const date = dateFromText(value);
  const result = new Date(date.getFullYear(), date.getMonth() + months, date.getDate());
  if (result.getDate() !== date.getDate()) result.setDate(0);
  return result;
}

function displayDate(value, options = { weekday: "long", day: "numeric", month: "long" }) {
  return new Intl.DateTimeFormat("pt-BR", options).format(dateFromText(value));
}

function bookingBlocksForDate(date) {
  const appointments = bookingState.appointments
    .filter((item) => item.date === date)
    .sort((left, right) => left.startTime.localeCompare(right.startTime));
  const free = [];

  if (bookingState.isOpen) {
    bookingState.hours.filter((item) => item.date === date).forEach((interval) => {
      let cursor = interval.startTime;
      appointments.forEach((appointment) => {
        if (appointment.endTime <= cursor || appointment.startTime >= interval.endTime) return;
        if (appointment.startTime > cursor) free.push({ startTime: cursor, endTime: appointment.startTime, kind: "free" });
        if (appointment.endTime > cursor) cursor = appointment.endTime;
      });
      if (cursor < interval.endTime) free.push({ startTime: cursor, endTime: interval.endTime, kind: "free" });
    });
  }

  const visibleFree = free.filter((slot) => slot.startTime < slot.endTime
    && (date !== bookingState.today || slot.startTime >= bookingState.currentTime));
  return [
    ...visibleFree,
    ...appointments.map((item) => ({ ...item, kind: "busy" })),
  ].sort((left, right) => left.startTime.localeCompare(right.startTime));
}

function setBookingStatus(message = "", isError = false) {
  bookingStatus.textContent = message;
  bookingStatus.hidden = !message;
  bookingStatus.classList.toggle("is-error", isError);
}

function lastVisibleBookingMonth() {
  const lastActivity = bookingState.lastActivityDate || bookingState.today;
  const activityDate = dateFromText(lastActivity);
  const horizonDate = dateFromText(bookingState.maxDate);
  const activityMonth = new Date(activityDate.getFullYear(), activityDate.getMonth(), 1);
  const horizonMonth = new Date(horizonDate.getFullYear(), horizonDate.getMonth(), 1);
  return activityMonth < horizonMonth ? activityMonth : horizonMonth;
}

function updateMonthControls() {
  const minimumMonth = new Date(dateFromText(bookingState.today).getFullYear(), dateFromText(bookingState.today).getMonth(), 1);
  const maximumMonth = lastVisibleBookingMonth();
  document.querySelector("#booking-prev").disabled = bookingVisibleMonth <= minimumMonth;
  document.querySelector("#booking-next").disabled = bookingVisibleMonth >= maximumMonth;
}

function renderBookingCalendar() {
  const compactCalendar = window.matchMedia("(max-width: 420px)").matches;
  bookingMonth.textContent = new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric" }).format(bookingVisibleMonth);
  const firstDay = new Date(bookingVisibleMonth.getFullYear(), bookingVisibleMonth.getMonth(), 1);
  const mondayOffset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(firstDay);
  gridStart.setDate(firstDay.getDate() - mondayOffset);
  bookingDays.replaceChildren();

  for (let index = 0; index < 42; index += 1) {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const dateText = localDateText(date);
    const cell = document.createElement("div");
    cell.className = "booking-day-cell";
    const dayNumber = document.createElement("span");
    dayNumber.className = "booking-day-number";
    dayNumber.textContent = String(date.getDate());
    const lastVisibleMonth = lastVisibleBookingMonth();
    const isAfterVisibleMonth = date.getFullYear() > lastVisibleMonth.getFullYear()
      || (date.getFullYear() === lastVisibleMonth.getFullYear() && date.getMonth() > lastVisibleMonth.getMonth());
    const isUnavailableDate = dateText < bookingState.today || dateText > bookingState.maxDate || isAfterVisibleMonth;
    if (isUnavailableDate) cell.classList.add("is-unavailable");
    if (date.getMonth() !== bookingVisibleMonth.getMonth()) cell.classList.add("is-other-month");
    if (dateText === bookingState.today) cell.classList.add("is-today");
    if (dateText === bookingSelectedDate && bookingSelectedSlot) cell.classList.add("is-selected");

    const preview = document.createElement("div");
    preview.className = "booking-day-times";
    const dayContent = document.createElement("div");
    dayContent.className = "booking-day-content";
    const blocks = bookingBlocksForDate(dateText);
    blocks.forEach((block) => {
      const time = document.createElement(block.kind === "free" ? "button" : "span");
      time.className = `booking-day-time is-${block.kind}`;
      time.textContent = compactCalendar ? block.startTime : `${block.startTime}–${block.endTime}`;
      time.title = `${block.startTime}–${block.endTime}`;
      if (block.kind === "free") {
        time.type = "button";
        time.setAttribute("aria-label", `Selecionar ${block.startTime} às ${block.endTime} em ${displayDate(dateText)}`);
        if (bookingSelectedDate === dateText && bookingSelectedSlot?.startTime === block.startTime
          && bookingSelectedSlot?.endTime === block.endTime) time.classList.add("is-selected");
        time.addEventListener("click", () => {
          bookingSelectedDate = dateText;
          bookingSelectedSlot = { startTime: block.startTime, endTime: block.endTime };
          if (date.getMonth() !== bookingVisibleMonth.getMonth()) {
            bookingVisibleMonth = new Date(date.getFullYear(), date.getMonth(), 1);
            loadBookingMonth();
            return;
          }
          renderBookingCalendar();
          renderSelectedBookingDate();
          updateBookingSubmit();
        });
      } else {
        time.setAttribute("aria-label", `${block.startTime} às ${block.endTime}, ocupado`);
      }
      preview.append(time);
    });
    if (blocks.length) {
      cell.setAttribute("aria-label", `${displayDate(dateText)}, ${blocks.filter((block) => block.kind === "free").length} horário(s) livre(s), ${blocks.filter((block) => block.kind === "busy").length} ocupado(s)`);
      cell.setAttribute("role", "group");
    }
    dayContent.append(dayNumber, preview);
    cell.append(dayContent);
    bookingDays.append(cell);
  }
  updateMonthControls();
}

function renderSelectedBookingDate() {
  const empty = document.querySelector("#booking-time-empty");
  if (!bookingSelectedDate) {
    bookingSelectedSlotText.textContent = "Clique em um horário verde no calendário.";
    bookingSelectedSlotText.classList.remove("has-selection");
    empty.hidden = true;
    return;
  }

  const blocks = bookingBlocksForDate(bookingSelectedDate);
  const hasFree = blocks.some((block) => block.kind === "free");
  bookingSelectedSlotText.textContent = bookingSelectedSlot
    ? `${displayDate(bookingSelectedDate)} · ${bookingSelectedSlot.startTime}–${bookingSelectedSlot.endTime}`
    : "Clique em um horário verde no calendário.";
  bookingSelectedSlotText.classList.toggle("has-selection", Boolean(bookingSelectedSlot));
  empty.textContent = blocks.length === 0
    ? bookingState.isOpen ? "Não há horários disponíveis neste dia." : "A agenda está fechada no momento."
    : "Não há horários livres neste dia.";
  empty.hidden = hasFree;
}

function renderBookingServices() {
  bookingCategories.replaceChildren();
  bookingServices.replaceChildren();
  const categories = bookingServiceCategories.filter((category) => category.services.length > 0);
  const empty = document.querySelector("#booking-services-empty");
  empty.hidden = categories.length > 0;
  if (!categories.length) return;
  if (!categories.some((category) => category.id === bookingActiveCategory)) bookingActiveCategory = categories[0].id;

  categories.forEach((category) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.textContent = category.name;
    tab.setAttribute("aria-pressed", String(category.id === bookingActiveCategory));
    tab.addEventListener("click", () => {
      bookingActiveCategory = category.id;
      renderBookingServices();
    });
    bookingCategories.append(tab);
  });

  const active = categories.find((category) => category.id === bookingActiveCategory);
  active.services.forEach((service) => {
    const label = document.createElement("label");
    label.className = "booking-service-option";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = service.id;
    checkbox.checked = bookingSelectedServices.has(service.id);
    checkbox.addEventListener("change", () => {
      if (checkbox.checked) bookingSelectedServices.add(service.id);
      else bookingSelectedServices.delete(service.id);
      updateBookingSubmit();
    });
    const details = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = service.name;
    details.append(name);
    const metadata = [
      service.duration ? `${service.duration} min` : "",
      service.price !== "" && service.price !== null && service.price !== undefined
        ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(Number(service.price))
        : "",
    ].filter(Boolean).join(" · ");
    if (metadata) {
      const extra = document.createElement("small");
      extra.textContent = metadata;
      details.append(extra);
    }
    label.append(details, checkbox);
    bookingServices.append(label);
  });
}

function updateBookingSubmit() {
  bookingSubmit.disabled = !bookingSelectedDate || !bookingSelectedSlot || bookingSelectedServices.size === 0;
}

async function loadBookingMonth() {
  const requestId = ++bookingAvailabilityRequest;
  const startOfMonth = new Date(bookingVisibleMonth.getFullYear(), bookingVisibleMonth.getMonth(), 1);
  const mondayOffset = (startOfMonth.getDay() + 6) % 7;
  const gridStart = new Date(startOfMonth);
  gridStart.setDate(startOfMonth.getDate() - mondayOffset);
  const gridEnd = new Date(gridStart);
  gridEnd.setDate(gridStart.getDate() + 41);
  const from = localDateText(gridStart) < bookingState.today ? bookingState.today : localDateText(gridStart);
  const to = localDateText(gridEnd) > bookingState.maxDate ? bookingState.maxDate : localDateText(gridEnd);
  try {
    const query = new URLSearchParams({ from, to });
    const response = await fetch(`/api/booking/availability?${query}`, { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Não foi possível consultar os horários.");
    if (requestId !== bookingAvailabilityRequest) return;
    Object.assign(bookingState, body);
    if (bookingSelectedDate && bookingSelectedSlot
      && !bookingBlocksForDate(bookingSelectedDate).some((block) => block.kind === "free"
        && block.startTime === bookingSelectedSlot.startTime && block.endTime === bookingSelectedSlot.endTime)) {
      bookingSelectedSlot = null;
    }
    if (bookingSelectedDate && (bookingSelectedDate < body.today || bookingSelectedDate > body.maxDate)) {
      bookingSelectedDate = "";
      bookingSelectedSlot = null;
    }
    renderBookingCalendar();
    renderSelectedBookingDate();
    updateBookingSubmit();
    setBookingStatus(body.isOpen ? "" : "A agenda está fechada no momento.");
  } catch (error) {
    if (requestId !== bookingAvailabilityRequest) return;
    bookingSelectedSlot = null;
    setBookingStatus(error.message, true);
    bookingDays.replaceChildren();
    bookingSelectedDate = "";
    bookingSelectedSlotText.textContent = "Clique em um horário verde no calendário.";
    updateBookingSubmit();
  }
}

async function loadBookingServices() {
  try {
    const response = await fetch("/api/content", { cache: "no-store" });
    if (!response.ok) throw new Error("Não foi possível carregar os serviços.");
    const content = await response.json();
    bookingServiceCategories = content.categories || [];
    renderBookingServices();
  } catch {
    const empty = document.querySelector("#booking-services-empty");
    empty.textContent = "Não foi possível carregar os serviços. Atualize a página e tente novamente.";
    empty.hidden = false;
  }
}

document.querySelector("#booking-open").addEventListener("click", async () => {
  bookingDialog.showModal();
  setBookingStatus("Carregando horários…");
  await loadBookingMonth();
});

document.querySelector("#booking-close").addEventListener("click", () => bookingDialog.close());
document.querySelector("#booking-prev").addEventListener("click", () => {
  bookingVisibleMonth = new Date(bookingVisibleMonth.getFullYear(), bookingVisibleMonth.getMonth() - 1, 1);
  bookingSelectedDate = "";
  bookingSelectedSlot = null;
  renderSelectedBookingDate();
  updateBookingSubmit();
  loadBookingMonth();
});
document.querySelector("#booking-next").addEventListener("click", () => {
  bookingVisibleMonth = new Date(bookingVisibleMonth.getFullYear(), bookingVisibleMonth.getMonth() + 1, 1);
  bookingSelectedDate = "";
  bookingSelectedSlot = null;
  renderSelectedBookingDate();
  updateBookingSubmit();
  loadBookingMonth();
});
bookingDialog.addEventListener("click", (event) => {
  if (event.target === bookingDialog) bookingDialog.close();
});
document.querySelector("#booking-confirmation-close").addEventListener("click", () => bookingConfirmationDialog.close());
bookingConfirmationDialog.addEventListener("click", (event) => {
  if (event.target === bookingConfirmationDialog) bookingConfirmationDialog.close();
});

bookingForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const clientNameInput = bookingForm.elements.clientName;
  if (!clientNameInput.checkValidity()) {
    clientNameInput.reportValidity();
    return;
  }
  if (!brazilianPhonePattern.test(bookingPhoneInput.value)) {
    showBookingPhoneError();
    bookingPhoneInput.focus();
    return;
  }
  if (!bookingSelectedDate || !bookingSelectedSlot || bookingSelectedServices.size === 0) {
    setBookingStatus("Escolha um horário livre e pelo menos um serviço.", true);
    return;
  }
  bookingSubmit.disabled = true;
  setBookingStatus("Salvando seu agendamento…");
  try {
    const response = await fetch("/api/booking/appointments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: bookingSelectedDate,
        startTime: bookingSelectedSlot.startTime,
        endTime: bookingSelectedSlot.endTime,
        clientName: bookingForm.elements.clientName.value.trim(),
        clientPhone: bookingForm.elements.clientPhone.value.trim(),
        serviceIds: [...bookingSelectedServices],
      }),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "Não foi possível concluir o agendamento.");
    bookingConfirmationDetails.textContent = `${displayDate(bookingSelectedDate)} · ${bookingSelectedSlot.startTime}–${bookingSelectedSlot.endTime}`;
    bookingForm.reset();
    clearBookingPhoneError();
    bookingSelectedServices.clear();
    bookingSelectedSlot = null;
    await loadBookingMonth();
    renderBookingServices();
    setBookingStatus();
    bookingDialog.close();
    bookingConfirmationDialog.showModal();
  } catch (error) {
    if (/telefone/i.test(error.message)) {
      setBookingStatus();
      showBookingPhoneError();
      bookingPhoneInput.focus();
      return;
    }
    await loadBookingMonth();
    setBookingStatus(error.message, true);
  } finally {
    updateBookingSubmit();
  }
});

const initialDate = new Date();
initialDate.setHours(0, 0, 0, 0);
bookingState.today = localDateText(initialDate);
bookingState.maxDate = localDateText(dateAtOffset(bookingState.today, 1));
bookingVisibleMonth = new Date(initialDate.getFullYear(), initialDate.getMonth(), 1);
loadBookingServices();
renderBookingCalendar();
