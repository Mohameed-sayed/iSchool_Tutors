export const PASSWORD_RECOVERY_REDIRECT = 'http://localhost:5173/';
export const MIN_PASSWORD_LENGTH = 8;

export interface AuthCallbackFlags {
  recovery: boolean;
  callbackError: boolean;
}

function paramsFromPart(part: string): URLSearchParams {
  const trimmed = part.startsWith('#') || part.startsWith('?') ? part.slice(1) : part;
  return new URLSearchParams(trimmed);
}

/** Reads only callback type/error flags. Token values are ignored and never returned. */
export function readAuthCallbackFlags(href: string): AuthCallbackFlags {
  try {
    const url = new URL(href);
    const hashParams = paramsFromPart(url.hash);
    const queryParams = url.searchParams;
    const type = hashParams.get('type') ?? queryParams.get('type');
    const callbackError = Boolean(
      hashParams.get('error') ||
        hashParams.get('error_code') ||
        hashParams.get('error_description') ||
        queryParams.get('error') ||
        queryParams.get('error_code') ||
        queryParams.get('error_description')
    );
    return {
      recovery: type === 'recovery',
      callbackError,
    };
  } catch {
    return { recovery: false, callbackError: false };
  }
}

/** Drop callback params from the address bar without reading or logging token values. */
export function clearAuthCallbackFromUrl(): void {
  if (typeof window === 'undefined') return;
  if (!window.location.hash && !window.location.search) return;
  window.history.replaceState(window.history.state, '', window.location.pathname);
}

export function validateRecoveryEmail(email: string): string | null {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return 'Enter the Admin email address.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return 'Enter a valid email address.';
  }
  return null;
}

export function validateNewPassword(password: string, confirm: string): string | null {
  if (!password) return 'Enter a new password.';
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password !== confirm) return 'Password confirmation does not match.';
  return null;
}
