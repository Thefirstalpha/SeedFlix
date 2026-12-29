import { UserStatusBar, User } from '../../../common/user';
import { API_BASE_URL } from '../config/tmdb';


export interface AuthResponse {
  authenticated?: boolean;
  user?: User | null;
}

export interface IndexerTestResponse {
  ok: boolean;
  message: string;
  endpoint?: string;
}

export interface TorrentTestResponse {
  ok: boolean;
  message: string;
  endpoint?: string;
}

export interface TmdbApiKeyTestResponse {
  ok: boolean;
  message: string;
}

const AUTH_BASE = `${API_BASE_URL}/auth`;
const SETTINGS_BASE = `${API_BASE_URL}/settings`;

export async function parseJson<T>(response: Response, fallbackError = 'Request failed'): Promise<T> {
  const text = await response.text();
  let data: unknown = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (!response.ok) {
        throw new Error(fallbackError);
      }

      throw new Error('Réponse invalide du serveur');
    }
  }

  if (!response.ok) {
    const errorMessage =
      data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
        ? data.error
        : fallbackError;
    throw new Error(errorMessage);
  }

  return data as T;
}

export async function getCurrentAuth(): Promise<AuthResponse> {
  try {
    const response = await fetch(`${AUTH_BASE}/me`, {
      credentials: 'include',
    });
    return await parseJson<AuthResponse>(response);
  } catch {
    return {
      user: null,
      authenticated: false,
    };
  }
}

export async function login(username: string, password: string, rememberMe = true) {
  const response = await fetch(`${AUTH_BASE}/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, rememberMe }),
  });
  return parseJson<AuthResponse>(response);
}

export interface ActiveSession {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  rememberMe: boolean;
  userAgent: string | null;
  ipAddress: string | null;
  isCurrent: boolean;
}

export async function listActiveSessions() {
  const response = await fetch(`${AUTH_BASE}/sessions`, {
    credentials: 'include',
  });
  return parseJson<{ sessions: ActiveSession[] }>(response);
}

export async function revokeSession(sessionId: string) {
  const response = await fetch(`${AUTH_BASE}/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return parseJson<{ ok: boolean; loggedOut: boolean }>(response);
}

export async function revokeOtherSessions() {
  const response = await fetch(`${AUTH_BASE}/sessions`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return parseJson<{ ok: boolean; revoked: number }>(response);
}

export interface PasskeyCredentialSummary {
  id: string;
  name: string;
  aaguid: string | null;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  createdAt: string;
  lastUsedAt: string | null;
}

export interface PasskeyListResponse {
  rpId: string;
  userId: string;
  credentials: PasskeyCredentialSummary[];
}

export async function listPasskeys() {
  const response = await fetch(`${AUTH_BASE}/passkeys`, {
    credentials: 'include',
  });
  return parseJson<PasskeyListResponse>(response);
}

export async function getPasskeyRegistrationOptions() {
  const response = await fetch(`${AUTH_BASE}/passkeys/register/options`, {
    method: 'POST',
    credentials: 'include',
  });
  return parseJson<Record<string, unknown>>(response);
}

export async function verifyPasskeyRegistration(
  credential: Record<string, unknown>,
  name?: string,
): Promise<{ ok: boolean; status: number; passkey?: PasskeyCredentialSummary; error?: string }> {
  const response = await fetch(`${AUTH_BASE}/passkeys/register/verify`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential, name }),
  });

  let data: { ok?: boolean; passkey?: PasskeyCredentialSummary; error?: string } = {};
  try {
    data = await response.json();
  } catch {
    // Ignore JSON parse errors on failed response
  }

  return {
    ok: response.ok,
    status: response.status,
    passkey: data.passkey,
    error: data.error,
  };
}

export async function renamePasskey(id: string, name: string) {
  const response = await fetch(`${AUTH_BASE}/passkeys/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return parseJson<{ ok: boolean }>(response);
}

export async function deletePasskey(id: string) {
  const response = await fetch(`${AUTH_BASE}/passkeys/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return parseJson<{ ok: boolean }>(response);
}

export async function getPasskeyLoginOptions() {
  const response = await fetch(`${AUTH_BASE}/passkeys/login/options`, {
    method: 'POST',
    credentials: 'include',
  });
  return parseJson<Record<string, unknown>>(response);
}

export async function verifyPasskeyLogin(
  credential: Record<string, unknown>,
  rememberMe = true,
): Promise<{ ok: boolean; status: number; user?: User | null; error?: string }> {
  const response = await fetch(`${AUTH_BASE}/passkeys/login/verify`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential, rememberMe }),
  });

  let data: AuthResponse & { error?: string } = {};
  try {
    data = await response.json();
  } catch {
    // Ignore JSON parse errors on failed response
  }

  return {
    ok: response.ok,
    status: response.status,
    user: data.user,
    error: data.error,
  };
}

export async function logout() {
  const response = await fetch(`${AUTH_BASE}/logout`, {
    method: 'POST',
    credentials: 'include',
  });
  return parseJson<{ ok: true }>(response);
}

export async function acceptLegal() {
  const response = await fetch(`${AUTH_BASE}/accept-legal`, {
    method: 'POST',
    credentials: 'include',
  });
  return parseJson<{ ok: true }>(response);
}

export async function changePassword(newPassword: string) {
  const response = await fetch(`${AUTH_BASE}/reset-password`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: newPassword }),
  });
  return parseJson<{ ok: true }>(response);
}

export async function getGlobalSettings() {
  const response = await fetch(`${SETTINGS_BASE}/global`, {
    credentials: 'include',
  });
  return parseJson<{ tmdbApiKey: string }>(response);
}

export async function updateGlobalSettings(payload: { tmdbApiKey: string }) {
  const response = await fetch(`${SETTINGS_BASE}/global`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ tmdbApiKey: string }>(response);
}

