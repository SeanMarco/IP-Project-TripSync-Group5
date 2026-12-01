document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  // ==========================================
  // TRIPSYNC - SUPABASE AUTHENTICATION
  // ==========================================

  const $ = (id) => document.getElementById(id);

  const loginForm = $("login-form");
  const signupForm = $("signup-form");
  const verifyForm = $("verify-form");
  const loginTab = $("login-tab");
  const signupTab = $("signup-tab");
  const authTabs = loginTab.parentElement;
  const authSubtitle = $("auth-subtitle");
  const switchPrompt = $("switch-prompt");
  const formMessage = $("form-message");

  const loginEmail = $("login-email");
  const loginPassword = $("login-password");
  const rememberMe = $("remember-me");

  const firstNameInput = $("signup-firstname");
  const lastNameInput = $("signup-lastname");
  const signupEmail = $("signup-email");
  const signupPassword = $("signup-password");
  const confirmPassword = $("confirm-password");
  const acceptTerms = $("accept-terms");

  const strengthBar = $("strength-bar");
  const strengthText = $("strength-text");

  const verifyCode = $("verify-code");
  const resendButton = $("resend-code");

  const client = typeof supabaseClient !== "undefined" && supabaseClient?.auth ? supabaseClient : null;

  let isSubmitting = false;
  let pendingEmail = sessionStorage.getItem("ts-verify-email") || "";
  let cooldownTimer = null;

  // ==========================================
  // MESSAGES
  // ==========================================

  function showMessage(message, type = "error") {
    formMessage.textContent = message;
    formMessage.className = `form-message show ${type}`;
  }

  function clearMessage() {
    formMessage.textContent = "";
    formMessage.className = "form-message";
  }

  // ==========================================
  // AUTH MODES
  // ==========================================

  const SUBTITLES = {
    login: 'Log in to your account or create a new one<br class="desktop-break"> to start your next adventure.',
    signup: 'Create your account and get ready for<br class="desktop-break"> your next adventure.',
    verify: 'Check your email for your<br class="desktop-break"> verification code.'
  };

  function setMode(mode) {
    const forms = { login: loginForm, signup: signupForm, verify: verifyForm };
    Object.entries(forms).forEach(([name, form]) => form.classList.toggle("hidden", name !== mode));

    authTabs.classList.toggle("hidden", mode === "verify");
    loginTab.classList.toggle("active", mode === "login");
    signupTab.classList.toggle("active", mode === "signup");
    authTabs.classList.toggle("signup-active", mode === "signup");
    showSocialButtons(mode !== "verify");

    const shownForm = forms[mode];
    shownForm.classList.remove("form-enter");
    void shownForm.offsetWidth;
    shownForm.classList.add("form-enter");

    authSubtitle.innerHTML = SUBTITLES[mode];

    switchPrompt.replaceChildren();
    switchPrompt.hidden = mode === "verify";
    if (mode !== "verify") {
      const isLogin = mode === "login";
      const switchButton = document.createElement("button");
      switchButton.type = "button";
      switchButton.id = "switch-auth";
      switchButton.textContent = isLogin ? "Sign Up" : "Log In";
      switchButton.addEventListener("click", () => setMode(isLogin ? "signup" : "login"));
      switchPrompt.append(document.createTextNode(isLogin ? "Don't have an account? " : "Already have an account? "), switchButton);
    }

    clearMessage();
  }

  function openVerify(email, message) {
    pendingEmail = email;
    sessionStorage.setItem("ts-verify-email", email);
    $("verify-email").textContent = email;
    verifyForm.reset();
    setMode("verify");
    if (message) showMessage(message, "success");
    verifyCode.focus();
  }

  function backToLogin(email, message, type = "success") {
    pendingEmail = "";
    sessionStorage.removeItem("ts-verify-email");
    clearInterval(cooldownTimer);
    setMode("login");
    if (email) loginEmail.value = email;
    loginPassword.value = "";
    if (message) showMessage(message, type);
  }

  function startCooldown(seconds = 60) {
    clearInterval(cooldownTimer);
    let left = seconds;
    resendButton.disabled = true;
    const tick = () => {
      resendButton.textContent = left > 0 ? `Resend code (${left}s)` : "Resend code";
      if (left-- <= 0) {
        clearInterval(cooldownTimer);
        resendButton.disabled = false;
      }
    };
    tick();
    cooldownTimer = setInterval(tick, 1000);
  }

  loginTab.addEventListener("click", () => setMode("login"));
  signupTab.addEventListener("click", () => setMode("signup"));

  $("theme-toggle").addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("theme", theme);
  });

  const slides = document.querySelectorAll(".hero-slide");
  const dots = document.querySelectorAll(".hero-dot");
  let currentSlide = 0;

  function showSlide(index) {
    slides[currentSlide].classList.remove("active");
    dots[currentSlide].classList.remove("active");
    currentSlide = index;
    slides[currentSlide].classList.add("active");
    dots[currentSlide].classList.add("active");
  }

  let slideTimer = setInterval(() => showSlide((currentSlide + 1) % slides.length), 10000);

  dots.forEach((dot, i) => {
    dot.addEventListener("click", () => {
      showSlide(i);
      clearInterval(slideTimer);
      slideTimer = setInterval(() => showSlide((currentSlide + 1) % slides.length), 10000);
    });
  });

  // ==========================================
  // PASSWORD VISIBILITY AND STRENGTH
  // ==========================================

  document.querySelectorAll(".toggle-password").forEach((button) => {
    button.addEventListener("click", () => {
      const field = $(button.dataset.target);
      if (!field) return;
      const show = field.type === "password";
      field.type = show ? "text" : "password";
      button.innerHTML = show ? '<i class="fa-regular fa-eye-slash"></i>' : '<i class="fa-regular fa-eye"></i>';
      button.setAttribute("aria-label", show ? "Hide password" : "Show password");
    });
  });

  PasswordRules.meter(signupPassword, strengthBar, strengthText);

  const validEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

  function setLoading(button, loading, loadingText, normalText) {
    button.disabled = loading;
    button.setAttribute("aria-busy", String(loading));
    button.querySelector("span").textContent = loading ? loadingText : normalText;
  }

  function friendlyError(error, fallback) {
    const message = error?.message || fallback;
    const lower = message.toLowerCase();
    if (lower.includes("invalid login credentials")) return "Wrong email or password. Please try again.";
    if (lower.includes("expired") || lower.includes("invalid") && lower.includes("token")) return "That code is wrong or has expired. Check the latest email or press Resend code.";
    if (lower.includes("rate limit") || lower.includes("security purposes")) return "Too many attempts. Please wait a minute and try again.";
    if (lower.includes("email signups are disabled")) return "Sign-ups are turned off right now. Please try again later.";
    if (lower.includes("failed to fetch")) return "Can't reach TripSync. Check your internet connection.";
    return message;
  }

  async function run(form, loadingText, normalText, action) {
    if (isSubmitting) return;
    if (!client) return showMessage("TripSync couldn't load its sign-in service. Refresh the page and try again.");
    const button = form.querySelector('button[type="submit"]');
    isSubmitting = true;
    setLoading(button, true, loadingText, normalText);
    try {
      await action();
    } finally {
      isSubmitting = false;
      setLoading(button, false, loadingText, normalText);
    }
  }

  // ==========================================
  // SIGN UP
  // ==========================================

  signupForm.addEventListener("submit", (event) => {
    event.preventDefault();
    clearMessage();

    const firstName = firstNameInput.value.trim();
    const lastName = lastNameInput.value.trim();
    const email = signupEmail.value.trim().toLowerCase();
    const password = signupPassword.value;

    if (!firstName || !lastName || !email || !password || !confirmPassword.value) return showMessage("Please fill in all required fields.");
    if (!validEmail(email)) {
      signupEmail.focus();
      return showMessage("Please enter a valid email address.");
    }
    const problem = PasswordRules.problem(password, confirmPassword.value);
    if (problem) {
      (problem.includes("match") ? confirmPassword : signupPassword).focus();
      return showMessage(problem);
    }
    if (!acceptTerms.checked) return showMessage("Please accept the Terms of Service and Privacy Policy.");

    run(signupForm, "Creating account...", "Create Account", async () => {
      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: { first_name: firstName, last_name: lastName },
          emailRedirectTo: new URL("index.html", location.href).href
        }
      });

      if (error) return showMessage(friendlyError(error, "Unable to create your account."));
      if (data.user && !data.user.identities?.length) return showMessage("An account with this email already exists. Log in, or use Forgot password.");

      signupForm.reset();
      strengthBar.style.width = "0%";
      strengthText.textContent = "Use at least 8 characters";

      if (data.session) {
        showMessage("Account created! Taking you to your dashboard...", "success");
        return location.replace("../dashboard/dashboard.html");
      }

      openVerify(email, "Account created! We emailed you a verification code.");
      startCooldown();
    });
  });

  // ==========================================
  // EMAIL VERIFICATION
  // ==========================================

  verifyForm.addEventListener("submit", (event) => {
    event.preventDefault();
    clearMessage();
    const token = verifyCode.value.replace(/\s/g, "");
    if (!/^\d{6,8}$/.test(token)) {
      verifyCode.focus();
      return showMessage("Enter the 6-digit code from your email.");
    }

    run(verifyForm, "Verifying...", "Verify Email", async () => {
      const { error } = await client.auth.verifyOtp({ email: pendingEmail, token, type: "signup" });
      if (error) return showMessage(friendlyError(error, "That code didn't work."));
      sessionStorage.removeItem("ts-verify-email");
      showMessage("Email verified! Taking you to your dashboard...", "success");
      location.replace("../dashboard/dashboard.html");
    });
  });

  resendButton.addEventListener("click", async () => {
    if (!client || !pendingEmail || resendButton.disabled) return;
    clearMessage();
    resendButton.disabled = true;
    const { error } = await client.auth.resend({ type: "signup", email: pendingEmail });
    if (error) {
      resendButton.disabled = false;
      return showMessage(friendlyError(error, "Couldn't send a new code."));
    }
    showMessage("A new code is on its way. Use the newest email.", "success");
    startCooldown();
  });

  $("verify-back").addEventListener("click", () => backToLogin(pendingEmail, "", "success"));

  // ==========================================
  // LOGIN
  // ==========================================

  rememberMe.checked = localStorage.getItem("ts-remember") !== "0";

  loginForm.addEventListener("submit", (event) => {
    event.preventDefault();
    clearMessage();

    const email = loginEmail.value.trim().toLowerCase();
    const password = loginPassword.value;

    if (!email || !password) return showMessage("Please enter your email and password.");
    if (!validEmail(email)) {
      loginEmail.focus();
      return showMessage("Please enter a valid email address.");
    }

    run(loginForm, "Logging in...", "Log In", async () => {
      localStorage.setItem("ts-remember", rememberMe.checked ? "1" : "0");
      const { data, error } = await client.auth.signInWithPassword({ email, password });

      if (error?.message?.toLowerCase().includes("email not confirmed")) {
        openVerify(email);
        const { error: resendError } = await client.auth.resend({ type: "signup", email });
        if (resendError) return showMessage("Please confirm your email first. Enter the code we sent you, or press Resend code.");
        startCooldown();
        return showMessage("Your email isn't verified yet. We sent you a new code.", "success");
      }
      if (error || !data.session) return showMessage(friendlyError(error, "Unable to log in. Please try again."));

      sessionStorage.removeItem("ts-verify-email");
      showMessage("Login successful! Welcome back.", "success");
      location.replace("../dashboard/dashboard.html");
    });
  });

  // ==========================================
  // FORGOT PASSWORD
  // ==========================================

  $("forgot-password").addEventListener("click", async (event) => {
    event.preventDefault();
    clearMessage();
    if (!client) return showMessage("TripSync couldn't load its sign-in service. Refresh the page and try again.");

    const email = loginEmail.value.trim().toLowerCase();
    if (!validEmail(email)) {
      loginEmail.focus();
      return showMessage("Type your email in the Login form first, then press Forgot password?");
    }

    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: new URL("reset-password.html", location.href).href
    });
    if (error) return showMessage(friendlyError(error, "Unable to request a password reset."));
    showMessage("If an account exists for that email, a password reset link is on its way.", "success");
  });

  // ==========================================
  // SOCIAL LOGIN
  // ==========================================

  const providers = (typeof OAUTH_PROVIDERS !== "undefined" ? OAUTH_PROVIDERS : []).map((p) => p.toLowerCase());

  function showSocialButtons(show) {
    const buttons = [...document.querySelectorAll(".social-button")];
    const shown = buttons.filter((button) => !button.classList.toggle("hidden", !providers.includes(button.dataset.provider.toLowerCase())));
    const any = show && shown.length > 0;
    $("social-divider").classList.toggle("hidden", !any);
    $("social-buttons").classList.toggle("hidden", !any);
  }

  document.querySelectorAll(".social-button").forEach((button) => {
    button.addEventListener("click", async () => {
      clearMessage();
      if (!client) return;
      localStorage.setItem("ts-remember", rememberMe.checked ? "1" : "0");
      const { error } = await client.auth.signInWithOAuth({
        provider: button.dataset.provider.toLowerCase(),
        options: { redirectTo: new URL("../dashboard/dashboard.html", location.href).href }
      });
      if (error) showMessage(friendlyError(error, `${button.dataset.provider} sign-in failed.`));
    });
  });

  // ==========================================
  // SESSION CHECK
  // ==========================================

  async function checkSession() {
    if (!client) return showMessage("TripSync couldn't load its sign-in service. Refresh the page and try again.");
    const linkError = AUTH_LINK.get("error_description");
    if (linkError) return showMessage(`${linkError.replace(/\+/g, " ")}. Please try again.`);
    const { data } = await client.auth.getSession();
    if (data.session) location.replace("../dashboard/dashboard.html");
  }

  if (pendingEmail) openVerify(pendingEmail);
  else setMode("login");
  checkSession();
});