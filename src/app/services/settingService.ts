import { IndexerSettings, TransmissionSettings } from "../../../common/settings";
import type { WebPushSubscription } from '../../../common/user';

interface BrowserPushSubscription {
    toJSON(): {
        endpoint?: string;
        expirationTime?: number | null;
        keys?: Record<string, string>;
    };
}

export async function isTmdbConfigure(): Promise<boolean> {
    const response = await fetch(`/api/tmdb/configure`, {
        method: 'GET',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
    });
    if (response.ok) {
        const data = await response.json();
        if (data.ok) {
            return true;
        }
    }
    return false;
}
export interface PullAutoStatus {
    pullAuto: boolean;
    active: boolean;
    intervalMinutes: number;
    lastRunAt: string | null;
    nextRunAt: string | null;
}

export async function getPullAutoStatus(): Promise<PullAutoStatus> {
    const response = await fetch(`/api/settings/pull-auto`, {
        method: 'GET',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
    });
    const data = await response.json();
    return {
        pullAuto: Boolean(data.pullAuto),
        active: Boolean(data.active),
        intervalMinutes: Number(data.intervalMinutes || 5),
        lastRunAt: data.lastRunAt || null,
        nextRunAt: data.nextRunAt || null,
    };
}

export async function getPullAuto(): Promise<boolean> {
    const status = await getPullAutoStatus();
    return status.pullAuto;
}

export async function configureTmdb(tmdbApiKey: string) {
    const response = await fetch(`/api/tmdb/configure`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: tmdbApiKey }),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to configure TMDB API key');
    }
}

export async function updatePullAuto(
    pullAuto: boolean,
    intervalMinutes?: number,
): Promise<PullAutoStatus> {
    const response = await fetch(`/api/settings/pull-auto`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pullAuto, intervalMinutes }),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to update pull auto setting');
    }
    const data = await response.json();
    return {
        pullAuto,
        active: Boolean(data.active),
        intervalMinutes: Number(data.intervalMinutes || intervalMinutes || 5),
        lastRunAt: data.lastRunAt || null,
        nextRunAt: data.nextRunAt || null,
    };
}

export async function configureTransmission(settings: TransmissionSettings) {
    const response = await fetch(`/api/transmission/configure`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to configure Transmission settings');
    }
}

export async function configureIndexer(settings: IndexerSettings) {
    const response = await fetch(`/api/indexer/configure`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to configure Indexer settings');
    }
}

export async function updateLanguage(language: string) {
    const response = await fetch(`/api/settings/language`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: language }),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to update language setting');
    }
}

export async function updateSpoilerMode(spoiler: boolean) {
    const response = await fetch(`/api/settings/spoiler`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spoiler: spoiler }),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to update spoiler setting');
    }
}
export async function configureDiscord(settings: { webhookUrl: string }) {
    const response = await fetch(`/api/settings/discord`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to configure Discord settings');
    }
}

export async function getWebPushSettings() {
    const response = await fetch('/api/settings/web-push', { credentials: 'include' });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to load web push settings');
    }
    return response.json() as Promise<{
        publicKey: string;
        subscriptions: WebPushSubscription[];
    }>;
}

export async function addWebPushBrowser(name: string, subscription: BrowserPushSubscription) {
    const response = await fetch('/api/settings/web-push', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, subscription: subscription.toJSON() }),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to add browser');
    }
    return response.json() as Promise<{ subscription: WebPushSubscription }>;
}

export async function removeWebPushBrowser(subscriptionId: string) {
    const response = await fetch(`/api/settings/web-push/${encodeURIComponent(subscriptionId)}`, {
        method: 'DELETE',
        credentials: 'include',
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to remove browser');
    }
}

export interface WebAuthnAdminSettings {
    rpId: string;
    origin: string;
    envRpId: string;
    envOrigin: string;
    detectedRpId: string;
    detectedOrigin: string;
}

export async function getWebAuthnSettings(): Promise<WebAuthnAdminSettings> {
    const response = await fetch('/api/settings/webauthn', {
        method: 'GET',
        credentials: 'include',
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to load WebAuthn settings');
    }
    return response.json();
}

export async function updateWebAuthnSettings(payload: {
    rpId: string;
    origin: string;
}): Promise<{ ok: boolean; rpId: string; origin: string }> {
    const response = await fetch('/api/settings/webauthn', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || 'Failed to update WebAuthn settings');
    }
    return response.json();
}