const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { promisify } = require("node:util");
const { URL } = require("node:url");

const localEnvironmentFile = path.resolve(__dirname, "../.env");
if (fs.existsSync(localEnvironmentFile)) process.loadEnvFile(localEnvironmentFile);

const store = require("./database");
const scrypt = promisify(crypto.scrypt);

const rootDirectory = path.resolve(__dirname, "..");
const port = Number(process.env.PORT) || 3000;
const maxImageBytes = 8 * 1024 * 1024;
const maxJsonBytes = 1024 * 1024;
const adminSessionLifetimeSeconds = 24 * 60 * 60;
const adminPasswordSalt = Buffer.from(process.env.ADMIN_PASSWORD_SALT || "", "hex");
const adminPasswordHash = Buffer.from(process.env.ADMIN_PASSWORD_HASH || "", "hex");
const adminSessionSecret = Buffer.from(process.env.ADMIN_SESSION_SECRET || "", "hex");
if (adminPasswordSalt.length !== 16 || adminPasswordHash.length !== 64 || adminSessionSecret.length !== 32) {
  throw new Error("Configure o acesso administrativo executando npm run setup:admin.");
}
const loginAttempts = new Map();
const staticFiles = new Map([
  ["/", "public/index.html"],
  ["/index.html", "public/index.html"],
  ["/styles.css", "public/styles.css"],
  ["/admin/admin.css", "public/admin/admin.css"],
  ["/admin/admin.js", "public/admin/admin.js"],
  ["/admin/agenda.js", "public/admin/agenda.js"],
  ["/admin/login.js", "public/admin/login.js"],
  ["/js/carousel.js", "public/js/carousel.js"],
  ["/js/geometric-background.js", "public/js/geometric-background.js"],
  ["/js/services.js", "public/js/services.js"],
  ["/js/booking.js", "public/js/booking.js"],
  ["/js/site-content.js", "public/js/site-content.js"],
]);
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
};
const imageTypes = [
  { extension: ".jpg", mimeType: "image/jpeg", signature: (bytes) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff },
  { extension: ".png", mimeType: "image/png", signature: (bytes) => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) },
  { extension: ".gif", mimeType: "image/gif", signature: (bytes) => bytes.subarray(0, 6).toString("ascii").match(/^GIF8[79]a$/) !== null },
  { extension: ".webp", mimeType: "image/webp", signature: (bytes) => bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP" },
];

function sendJson(response, statusCode, payload, headers = {}) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

function getCookie(request, name) {
  const prefix = `${name}=`;
  const cookie = (request.headers.cookie || "")
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix));
  return cookie ? cookie.slice(prefix.length) : "";
}

function hasAdminSession(request) {
  const token = getCookie(request, "admin_session");
  const [expiresAtText, nonce, signature, extra] = token.split(".");
  const expiresAt = Number(expiresAtText);
  if (extra !== undefined || !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return false;
  if (!/^[A-Za-z0-9_-]{32}$/.test(nonce || "")) return false;

  const payload = `${expiresAtText}.${nonce}`;
  const expectedSignature = crypto.createHmac("sha256", adminSessionSecret)
    .update(payload)
    .digest();
  const suppliedSignature = Buffer.from(signature || "", "base64url");
  return suppliedSignature.length === expectedSignature.length
    && crypto.timingSafeEqual(suppliedSignature, expectedSignature);
}

function createAdminSessionToken() {
  const expiresAt = Date.now() + adminSessionLifetimeSeconds * 1000;
  const nonce = crypto.randomBytes(24).toString("base64url");
  const payload = `${expiresAt}.${nonce}`;
  const signature = crypto.createHmac("sha256", adminSessionSecret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${signature}`;
}

function adminSessionCookie(token, maxAge, request) {
  const isHttps = request.socket.encrypted || request.headers["x-forwarded-proto"] === "https";
  const secure = process.env.NODE_ENV === "production" || isHttps ? "; Secure" : "";
  return `admin_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

async function verifyAdminPassword(candidate) {
  const candidateHash = await scrypt(candidate, adminPasswordSalt, adminPasswordHash.length);
  return crypto.timingSafeEqual(candidateHash, adminPasswordHash);
}

function isLoginRateLimited(request) {
  const address = request.socket.remoteAddress || "unknown";
  const attempts = loginAttempts.get(address);
  const now = Date.now();
  if (!attempts || attempts.windowEndsAt <= now) {
    loginAttempts.delete(address);
    return false;
  }
  return attempts.blockedUntil > now;
}

function recordFailedLogin(request) {
  const address = request.socket.remoteAddress || "unknown";
  const now = Date.now();
  const current = loginAttempts.get(address);
  const attempts = !current || current.windowEndsAt <= now
    ? { count: 0, windowEndsAt: now + 15 * 60 * 1000, blockedUntil: 0 }
    : current;
  attempts.count += 1;
  if (attempts.count >= 5) attempts.blockedUntil = now + 15 * 60 * 1000;
  loginAttempts.set(address, attempts);
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxJsonBytes) {
        reject(Object.assign(new Error("O conteúdo enviado é muito grande."), { statusCode: 413 }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("O corpo da requisição precisa ser um JSON válido."), { statusCode: 400 }));
      }
    });
    request.on("error", reject);
  });
}

