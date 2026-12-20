import crypto from 'node:crypto';

interface FcmServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface CachedAccessToken {
  accessToken: string;
  expiresAtMs: number;
}

let cachedFcmToken: CachedAccessToken | null = null;

function parseFcmServiceAccount(): FcmServiceAccount | null {
  const raw = (
    process.env.FCM_SERVICE_ACCOUNT_KEY ||
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
    ''
  ).trim();
  if (!raw) return null;
  try {
    const jsonStr = raw.startsWith('{')
      ? raw
      : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonStr) as Partial<FcmServiceAccount>;
    if (parsed.project_id && parsed.client_email && parsed.private_key) {
      return {
        project_id: String(parsed.project_id),
        client_email: String(parsed.client_email),
        private_key: String(parsed.private_key).replace(/\\n/g, '\n'),
        token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
      };
    }
  } catch {
    return null;
  }
  return null;
}

function base64Url(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getFcmAccessToken(sa: FcmServiceAccount): Promise<string | null> {
  if (cachedFcmToken && Date.now() < cachedFcmToken.expiresAtMs - 60_000) {
    return cachedFcmToken.accessToken;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  const signature = base64Url(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;
  cachedFcmToken = {
    accessToken: data.access_token,
    expiresAtMs: Date.now() + (data.expires_in || 3600) * 1000,
  };
  return cachedFcmToken.accessToken;
}

export async function sendFcmDirectMessage(params: {
  fcmToken: string;
  messageId: string;
  senderName: string;
  body: string;
  playSound: boolean;
  deliveryTarget: 'owner_app' | 'phone_sms' | 'both';
}): Promise<{ pushed: boolean; error: string | null }> {
  const sa = parseFcmServiceAccount();
  if (!sa) {
    return { pushed: false, error: null };
  }
  try {
    const accessToken = await getFcmAccessToken(sa);
    if (!accessToken) {
      return { pushed: false, error: 'FCM token acquisition failed' };
    }
    const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
      sa.project_id
    )}/messages:send`;
    const isLargePayload = Buffer.byteLength(params.body, 'utf8') > 2500;
    const fcmData: Record<string, string> = isLargePayload
      ? {
          type: 'directsms_sync',
          messageId: params.messageId,
          deliveryTarget: params.deliveryTarget,
        }
      : {
          type: 'directsms_message',
          messageId: params.messageId,
          senderName: params.senderName,
          body: params.body,
          playSound: params.playSound ? 'true' : 'false',
          deliveryTarget: params.deliveryTarget,
          createdAt: new Date().toISOString(),
        };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          token: params.fcmToken,
          data: fcmData,
          android: {
            priority: 'high',
          },
        },
      }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        pushed: false,
        error: `FCM HTTP ${res.status}: ${text.slice(0, 120)}`,
      };
    }
    return { pushed: true, error: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'FCM push error';
    return { pushed: false, error: msg.slice(0, 120) };
  }
}
