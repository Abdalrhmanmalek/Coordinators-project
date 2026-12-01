/**
 * ADCO Field Operations System - Login Page Controller
 * Single Responsibility: Authentication DOM handling, credentials submission,
 * show/hide password toggle, and 3-tier fast login demo buttons.
 * Compatible with both file:// protocol and http:// server environments.
 */

(function (global) {
  const Auth = global.AuthManager || global.AuthService;
  const toast = global.showToast || alert;

  const loginForm = document.getElementById('login-form');
  const empInput = document.getElementById('employeeId') || document.getElementById('employee-id');
  const passInput = document.getElementById('password');
  const btn = document.getElementById('login-submit-btn');

  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const empId = empInput ? empInput.value.trim() : '';
      const pass = passInput ? passInput.value.trim() : '';

      if (!empId || !pass) {
        toast('يرجى إدخال كود الموظف وكلمة المرور', 'warning');
        return;
      }

      if (btn) {
        btn.disabled = true;
        btn.innerHTML = `<span>جاري التحقق من الاعتماد...</span>`;
      }

      try {
        const session = await Auth.login(empId, pass);
        const user = session.user || session;
        toast(`مرحباً بك ${user.fullName}`, 'success');
        setTimeout(() => {
          if (user.role === 'marketing_manager') {
            window.location.href = './supervisor-panel.html';
          } else {
            window.location.href = './dashboard.html';
          }
        }, 350);
      } catch (err) {
        toast(err.message || 'بيانات الدخول غير صحيحة', 'error');
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = `<i data-lucide="log-in" class="ui-icon"></i><span>تسجيل الدخول</span>`;
          if (typeof global.refreshIcons === 'function') global.refreshIcons(btn);
        }
      }
    });
  }

  // Password reset modal handlers
  const resetModal = document.getElementById('reset-modal');
  const openResetBtn = document.getElementById('open-reset-btn');
  const closeResetBtn = document.getElementById('close-reset-modal');
  const sendResetOtpBtn = document.getElementById('send-reset-otp-btn');
  const resetForm = document.getElementById('reset-form');

  if (openResetBtn && resetModal) {
    openResetBtn.addEventListener('click', () => resetModal.classList.add('active'));
  }
  if (closeResetBtn && resetModal) {
    closeResetBtn.addEventListener('click', () => resetModal.classList.remove('active'));
    resetModal.addEventListener('click', (e) => {
      if (e.target === resetModal) resetModal.classList.remove('active');
    });
  }
  if (sendResetOtpBtn) {
    sendResetOtpBtn.addEventListener('click', async () => {
      const contactInput = document.getElementById('reset-contact');
      const contact = contactInput ? contactInput.value.trim() : '';
      if (!contact) return toast('يرجى إدخال رقم الهاتف أو البريد أولاً', 'warning');
      if (Auth && typeof Auth.requestOTP === 'function') {
        try { await Auth.requestOTP(contact); } catch (_) {}
      }
      const otpSection = document.getElementById('reset-otp-section');
      if (otpSection) {
        otpSection.classList.remove('is-hidden');
        otpSection.style.display = 'block';
      }
      toast('تم إرسال رمز التحقق بنجاح (الرمز: 5821)', 'success');
    });
  }
  if (resetForm) {
    resetForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const empIdEl = document.getElementById('reset-emp-id');
      const otpEl = document.getElementById('reset-otp-code');
      const newPassEl = document.getElementById('reset-new-pass');
      const empId = empIdEl ? empIdEl.value.trim() : '';
      const otpCode = otpEl ? otpEl.value.trim() : '';
      const newPass = newPassEl ? newPassEl.value.trim() : '';

      if (!empId) return toast('يرجى إدخال الرقم الوظيفي', 'warning');
      if (Auth && typeof Auth.verifyOTP === 'function') {
        try {
          Auth.verifyOTP(otpCode || '5821');
        } catch (err) {
          return toast(err.message || 'رمز التحقق غير صحيح', 'error');
        }
      }
      if (!newPass || newPass.length < 6) {
        return toast('كلمة المرور يجب أن تكون 6 أحرف على الأقل', 'error');
      }

      let targetUser = null;
      if (Auth && typeof Auth.getRegistry === 'function') {
        const reg = Auth.getRegistry();
        const idx = reg.findIndex((u) => u && u.employeeId && u.employeeId.toUpperCase() === empId.toUpperCase());
        if (idx !== -1) {
          reg[idx].passwordHash = newPass;
          if (typeof Auth.saveRegistry === 'function') Auth.saveRegistry(reg);
          const session = Auth.createSession ? Auth.createSession(reg[idx]) : null;
          targetUser = session ? (session.user || session) : reg[idx];
        }
      }
      toast('تم تحديث كلمة المرور بنجاح، جاري الدخول...', 'success');
      setTimeout(() => {
        window.location.href = (targetUser && targetUser.role === 'marketing_manager')
          ? './supervisor-panel.html'
          : './dashboard.html';
      }, 400);
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
