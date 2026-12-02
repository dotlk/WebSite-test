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
`);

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

module.exports = {
  addCategory,
  addImage,
  addService,
  getImage,
  getService,
  listContent,
  removeCategory,
  removeImage,
  removeService,
  updateCategory,
  updateImageCaption,
  updateOrder,
  updateService,
  uploadsDirectory,
};
