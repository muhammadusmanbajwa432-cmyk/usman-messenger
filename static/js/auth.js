(function () {
  const tabLogin = document.getElementById("tabLogin");
  const tabRegister = document.getElementById("tabRegister");
  const loginFields = document.getElementById("loginFields");
  const registerFields = document.getElementById("registerFields");
  const submitBtn = document.getElementById("authSubmitBtn");
  const errorBox = document.getElementById("authError");
  const form = document.getElementById("authForm");
  const regUsername = document.getElementById("regUsername");
  const usernameHint = document.getElementById("usernameHint");
  const inviteCode = document.getElementById("inviteCode").value.trim();

  let mode = inviteCode ? "register" : "login";
  let usernameTimer = null;

  function setMode(next) {
    mode = next;
    tabLogin.classList.toggle("active", mode === "login");
    tabRegister.classList.toggle("active", mode === "register");
    loginFields.classList.toggle("hidden", mode !== "login");
    registerFields.classList.toggle("hidden", mode !== "register");
    submitBtn.textContent = mode === "login" ? "Sign In" : "Create Account";
    errorBox.classList.add("hidden");
  }

  tabLogin.addEventListener("click", () => setMode("login"));
  tabRegister.addEventListener("click", () => setMode("register"));

  regUsername.addEventListener("input", () => {
    clearTimeout(usernameTimer);
    const val = regUsername.value.trim();
    if (!val) {
      usernameHint.textContent = "Letters, numbers, dots, underscores (3-24 chars).";
      usernameHint.className = "helper-text";
      return;
    }
    usernameHint.textContent = "Checking availability...";
    usernameHint.className = "helper-text";
    usernameTimer = setTimeout(async () => {
      try {
        const res = await fetch("/api/usernames/check?username=" + encodeURIComponent(val));
        const data = await res.json();
        if (data.valid && data.available) {
          usernameHint.textContent = data.normalized + " is available.";
          usernameHint.className = "helper-text ok";
        } else {
          usernameHint.textContent = data.reason || "Username unavailable.";
          usernameHint.className = "helper-text err";
        }
      } catch {
        usernameHint.textContent = "Could not verify username.";
        usernameHint.className = "helper-text";
      }
    }, 260);
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    errorBox.classList.add("hidden");
    submitBtn.disabled = true;

    try {
      const password = document.getElementById("authPassword").value;
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/register";
      const payload =
        mode === "login"
          ? {
              identifier: document.getElementById("loginIdentifier").value.trim(),
              password,
            }
          : {
              displayName: document.getElementById("regDisplayName").value.trim(),
              phone: document.getElementById("regPhone").value.trim(),
              username: regUsername.value.trim(),
              password,
              inviteCode: inviteCode || undefined,
            };

      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "UsmanMessenger",
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Authentication failed.");
      }
      if (data.token) {
        localStorage.setItem("usman_token", data.token);
      }
      window.location.href = "/";
    } catch (err) {
      errorBox.textContent = err.message || "Authentication failed.";
      errorBox.classList.remove("hidden");
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
