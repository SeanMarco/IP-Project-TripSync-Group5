document.addEventListener("DOMContentLoaded", () => {
  "use strict";

  // ==========================================
  // TRIPSYNC - SUPABASE AUTHENTICATION
  // ==========================================

  const $ = (id) => document.getElementById(id);

  const loginForm = $("login-form");
  const signupForm = $("signup-form");
  const loginTab = $("login-tab");
  const signupTab = $("signup-tab");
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

  let isSubmitting = false;

  const verifyForm = $("verify-form");
  const verifyCode = $("verify-code");
  const resendButton = $("resend-code");
  let pendingEmail = "";
  let resendTimer = null;

  // ==========================================
  // MESSAGES
  // ==========================================

  function showMessage(message, type = "error") {
    if (!formMessage) return;

    formMessage.textContent = message;
    formMessage.className = `form-message ${type}`;
    formMessage.style.display = "block";
  }

  function clearMessage() {
    if (!formMessage) return;

    formMessage.textContent = "";
    formMessage.className = "form-message";
    formMessage.style.display = "";
  }

  // ==========================================
  // AUTH TAB SWITCHING
  // ==========================================

  function setMode(mode) {
    const isLogin = mode === "login";

    loginForm.classList.toggle("hidden", !isLogin);
    signupForm.classList.toggle("hidden", isLogin);
    verifyForm.classList.add("hidden");

    loginTab.classList.toggle("active", isLogin);
    signupTab.classList.toggle("active", !isLogin);
    loginTab.parentElement.classList.toggle("signup-active", !isLogin);

    const shownForm = isLogin ? loginForm : signupForm;
    shownForm.classList.remove("form-enter");
    void shownForm.offsetWidth;
    shownForm.classList.add("form-enter");

    if (authSubtitle) {
      authSubtitle.innerHTML = isLogin
        ? 'Log in to your account or create a new one<br class="desktop-break"> to start your next adventure.'
        : 'Create your account and get ready for<br class="desktop-break"> your next adventure.';
    }

    if (switchPrompt) {
      switchPrompt.replaceChildren();

      switchPrompt.append(
        document.createTextNode(
          isLogin
            ? "Don't have an account? "
            : "Already have an account? "
        )
      );

      const switchButton = document.createElement("button");
      switchButton.type = "button";
      switchButton.id = "switch-auth";
      switchButton.textContent = isLogin ? "Sign Up" : "Log In";

      switchButton.addEventListener("click", () => {
        setMode(isLogin ? "signup" : "login");
      });

      switchPrompt.appendChild(switchButton);
    }

    clearMessage();
  }

  loginTab.addEventListener("click", () => setMode("login"));
  signupTab.addEventListener("click", () => setMode("signup"));

  if ($("switch-auth")) {
    $("switch-auth").addEventListener("click", () => {
      setMode(loginForm.classList.contains("hidden") ? "login" : "signup");
    });
  }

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
  // PASSWORD VISIBILITY
  // ==========================================

  document.querySelectorAll(".toggle-password").forEach((button) => {
    button.addEventListener("click", () => {
      const field = $(button.dataset.target);
      if (!field) return;

      const show = field.type === "password";
      field.type = show ? "text" : "password";

      button.innerHTML = show
        ? '<i class="fa-regular fa-eye-slash"></i>'
        : '<i class="fa-regular fa-eye"></i>';

      button.setAttribute(
        "aria-label",
        show ? "Hide password" : "Show password"
      );
    });
  });

  // ==========================================
  // VALIDATION
  // ==========================================

  function validEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function passwordStrength(password) {
    let score = 0;

    if (password.length >= 8) score++;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
    if (/\d/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;

    return score;
  }

  function setLoading(button, loading, loadingText, normalText) {
    if (!button) return;

    button.disabled = loading;
    button.setAttribute("aria-busy", String(loading));

    const span = button.querySelector("span");
    if (span) {
      span.textContent = loading ? loadingText : normalText;
    }
  }

  function getSupabaseClient() {
    if (
      typeof supabaseClient === "undefined" ||
      !supabaseClient?.auth
    ) {
      throw new Error(
        "Supabase is not configured. Check supabase-config.js and the script order in index.html."
      );
    }

    return supabaseClient;
  }

  // ==========================================
  // PASSWORD STRENGTH
  // ==========================================

  if (signupPassword) {
    signupPassword.addEventListener("input", () => {
      const password = signupPassword.value;
      const score = passwordStrength(password);

      const labels = [
        "Use at least 8 characters",
        "Weak password",
        "Fair password",
        "Good password",
        "Strong password"
      ];

      const colors = [
        "",
        "#E53E3E",
        "#F6A623",
        "#39BAF3",
        "#0EA974"
      ];

      if (strengthBar) {
        strengthBar.style.width =
          password.length === 0 ? "0%" : `${score * 25}%`;
        strengthBar.style.backgroundColor = colors[score];
      }

      if (strengthText) {
        strengthText.textContent =
          labels[password.length === 0 ? 0 : score];
      }
    });
  }

  // ==========================================
  // EMAIL VERIFICATION HELPERS
  // ==========================================

  function startResendCooldown(seconds = 60) {
    clearInterval(resendTimer);
    let left = seconds;
    resendButton.disabled = true;
    resendButton.textContent = `Resend code (${left}s)`;

    resendTimer = setInterval(() => {
      left--;
      if (left <= 0) {
        clearInterval(resendTimer);
        resendButton.disabled = false;
        resendButton.textContent = "Resend code";
      } else {
        resendButton.textContent = `Resend code (${left}s)`;
      }
    }, 1000);
  }

  function showVerifyStep(email) {
    pendingEmail = email;
    loginForm.classList.add("hidden");
    signupForm.classList.add("hidden");
    verifyForm.classList.remove("hidden");
    verifyCode.value = "";
    verifyCode.focus();

    if (authSubtitle) {
      authSubtitle.textContent = `Enter the 6-digit code we sent to ${email}.`;
    }

    startResendCooldown();
  }

  function backToLogin(email, message) {
    signupForm.reset();

    if (strengthBar) strengthBar.style.width = "0%";
    if (strengthText) strengthText.textContent = "Use at least 8 characters";

    setMode("login");
    loginEmail.value = email;
    loginPassword.value = "";
    showMessage(message, "success");
  }

  // ==========================================
  // SIGN UP
  // ==========================================

  signupForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (isSubmitting) return;

    clearMessage();

    const firstName = firstNameInput.value.trim();
    const lastName = lastNameInput.value.trim();
    const email = signupEmail.value.trim();
    const password = signupPassword.value;
    const confirmation = confirmPassword.value;

    if (!firstName || !lastName || !email || !password || !confirmation) {
      showMessage("Please fill in all required fields.");
      return;
    }

    if (!validEmail(email)) {
      showMessage("Please enter a valid email address.");
      signupEmail.focus();
      return;
    }

    if (password.length < 8) {
      showMessage("Your password must contain at least 8 characters.");
      signupPassword.focus();
      return;
    }

    if (passwordStrength(password) < 3) {
      showMessage(
        "Please choose a stronger password using uppercase and lowercase letters, numbers, or symbols."
      );
      signupPassword.focus();
      return;
    }

    if (password !== confirmation) {
      showMessage("Your passwords do not match.");
      confirmPassword.focus();
      return;
    }

    if (!acceptTerms.checked) {
      showMessage("Please accept the Terms of Service and Privacy Policy.");
      return;
    }

    const button = signupForm.querySelector('button[type="submit"]');

    isSubmitting = true;
    setLoading(button, true, "Creating account...", "Create Account");

    try {
      const client = getSupabaseClient();

      const { data, error } = await client.auth.signUp({
        email,
        password,
        options: {
          data: {
            first_name: firstName,
            last_name: lastName
          }
        }
      });

      if (error) {
        console.error("Signup error:", error.message, error.status);
        throw error;
      }

      if (!data.user) {
        throw new Error("The account could not be created. Please try again.");
      }

      // Supabase returns a user with no identities when the email is already registered.
      if (data.user.identities && data.user.identities.length === 0) {
        showMessage("This email is already registered. Try logging in instead.");
        return;
      }

      // Confirm email OFF: a session comes back immediately, no code needed.
      if (data.session) {
        await client.auth.signOut();
        backToLogin(email, "Account created successfully! You can now log in.");
        return;
      }

      // Confirm email ON: no session until the emailed code is verified.
      showVerifyStep(email);
      showMessage("We sent a 6-digit code to your email.", "success");
    } catch (error) {
      console.error("Signup failed:", error);

      const message = error.message || "Unable to create your account.";

      if (message.toLowerCase().includes("email signups are disabled")) {
        showMessage(
          "Email signups are disabled in Supabase. Enable the Email provider and allow new users to sign up in your project settings."
        );
      } else if (
        message.toLowerCase().includes("database error saving new user")
      ) {
        showMessage(
          "Supabase could not save the new user. Check your Auth and database logs for a trigger or database error."
        );
      } else {
        showMessage(message);
      }
    } finally {
      isSubmitting = false;
      setLoading(button, false, "Creating account...", "Create Account");
    }
  });

  // ==========================================
  // VERIFY EMAIL CODE
  // ==========================================

  verifyForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (isSubmitting) return;

    clearMessage();

    const token = verifyCode.value.replace(/\s/g, "");

    if (!/^\d{6,10}$/.test(token)) {
      showMessage("Enter the code from your email.");
      verifyCode.focus();
      return;
    }

    const button = verifyForm.querySelector('button[type="submit"]');

    isSubmitting = true;
    setLoading(button, true, "Verifying...", "Verify Email");

    try {
      const client = getSupabaseClient();

      const { error } = await client.auth.verifyOtp({
        email: pendingEmail,
        token,
        type: "signup"
      });

      if (error) throw error;

      // End the verification session so the user logs in manually,
      // same as the original sign-up flow.
      await client.auth.signOut();

      backToLogin(pendingEmail, "Email verified! You can now log in.");
    } catch (error) {
      console.error("Verification failed:", error);

      const message = (error.message || "").toLowerCase();

      if (message.includes("expired") || message.includes("invalid")) {
        showMessage("That code is invalid or has expired. Request a new one.");
      } else {
        showMessage(error.message || "Couldn't verify your email. Try again.");
      }
    } finally {
      isSubmitting = false;
      setLoading(button, false, "Verifying...", "Verify Email");
    }
  });

  resendButton.addEventListener("click", async () => {
    if (!pendingEmail) return;

    clearMessage();
    resendButton.disabled = true;

    try {
      const client = getSupabaseClient();

      const { error } = await client.auth.resend({
        type: "signup",
        email: pendingEmail
      });

      if (error) throw error;

      showMessage("A new code is on its way.", "success");
      startResendCooldown();
    } catch (error) {
      console.error("Resend failed:", error);
      showMessage(error.message || "Couldn't resend the code. Try again soon.");
      resendButton.disabled = false;
    }
  });

  // ==========================================
  // LOGIN
  // ==========================================

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (isSubmitting) return;

    clearMessage();

    const email = loginEmail.value.trim();
    const password = loginPassword.value;

    if (!email || !password) {
      showMessage("Please enter your email and password.");
      return;
    }

    if (!validEmail(email)) {
      showMessage("Please enter a valid email address.");
      loginEmail.focus();
      return;
    }

    const button = loginForm.querySelector('button[type="submit"]');

    isSubmitting = true;
    setLoading(button, true, "Logging in...", "Log In");

    try {
      const client = getSupabaseClient();

      const { data, error } = await client.auth.signInWithPassword({
        email,
        password
      });

      if (error) throw error;

      if (!data.user) {
        throw new Error("Login failed. Please try again.");
      }

      showMessage("Login successful! Welcome back.", "success");
      setTimeout(() => {
        window.location.href = "../dashboard/dashboard.html";
      }, 500);

    } catch (error) {
      console.error("Login failed:", error);

      if (
        error.message?.toLowerCase().includes("email not confirmed")
      ) {
        try {
          await getSupabaseClient().auth.resend({ type: "signup", email });
        } catch (resendError) {
          console.warn("Could not resend code:", resendError.message);
        }

        showVerifyStep(email);
        showMessage(
          "Your email isn't verified yet. We sent you a new code.",
          "success"
        );
      } else {
        showMessage(error.message || "Unable to log in. Please try again.");
      }
    } finally {
      isSubmitting = false;
      setLoading(button, false, "Logging in...", "Log In");
    }
  });

  // ==========================================
  // FORGOT PASSWORD
  // ==========================================

  const forgotPassword = $("forgot-password");

  if (forgotPassword) {
    forgotPassword.addEventListener("click", async (event) => {
      event.preventDefault();
      clearMessage();

      const email = loginEmail.value.trim();

      if (!email || !validEmail(email)) {
        showMessage("Enter a valid email address in the Login form first.");
        loginEmail.focus();
        return;
      }

      try {
        const client = getSupabaseClient();

        const { error } = await client.auth.resetPasswordForEmail(email, {
          redirectTo: new URL("reset-password.html", window.location.href).href
        });

        if (error) throw error;

        showMessage(
          "If an account exists for that email, a password reset link will be sent.",
          "success"
        );
      } catch (error) {
        console.error("Password reset error:", error);
        showMessage(error.message || "Unable to request a password reset.");
      }
    });
  }

  // ==========================================
  // SOCIAL LOGIN
  // ==========================================

  document.querySelectorAll(".social-button").forEach((button) => {
    button.addEventListener("click", async () => {
      clearMessage();

      const providerName = button.dataset.provider;

      if (providerName === "Apple") {
        showMessage(
          "Apple sign-in is not configured yet. Please use email and password."
        );
        return;
      }

      const providers = {
        Google: "google",
        Facebook: "facebook"
      };

      const provider = providers[providerName];

      if (!provider) {
        showMessage("This sign-in provider is not supported.");
        return;
      }

      try {
        const client = getSupabaseClient();

        const { error } = await client.auth.signInWithOAuth({
          provider,
          options: {
            redirectTo: `${window.location.origin}/index/index.html`
          }
        });

        if (error) throw error;
      } catch (error) {
        console.error(`${providerName} sign-in error:`, error);

        showMessage(
          error.message ||
            `${providerName} sign-in failed. Check your Supabase provider settings.`
        );
      }
    });
  });

  // ==========================================
  // TERMS AND PRIVACY PLACEHOLDERS
  // ==========================================

  const termsLink = $("terms-link");
  const privacyLink = $("privacy-link");

  if (termsLink) {
    termsLink.addEventListener("click", (event) => {
      event.preventDefault();
      showMessage("The Terms of Service page has not been added yet.", "error");
    });
  }

  if (privacyLink) {
    privacyLink.addEventListener("click", (event) => {
      event.preventDefault();
      showMessage("The Privacy Policy page has not been added yet.", "error");
    });
  }

  // ==========================================
  // SESSION CHECK
  // ==========================================

  async function checkSession() {
    try {
      const client = getSupabaseClient();
      const { data, error } = await client.auth.getSession();

      if (error) throw error;

      if (data.session) {
        window.location.href = "../dashboard/dashboard.html";
      }
    } catch (error) {
      console.error("Session check error:", error.message);
    }
  }

  // Initial state
  setMode("login");
  checkSession();
});