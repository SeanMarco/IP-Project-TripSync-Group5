document.addEventListener("DOMContentLoaded", () => {
  const $ = (id) => document.getElementById(id);
  const client = typeof supabaseClient !== "undefined" ? supabaseClient : null;
  const form = $("reset-form");
  const fromEmailLink = AUTH_LINK.get("type") === "recovery" || AUTH_LINK.has("code");
  let ready = false;

  function showMessage(message, type = "error") {
    $("form-message").textContent = message;
    $("form-message").className = `form-message show ${type}`;
  }

  function allowReset() {
    if (ready) return;
    ready = true;
    $("reset-subtitle").textContent = "Choose a new password for your account.";
    form.classList.remove("hidden");
    $("new-password").focus();
  }

  function linkProblem() {
    $("reset-subtitle").textContent = "This reset link is invalid or has expired.";
    showMessage("Go back to the login page, type your email and press Forgot password? to get a new link.");
  }

  $("theme-toggle").addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  });

  document.querySelectorAll(".toggle-password").forEach((button) => {
    button.addEventListener("click", () => {
      const field = $(button.dataset.target);
      const show = field.type === "password";
      field.type = show ? "text" : "password";
      button.innerHTML = show ? '<i class="fa-regular fa-eye-slash"></i>' : '<i class="fa-regular fa-eye"></i>';
      button.setAttribute("aria-label", show ? "Hide password" : "Show password");
    });
  });

  if (!client) {
    $("reset-subtitle").textContent = "Something went wrong.";
    return showMessage("TripSync couldn't load its sign-in service. Refresh the page and try again.");
  }

  if (AUTH_LINK.has("error_code")) return linkProblem();

  client.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") allowReset();
  });

  setTimeout(async () => {
    if (ready) return;
    const { data } = await client.auth.getSession();
    if (data.session && fromEmailLink) return allowReset();
    linkProblem();
  }, 1500);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!ready) return;
    const password = $("new-password").value;
    const problem = PasswordRules.problem(password, $("confirm-password").value);
    if (problem) return showMessage(problem);

    $("reset-submit").disabled = true;
    const { error } = await client.auth.updateUser({ password });
    $("reset-submit").disabled = false;
    if (error) return showMessage(error.message || "Couldn't update your password. Try again.");

    showMessage("Password updated! Taking you to the login page…", "success");
    form.classList.add("hidden");
    await client.auth.signOut();
    setTimeout(() => location.replace("index.html"), 1800);
  });
});
