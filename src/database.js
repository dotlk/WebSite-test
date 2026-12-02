const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const projectDirectory = path.resolve(__dirname, "..");
const dataDirectory = path.join(projectDirectory, "data");
const uploadsDirectory = path.join(projectDirectory, "uploads");
const legacyOrderFile = path.join(dataDirectory, "order.json");

fs.mkdirSync(dataDirectory, { recursive: true });
fs.mkdirSync(uploadsDirectory, { recursive: true });

const database = new DatabaseSync(path.join(dataDirectory, "site.sqlite"));
database.exec("PRAGMA foreign_keys = ON;");
database.exec(`
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    duration TEXT NOT NULL DEFAULT '',
    price TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    section TEXT NOT NULL CHECK(section IN ('carousel', 'portfolio')),
    filename TEXT NOT NULL UNIQUE,
    caption TEXT NOT NULL DEFAULT '',
    position INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS agenda_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    is_open INTEGER NOT NULL DEFAULT 1,
    work_start TEXT NOT NULL DEFAULT '',
    work_end TEXT NOT NULL DEFAULT '',
    work_hours_enabled INTEGER NOT NULL DEFAULT 0
  );
  INSERT OR IGNORE INTO agenda_settings (id, is_open) VALUES (1, 1);

  CREATE TABLE IF NOT EXISTS agenda_hours (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    UNIQUE(date, start_time, end_time)
  );

  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    source TEXT NOT NULL CHECK(source IN ('website', 'manual')),
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('pending', 'confirmed', 'cancelled')),
    client_name TEXT NOT NULL,
    client_phone TEXT NOT NULL DEFAULT '',
    service_name TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(date, start_time)
  );
`);

const agendaSettingColumns = database.prepare("PRAGMA table_info(agenda_settings)").all()
  .map(({ name }) => name);
if (!agendaSettingColumns.includes("work_start")) {
  database.exec("ALTER TABLE agenda_settings ADD COLUMN work_start TEXT NOT NULL DEFAULT ''");
}
if (!agendaSettingColumns.includes("work_end")) {
  database.exec("ALTER TABLE agenda_settings ADD COLUMN work_end TEXT NOT NULL DEFAULT ''");
}
if (!agendaSettingColumns.includes("work_hours_enabled")) {
  database.exec("ALTER TABLE agenda_settings ADD COLUMN work_hours_enabled INTEGER NOT NULL DEFAULT 0");
}

function ensurePositionColumn(table) {
  const hasPosition = database.prepare(`PRAGMA table_info(${table})`)
    .all().some((column) => column.name === "position");
  if (!hasPosition) {
    database.exec(`ALTER TABLE ${table} ADD COLUMN position INTEGER NOT NULL DEFAULT 0`);
  }
}

["categories", "services", "images"].forEach(ensurePositionColumn);

function mergeOrder(savedIds, availableIds) {
  const available = new Set(availableIds);
  const result = [];
  const seen = new Set();

  if (Array.isArray(savedIds)) {
    savedIds.forEach((value) => {
      const id = Number(value);
      if (available.has(id) && !seen.has(id)) {
        result.push(id);
        seen.add(id);
      }
    });
  }

  availableIds.forEach((id) => {
    if (!seen.has(id)) result.push(id);
  });

  return result;
}