export async function resetSettings() {
  const response = await fetch(`${SETTINGS_BASE}/reset`, {
    method: 'POST',
    credentials: 'include',
  });
  return parseJson<{ ok: true; loggedOut: true }>(response);
}

// ─────────────────────────────────────────────────────────────────────────────
// User Management
// ─────────────────────────────────────────────────────────────────────────────

export interface DatabaseNamespaceEntry {
  namespace: string;
}


export interface CreatedUserResponse extends User {
  username: string;
  password: string;
}

export async function listUsers(withAdmin = false): Promise<User[]> {
  const response = await fetch(`${API_BASE_URL}/users?admin=${withAdmin}`, {
    credentials: 'include',
  });
  return parseJson<User[]>(response, 'Impossible de charger la liste des utilisateurs');
}

export async function createUser(username: string) {
  const response = await fetch(`${API_BASE_URL}/users`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  });
  return parseJson<CreatedUserResponse>(response, "Impossible de créer l'utilisateur");
}

export async function deleteUser(userId: number) {
  const response = await fetch(`${API_BASE_URL}/users/${userId}`, {
    method: 'DELETE',
    credentials: 'include',
  });
  return parseJson<{ ok: true }>(response, "Impossible de supprimer l'utilisateur");
}

export async function resetUserPassword(userId: number) {
  const response = await fetch(`${API_BASE_URL}/users/${userId}/reset-password`, {
    method: 'POST',
    credentials: 'include',
  });
  return parseJson<{ ok: true; password: string }>(
    response,
    'Impossible de réinitialiser le mot de passe',
  );
}

export async function listDatabaseNamespaces() {
  const response = await fetch(`${SETTINGS_BASE}/database`, {
    credentials: 'include',
  });
  return parseJson<{ namespaces: DatabaseNamespaceEntry[] }>(
    response,
    'Impossible de charger la base de données',
  );
}

export async function getDatabaseNamespace(userId: number, namespace: string) {
  const response = await fetch(`${SETTINGS_BASE}/database/${encodeURIComponent(userId)}/${encodeURIComponent(namespace)}`, {
    credentials: 'include',
  });
  return parseJson(
    response,
    "Impossible de charger l'entrée de base de données",
  );
}

export async function updateDatabaseNamespace(userId: number, namespace: string, value: string) {
  const response = await fetch(`${SETTINGS_BASE}/database/${encodeURIComponent(userId)}/${encodeURIComponent(namespace)}`, {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value }),
  });
  return parseJson(
    response,
    "Impossible de mettre à jour l'entrée de base de données",
  );
}

export interface DatabaseTableOverview {
  name: string;
  rowCount: number;
  deletable: boolean;
  primaryKey: string | null;
}

export interface DatabaseOverviewResponse {
  ok: boolean;
  fileSizeBytes: number;
  tables: DatabaseTableOverview[];
}

export interface DatabaseTableBrowseResponse {
  ok: boolean;
  table: string;
  columns: string[];
  deletable: boolean;
  primaryKey: string | null;
  rows: Array<Record<string, unknown>>;
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export async function getDatabaseOverview() {
  const response = await fetch(`${SETTINGS_BASE}/database/overview`, {
    credentials: 'include',
  });
  return parseJson<DatabaseOverviewResponse>(
    response,
    'Impossible de charger la vue d’ensemble de la base de données',
  );
}

export async function browseDatabaseTable(
  table: string,
  params: { page?: number; limit?: number; q?: string } = {},
) {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.limit) query.set('limit', String(params.limit));
  if (params.q) query.set('q', params.q);

  const response = await fetch(
    `${SETTINGS_BASE}/database/tables/${encodeURIComponent(table)}?${query.toString()}`,
    { credentials: 'include' },
  );
  return parseJson<DatabaseTableBrowseResponse>(
    response,
    'Impossible de charger la table',
  );
}

export async function deleteDatabaseTableRow(table: string, id: string) {
  const response = await fetch(
    `${SETTINGS_BASE}/database/tables/${encodeURIComponent(table)}/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
  return parseJson<{ ok: boolean; deleted: number }>(
    response,
    'Impossible de supprimer la ligne',
  );
}

export async function vacuumDatabase() {
  const response = await fetch(`${SETTINGS_BASE}/database/vacuum`, {
    method: 'POST',
    credentials: 'include',
  });
  return parseJson<{ ok: boolean; fileSizeBytes: number }>(
    response,
    'Impossible de compacter la base de données',
  );
}

export function getDatabaseExportUrl() {
  return `${SETTINGS_BASE}/database/export`;
}

export interface UserDatabaseEntryMeta {
  namespace: string;
  updatedAt: string;
  sizeBytes: number;
}

export async function listUserDatabaseEntries(userId: number) {
  const response = await fetch(
    `${SETTINGS_BASE}/database/user-entries/${encodeURIComponent(userId)}`,
    { credentials: 'include' },
  );
  return parseJson<{ ok: boolean; entries: UserDatabaseEntryMeta[] }>(
    response,
    'Impossible de charger les entrées utilisateur',
  );
}

export async function deleteDatabaseNamespace(userId: number, namespace: string) {
  const response = await fetch(
    `${SETTINGS_BASE}/database/${encodeURIComponent(userId)}/${encodeURIComponent(namespace)}`,
    {
      method: 'DELETE',
      credentials: 'include',
    },
  );
  return parseJson<{ ok: boolean; deleted: number }>(
    response,
    "Impossible de supprimer l'entrée de base de données",
  );
}




export async function getUserStatusBar() {
  const response = await fetch(`${API_BASE_URL}/user`, {
    credentials: 'include',
  });

  return parseJson<UserStatusBar>(response);
}