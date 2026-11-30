const PasswordRules = {
  score(password) {
    let score = 0;
    if (password.length >= 8) score++;
    if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
    if (/\d/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;
    return score;
  },

  problem(password, confirmation) {
    if (password.length < 8) return "Your password must contain at least 8 characters.";
    if (PasswordRules.score(password) < 3) return "Please choose a stronger password using uppercase and lowercase letters, numbers, or symbols.";
    if (password !== confirmation) return "Your passwords do not match.";
    return "";
  },

  meter(input, bar, text) {
    const labels = ["Use at least 8 characters", "Weak password", "Fair password", "Good password", "Strong password"];
    const colors = ["", "#E53E3E", "#F6A623", "#39BAF3", "#0EA974"];
    input.addEventListener("input", () => {
      const score = input.value ? PasswordRules.score(input.value) : 0;
      bar.style.width = input.value ? `${score * 25}%` : "0%";
      bar.style.backgroundColor = colors[score];
      text.textContent = labels[score];
    });
  }
};
