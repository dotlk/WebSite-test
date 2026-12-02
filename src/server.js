const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { URL } = require("node:url");
const store = require("./database");

const rootDirectory = path.resolve(__dirname, "..");
const port = Number(process.env.PORT) || 3000;
const maxImageBytes = 8 * 1024 * 1024;
const maxJsonBytes = 1024 * 1024;
const staticFiles = new Map([
  ["/", "public/index.html"],
  ["/index.html", "public/index.html"],
  ["/admin", "public/admin/index.html"],
  ["/admin/", "public/admin/index.html"],
  ["/admin.html", "public/admin/index.html"],
  ["/styles.css", "public/styles.css"],
  ["/admin/admin.css", "public/admin/admin.css"],
  ["/admin/admin.js", "public/admin/admin.js"],
  ["/js/carousel.js", "public/js/carousel.js"],
  ["/js/geometric-background.js", "public/js/geometric-background.js"],
  ["/js/services.js", "public/js/services.js"],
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

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  response.end(JSON.stringify(payload));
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

  if (pathname === "/api/content" && method === "GET") {
    return sendJson(response, 200, store.listContent());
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

function serveFile(request, response, pathname) {
  let filePath;
  let contentType;

  if (pathname.startsWith("/uploads/")) {
    const filename = path.basename(decodeURIComponent(pathname.slice("/uploads/".length)));
    filePath = path.join(store.uploadsDirectory, filename);
    const image = imageTypes.find((type) => filename.endsWith(type.extension));
    contentType = image?.mimeType || "application/octet-stream";
  } else {
    const relativePath = staticFiles.get(pathname);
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
  console.log("Acesso limitado a este computador; autenticação será adicionada depois.");
});
