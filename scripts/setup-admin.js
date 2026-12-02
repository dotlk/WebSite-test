const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

readline.emitKeypressEvents(process.stdin);

function askHidden(question) {
  const input = process.stdin;
  if (!input.isTTY || typeof input.setRawMode !== "function") {
    return Promise.reject(new Error("Execute este comando em um terminal interativo."));
  }

  return new Promise((resolve, reject) => {
    let value = "";
    process.stdout.write(question);
    input.setRawMode(true);
    input.resume();

    function finish(error = null) {
      input.removeListener("keypress", onKeypress);
      input.setRawMode(false);
      input.pause();
      process.stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    }

    function onKeypress(character, key = {}) {
      if (key.ctrl && key.name === "c") {
        finish(new Error("Configuração cancelada."));
      } else if (key.name === "return" || key.name === "enter") {
        finish();
      } else if (key.name === "backspace") {
        value = Array.from(value).slice(0, -1).join("");
      } else if (character && !key.ctrl && !key.meta) {
        value += character;
      }
    }

    input.on("keypress", onKeypress);
  });
}

async function main() {
  const envPath = path.resolve(__dirname, "../.env");
  if (fs.existsSync(envPath)) {
    throw new Error("O arquivo .env já existe. Remova-o ou atualize os valores manualmente antes de configurar outra senha.");
  }

  const password = await askHidden("Escolha a senha do painel (mínimo 12 caracteres): ");
  if (password.length < 12) throw new Error("A senha precisa ter pelo menos 12 caracteres.");
  const confirmation = await askHidden("Digite a senha novamente: ");
  if (password !== confirmation) throw new Error("As senhas não coincidem.");

  const salt = crypto.randomBytes(16);
  const passwordHash = crypto.scryptSync(password, salt, 64);
  const sessionSecret = crypto.randomBytes(32);
  const envContents = [
    `ADMIN_PASSWORD_SALT=${salt.toString("hex")}`,
    `ADMIN_PASSWORD_HASH=${passwordHash.toString("hex")}`,
    `ADMIN_SESSION_SECRET=${sessionSecret.toString("hex")}`,
    "",
  ].join("\n");

  fs.writeFileSync(envPath, envContents, { flag: "wx", mode: 0o600 });
  process.stdout.write("Senha configurada. O arquivo .env é local e não deve ser enviado ao Git.\n");
  process.stdout.write("Agora inicie o servidor com npm start.\n");
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
