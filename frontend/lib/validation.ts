export function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function validatePassword(value: string): string | null {
  if (value.length < 8) return 'Password must be at least 8 characters';
  return null;
}

export function validateLogin(email: string, password: string): string | null {
  if (!email.trim()) return 'Email is required';
  if (!isEmail(email)) return 'Enter a valid email address';
  if (!password) return 'Password is required';
  return null;
}

export function validateRegister(
  email: string,
  password: string,
  teamName: string
): string | null {
  const loginErr = validateLogin(email, password);
  if (loginErr) return loginErr;
  if (!teamName.trim()) return 'Team name is required';
  const pwErr = validatePassword(password);
  if (pwErr) return pwErr;
  return null;
}