function readImage(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxImageBytes) {
        reject(Object.assign(new Error("Cada imagem pode ter no máximo 8 MB."), { statusCode: 413 }));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

function requiredText(value, label, maxLength = 500) {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw Object.assign(new Error(`Informe ${label}.`), { statusCode: 400 });
  }
  if (value.trim().length > maxLength) {
    throw Object.assign(new Error(`${label} deve ter até ${maxLength} caracteres.`), { statusCode: 400 });
  }
  return value.trim();
}

function optionalText(value, label, maxLength = 2000) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" || value.length > maxLength) {
    throw Object.assign(new Error(`${label} deve ter até ${maxLength} caracteres.`), { statusCode: 400 });
  }
  return value.trim();
}

function optionalNumber(value, label, { integer = false, previousValue = undefined } = {}) {
  if (value === undefined || value === null || value === "") return "";
  if (typeof value !== "string" && typeof value !== "number") {
    throw Object.assign(new Error(`${label} precisa ser um número.`), { statusCode: 400 });
  }

  const text = String(value).trim();
  const pattern = integer ? /^\d+$/ : /^\d+(?:[.,]\d{1,2})?$/;
  if (!pattern.test(text)) {
    if (previousValue !== undefined && text === String(previousValue)) return text;
    throw Object.assign(new Error(`${label} precisa ser numérico${integer ? " e inteiro" : " (até duas casas decimais)"}.`), { statusCode: 400 });
  }

  const number = Number(text.replace(",", "."));
  if (!Number.isFinite(number) || number < 0 || (integer && number < 1)) {
    throw Object.assign(new Error(`${label} precisa ser maior ou igual a ${integer ? "1" : "0"}.`), { statusCode: 400 });
  }
  return String(number);
}

function positiveId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1) {
    throw Object.assign(new Error("Identificador inválido."), { statusCode: 400 });
  }
  return id;
}

function validAgendaDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00-03:00`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function saoPauloDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(({ type }) => type !== "literal").map(({ type, value }) => [type, value]));
}

function addOneMonth(dateText) {
  const [year, month, day] = dateText.split("-").map(Number);
  const targetMonth = month % 12;
  const targetYear = year + Math.floor(month / 12);
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  return `${targetYear}-${String(targetMonth + 1).padStart(2, "0")}-${String(Math.min(day, lastDay)).padStart(2, "0")}`;
}

function getBookingClock() {
  const parts = saoPauloDateParts();
  return {
    today: `${parts.year}-${parts.month}-${parts.day}`,
    currentTime: `${parts.hour}:${parts.minute}`,
  };
}

function freeBookingWindows(date, hours, appointments, today, currentTime) {
  const bookings = appointments.filter((appointment) => appointment.date === date)
    .sort((left, right) => left.startTime.localeCompare(right.startTime));
  const free = [];
  hours.filter((interval) => interval.date === date).forEach((interval) => {
    let cursor = interval.startTime;
    bookings.forEach((appointment) => {
      if (appointment.endTime <= cursor || appointment.startTime >= interval.endTime) return;
      if (appointment.startTime > cursor) free.push({ startTime: cursor, endTime: appointment.startTime });
      if (appointment.endTime > cursor) cursor = appointment.endTime;
    });
    if (cursor < interval.endTime) free.push({ startTime: cursor, endTime: interval.endTime });
  });
  return free.filter((interval) => interval.startTime < interval.endTime
    && (date !== today || interval.startTime >= currentTime));
}

function validTime(value) {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function validateTimeRange(body) {
  if (!validTime(body.startTime) || !validTime(body.endTime) || body.startTime >= body.endTime) {
    throw Object.assign(new Error("Informe um intervalo de horários válido."), { statusCode: 400 });
  }
}

function identifyImage(bytes) {
  const type = imageTypes.find((candidate) => candidate.signature(bytes));
  if (!type) {
    throw Object.assign(new Error("Use uma imagem JPG, PNG, GIF ou WEBP."), { statusCode: 415 });
  }
  return type;
}

async function handleApi(request, response, url) {
  const { pathname, searchParams } = url;
  const method = request.method;

  if (pathname === "/api/login" && method === "POST") {
    if (isLoginRateLimited(request)) {
      return sendJson(response, 429, { error: "Muitas tentativas. Tente novamente em 15 minutos." }, {
        "Retry-After": "900",
      });
    }

    const body = await readJson(request);
    const validPassword = body && typeof body.password === "string"
      && body.password.length <= 256
      && await verifyAdminPassword(body.password);
    if (!validPassword) {
      recordFailedLogin(request);
      return sendJson(response, 401, { error: "Senha incorreta." });
    }

    loginAttempts.delete(request.socket.remoteAddress || "unknown");
    return sendJson(response, 200, { authenticated: true }, {
      "Set-Cookie": adminSessionCookie(createAdminSessionToken(), adminSessionLifetimeSeconds, request),
    });
  }

  if (pathname === "/api/logout" && method === "POST") {
    return sendJson(response, 200, { authenticated: false }, {
      "Set-Cookie": adminSessionCookie("", 0, request),
    });
  }

  if (pathname === "/api/booking/availability" && method === "GET") {
    const { today, currentTime } = getBookingClock();
    const maxDate = addOneMonth(today);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    if (!validAgendaDate(from) || !validAgendaDate(to) || from < today || from > to || to > maxDate) {
      return sendJson(response, 400, { error: "Escolha datas dentro do próximo mês." });
    }
    const horizon = store.listPublicAgenda(today, maxDate);
    const lastActivityDate = [...horizon.hours, ...horizon.appointments]
      .reduce((latest, item) => item.date > latest ? item.date : latest, "");
    return sendJson(response, 200, {
      ...store.listPublicAgenda(from, to),
      today,
      currentTime,
      maxDate,
      lastActivityDate,
    });
  }

  if (pathname === "/api/booking/appointments" && method === "POST") {
    const body = await readJson(request);
    const { today, currentTime } = getBookingClock();
    if (!validAgendaDate(body.date) || body.date < today || body.date > addOneMonth(today)) {
      return sendJson(response, 400, { error: "Escolha uma data dentro do próximo mês." });
    }
    validateTimeRange(body);
    const agenda = store.listPublicAgenda(body.date, body.date);
    if (!agenda.isOpen) return sendJson(response, 409, { error: "A agenda está fechada no momento." });
    const freeWindows = freeBookingWindows(body.date, agenda.hours, agenda.appointments, today, currentTime);
    if (!freeWindows.some((interval) => interval.startTime === body.startTime && interval.endTime === body.endTime)) {
      return sendJson(response, 409, { error: "Esse horário acabou de ficar indisponível. Escolha outro horário." });
    }

    const serviceIds = body.serviceIds;
    if (!Array.isArray(serviceIds) || serviceIds.length === 0 || serviceIds.length > 20) {
      return sendJson(response, 400, { error: "Selecione de 1 a 20 serviços." });
    }
    const uniqueServiceIds = [...new Set(serviceIds.map(positiveId))];
    const services = store.listContent().categories.flatMap((category) => category.services);
    const serviceNames = uniqueServiceIds.map((id) => services.find((service) => service.id === id)?.name);
    if (serviceNames.some((name) => !name)) {
      return sendJson(response, 400, { error: "Um dos serviços selecionados não está mais disponível." });
    }

    const clientName = requiredText(body.clientName, "seu nome", 100);
    if (clientName.length < 2) {
      return sendJson(response, 400, { error: "Informe um nome com pelo menos 2 caracteres." });
    }
    const clientPhone = requiredText(body.clientPhone, "seu telefone", 30);
    const validBrazilianPhone = /^(?:\+?55\s*)?0?(?:\(\d{2}\)|\d{2})[\s.-]*9?\d{4}[\s.-]?\d{4}$/;
    if (!validBrazilianPhone.test(clientPhone)) {
      return sendJson(response, 400, { error: "Informe um telefone brasileiro válido com DDD." });
    }
    const id = store.createAppointment({
      date: body.date,
      startTime: body.startTime,
      endTime: body.endTime,
      source: "website",
      clientName,
      clientPhone,
      serviceName: serviceNames.join(", "),
    });
    if (!id) return sendJson(response, 409, { error: "Esse horário acabou de ficar indisponível. Escolha outro horário." });
    return sendJson(response, 201, { id });
  }

  if (method !== "GET" && method !== "HEAD" && !hasAdminSession(request)) {
    return sendJson(response, 401, { error: "Entre no painel para fazer alterações." });
  }

  if (pathname === "/api/content" && method === "GET") {
    return sendJson(response, 200, store.listContent());
  }

  if (pathname === "/api/agenda" && method === "GET") {
    if (!hasAdminSession(request)) return sendJson(response, 401, { error: "Entre no painel para ver a agenda." });
    const dateFrom = searchParams.get("from");
    const dateTo = searchParams.get("to");
    if (!validAgendaDate(dateFrom) || !validAgendaDate(dateTo) || dateFrom > dateTo) {
      return sendJson(response, 400, { error: "Período da agenda inválido." });
    }
    return sendJson(response, 200, store.listAgenda(dateFrom, dateTo));
  }

  if (pathname === "/api/agenda/settings" && method === "PATCH") {
    const body = await readJson(request);
    if (typeof body.isOpen !== "boolean") return sendJson(response, 400, { error: "Informe se a agenda estará aberta." });
    store.setAgendaOpen(body.isOpen);
    return sendJson(response, 200, store.getAgendaSettings());
  }

  if (pathname === "/api/agenda/work-hours" && method === "PATCH") {
    const body = await readJson(request);
    if (body.startTime === "" && body.endTime === "") {
      const saved = store.setWorkHours("", "");
      if (!saved) {
        return sendJson(response, 409, { error: "Remova os horários abertos antes de limpar o horário normal de trabalho." });
      }
      return sendJson(response, 200, store.getAgendaSettings());
    }
    if (!validTime(body.startTime) || !validTime(body.endTime)) {
      return sendJson(response, 400, { error: "Preencha os dois horários de trabalho ou deixe ambos vazios." });
    }
    validateTimeRange(body);
    const saved = store.setWorkHours(body.startTime, body.endTime);
    if (!saved) {
      return sendJson(response, 409, { error: "O horário de trabalho não pode excluir intervalos que já estão abertos na agenda. Remova-os primeiro." });
    }
    return sendJson(response, 200, store.getAgendaSettings());
  }

  if (pathname === "/api/agenda/copy-hours" && method === "POST") {
    const body = await readJson(request);
    if (!validAgendaDate(body.fromDate) || !validAgendaDate(body.toDate) || body.fromDate >= body.toDate) {
      return sendJson(response, 400, { error: "Escolha uma data futura válida para copiar os horários." });
    }
    const days = (Date.parse(`${body.toDate}T00:00:00Z`) - Date.parse(`${body.fromDate}T00:00:00Z`)) / 86400000;
    if (days > 180) return sendJson(response, 400, { error: "A cópia pode avançar no máximo 180 dias." });
    return sendJson(response, 200, store.copyAgendaHoursForward(body.fromDate, body.toDate));
  }

  if (pathname === "/api/agenda/hours" && method === "POST") {
    const body = await readJson(request);
    if (!validAgendaDate(body.date)) throw Object.assign(new Error("Informe uma data válida."), { statusCode: 400 });
    validateTimeRange(body);
    const { workStart, workEnd } = store.getAgendaSettings();
    if (!workStart || !workEnd) {
      return sendJson(response, 409, { error: "Configure o horário normal de trabalho antes de abrir a agenda." });
    }
    if (body.startTime < workStart || body.endTime > workEnd) {
      return sendJson(response, 400, { error: `O intervalo precisa ficar dentro do horário de trabalho (${workStart}–${workEnd}).` });
    }
    const id = store.addAgendaHours(body.date, body.startTime, body.endTime);
    if (!id) return sendJson(response, 409, { error: "Esse horário sobrepõe outro intervalo disponível." });
    return sendJson(response, 201, { id });
  }

  if (pathname === "/api/agenda/hours/range" && method === "DELETE") {
    const fromDate = searchParams.get("from");
    const toDate = searchParams.get("to");
    if (!validAgendaDate(fromDate) || !validAgendaDate(toDate) || fromDate > toDate) {
      return sendJson(response, 400, { error: "Escolha um período válido para limpar." });
    }
    const days = (Date.parse(`${toDate}T00:00:00Z`) - Date.parse(`${fromDate}T00:00:00Z`)) / 86400000;
    if (days > 180) return sendJson(response, 400, { error: "A limpeza pode abranger no máximo 180 dias." });
    const removed = store.removeAgendaHoursRange(fromDate, toDate);
    return sendJson(response, 200, { removed });
  }

  const agendaHoursMatch = pathname.match(/^\/api\/agenda\/hours\/(\d+)$/);
  if (agendaHoursMatch && method === "DELETE") {
    const deleted = store.removeAgendaHours(positiveId(agendaHoursMatch[1]));
    return sendJson(response, deleted ? 200 : 404, { deleted });
  }

  if (pathname === "/api/agenda/appointments" && method === "POST") {
    const body = await readJson(request);
    if (!validAgendaDate(body.date)) throw Object.assign(new Error("Informe uma data válida."), { statusCode: 400 });
    validateTimeRange(body);
    const serviceIds = body.serviceIds === undefined ? [] : body.serviceIds;
    if (!Array.isArray(serviceIds) || serviceIds.length > 20) {
      return sendJson(response, 400, { error: "Selecione no máximo 20 serviços." });
    }
    const uniqueServiceIds = [...new Set(serviceIds.map(positiveId))];
    const services = store.listContent().categories.flatMap((category) => category.services);
    const serviceNames = uniqueServiceIds.map((id) => services.find((service) => service.id === id)?.name);
    if (serviceNames.some((name) => !name)) {
      return sendJson(response, 400, { error: "Um dos serviços selecionados não existe mais." });
    }
    const id = store.createAppointment({
      date: body.date,
      startTime: body.startTime,
      endTime: body.endTime,
      source: "manual",
      clientName: requiredText(body.clientName, "o nome da cliente", 100),
      clientPhone: optionalText(body.clientPhone, "o telefone", 30),
      serviceName: serviceNames.length ? serviceNames.join(", ") : "Não informado",
      notes: optionalText(body.notes, "as observações", 500),
    });
    if (!id) return sendJson(response, 409, { error: "Esse horário não está mais livre ou não está dentro de um intervalo aberto." });
    return sendJson(response, 201, { id });
  }

  const appointmentMatch = pathname.match(/^\/api\/agenda\/appointments\/(\d+)$/);
  if (appointmentMatch && method === "DELETE") {
    const deleted = store.removeAppointment(positiveId(appointmentMatch[1]));
    return sendJson(response, deleted ? 200 : 404, { deleted });
  }

  if (pathname === "/api/order" && method === "PUT") {
    const body = await readJson(request);
    const updated = store.updateOrder(
      body.section,
      Array.isArray(body.ids) ? body.ids.map(Number) : body.ids,
      body.categoryId,
    );
    if (!updated) {
      return sendJson(response, 400, { error: "A ordem enviada não corresponde aos itens existentes." });
    }
    return sendJson(response, 200, { updated: true });
  }

  if (pathname === "/api/categories" && method === "POST") {
    const body = await readJson(request);
    const id = store.addCategory(requiredText(body.name, "o nome da seção", 80));
    return sendJson(response, 201, { id });
  }

  const categoryMatch = pathname.match(/^\/api\/categories\/(\d+)$/);
  if (categoryMatch && method === "PATCH") {
    const body = await readJson(request);
    const updated = store.updateCategory(
      positiveId(categoryMatch[1]),
      requiredText(body.name, "o nome da seção", 80),
    );
    return sendJson(response, updated ? 200 : 404, { updated });
  }
  if (categoryMatch && method === "DELETE") {
    const deleted = store.removeCategory(positiveId(categoryMatch[1]));
    return sendJson(response, deleted ? 200 : 404, { deleted });
  }

  if (pathname === "/api/services" && method === "POST") {
    const body = await readJson(request);
    const id = store.addService({
      categoryId: positiveId(body.categoryId),
      name: requiredText(body.name, "o nome do serviço", 100),
      description: optionalText(body.description, "a descrição", 300),
      duration: optionalNumber(body.duration, "A duração", { integer: true }),
      price: optionalNumber(body.price, "O preço"),
    });
    return sendJson(response, 201, { id });
  }

  const serviceMatch = pathname.match(/^\/api\/services\/(\d+)$/);
  if (serviceMatch && method === "PATCH") {
    const body = await readJson(request);
    const id = positiveId(serviceMatch[1]);
    const current = store.getService(id);
    if (!current) return sendJson(response, 404, { error: "Serviço não encontrado." });
    const updated = store.updateService(id, {
      categoryId: positiveId(body.categoryId),
      name: requiredText(body.name, "o nome do serviço", 100),
      description: optionalText(body.description, "a descrição", 300),
      duration: optionalNumber(body.duration, "A duração", { integer: true, previousValue: current.duration }),
      price: optionalNumber(body.price, "O preço", { previousValue: current.price }),
    });
    return sendJson(response, updated ? 200 : 404, { updated });
  }
  if (serviceMatch && method === "DELETE") {
    const deleted = store.removeService(positiveId(serviceMatch[1]));
    return sendJson(response, deleted ? 200 : 404, { deleted });
  }

  if (pathname === "/api/images" && method === "POST") {
    const section = searchParams.get("section");
    if (section !== "carousel" && section !== "portfolio") {
      return sendJson(response, 400, { error: "Escolha carrossel ou trabalhos e exposições." });
    }
    const caption = optionalText(searchParams.get("caption"), "a legenda", 50);
    const bytes = await readImage(request);
    const type = identifyImage(bytes);
    const filename = `${crypto.randomUUID()}${type.extension}`;
    fs.writeFileSync(path.join(store.uploadsDirectory, filename), bytes, { flag: "wx" });
    try {
      const id = store.addImage(section, filename, caption);
      return sendJson(response, 201, { id });
    } catch (error) {
      fs.rmSync(path.join(store.uploadsDirectory, filename), { force: true });
      throw error;
    }
  }

  const imageMatch = pathname.match(/^\/api\/images\/(\d+)$/);
  if (imageMatch && method === "PATCH") {
    const body = await readJson(request);
    const updated = store.updateImageCaption(
      positiveId(imageMatch[1]),
      optionalText(body.caption, "a legenda", 50),
    );
    return sendJson(response, updated ? 200 : 404, { updated });
  }
  if (imageMatch && method === "DELETE") {
    const id = positiveId(imageMatch[1]);
    const image = store.getImage(id);
    if (!image) return sendJson(response, 404, { error: "Imagem não encontrada." });
    store.removeImage(id);
    fs.rmSync(path.join(store.uploadsDirectory, image.filename), { force: true });
    return sendJson(response, 200, { deleted: true });
  }

  return sendJson(response, 404, { error: "Rota não encontrada." });
}

function serveFile(request, response, pathname, fileOverride = undefined) {
  let filePath;
  let contentType;

  if (pathname.startsWith("/uploads/")) {
    const filename = path.basename(decodeURIComponent(pathname.slice("/uploads/".length)));
    filePath = path.join(store.uploadsDirectory, filename);
    const image = imageTypes.find((type) => filename.endsWith(type.extension));
    contentType = image?.mimeType || "application/octet-stream";
  } else {
    const relativePath = fileOverride || staticFiles.get(pathname);
    if (!relativePath) {
      response.writeHead(404);
      return response.end("Arquivo não encontrado.");
    }
    filePath = path.join(rootDirectory, relativePath);
    contentType = mimeTypes[path.extname(filePath).toLowerCase()];
  }

  fs.stat(filePath, (error, stats) => {
    if (error || !stats.isFile()) {
      response.writeHead(404);
      return response.end("Arquivo não encontrado.");
    }
    response.writeHead(200, {
      "Content-Type": contentType || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (request.method === "HEAD") return response.end();
    fs.createReadStream(filePath).pipe(response);
  });
}

const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host || "localhost"}`);
    if (url.pathname.startsWith("/api/")) {
      await handleApi(request, response, url);
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return sendJson(response, 405, { error: "Método não permitido." });
    }
    if (["/admin", "/admin/", "/admin.html"].includes(url.pathname)) {
      const page = hasAdminSession(request)
        ? "public/admin/index.html"
        : "public/admin/login.html";
      return serveFile(request, response, url.pathname, page);
    }
    serveFile(request, response, url.pathname);
  } catch (error) {
    if (response.headersSent || response.destroyed) return;
    sendJson(response, error.statusCode || 500, {
      error: error.statusCode ? error.message : "Não foi possível concluir a operação.",
    });
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Site local: http://localhost:${port}`);
  console.log(`Painel: http://localhost:${port}/admin/`);
  console.log("Acesso limitado a este computador; painel protegido por senha.");
});
