export type DirectSmsMessageStatus =
  | 'pending'
  | 'sent_fcm'
  | 'delivered'
  | 'read'
  | 'failed';

export type DirectSmsDeliveryTarget = 'owner_app' | 'phone_sms' | 'both';

export interface DirectSmsSettings {
  companyName: string;
  ownerPasscodeHash: string | null;
  updatedAt: string;
}

export interface DirectSmsDeviceRecord {
  deviceId: string;
  label: string;
  model: string;
  androidVersion: string;
  fcmToken: string | null;
  deviceTokenHash: string;
  isDefaultSms: boolean;
  notifEnabled: boolean;
  lastSeenAt: string;
  createdAt: string;
}

/** Public-safe view returned to Owner App (never exposes token hash or raw FCM token). */
export interface DirectSmsDevicePublic {
  deviceId: string;
  label: string;
  model: string;
  androidVersion: string;
  hasFcmToken: boolean;
  isDefaultSms: boolean;
  notifEnabled: boolean;
  lastSeenAt: string;
  createdAt: string;
}

export interface DirectSmsMessageRecord {
  id: string;
  deviceId: string;
  deviceLabel?: string;
  senderName: string;
  body: string;
  playSound: boolean;
  deliveryTarget: DirectSmsDeliveryTarget;
  status: DirectSmsMessageStatus;
  pushError: string | null;
  createdAt: string;
  deliveredAt: string | null;
  readAt: string | null;
}

export const DEVICE_ID_REGEX = /^[a-zA-Z0-9_-]{8,128}$/;

export function isValidDeviceId(value: unknown): value is string {
  return typeof value === 'string' && DEVICE_ID_REGEX.test(value.trim());
}

export function normalizeDeliveryTarget(value: unknown): DirectSmsDeliveryTarget {
  if (value === 'phone_sms' || value === 'both' || value === 'owner_app') {
    return value;
  }
  return 'phone_sms';
}

export function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\u0000/g, '').trim().slice(0, maxLen);
}

export function toPublicDevice(record: DirectSmsDeviceRecord): DirectSmsDevicePublic {
  return {
    deviceId: record.deviceId,
    label: record.label,
    model: record.model,
    androidVersion: record.androidVersion,
    hasFcmToken: Boolean(record.fcmToken && record.fcmToken.trim().length > 0),
    isDefaultSms: Boolean(record.isDefaultSms),
    notifEnabled: Boolean(record.notifEnabled),
    lastSeenAt: record.lastSeenAt,
    createdAt: record.createdAt,
  };
}
