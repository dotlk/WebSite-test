const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline/promises");

async function main() {
  const envPath = path.resolve(__dirname, "../.env");
  if (fs.existsSync(envPath)) {
    throw new Error("O arquivo .env já existe. Remova-o ou atualize os valores manualmente antes de configurar outra senha.");
  }

  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  let password;
  let confirmation;
  try {
    password = await prompt.question("Escolha a senha do painel (mínimo 12 caracteres): ");
    confirmation = await prompt.question("Digite a senha novamente: ");
  } finally {
    prompt.close();
  }
  if (password.length < 12) throw new Error("A senha precisa ter pelo menos 12 caracteres.");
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
