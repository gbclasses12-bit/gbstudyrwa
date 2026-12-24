import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
} from 'lucide-react';
import {
  applyThemeToDocument,
  getStoredTheme,
  setRwaSession,
  setStoredTheme,
  type UserTheme,
} from '../utils/storage';
import { useToast } from '../components/Toast';

interface LoginPageProps {
  onLoginSuccess: (token: string) => void;
}

type AuthMode = 'PASSWORD' | 'OTP';
type AuthStep = 'FORM' | 'OTP_VERIFY' | 'REGISTER' | 'RESET_PASSWORD';

function generateDeviceId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `gbstudy_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
}

export function LoginPage({ onLoginSuccess }: LoginPageProps) {
  const { showToast } = useToast();
  const [theme, setTheme] = useState<UserTheme>(() => getStoredTheme());
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  const [mode, setMode] = useState<AuthMode>('PASSWORD');
  const [step, setStep] = useState<AuthStep>('FORM');
  const [useEmail, setUseEmail] = useState(false);

  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otp, setOtp] = useState('');
  const [showOtp, setShowOtp] = useState(false);
  const [maskedTarget, setMaskedTarget] = useState('');
  const [fullName, setFullName] = useState('');
  const [otpRequestId, setOtpRequestId] = useState('');
  const [otpSource, setOtpSource] = useState<'official' | 'legacy'>('legacy');
  const [deviceId, setDeviceId] = useState('');
  const [registrationToken, setRegistrationToken] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [isResetFlow, setIsResetFlow] = useState(false);

  const [resendCooldown, setResendCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);

  useEffect(() => {
    applyThemeToDocument(theme);
    if (theme === 'SYSTEM') {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = (e: MediaQueryListEvent) => {
        document.documentElement.classList.toggle('dark', e.matches);
      };
      mql.addEventListener('change', handler);
      return () => mql.removeEventListener('change', handler);
    }
  }, [theme]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const handleSelectTheme = (next: UserTheme) => {
    setTheme(next);
    setStoredTheme(next);
    setThemeMenuOpen(false);
  };

  const getIdentifier = (): string => {
    if (mode === 'PASSWORD' && useEmail) {
      return email.trim().toLowerCase();
    }
    return phone.replace(/\D/g, '').slice(-10);
  };

  const validateIdentifier = (): string | null => {
    const id = getIdentifier();
    if (mode === 'PASSWORD' && useEmail) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(id)) {
        return 'Enter a valid email address';
      }
      return null;
    }
    if (id.length !== 10) {
      return 'Enter a valid 10-digit mobile number';
    }
    return null;
  };

  const completeLogin = async (
    token: string,
    identifier: string,
    isPaid?: boolean,
    userName?: string | null
  ) => {
    let activeToken = token;
    try {
      const mobileParam = identifier.includes('@') ? '' : identifier;
      const syncRes = await fetch(
        `/api/rwa/get/sync_user?token=${encodeURIComponent(token)}&mobile=${encodeURIComponent(mobileParam)}`,
        { cache: 'no-store' }
      );
      if (syncRes.ok) {
        const syncJson = await syncRes.json().catch(() => null);
        if (syncJson?.token && typeof syncJson.token === 'string') {
          activeToken = syncJson.token;
        }
        const paid = Boolean(
          isPaid || syncJson?.is_paid || syncJson?.isPaid || syncJson?.result?.isPaid
        );
        if (paid) {
          showToast('RWA paid batches synced!', 'success');
        }
      }
    } catch {
      // Proceed with verified token
    }

    setPassword('');
    setNewPassword('');
    setOtp('');
    setRwaSession(activeToken, identifier, userName);
    showToast('Login Successful!', 'success');
    onLoginSuccess(activeToken);
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    const idErr = validateIdentifier();
    if (idErr) {
      setInlineError(idErr);
      showToast(idErr, 'error');
      return;
    }
    if (!password) {
      const msg = 'Enter your password';
      setInlineError(msg);
      showToast(msg, 'error');
      return;
    }

    const identifier = getIdentifier();
    setLoading(true);
    try {
      const devId = deviceId || generateDeviceId();
      setDeviceId(devId);
      const res = await fetch('/api/rwa/auth-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier,
          password,
          deviceId: devId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (data?.deviceId) setDeviceId(String(data.deviceId));

      if (res.ok && data?.success && data?.token) {
        const userName = typeof data?.user?.name === 'string' ? data.user.name : null;
        await completeLogin(
          String(data.token),
          String(data?.user?.phone || data?.user?.email || identifier),
          Boolean(data?.user?.isPaid),
          userName
        );
        return;
      }

      // Smoothly transition to OTP step if RWA requires password-expired / OTP check
      if (data?.otp?.otpRequestId) {
        setOtpRequestId(String(data.otp.otpRequestId));
        setOtpSource('official');
        setIsResetFlow(data?.next === 'password_expired');
        setMaskedTarget(String(data.otp.maskedPhone || identifier));
        setResendCooldown(Number(data.otp.resendAfterSec) || 30);
        setOtp('');
        setStep('OTP_VERIFY');
        showToast(
          data.message || 'Verification OTP sent to your registered mobile number.',
          'info'
        );
        return;
      }

      const msg = data?.message || 'Incorrect mobile/email or password.';
      setInlineError(msg);
      showToast(msg, 'error');
    } catch {
      const msg = 'Unable to connect to RWA server. Please try again.';
      setInlineError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async (e?: React.FormEvent, forReset = false) => {
    if (e) e.preventDefault();
    setInlineError(null);
    const idErr = validateIdentifier();
    if (idErr) {
      setInlineError(idErr);
      showToast(idErr, 'error');
      return;
    }

    const identifier = getIdentifier();
    setLoading(true);
    try {
      const devId = deviceId || generateDeviceId();
      setDeviceId(devId);

      if (forReset || identifier.includes('@')) {
        const endpoint = forReset ? '/api/rwa/auth-password-forgot' : '/api/rwa/auth-otp-send';
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ identifier, deviceId: devId }),
        });
        const data = await res.json().catch(() => null);
        const reqId = data?.otpRequestId || data?.otp?.otpRequestId;
        if (res.ok && data?.success && reqId) {
          setOtpRequestId(String(reqId));
          setOtpSource('official');
          setIsResetFlow(forReset);
          if (data.deviceId) setDeviceId(String(data.deviceId));
          setMaskedTarget(
            String(data.maskedPhone || data.otp?.maskedPhone || identifier)
          );
          setResendCooldown(
            Number(data.resendAfterSec || data.otp?.resendAfterSec) || 30
          );
          setOtp('');
          setStep('OTP_VERIFY');
          showToast(
            forReset
              ? 'Password reset OTP sent to your registered mobile!'
              : 'OTP sent successfully!',
            'success'
          );
          return;
        }
        const msg = data?.message || 'Could not send OTP. Please try again.';
        setInlineError(msg);
        showToast(msg, 'error');
        return;
      }

      // Standard mobile OTP via RWA sync endpoint (returns token directly compatible with courses)
      const res = await fetch(
        `/api/rwa/get/sendotp?phone=${encodeURIComponent(identifier)}&device_id=${encodeURIComponent(devId)}`,
        { cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);

      const errMsg =
        typeof data?.msg === 'string'
          ? data.msg
          : data?.msg?.message || data?.message || 'Could not send OTP.';

      if (res.ok && (data?.status === 200 || data?.success) && data?.otpRequestId) {
        setOtpRequestId(String(data.otpRequestId));
        setOtpSource('legacy');
        setIsResetFlow(false);
        if (data.deviceId) setDeviceId(String(data.deviceId));
        setMaskedTarget(String(data.maskedPhone || `+91 ${identifier}`));
        setOtp('');
        setStep('OTP_VERIFY');
        setResendCooldown(Number(data.resendAfterSec) || 30);
        showToast(data.msg || 'OTP sent to your registered mobile number', 'success');
      } else {
        setInlineError(errMsg);
        showToast(errMsg, 'error');
      }
    } catch {
      const msg = 'Network error while sending OTP. Please retry.';
      setInlineError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    const identifier = getIdentifier();
    const cleanedOtp = otp.trim();
    if (!/^\d{4,8}$/.test(cleanedOtp)) {
      const msg = 'Enter the valid OTP received on your mobile';
      setInlineError(msg);
      showToast(msg, 'error');
      return;
    }

    setLoading(true);
    try {
      const devId = deviceId || generateDeviceId();
      if (otpSource === 'official') {
        const res = await fetch('/api/rwa/auth-otp-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            otpRequestId,
            code: cleanedOtp,
            deviceId: devId,
          }),
        });
        const data = await res.json().catch(() => null);

        if (data?.resetToken && isResetFlow) {
          setResetToken(String(data.resetToken));
          setNewPassword('');
          setStep('RESET_PASSWORD');
          showToast('OTP verified! Set a new password for your RWA account.', 'success');
          return;
        }
        if (data?.requiresRegistration && data?.registrationToken) {
          setRegistrationToken(String(data.registrationToken));
          setStep('REGISTER');
          showToast('Enter your name to complete your RWA registration.', 'info');
          return;
        }
        if (res.ok && data?.success && data?.token) {
          await completeLogin(
            String(data.token),
            identifier,
            Boolean(data?.isPaid || data?.user?.isPaid),
            typeof data?.user?.name === 'string' ? data.user.name : null
          );
          return;
        }
        const msg = data?.message || 'Invalid OTP. Please try again.';
        setInlineError(msg);
        showToast(msg, 'error');
        return;
      }

      const res = await fetch(
        `/api/rwa/get/otpverify?useremail=${encodeURIComponent(identifier)}&otp=${encodeURIComponent(cleanedOtp)}&otpRequestId=${encodeURIComponent(otpRequestId)}&device_id=${encodeURIComponent(devId)}`,
        { cache: 'no-store' }
      );
      const data = await res.json().catch(() => null);

      if (data?.requiresRegistration && data?.registrationToken) {
        setRegistrationToken(String(data.registrationToken));
        setStep('REGISTER');
        showToast('Enter your name to complete your RWA registration.', 'info');
        return;
      }

      const token: string | undefined =
        data?.user?.token || data?.data?.token || data?.token;

      if ((data?.status === 200 || data?.success) && token) {
        await completeLogin(
          token,
          identifier,
          Boolean(data?.isPaid || data?.user?.isPaid),
          typeof data?.user?.name === 'string' ? data.user.name : null
        );
      } else {
        const msg =
          typeof data?.msg === 'string'
            ? data.msg
            : data?.msg?.message || data?.message || 'Invalid OTP. Please try again.';
        setInlineError(msg);
        showToast(msg, 'error');
      }
    } catch {
      const msg = 'Verification failed. Please check your connection.';
      setInlineError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    if (newPassword.length < 6) {
      const msg = 'Password must be at least 6 characters long';
      setInlineError(msg);
      showToast(msg, 'error');
      return;
    }

    const identifier = getIdentifier();
    setLoading(true);
    try {
      const devId = deviceId || generateDeviceId();
      const res = await fetch('/api/rwa/auth-password-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetToken,
          newPassword,
          deviceId: devId,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        if (data.token) {
          await completeLogin(String(data.token), identifier, false);
          return;
        }
        setPassword('');
        setNewPassword('');
        setStep('FORM');
        setMode('PASSWORD');
        setIsResetFlow(false);
        showToast('Password updated! Please sign in with your new password.', 'success');
      } else {
        const msg = data?.message || 'Could not update password.';
        setInlineError(msg);
        showToast(msg, 'error');
      }
    } catch {
      const msg = 'Network error while updating password.';
      setInlineError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setInlineError(null);
    const cleaned = phone.replace(/\D/g, '').slice(-10);
    if (fullName.trim().length < 2) {
      const msg = 'Enter your full name';
      setInlineError(msg);
      showToast(msg, 'error');
      return;
    }

    setLoading(true);
    try {
      const devId = deviceId || generateDeviceId();
      const res = await fetch('/api/rwa/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'register',
          registrationToken,
          name: fullName.trim(),
          phone: cleaned,
          deviceId: devId,
        }),
      });
      const data = await res.json().catch(() => null);
      const token: string | undefined = data?.user?.token || data?.data?.token || data?.token;

      if (data?.success && token) {
        await completeLogin(token, cleaned, false, fullName.trim());
      } else {
        const msg = data?.msg || data?.message || 'Registration failed.';
        setInlineError(msg);
        showToast(msg, 'error');
      }
    } catch {
      const msg = 'Registration failed. Please try again.';
      setInlineError(msg);
      showToast(msg, 'error');
    } finally {
      setLoading(false);
    }
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setStep('FORM');
    setInlineError(null);
    setIsResetFlow(false);
  };

  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-hidden bg-background text-foreground">
      {/* Subtle Ambient Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute left-1/2 top-[-140px] h-[360px] w-[620px] -translate-x-1/2 rounded-full bg-[#5a4bda]/10 blur-[100px] dark:bg-[#29ff94]/10" />
        <div className="absolute bottom-[-120px] right-[-80px] h-[280px] w-[420px] rounded-full bg-[#7567ee]/10 blur-[90px] dark:bg-[#5a4bda]/15" />
      </div>

      {/* Top Minimalist Header */}
      <header className="flex h-14 w-full items-center justify-end border-b bg-background/80 px-4 backdrop-blur sm:px-6">
        <div ref={themeMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setThemeMenuOpen((prev) => !prev)}
            className="cursor-pointer rounded-md p-2 text-foreground transition hover:bg-muted"
            aria-label="Theme"
          >
            {theme === 'LIGHT' ? (
              <Sun className="h-5 w-5" />
            ) : (
              <Moon className="h-5 w-5" />
            )}
          </button>

          {themeMenuOpen && (
            <div className="dropdown-animate-in absolute right-0 top-11 z-50 w-52 overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
              <button
                type="button"
                onClick={() => handleSelectTheme('LIGHT')}
                className={`flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                  theme === 'LIGHT' ? 'bg-accent font-medium' : ''
                }`}
              >
                <Sun className="h-4 w-4" />
                <span>Light</span>
              </button>
              <div className="-mx-1 my-1 h-px bg-muted" />
              <button
                type="button"
                onClick={() => handleSelectTheme('DARK')}
                className={`flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                  theme === 'DARK' ? 'bg-accent font-medium' : ''
                }`}
              >
                <Moon className="h-4 w-4" />
                <span>Dark</span>
              </button>
              <div className="-mx-1 my-1 h-px bg-muted" />
              <button
                type="button"
                onClick={() => handleSelectTheme('SYSTEM')}
                className={`flex w-full cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                  theme === 'SYSTEM' ? 'bg-accent font-medium' : ''
                }`}
              >
                <Laptop className="h-4 w-4" />
                <span>System</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Centered Stylish Login Card */}
      <main className="flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-[440px] rounded-2xl border bg-background/95 p-6 shadow-xl shadow-black/5 backdrop-blur sm:p-8 dark:shadow-black/30">
          <div className="flex flex-col items-center text-center">
            <div className="h-16 w-16 overflow-hidden rounded-2xl border border-[#5a4bda]/15 bg-background shadow-md shadow-[#5a4bda]/10">
              <img
                src="/assets/aistudio/gb-study-icon_5c58945d.png"
                alt="GB STUDY"
                className="h-full w-full object-cover"
              />
            </div>

            <h1 className="mt-5 text-2xl font-bold tracking-tight text-foreground">
              Welcome to GB STUDY
            </h1>
            <p className="mt-2 max-w-[340px] text-sm leading-relaxed text-muted-foreground">
              Sign in with your RWA mobile number, email &amp; password, or OTP to unlock
              Batches, Live &amp; Recorded Lectures, Notes PDFs &amp; DPPs.
            </p>
          </div>

          {/* Segmented Password / OTP Switcher */}
          {step === 'FORM' && (
            <div className="mt-6 grid grid-cols-2 gap-1 rounded-xl border bg-muted/40 p-1">
              <button
                type="button"
                onClick={() => switchMode('PASSWORD')}
                className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                  mode === 'PASSWORD'
                    ? 'bg-background text-[#5a4bda] shadow-sm dark:text-[#29ff94]'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Password</span>
              </button>
              <button
                type="button"
                onClick={() => switchMode('OTP')}
                className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                  mode === 'OTP'
                    ? 'bg-background text-[#5a4bda] shadow-sm dark:text-[#29ff94]'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>OTP Login</span>
              </button>
            </div>
          )}

          {inlineError && (
            <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs font-medium text-red-600 dark:text-red-400">
              {inlineError}
            </div>
          )}

          {/* Mode: Password Login */}
          {step === 'FORM' && mode === 'PASSWORD' && (
            <form onSubmit={handlePasswordLogin} className="mt-5 space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor={useEmail ? 'rwa-email' : 'rwa-phone'}
                    className="text-xs font-semibold text-foreground"
                  >
                    {useEmail ? 'Email Address' : 'Mobile Number'}
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setUseEmail((prev) => !prev);
                      setInlineError(null);
                    }}
                    className="cursor-pointer text-xs font-medium text-[#5a4bda] hover:underline dark:text-[#29ff94]"
                  >
                    {useEmail ? 'Use Mobile instead' : 'Use Email instead'}
                  </button>
                </div>

                {useEmail ? (
                  <div className="flex items-center overflow-hidden rounded-xl border bg-background focus-within:ring-2 focus-within:ring-[#5a4bda]">
                    <span className="flex items-center border-r bg-muted/40 px-3.5 py-3 text-muted-foreground">
                      <Mail className="h-4 w-4" />
                    </span>
                    <input
                      id="rwa-email"
                      type="email"
                      autoComplete="email"
                      autoFocus
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter registered email address"
                      className="w-full bg-transparent px-3.5 py-3 text-sm text-foreground outline-none placeholder:text-muted-foreground"
                    />
                  </div>
                ) : (
                  <div className="flex overflow-hidden rounded-xl border bg-background focus-within:ring-2 focus-within:ring-[#5a4bda]">
                    <span className="flex items-center border-r bg-muted/40 px-3.5 text-sm font-semibold text-foreground">
                      +91
                    </span>
                    <input
                      id="rwa-phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel"
                      maxLength={10}
                      autoFocus
                      value={phone}
                      onChange={(e) =>
                        setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                      }
                      placeholder="Enter 10-digit mobile number"
                      className="w-full bg-transparent px-3.5 py-3 text-sm text-foreground outline-none placeholder:text-muted-foreground"
                    />
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="rwa-password"
                    className="text-xs font-semibold text-foreground"
                  >
                    Password
                  </label>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void handleSendOtp(undefined, true)}
                    className="cursor-pointer text-xs font-medium text-[#5a4bda] hover:underline disabled:opacity-60 dark:text-[#29ff94]"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative flex items-center overflow-hidden rounded-xl border bg-background focus-within:ring-2 focus-within:ring-[#5a4bda]">
                  <input
                    id="rwa-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full bg-transparent px-3.5 py-3 pr-10 text-sm text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 cursor-pointer text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#5a4bda] px-4 text-sm font-semibold text-white shadow-md shadow-[#5a4bda]/25 transition hover:bg-[#493ac7] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <span>Sign In</span>
                )}
              </button>
            </form>
          )}

          {/* Mode: OTP Login */}
          {step === 'FORM' && mode === 'OTP' && (
            <form onSubmit={(e) => void handleSendOtp(e, false)} className="mt-5 space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="rwa-otp-phone"
                    className="text-xs font-semibold text-foreground"
                  >
                    Mobile Number
                  </label>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#5a4bda] dark:text-[#29ff94]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Instant SMS OTP
                  </span>
                </div>
                <div className="flex overflow-hidden rounded-xl border bg-background focus-within:ring-2 focus-within:ring-[#5a4bda]">
                  <span className="flex items-center border-r bg-muted/40 px-3.5 text-sm font-semibold text-foreground">
                    +91
                  </span>
                  <input
                    id="rwa-otp-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    maxLength={10}
                    autoFocus
                    value={phone}
                    onChange={(e) =>
                      setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))
                    }
                    placeholder="Enter 10-digit mobile number"
                    className="w-full bg-transparent px-3.5 py-3 text-sm text-foreground outline-none placeholder:text-muted-foreground"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#5a4bda] px-4 text-sm font-semibold text-white shadow-md shadow-[#5a4bda]/25 transition hover:bg-[#493ac7] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Sending OTP...</span>
                  </>
                ) : (
                  <span>Send OTP</span>
                )}
              </button>
            </form>
          )}

          {/* Step: Verify OTP */}
          {step === 'OTP_VERIFY' && (
            <form onSubmit={handleVerifyOtp} className="mt-6 space-y-4">
              <div className="flex items-center justify-between rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs">
                <div className="min-w-0">
                  <p className="text-muted-foreground">
                    {isResetFlow ? 'Reset OTP sent to' : 'OTP sent to'}
                  </p>
                  <p className="truncate font-semibold text-foreground">
                    {maskedTarget || getIdentifier()}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep('FORM');
                    setOtp('');
                    setInlineError(null);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1 font-medium text-[#5a4bda] hover:underline dark:text-[#29ff94]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Change
                </button>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="rwa-otp"
                    className="text-xs font-semibold text-foreground"
                  >
                    OTP Code
                  </label>
                  <button
                    type="button"
                    disabled={resendCooldown > 0 || loading}
                    onClick={() => void handleSendOtp(undefined, isResetFlow)}
                    className="cursor-pointer text-xs font-medium text-[#5a4bda] hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground dark:text-[#29ff94]"
                  >
                    {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend OTP'}
                  </button>
                </div>
                <div className="relative flex items-center overflow-hidden rounded-xl border bg-background focus-within:ring-2 focus-within:ring-[#5a4bda]">
                  <input
                    id="rwa-otp"
                    type={showOtp ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={8}
                    autoFocus
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    placeholder="Enter OTP code"
                    className="w-full bg-transparent px-3.5 py-3 pr-10 text-sm tracking-widest text-foreground outline-none placeholder:tracking-normal placeholder:text-muted-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOtp((prev) => !prev)}
                    aria-label={showOtp ? 'Hide OTP' : 'Show OTP'}
                    className="absolute right-3 cursor-pointer text-muted-foreground hover:text-foreground"
                  >
                    {showOtp ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#5a4bda] px-4 text-sm font-semibold text-white shadow-md shadow-[#5a4bda]/25 transition hover:bg-[#493ac7] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <span>{isResetFlow ? 'Verify & Continue' : 'Verify & Sign In'}</span>
                )}
              </button>
            </form>
          )}

          {/* Step: Set New Password (after forgot/expired password OTP) */}
          {step === 'RESET_PASSWORD' && (
            <form onSubmit={handleResetPassword} className="mt-6 space-y-4">
              <div className="flex items-center gap-2 rounded-xl border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
                <KeyRound className="h-4 w-4 shrink-0 text-[#5a4bda] dark:text-[#29ff94]" />
                <span>Create a new password for your RWA account.</span>
              </div>

              <div>
                <label
                  htmlFor="rwa-new-password"
                  className="mb-1.5 block text-xs font-semibold text-foreground"
                >
                  New Password
                </label>
                <div className="relative flex items-center overflow-hidden rounded-xl border bg-background focus-within:ring-2 focus-within:ring-[#5a4bda]">
                  <input
                    id="rwa-new-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    autoFocus
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Enter new password (min 6 chars)"
                    className="w-full bg-transparent px-3.5 py-3 pr-10 text-sm text-foreground outline-none placeholder:text-muted-foreground"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 cursor-pointer text-muted-foreground hover:text-foreground"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#5a4bda] px-4 text-sm font-semibold text-white shadow-md shadow-[#5a4bda]/25 transition hover:bg-[#493ac7] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Updating...</span>
                  </>
                ) : (
                  <span>Update Password &amp; Sign In</span>
                )}
              </button>
            </form>
          )}

          {/* Step: Complete Registration (new RWA account) */}
          {step === 'REGISTER' && (
            <form onSubmit={handleCompleteRegistration} className="mt-6 space-y-4">
              <div>
                <label
                  htmlFor="rwa-fullname"
                  className="mb-1.5 block text-xs font-semibold text-foreground"
                >
                  Full Name
                </label>
                <input
                  id="rwa-fullname"
                  type="text"
                  autoFocus
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full rounded-xl border bg-background px-3.5 py-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-[#5a4bda]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#5a4bda] px-4 text-sm font-semibold text-white shadow-md shadow-[#5a4bda]/25 transition hover:bg-[#493ac7] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Creating Session...</span>
                  </>
                ) : (
                  <span>Sign In</span>
                )}
              </button>
            </form>
          )}

          {/* Footer matching screenshot */}
          <div className="mt-6 border-t pt-5 text-center">
            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              className="cursor-pointer text-xs font-medium text-muted-foreground transition hover:text-foreground"
            >
              About &amp; Info
            </button>

            {showInfo && (
              <p className="mt-2 rounded-lg bg-muted/40 p-2.5 text-xs leading-relaxed text-muted-foreground">
                Sign in with your real Rojgar With Ankit (RWA) account using your mobile number
                or email with password, or instant SMS OTP. Passwords are sent directly over
                HTTPS and never stored on your device.
              </p>
            )}

            <p className="mt-3 text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
              POWERED BY GB STUDY
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
