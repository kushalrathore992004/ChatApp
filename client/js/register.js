document.addEventListener('DOMContentLoaded', () => {
  if (AuthStore.isLoggedIn()) {
    window.location.href = 'chat.html';
    return;
  }

  const form = document.getElementById('registerForm');
  const alertBox = document.getElementById('alertBox');
  const submitBtn = document.getElementById('submitBtn');

  const usernameInput = document.getElementById('username');
  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const confirmPasswordInput = document.getElementById('confirmPassword');

  const usernameError = document.getElementById('usernameError');
  const emailError = document.getElementById('emailError');
  const passwordError = document.getElementById('passwordError');
  const confirmPasswordError = document.getElementById('confirmPasswordError');

  function clearErrors() {
    alertBox.classList.remove('show');
    alertBox.textContent = '';
    [usernameError, emailError, passwordError, confirmPasswordError].forEach((el) => (el.textContent = ''));
  }

  function validate() {
    let valid = true;
    const username = usernameInput.value.trim();

    if (username.length < 3 || username.length > 30) {
      usernameError.textContent = 'Username must be 3-30 characters';
      valid = false;
    } else if (!/^[a-zA-Z0-9_.]+$/.test(username)) {
      usernameError.textContent = 'Only letters, numbers, underscores and dots allowed';
      valid = false;
    }

    if (!emailInput.value.trim() || !/^\S+@\S+\.\S+$/.test(emailInput.value.trim())) {
      emailError.textContent = 'Please enter a valid email address';
      valid = false;
    }

    if (passwordInput.value.length < 6) {
      passwordError.textContent = 'Password must be at least 6 characters';
      valid = false;
    }

    if (confirmPasswordInput.value !== passwordInput.value) {
      confirmPasswordError.textContent = 'Passwords do not match';
      valid = false;
    }

    return valid;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();

    if (!validate()) return;

    submitBtn.classList.add('loading');
    submitBtn.disabled = true;

    try {
      const data = await apiRequest('/auth/register', {
        method: 'POST',
        body: {
          username: usernameInput.value.trim(),
          email: emailInput.value.trim(),
          password: passwordInput.value
        }
      });

      AuthStore.setToken(data.token);
      AuthStore.setUser(data.user);
      window.location.href = 'chat.html';
    } catch (error) {
      alertBox.textContent = error.message || 'Registration failed. Please try again.';
      alertBox.classList.add('show');
    } finally {
      submitBtn.classList.remove('loading');
      submitBtn.disabled = false;
    }
  });
});
