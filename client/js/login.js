document.addEventListener('DOMContentLoaded', () => {
  // If already logged in, skip straight to the chat page
  if (AuthStore.isLoggedIn()) {
    window.location.href = 'chat.html';
    return;
  }

  const form = document.getElementById('loginForm');
  const alertBox = document.getElementById('alertBox');
  const submitBtn = document.getElementById('submitBtn');

  const emailInput = document.getElementById('email');
  const passwordInput = document.getElementById('password');
  const emailError = document.getElementById('emailError');
  const passwordError = document.getElementById('passwordError');

  function clearErrors() {
    alertBox.classList.remove('show');
    alertBox.textContent = '';
    emailError.textContent = '';
    passwordError.textContent = '';
  }

  function validate() {
    let valid = true;
    if (!emailInput.value.trim() || !/^\S+@\S+\.\S+$/.test(emailInput.value.trim())) {
      emailError.textContent = 'Please enter a valid email address';
      valid = false;
    }
    if (!passwordInput.value) {
      passwordError.textContent = 'Password is required';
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
      const data = await apiRequest('/auth/login', {
        method: 'POST',
        body: { email: emailInput.value.trim(), password: passwordInput.value }
      });

      AuthStore.setToken(data.token);
      AuthStore.setUser(data.user);
      window.location.href = 'chat.html';
    } catch (error) {
      alertBox.textContent = error.message || 'Login failed. Please check your credentials.';
      alertBox.classList.add('show');
    } finally {
      submitBtn.classList.remove('loading');
      submitBtn.disabled = false;
    }
  });
});