function migrateJsonOrder() {
  if (!fs.existsSync(legacyOrderFile)) return;

  let savedOrder;
  try {
    savedOrder = JSON.parse(fs.readFileSync(legacyOrderFile, "utf8"));
  } catch {
    return;
  }
  if (!savedOrder || typeof savedOrder !== "object" || Array.isArray(savedOrder)) return;

  const categories = database.prepare("SELECT id FROM categories ORDER BY position, id").all();
  const services = database.prepare(
    "SELECT id, category_id AS categoryId FROM services ORDER BY position, id",
  ).all();
  const images = database.prepare("SELECT id, section FROM images ORDER BY position, id").all();
  const updateCategory = database.prepare("UPDATE categories SET position = ? WHERE id = ?");
  const updateService = database.prepare("UPDATE services SET position = ? WHERE id = ?");
  const updateImage = database.prepare("UPDATE images SET position = ? WHERE id = ?");

  database.exec("BEGIN IMMEDIATE");
  try {
    mergeOrder(savedOrder.categories, categories.map(({ id }) => id))
      .forEach((id, position) => updateCategory.run(position, id));

    const savedServices = savedOrder.services && typeof savedOrder.services === "object"
      ? savedOrder.services
      : {};
    const categoryIds = categories.map(({ id }) => id);
    categoryIds.forEach((categoryId) => {
      const availableIds = services
        .filter((service) => service.categoryId === categoryId)
        .map(({ id }) => id);
      mergeOrder(savedServices[String(categoryId)], availableIds)
        .forEach((id, position) => updateService.run(position, id));
    });

    ["carousel", "portfolio"].forEach((section) => {
      const availableIds = images.filter((image) => image.section === section).map(({ id }) => id);
      mergeOrder(savedOrder[section], availableIds)
        .forEach((id, position) => updateImage.run(position, id));
    });

    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }

  fs.rmSync(legacyOrderFile, { force: true });
}

migrateJsonOrder();

function nextPosition(table, where = "", value = undefined) {
  const query = `SELECT COALESCE(MAX(position), -1) + 1 AS position FROM ${table}${where}`;
  return value === undefined
    ? database.prepare(query).get().position
    : database.prepare(query).get(value).position;
}

function listContent() {
  const categories = database.prepare(
    "SELECT id, name FROM categories ORDER BY position, id",
  ).all();
  const services = database.prepare(`
    SELECT id, category_id AS categoryId, name, description, duration, price
    FROM services
    ORDER BY category_id, position, id
  `).all();
  const images = database.prepare(`
    SELECT id, section, filename, caption
    FROM images
    ORDER BY section, position, id
  `).all().map((image) => ({
    ...image,
    url: `/uploads/${encodeURIComponent(image.filename)}`,
  }));

  return {
    categories: categories.map((category) => ({
      ...category,
      services: services.filter((service) => service.categoryId === category.id),
    })),
    carousel: images.filter((image) => image.section === "carousel"),
    portfolio: images.filter((image) => image.section === "portfolio"),
  };
}

function addCategory(name) {
  const result = database.prepare(
    "INSERT INTO categories (name, position) VALUES (?, ?)",
  ).run(name, nextPosition("categories"));
  return Number(result.lastInsertRowid);
}

function updateCategory(id, name) {
  return database.prepare("UPDATE categories SET name = ? WHERE id = ?").run(name, id).changes > 0;
}

function removeCategory(id) {
  return database.prepare("DELETE FROM categories WHERE id = ?").run(id).changes > 0;
}

