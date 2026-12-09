export const LOCAL_SESSION_TOKEN_STORAGE_KEY = "bandLocalSessionToken";

function readPersistedToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return (
      window.localStorage.getItem(LOCAL_SESSION_TOKEN_STORAGE_KEY) ??
      window.sessionStorage.getItem(LOCAL_SESSION_TOKEN_STORAGE_KEY)
    );
  } catch {
    try {
      return window.sessionStorage.getItem(LOCAL_SESSION_TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  }
}

function persistToLocalStorage(token: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LOCAL_SESSION_TOKEN_STORAGE_KEY, token);
  } catch {
    // Some WebViews can temporarily deny storage access; memory fallback remains usable.
  }
}

function initializeMemoryToken(): string | null {
  const persistedToken = readPersistedToken();
  if (persistedToken) persistToLocalStorage(persistedToken);
  return persistedToken;
}

let memoryToken: string | null = initializeMemoryToken();

export function getLocalSessionToken(): string | null {
  if (memoryToken) return memoryToken;
  if (typeof window === "undefined") return null;

  const persistedToken = readPersistedToken();
  memoryToken = persistedToken;
  if (persistedToken) {
    persistToLocalStorage(persistedToken);
  }
  return persistedToken;
}

export function setLocalSessionToken(token: string): void {
  memoryToken = token;
  if (typeof window === "undefined") return;

  persistToLocalStorage(token);
  try {
    window.sessionStorage.setItem(LOCAL_SESSION_TOKEN_STORAGE_KEY, token);
  } catch {
    // sessionStorage is only a compatibility backup and is not required.
  }
}

export function clearLocalSessionToken(): void {
  memoryToken = null;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LOCAL_SESSION_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup failures.
  }
  try {
    window.sessionStorage.removeItem(LOCAL_SESSION_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage cleanup failures.
  }
}
