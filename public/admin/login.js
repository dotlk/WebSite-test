const loginForm = document.querySelector("#admin-login-form");
const loginStatus = document.querySelector("#admin-login-status");
const loginButton = loginForm.querySelector("button[type='submit']");

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginStatus.textContent = "";
  loginButton.disabled = true;

  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: loginForm.elements.password.value }),
      cache: "no-store",
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || "Não foi possível entrar no painel.");
    window.location.replace("/admin/");
  } catch (error) {
    loginStatus.textContent = error.message;
    loginForm.elements.password.select();
  } finally {
    loginButton.disabled = false;
  }
});