function addService({ categoryId, name, description, duration, price }) {
  const result = database.prepare(`
    INSERT INTO services (category_id, name, description, duration, price, position)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    categoryId,
    name,
    description,
    duration,
    price,
    nextPosition("services", " WHERE category_id = ?", categoryId),
  );
  return Number(result.lastInsertRowid);
}

function getService(id) {
  return database.prepare(`
    SELECT id, category_id AS categoryId, duration, price
    FROM services
    WHERE id = ?
  `).get(id);
}

function updateService(id, { categoryId, name, description, duration, price }) {
  const current = database.prepare("SELECT category_id AS categoryId, position FROM services WHERE id = ?")
    .get(id);
  if (!current) return false;
  const position = current.categoryId === categoryId
    ? current.position
    : nextPosition("services", " WHERE category_id = ?", categoryId);

  return database.prepare(`
    UPDATE services
    SET category_id = ?, name = ?, description = ?, duration = ?, price = ?, position = ?
    WHERE id = ?
  `).run(categoryId, name, description, duration, price, position, id).changes > 0;
}

function removeService(id) {
  return database.prepare("DELETE FROM services WHERE id = ?").run(id).changes > 0;
}

function addImage(section, filename, caption) {
  const result = database.prepare(`
    INSERT INTO images (section, filename, caption, position)
    VALUES (?, ?, ?, ?)
  `).run(section, filename, caption, nextPosition("images", " WHERE section = ?", section));
  return Number(result.lastInsertRowid);
}

function getImage(id) {
  return database.prepare("SELECT id, filename FROM images WHERE id = ?").get(id);
}

function updateImageCaption(id, caption) {
  return database.prepare("UPDATE images SET caption = ? WHERE id = ?").run(caption, id).changes > 0;
}

function removeImage(id) {
  return database.prepare("DELETE FROM images WHERE id = ?").run(id).changes > 0;
}

function updateOrder(section, ids, categoryId = undefined) {
  if (!Array.isArray(ids) || ids.some((id) => !Number.isInteger(id) || id < 1)) return false;
  if (new Set(ids).size !== ids.length) return false;

  let availableIds;
  let updatePosition;
  if (section === "categories") {
    availableIds = database.prepare("SELECT id FROM categories").all().map(({ id }) => id);
    const statement = database.prepare("UPDATE categories SET position = ? WHERE id = ?");
    updatePosition = (id, position) => statement.run(position, id);
  } else if (section === "services") {
    const category = positiveInteger(categoryId);
    if (!category) return false;
    availableIds = database.prepare(
      "SELECT id FROM services WHERE category_id = ?",
    ).all(category).map(({ id }) => id);
    const statement = database.prepare(
      "UPDATE services SET position = ? WHERE id = ? AND category_id = ?",
    );
    updatePosition = (id, position) => statement.run(position, id, category);
  } else if (section === "carousel" || section === "portfolio") {
    availableIds = database.prepare("SELECT id FROM images WHERE section = ?")
      .all(section).map(({ id }) => id);
    const statement = database.prepare(
      "UPDATE images SET position = ? WHERE id = ? AND section = ?",
    );
    updatePosition = (id, position) => statement.run(position, id, section);
  } else {
    return false;
  }

  if (!sameIds(ids, availableIds)) return false;
  database.exec("BEGIN IMMEDIATE");
  try {
    ids.forEach(updatePosition);
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
  return true;
}

function positiveInteger(value) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function sameIds(left, right) {
  return left.length === right.length && left.every((id) => right.includes(id));
}

function getAgendaSettings() {
  const settings = database.prepare(`SELECT is_open AS isOpen, work_start AS workStart, work_end AS workEnd FROM agenda_settings WHERE id = 1`).get();
  return {
    ...settings,
    isOpen: Boolean(settings.isOpen),
  };
}

function setAgendaOpen(isOpen) {
  database.prepare("UPDATE agenda_settings SET is_open = ? WHERE id = 1").run(isOpen ? 1 : 0);
}

function setWorkHours(startTime, endTime) {
  const outsideExistingAvailability = database.prepare(`
    SELECT 1 FROM agenda_hours
    WHERE start_time < ? OR end_time > ?
    LIMIT 1
  `).get(startTime, endTime);
  if (outsideExistingAvailability) return false;
  database.prepare("UPDATE agenda_settings SET work_start = ?, work_end = ? WHERE id = 1")
    .run(startTime, endTime);
  return true;
}

function listAgenda(dateFrom, dateTo) {
  return {
    ...getAgendaSettings(),
    hours: database.prepare(`SELECT id, date, start_time AS startTime, end_time AS endTime FROM agenda_hours WHERE date BETWEEN ? AND ? ORDER BY date, start_time`).all(dateFrom, dateTo),
    appointments: database.prepare(`SELECT id, date, start_time AS startTime, end_time AS endTime, source, status, client_name AS clientName, client_phone AS clientPhone, service_name AS serviceName, notes FROM appointments WHERE date BETWEEN ? AND ? AND status != 'cancelled' ORDER BY date, start_time`).all(dateFrom, dateTo),
  };
}

function listPublicAgenda(dateFrom, dateTo) {
  return {
    isOpen: getAgendaSettings().isOpen,
    hours: database.prepare(`SELECT date, start_time AS startTime, end_time AS endTime FROM agenda_hours WHERE date BETWEEN ? AND ? ORDER BY date, start_time`).all(dateFrom, dateTo),
    appointments: database.prepare(`SELECT date, start_time AS startTime, end_time AS endTime FROM appointments WHERE date BETWEEN ? AND ? AND status != 'cancelled' ORDER BY date, start_time`).all(dateFrom, dateTo),
  };
}

function addAgendaHours(date, startTime, endTime) {
  const overlap = database.prepare("SELECT 1 FROM agenda_hours WHERE date = ? AND start_time < ? AND end_time > ? LIMIT 1")
    .get(date, endTime, startTime);
  if (overlap) return null;
  return Number(database.prepare("INSERT INTO agenda_hours (date, start_time, end_time) VALUES (?, ?, ?)").run(date, startTime, endTime).lastInsertRowid);
}

function copyAgendaHoursForward(fromDate, toDate) {
  const templates = database.prepare(`
    SELECT start_time AS startTime, end_time AS endTime
    FROM agenda_hours WHERE date = ? ORDER BY start_time
  `).all(fromDate);
  if (templates.length === 0) return { copied: 0, skipped: 0 };

  const hasAppointment = database.prepare(`
    SELECT 1 FROM appointments
    WHERE date = ? AND status != 'cancelled' AND start_time < ? AND end_time > ?
    LIMIT 1
  `);
  const hasOpenHours = database.prepare(`
    SELECT 1 FROM agenda_hours
    WHERE date = ? AND start_time < ? AND end_time > ?
    LIMIT 1
  `);
  const insertHours = database.prepare(
    "INSERT INTO agenda_hours (date, start_time, end_time) VALUES (?, ?, ?)",
  );
  let copied = 0;
  let skipped = 0;
  const firstDate = new Date(`${fromDate}T00:00:00.000Z`);
  const lastDate = new Date(`${toDate}T00:00:00.000Z`);
  firstDate.setUTCDate(firstDate.getUTCDate() + 1);

  database.exec("BEGIN IMMEDIATE");
  try {
    for (const cursor = new Date(firstDate); cursor <= lastDate; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      const date = cursor.toISOString().slice(0, 10);
      templates.forEach(({ startTime, endTime }) => {
        if (hasAppointment.get(date, endTime, startTime) || hasOpenHours.get(date, endTime, startTime)) {
          skipped += 1;
          return;
        }
        insertHours.run(date, startTime, endTime);
        copied += 1;
      });
    }
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
  return { copied, skipped };
}

function removeAgendaHours(id) {
  return database.prepare("DELETE FROM agenda_hours WHERE id = ?").run(id).changes > 0;
}

function removeAgendaHoursRange(fromDate, toDate) {
  database.exec("BEGIN IMMEDIATE");
  try {
    const removed = database.prepare("DELETE FROM agenda_hours WHERE date BETWEEN ? AND ?")
      .run(fromDate, toDate).changes;
    database.exec("COMMIT");
    return removed;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}

function createAppointment({ date, startTime, endTime, source, status = "confirmed", clientName, clientPhone = "", serviceName, notes = "" }) {
  const fitsOpenHours = database.prepare(`
    SELECT 1 FROM agenda_hours
    WHERE date = ? AND start_time <= ? AND end_time >= ?
    LIMIT 1
  `).get(date, startTime, endTime);
  if (!fitsOpenHours) return null;

  const collision = database.prepare(`
    SELECT 1 FROM appointments WHERE date = ? AND status != 'cancelled'
      AND start_time < ? AND end_time > ?
    LIMIT 1
  `).get(date, endTime, startTime);
  if (collision) return null;
  try {
    return Number(database.prepare(`INSERT INTO appointments (date, start_time, end_time, source, status, client_name, client_phone, service_name, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(date, startTime, endTime, source, status, clientName, clientPhone, serviceName, notes).lastInsertRowid);
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT_UNIQUE") return null;
    throw error;
  }
}

function removeAppointment(id) {
  return database.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ?").run(id).changes > 0;
}

module.exports = {
  addAgendaHours,
  addCategory,
  addImage,
  addService,
  createAppointment,
  copyAgendaHoursForward,
  getImage,
  getService,
  listContent,
  listAgenda,
  listPublicAgenda,
  removeCategory,
  removeAgendaHours,
  removeAgendaHoursRange,
  removeAppointment,
  removeImage,
  removeService,
  updateCategory,
  updateImageCaption,
  updateOrder,
  updateService,
  getAgendaSettings,
  setAgendaOpen,
  setWorkHours,
  uploadsDirectory,
};
