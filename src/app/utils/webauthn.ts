import 'webauthn-polyfills';

export interface PasskeyCapabilities {
  supported: boolean;
  conditionalGet: boolean;
  platformAuthenticator: boolean;
}

type PublicKeyCredentialWithModernApis = typeof PublicKeyCredential & {
  getClientCapabilities?: () => Promise<Record<string, boolean | undefined>>;
  parseCreationOptionsFromJSON?: (options: unknown) => PublicKeyCredentialCreationOptions;
  parseRequestOptionsFromJSON?: (options: unknown) => PublicKeyCredentialRequestOptions;
  signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void>;
  signalAllAcceptedCredentials?: (options: {
    rpId: string;
    userId: string;
    allAcceptedCredentialIds: string[];
  }) => Promise<void>;
};

export interface SerializablePublicKeyCredential extends PublicKeyCredential {
  toJSON?: () => Record<string, unknown> & { id: string };
}

export function isValidBase64Url(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length % 4 !== 1 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

export function getPublicKeyCredentialApi(): PublicKeyCredentialWithModernApis | null {
  if (typeof window === 'undefined' || !window.PublicKeyCredential || !navigator.credentials) {
    return null;
  }
  return window.PublicKeyCredential as PublicKeyCredentialWithModernApis;
}

export async function getPasskeyCapabilities(): Promise<PasskeyCapabilities> {
  const api = getPublicKeyCredentialApi();
  if (!api) {
    return {
      supported: false,
      conditionalGet: false,
      platformAuthenticator: false,
    };
  }

  try {
    if (typeof api.getClientCapabilities === 'function') {
      const capabilities = await api.getClientCapabilities();
      return {
        supported: true,
        conditionalGet: capabilities.conditionalGet === true,
        platformAuthenticator: capabilities.passkeyPlatformAuthenticator === true,
      };
    }
  } catch {
    // Fall back to basic support detection below
  }

  return {
    supported: true,
    conditionalGet: false,
    platformAuthenticator: false,
  };
}

export function parseCreationOptions(optionsJson: unknown): PublicKeyCredentialCreationOptions {
  const api = getPublicKeyCredentialApi();
  if (!api || typeof api.parseCreationOptionsFromJSON !== 'function') {
    throw new Error('WebAuthn JSON parsing is not supported in this browser.');
  }
  return api.parseCreationOptionsFromJSON(optionsJson);
}

export function parseRequestOptions(optionsJson: unknown): PublicKeyCredentialRequestOptions {
  const api = getPublicKeyCredentialApi();
  if (!api || typeof api.parseRequestOptionsFromJSON !== 'function') {
    throw new Error('WebAuthn JSON parsing is not supported in this browser.');
  }
  return api.parseRequestOptionsFromJSON(optionsJson);
}

export function serializeCredential(credential: Credential | null): Record<string, unknown> & { id: string } {
  const pkc = credential as SerializablePublicKeyCredential | null;
  if (!pkc || typeof pkc.toJSON !== 'function') {
    throw new Error('Unable to serialize WebAuthn credential.');
  }
  return pkc.toJSON();
}

export async function signalUnknownCredentialSafe(
  rpId: string | undefined,
  credentialId: string | undefined,
): Promise<void> {
  const api = getPublicKeyCredentialApi();
  if (!api || typeof api.signalUnknownCredential !== 'function') return;
  if (!rpId || !isValidBase64Url(credentialId)) return;

  try {
    await api.signalUnknownCredential({
      rpId,
      credentialId,
    });
  } catch (err) {
    console.warn('SignalUnknownCredential warning:', err);
  }
}

export async function signalAllAcceptedCredentialsSafe(
  rpId: string | undefined,
  userId: string | undefined,
  credentialIds: string[],
): Promise<void> {
  const api = getPublicKeyCredentialApi();
  if (!api || typeof api.signalAllAcceptedCredentials !== 'function') return;
  if (!rpId || !isValidBase64Url(userId) || !credentialIds.every(isValidBase64Url)) {
    console.warn(
      'SignalAllAcceptedCredentials skipped: valid server rpId and Base64URL IDs are required.',
    );
    return;
  }

  try {
    await api.signalAllAcceptedCredentials({
      rpId,
      userId,
      allAcceptedCredentialIds: credentialIds,
    });
  } catch (err) {
    console.warn('SignalAllAcceptedCredentials sync warning:', err);
  }
}
