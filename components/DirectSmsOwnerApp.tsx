'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Bell,
  BellOff,
  Building2,
  Check,
  CheckCheck,
  Clock,
  Inbox,
  Lock,
  LogOut,
  Pencil,
  RefreshCw,
  Send,
  Smartphone,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  DirectSmsDeliveryTarget,
  DirectSmsDevicePublic,
  DirectSmsMessageRecord,
} from '@/lib/directsms-types';

type ActiveView = 'send' | 'devices' | 'history' | 'test-device';
type LangMode = 'am' | 'en';

interface AuthState {
  checked: boolean;
  configured: boolean;
  source: 'env' | 'setup' | 'none';
}

interface SimDeviceState {
  deviceId: string;
  deviceToken: string;
  label: string;
  messages: Array<{
    id: string;
    senderName: string;
    body: string;
    playSound?: boolean;
    deliveryTarget?: DirectSmsDeliveryTarget;
    status: string;
    createdAt: string;
    deliveredAt: string | null;
    readAt: string | null;
  }>;
}

interface QueuedOutboxItem {
  id: string;
  deviceIds: string[];
  deviceLabels: string[];
  body: string;
  playSound: boolean;
  deliveryTarget: DirectSmsDeliveryTarget;
  senderName: string;
  createdAt: string;
  lastError?: string;
}

const OUTBOX_STORAGE_KEY = 'directsms_offline_outbox_v1';

function readStoredOutbox(): QueuedOutboxItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(OUTBOX_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedOutboxItem =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as QueuedOutboxItem).id === 'string' &&
        Array.isArray((item as QueuedOutboxItem).deviceIds) &&
        typeof (item as QueuedOutboxItem).body === 'string'
    );
  } catch {
    return [];
  }
}

function writeStoredOutbox(items: QueuedOutboxItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(OUTBOX_STORAGE_KEY);
    } else {
      window.localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

function subscribeOnlineStatus(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

function formatShortTime(iso: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export default function DirectSmsOwnerApp() {
  const [lang, setLang] = useState<LangMode>('am');
  const [view, setView] = useState<ActiveView>('send');

  // Session token kept strictly in React memory (never localStorage)
  const [token, setToken] = useState<string>('');
  const [authState, setAuthState] = useState<AuthState>({
    checked: false,
    configured: true,
    source: 'none',
  });
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeConfirm, setPasscodeConfirm] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Server data
  const [companyName, setCompanyName] = useState('RamChat');
  const [companyNameSource, setCompanyNameSource] = useState<'env' | 'db' | 'default'>('default');
  const [hasEnvDefault, setHasEnvDefault] = useState(false);
  const [companyDraft, setCompanyDraft] = useState('RamChat');
  const [editingCompany, setEditingCompany] = useState(false);
  const [savingCompany, setSavingCompany] = useState(false);

  const [devices, setDevices] = useState<DirectSmsDevicePublic[]>([]);
  const [messages, setMessages] = useState<DirectSmsMessageRecord[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState('');

  // Compose & selection
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [messageDraft, setMessageDraft] = useState('');
  const [playSound, setPlaySound] = useState<boolean>(false);
  const [deliveryTarget, setDeliveryTarget] = useState<DirectSmsDeliveryTarget>('phone_sms');
  const [sending, setSending] = useState(false);
  const [sendFeedback, setSendFeedback] = useState<string>('');

  // Offline outbox queue (persists non-secret queued messages in localStorage)
  const isOnline = useSyncExternalStore(subscribeOnlineStatus, getOnlineSnapshot, () => true);
  const [outbox, setOutbox] = useState<QueuedOutboxItem[]>([]);
  const [flushingOutbox, setFlushingOutbox] = useState(false);
  const flushingRef = useRef(false);

  // Device rename
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // History filter
  const [historyFilterDevice, setHistoryFilterDevice] = useState('');

  // Real test device simulator (uses /api/directsms/device/* endpoints)
  const [simLabel, setSimLabel] = useState('Test Galaxy A54');
  const [simModel, setSimModel] = useState('Samsung SM-A546E');
  const [simDefaultSms, setSimDefaultSms] = useState(true);
  const [simDevice, setSimDevice] = useState<SimDeviceState | null>(null);
  const [simBusy, setSimBusy] = useState(false);
  const [simNote, setSimNote] = useState('');

  const t = (am: string, en: string) => (lang === 'am' ? am : en);

  const authHeaders = useCallback(
    (): Record<string, string> => ({
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  useEffect(() => {
    let active = true;
    fetch('/api/directsms/auth/status', { cache: 'no-store' })
      .then((res) => res.json())
      .then((data: { configured?: boolean; source?: 'env' | 'setup' | 'none' }) => {
        if (!active) return;
        setAuthState({
          checked: true,
          configured: Boolean(data.configured),
          source: data.source || 'none',
        });
      })
      .catch(() => {
        if (!active) return;
        setAuthState({ checked: true, configured: true, source: 'env' });
      });
    return () => {
      active = false;
    };
  }, []);

  const fetchWorkspace = useCallback(
    async (opts?: { showSpinner?: boolean }) => {
      if (!token) return;
      if (opts?.showSpinner) {
        setLoadingData(true);
        setDataError('');
      }
      try {
        const [settingsRes, devicesRes, messagesRes] = await Promise.all([
          fetch('/api/directsms/settings', { headers: authHeaders(), cache: 'no-store' }),
          fetch('/api/directsms/devices', { headers: authHeaders(), cache: 'no-store' }),
          fetch('/api/directsms/messages?limit=100', {
            headers: authHeaders(),
            cache: 'no-store',
          }),
        ]);

        if (settingsRes.status === 401 || devicesRes.status === 401) {
          setToken('');
          return;
        }

        if (settingsRes.ok) {
          const s = (await settingsRes.json()) as {
            companyName?: string;
            companyNameSource?: 'env' | 'db' | 'default';
            hasEnvDefault?: boolean;
          };
          if (s.companyName) {
            setCompanyName(s.companyName);
            setCompanyDraft(s.companyName);
          }
          setCompanyNameSource(
            s.companyNameSource === 'env' || s.companyNameSource === 'db'
              ? s.companyNameSource
              : 'default'
          );
          setHasEnvDefault(Boolean(s.hasEnvDefault));
        }

        if (devicesRes.ok) {
          const d = (await devicesRes.json()) as { devices?: DirectSmsDevicePublic[] };
          const list = Array.isArray(d.devices) ? d.devices : [];
          setDevices(list);
          setSelectedIds((prev) => prev.filter((id) => list.some((item) => item.deviceId === id)));
        }

        if (messagesRes.ok) {
          const m = (await messagesRes.json()) as { messages?: DirectSmsMessageRecord[] };
          setMessages(Array.isArray(m.messages) ? m.messages : []);
        }
        setDataError('');
      } catch {
        setDataError(
          lang === 'am'
            ? 'ዳታውን መጫን አልተቻለም። እባክዎ እንደገና ይሞክሩ።'
            : 'Failed to load data. Please retry.'
        );
      } finally {
        setLoadingData(false);
      }
    },
    [authHeaders, lang, token]
  );

  const loadWorkspaceData = useCallback(() => fetchWorkspace({ showSpinner: true }), [fetchWorkspace]);

  useEffect(() => {
    if (!token) return;
    let active = true;
    const headers = authHeaders();
    Promise.all([
      fetch('/api/directsms/settings', { headers, cache: 'no-store' }),
      fetch('/api/directsms/devices', { headers, cache: 'no-store' }),
      fetch('/api/directsms/messages?limit=100', { headers, cache: 'no-store' }),
    ])
      .then(async ([settingsRes, devicesRes, messagesRes]) => {
        if (!active) return;
        if (settingsRes.status === 401 || devicesRes.status === 401) {
          setToken('');
          return;
        }
        if (settingsRes.ok) {
          const s = (await settingsRes.json()) as {
            companyName?: string;
            companyNameSource?: 'env' | 'db' | 'default';
            hasEnvDefault?: boolean;
          };
          if (s.companyName) {
            setCompanyName(s.companyName);
            setCompanyDraft(s.companyName);
          }
          setCompanyNameSource(
            s.companyNameSource === 'env' || s.companyNameSource === 'db'
              ? s.companyNameSource
              : 'default'
          );
          setHasEnvDefault(Boolean(s.hasEnvDefault));
        }
        if (devicesRes.ok) {
          const d = (await devicesRes.json()) as { devices?: DirectSmsDevicePublic[] };
          const list = Array.isArray(d.devices) ? d.devices : [];
          setDevices(list);
          setSelectedIds((prev) => prev.filter((id) => list.some((item) => item.deviceId === id)));
        }
        if (messagesRes.ok) {
          const m = (await messagesRes.json()) as { messages?: DirectSmsMessageRecord[] };
          setMessages(Array.isArray(m.messages) ? m.messages : []);
        }
        setDataError('');
      })
      .catch(() => {
        if (!active) return;
        setDataError(
          lang === 'am'
            ? 'ዳታውን መጫን አልተቻለም። እባክዎ እንደገና ይሞክሩ።'
            : 'Failed to load data. Please retry.'
        );
      });
    return () => {
      active = false;
    };
  }, [authHeaders, lang, token]);

  const handleSetupOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const pass = passcodeInput.trim();
    if (pass.length < 4) {
      setAuthError(t('ቢያንስ 4 ቁምፊ/ቁጥር ያስገቡ።', 'Enter at least 4 characters.'));
      return;
    }
    if (pass !== passcodeConfirm.trim()) {
      setAuthError(t('ሁለቱ passcode አይመሳሰሉም።', 'Passcodes do not match.'));
      return;
    }
    setAuthBusy(true);
    try {
      const res = await fetch('/api/directsms/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: pass }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || t('ማስቀመጥ አልተቻለም።', 'Setup failed.'));
        return;
      }
      setToken(data.token);
      setAuthState({ checked: true, configured: true, source: 'setup' });
      setPasscodeInput('');
      setPasscodeConfirm('');
    } catch {
      setAuthError(t('የኔትወርክ ስህተት።', 'Network error.'));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLoginOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const pass = passcodeInput.trim();
    if (!pass) return;
    setAuthBusy(true);
    try {
      const res = await fetch('/api/directsms/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: pass }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setAuthError(data.error || t('የተሳሳተ passcode።', 'Invalid passcode.'));
        return;
      }
      setToken(data.token);
      setPasscodeInput('');
    } catch {
      setAuthError(t('የኔትወርክ ስህተት።', 'Network error.'));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSaveCompany = async () => {
    const clean = companyDraft.trim();
    if (clean.length < 2) return;
    setSavingCompany(true);
    setDataError('');
    try {
      const res = await fetch('/api/directsms/settings', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ companyName: clean }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        companyName?: string;
        companyNameSource?: 'env' | 'db' | 'default';
        hasEnvDefault?: boolean;
        error?: string;
      };
      if (res.ok && data.companyName) {
        setCompanyName(data.companyName);
        setCompanyDraft(data.companyName);
        setCompanyNameSource(
          data.companyNameSource === 'env' || data.companyNameSource === 'db'
            ? data.companyNameSource
            : 'default'
        );
        setHasEnvDefault(Boolean(data.hasEnvDefault));
        setEditingCompany(false);
      } else {
        setDataError(
          data.error ||
            t('የድርጅቱን ስም ማስቀመጥ አልተቻለም።', 'Failed to save company name.')
        );
      }
    } catch {
      setDataError(t('የኔትወርክ ስህተት።', 'Network error.'));
    } finally {
      setSavingCompany(false);
    }
  };

  const handleResetCompanyToEnv = async () => {
    setSavingCompany(true);
    setDataError('');
    try {
      const res = await fetch('/api/directsms/settings', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({ resetToEnv: true }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        companyName?: string;
        companyNameSource?: 'env' | 'db' | 'default';
        hasEnvDefault?: boolean;
        error?: string;
      };
      if (res.ok && data.companyName) {
        setCompanyName(data.companyName);
        setCompanyDraft(data.companyName);
        setCompanyNameSource(
          data.companyNameSource === 'env' || data.companyNameSource === 'db'
            ? data.companyNameSource
            : 'default'
        );
        setHasEnvDefault(Boolean(data.hasEnvDefault));
        setEditingCompany(false);
      } else {
        setDataError(data.error || t('ወደ ሰርቨር ስም መመለስ አልተቻለም።', 'Failed to reset to server default.'));
      }
    } catch {
      setDataError(t('የኔትወርክ ስህተት።', 'Network error.'));
    } finally {
      setSavingCompany(false);
    }
  };

  const updateOutbox = useCallback((updater: (prev: QueuedOutboxItem[]) => QueuedOutboxItem[]) => {
    setOutbox((prev) => {
      const next = updater(prev);
      writeStoredOutbox(next);
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const saved = readStoredOutbox();
      if (saved.length > 0) setOutbox(saved);
    });
    return () => {
      active = false;
    };
  }, []);

  const flushOutbox = useCallback(async () => {
    if (!token || flushingRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const current = readStoredOutbox();
    if (current.length === 0) return;

    flushingRef.current = true;
    setFlushingOutbox(true);
    let sentCount = 0;

    try {
      const sentIds = new Set<string>();
      const errorById = new Map<string, string>();

      for (let i = 0; i < current.length; i++) {
        const item = current[i];
        try {
          const res = await fetch('/api/directsms/send', {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({
              deviceIds: item.deviceIds,
              body: item.body,
              playSound: item.playSound,
              deliveryTarget: item.deliveryTarget,
            }),
          });
          if (res.status === 401) {
            setToken('');
            break;
          }
          if (!res.ok) {
            const errData = (await res.json().catch(() => ({}))) as { error?: string };
            errorById.set(item.id, errData.error || `HTTP ${res.status}`);
            continue;
          }
          sentIds.add(item.id);
          sentCount += 1;
        } catch {
          break;
        }
      }

      if (sentIds.size > 0 || errorById.size > 0) {
        updateOutbox((prev) =>
          prev
            .filter((item) => !sentIds.has(item.id))
            .map((item) =>
              errorById.has(item.id)
                ? { ...item, lastError: errorById.get(item.id) }
                : item
            )
        );
      }

      if (sentCount > 0) {
        setSendFeedback(
          lang === 'am'
            ? `ከ Offline Queue ${sentCount} መልዕክት(ቶች) በራሱ ተልኳል።`
            : `Auto-sent ${sentCount} queued offline message(s).`
        );
        await fetchWorkspace();
      }
    } finally {
      flushingRef.current = false;
      setFlushingOutbox(false);
    }
  }, [authHeaders, fetchWorkspace, lang, token, updateOutbox]);

  useEffect(() => {
    if (!token || !isOnline || outbox.length === 0) return;
    const timer = window.setTimeout(() => {
      void flushOutbox();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [flushOutbox, isOnline, outbox.length, token]);

  const handleToggleSelect = (deviceId: string) => {
    setSelectedIds((prev) =>
      prev.includes(deviceId) ? prev.filter((id) => id !== deviceId) : [...prev, deviceId]
    );
  };

  const enqueueOfflineMessage = (body: string) => {
    const targetLabels = selectedIds.map(
      (id) => devices.find((d) => d.deviceId === id)?.label || id
    );
    const queued: QueuedOutboxItem = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      deviceIds: [...selectedIds],
      deviceLabels: targetLabels,
      body,
      playSound,
      deliveryTarget,
      senderName: companyName,
      createdAt: new Date().toISOString(),
    };
    updateOutbox((prev) => [queued, ...prev]);
    setMessageDraft('');
    setSendFeedback(
      t(
        'Internet ስለሌለ መልዕክቱ Offline Queue ውስጥ ተቀምጧል — internet ሲመለስ በራሱ ይላካል።',
        'Offline: message saved to Outbox Queue and will auto-send when back online.'
      )
    );
  };

  const handleRemoveQueuedItem = (id: string) => {
    updateOutbox((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSend = async () => {
    const body = messageDraft.trim();
    if (!body || selectedIds.length === 0) return;

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueueOfflineMessage(body);
      return;
    }

    setSending(true);
    setSendFeedback('');
    try {
      const res = await fetch('/api/directsms/send', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          deviceIds: selectedIds,
          body,
          playSound,
          deliveryTarget,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        senderName?: string;
        results?: Array<{ ok: boolean }>;
        error?: string;
      };
      if (!res.ok) {
        setSendFeedback(data.error || t('መላክ አልተቻለም።', 'Failed to send.'));
        return;
      }
      const okCount = (data.results || []).filter((r) => r.ok).length;
      setMessageDraft('');
      setSendFeedback(
        t(
          `${okCount} መሣሪያ(ዎች) ላይ በ "${data.senderName || companyName}" ተልኳል።`,
          `Sent to ${okCount} device(s) as "${data.senderName || companyName}".`
        )
      );
      await loadWorkspaceData();
    } catch {
      enqueueOfflineMessage(body);
    } finally {
      setSending(false);
    }
  };

  const handleRenameDevice = async (deviceId: string) => {
    const label = renameDraft.trim();
    if (!label) return;
    try {
      const res = await fetch('/api/directsms/devices', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ deviceId, label }),
      });
      if (res.ok) {
        setRenamingId(null);
        await loadWorkspaceData();
      }
    } catch {
      setDataError(t('ስሙን መቀየር አልተቻለም።', 'Could not rename device.'));
    }
  };

  const handleDeleteDevice = async (deviceId: string) => {
    try {
      const res = await fetch(
        `/api/directsms/devices?deviceId=${encodeURIComponent(deviceId)}`,
        { method: 'DELETE', headers: authHeaders() }
      );
      if (res.ok) {
        if (simDevice?.deviceId === deviceId) setSimDevice(null);
        await loadWorkspaceData();
      }
    } catch {
      setDataError(t('መሣሪያውን ማጥፋት አልተቻለም።', 'Could not remove device.'));
    }
  };

  const handleRegisterSimDevice = async () => {
    setSimBusy(true);
    setSimNote('');
    try {
      const deviceId =
        simDevice?.deviceId ||
        `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      const res = await fetch('/api/directsms/device/register', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-device-id': deviceId,
          ...(simDevice?.deviceToken ? { 'x-device-token': simDevice.deviceToken } : {}),
        },
        body: JSON.stringify({
          deviceId,
          label: simLabel.trim() || 'Test Android Phone',
          model: simModel.trim() || 'Android Device',
          androidVersion: 'Android 14',
          isDefaultSms: simDefaultSms,
          notifEnabled: true,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        device?: DirectSmsDevicePublic;
        deviceToken?: string;
        error?: string;
      };
      if (!res.ok || !data.device) {
        setSimNote(data.error || t('ምዝገባው አልተሳካም።', 'Registration failed.'));
        return;
      }
      const nextToken = data.deviceToken || simDevice?.deviceToken || '';
      setSimDevice({
        deviceId: data.device.deviceId,
        deviceToken: nextToken,
        label: data.device.label,
        messages: simDevice?.messages || [],
      });
      setSelectedIds((prev) =>
        prev.includes(data.device!.deviceId) ? prev : [...prev, data.device!.deviceId]
      );
      setSimNote(
        t(
          'መሣሪያው በተሳካ ሁኔታ ተመዝግቧል! አሁን ከ"Send" ትር መልዕክት ላክ።',
          'Device registered! Send it a message from the Send tab.'
        )
      );
      await loadWorkspaceData();
    } catch {
      setSimNote(t('የኔትወርክ ስህተት።', 'Network error.'));
    } finally {
      setSimBusy(false);
    }
  };

  const handlePullSimInbox = async () => {
    if (!simDevice) return;
    setSimBusy(true);
    setSimNote('');
    try {
      const res = await fetch('/api/directsms/device/inbox', {
        headers: {
          'x-device-id': simDevice.deviceId,
          'x-device-token': simDevice.deviceToken,
        },
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        messages?: SimDeviceState['messages'];
        error?: string;
      };
      if (!res.ok) {
        setSimNote(data.error || t('Inbox መጫን አልተቻለም።', 'Failed to pull inbox.'));
        return;
      }
      const inboxMessages = Array.isArray(data.messages) ? data.messages : [];
      setSimDevice((prev) => (prev ? { ...prev, messages: inboxMessages } : null));
      setSimNote(
        t(
          `${inboxMessages.length} መልዕክት(ቶች) ተጭነዋል።`,
          `Loaded ${inboxMessages.length} message(s) from server.`
        )
      );
    } finally {
      setSimBusy(false);
    }
  };

  const handleAckSimMessages = async (status: 'delivered' | 'read') => {
    if (!simDevice || simDevice.messages.length === 0) return;
    setSimBusy(true);
    try {
      const ids = simDevice.messages.map((m) => m.id);
      const res = await fetch('/api/directsms/device/ack', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-device-id': simDevice.deviceId,
          'x-device-token': simDevice.deviceToken,
        },
        body: JSON.stringify({ messageIds: ids, status }),
      });
      if (res.ok) {
        setSimNote(
          status === 'read'
            ? t('ሁሉም እንደተነበበ ተረጋግጧል።', 'Marked all as read.')
            : t('ሁሉም እንደደረሰ ተረጋግጧል።', 'Marked all as delivered.')
        );
        await handlePullSimInbox();
        await loadWorkspaceData();
      }
    } finally {
      setSimBusy(false);
    }
  };

  const filteredMessages = useMemo(() => {
    if (!historyFilterDevice) return messages;
    return messages.filter((m) => m.deviceId === historyFilterDevice);
  }, [historyFilterDevice, messages]);

  const statusLabel = (s: string) => {
    switch (s) {
      case 'read':
        return t('ተነቧል', 'Read');
      case 'delivered':
        return t('ደርሷል', 'Delivered');
      case 'sent_fcm':
        return t('ተልኳል (FCM)', 'Pushed (FCM)');
      case 'failed':
        return t('አልተሳካም', 'Failed');
      default:
        return t('በመጠበቅ ላይ', 'Queued');
    }
  };

  // Unauthenticated gate (Setup or Sign-In)
  if (!authState.checked) {
    return (
      <div className="min-h-[100dvh] bg-[#F4F6F9] flex items-center justify-center p-6 text-slate-600 text-sm">
        Loading DirectSMS Hub...
      </div>
    );
  }

  if (!token) {
    const isSetup = !authState.configured;
    return (
      <div className="min-h-[100dvh] bg-[#F4F6F9] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-8">
          <div className="flex items-center justify-between mb-6">
            <div className="w-11 h-11 rounded-xl bg-[#EAF2FB] text-[#0B5CAD] flex items-center justify-center">
              <Lock className="w-5 h-5" />
            </div>
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'am' ? 'en' : 'am'))}
              className="text-xs font-semibold text-[#0B5CAD] hover:underline"
            >
              {lang === 'am' ? 'English' : 'አማርኛ'}
            </button>
          </div>

          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {isSetup
              ? t('የOwner Passcode አዘጋጅ', 'Set Up Owner Passcode')
              : t('DirectSMS Owner ግባ', 'Sign In to DirectSMS')}
          </h1>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            {isSetup
              ? t(
                  'ይህን Owner Console ለመጠበቅ አዲስ passcode አንድ ጊዜ ያዘጋጁ።',
                  'Choose an owner passcode once to protect your sender console.'
                )
              : t(
                  'ወደ የተመዘገቡ መሣሪያዎች መልዕክት ለመላክ passcode-ዎን ያስገቡ።',
                  'Enter your owner passcode to manage devices and send messages.'
                )}
          </p>

          <form
            onSubmit={isSetup ? handleSetupOwner : handleLoginOwner}
            className="mt-6 space-y-4"
          >
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                {t('Passcode', 'Passcode')}
              </label>
              <input
                type="password"
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                autoComplete={isSetup ? 'new-password' : 'current-password'}
                placeholder={isSetup ? t('ቢያንስ 4 ቁምፊ', 'At least 4 characters') : '••••••••'}
                className="w-full h-11 px-4 rounded-xl bg-slate-100 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B5CAD]/30"
              />
            </div>

            {isSetup && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  {t('Passcode አረጋግጥ', 'Confirm Passcode')}
                </label>
                <input
                  type="password"
                  value={passcodeConfirm}
                  onChange={(e) => setPasscodeConfirm(e.target.value)}
                  autoComplete="new-password"
                  placeholder={t('በድጋሚ ያስገቡ', 'Re-enter passcode')}
                  className="w-full h-11 px-4 rounded-xl bg-slate-100 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B5CAD]/30"
                />
              </div>
            )}

            {authError && (
              <p className="text-xs font-medium text-red-600">{authError}</p>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full h-11 rounded-xl bg-[#0B5CAD] text-white text-sm font-semibold hover:bg-[#094a8c] disabled:opacity-50 transition-colors"
            >
              {authBusy
                ? t('እየተሰራ ነው...', 'Please wait...')
                : isSetup
                  ? t('አዘጋጅና ግባ', 'Claim & Continue')
                  : t('ግባ', 'Sign In')}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full overflow-y-auto bg-[#F4F6F9] text-slate-900">
      {/* 3-zone top bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setView('send')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            DirectSMS
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {(
              [
                ['send', t('Send', 'Send')],
                ['devices', `${t('Devices', 'Devices')} (${devices.length})`],
                ['history', t('History', 'History')],
                ['test-device', t('Test Device', 'Test Device')],
              ] as Array<[ActiveView, string]>
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setView(k)}
                className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  view === k
                    ? 'border-[#0B5CAD] text-slate-900'
                    : 'border-transparent hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => setToken('')}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t('ውጣ', 'Sign Out')}</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Mobile view switcher */}
        <div className="flex md:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-xl overflow-x-auto">
          {(
            [
              ['send', t('Send', 'Send')],
              ['devices', t('Devices', 'Devices')],
              ['history', t('History', 'History')],
              ['test-device', t('Test', 'Test')],
            ] as Array<[ActiveView, string]>
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setView(k)}
              className={`flex-1 min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap ${
                view === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Heading & subtle utility row */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {view === 'send' && t('መልዕክት ላክ (1-Way)', 'Send Message')}
              {view === 'devices' && t('የተመዘገቡ መሣሪያዎች', 'Registered Devices')}
              {view === 'history' && t('የተላኩ መልዕክቶች ታሪክ', 'Sent Message History')}
              {view === 'test-device' && t('የሙከራ መሣሪያ (Live API Test)', 'Test Device Simulator')}
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              {companyName} · {devices.length} {t('መሣሪያዎች', 'devices')} · {messages.length}{' '}
              {t('መልዕክቶች', 'messages')}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'am' ? 'en' : 'am'))}
              className="min-h-[40px] px-3.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {lang === 'am' ? 'English' : 'አማርኛ'}
            </button>
            <button
              type="button"
              onClick={() => void loadWorkspaceData()}
              className="min-h-[40px] px-3.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span>{t('አድስ', 'Refresh')}</span>
            </button>
          </div>
        </div>

        {dataError && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
            {dataError}
          </div>
        )}

        {/* Saved Company Name (Set Once) */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#EAF2FB] text-[#0B5CAD] flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  {t('የድርጅት ስም (Company Sender Name)', 'Company Sender Name')}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {companyNameSource === 'env'
                    ? t(
                        'አሁን ከሰርቨር (DIRECTSMS_COMPANY_NAME) እየተጠቀመ ነው — እዚህ በፈለግክ ጊዜ መቀየር ትችላለህ።',
                        'Using DIRECTSMS_COMPANY_NAME from server. Edit here anytime to override.'
                      )
                    : t(
                        'ሁሌም በየመልዕክቱ በራሱ ይጠቀማል። ከፈለግክ በማንኛውም ጊዜ እዚህ መቀየር ትችላለህ።',
                        'Automatically attached to every outgoing message. Update anytime.'
                      )}
                </p>
              </div>
            </div>

            {editingCompany ? (
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <input
                  type="text"
                  value={companyDraft}
                  onChange={(e) => setCompanyDraft(e.target.value)}
                  className="flex-1 sm:w-56 h-10 px-3.5 rounded-lg bg-slate-100 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B5CAD]/30"
                />
                <button
                  type="button"
                  disabled={savingCompany}
                  onClick={() => void handleSaveCompany()}
                  className="h-10 px-4 rounded-lg bg-[#0B5CAD] text-white text-xs font-semibold hover:bg-[#094a8c] disabled:opacity-50"
                >
                  {t('አስቀምጥ', 'Save')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingCompany(false);
                    setCompanyDraft(companyName);
                  }}
                  aria-label="Cancel"
                  className="h-10 w-10 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center hover:bg-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-sm font-bold text-slate-900">{companyName}</span>
                <button
                  type="button"
                  onClick={() => {
                    setCompanyDraft(companyName);
                    setEditingCompany(true);
                  }}
                  className="text-xs font-semibold text-[#0B5CAD] hover:underline flex items-center gap-1"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{t('ቀይር', 'Edit')}</span>
                </button>
                {hasEnvDefault && companyNameSource === 'db' && (
                  <button
                    type="button"
                    disabled={savingCompany}
                    onClick={() => void handleResetCompanyToEnv()}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 hover:underline disabled:opacity-50"
                  >
                    {t('ወደ ሰርቨር ስም መልስ', 'Use server default')}
                  </button>
                )}
              </div>
            )}
          </div>
        </section>

        {/* SEND VIEW */}
        {view === 'send' && (
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.2fr] gap-6 items-start">
            <section className="bg-white rounded-2xl border border-slate-200 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900">
                  {t('መሣሪያዎችን ምረጥ', 'Select Target Devices')}
                </h2>
                {devices.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds((prev) =>
                        prev.length === devices.length ? [] : devices.map((d) => d.deviceId)
                      )
                    }
                    className="text-xs font-semibold text-[#0B5CAD] hover:underline"
                  >
                    {selectedIds.length === devices.length
                      ? t('ሁሉንም አንሳ', 'Clear all')
                      : t('ሁሉንም ምረጥ', 'Select all')}
                  </button>
                )}
              </div>

              {devices.length === 0 ? (
                <div className="py-10 text-center">
                  <Smartphone className="w-8 h-8 text-slate-300 mx-auto mb-3" />
                  <p className="text-sm font-semibold text-slate-800">
                    {t('እስካሁን የተመዘገበ መሣሪያ የለም', 'No registered devices yet')}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                    {t(
                      'አዲስ Android Message App ከመገናኘቱ በፊት "Test Device" ላይ ቀጥታ መሞከር ትችላለህ።',
                      'Use the Test Device tab to register a live test phone right now.'
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={() => setView('test-device')}
                    className="mt-4 min-h-[40px] px-4 rounded-lg bg-[#0B5CAD] text-white text-xs font-semibold hover:bg-[#094a8c]"
                  >
                    {t('የሙከራ መሣሪያ ፍጠር', 'Open Test Device')}
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {devices.map((d) => {
                    const checked = selectedIds.includes(d.deviceId);
                    return (
                      <button
                        key={d.deviceId}
                        type="button"
                        onClick={() => handleToggleSelect(d.deviceId)}
                        className="w-full py-3.5 flex items-center gap-3 text-left hover:bg-slate-50 px-2 rounded-xl transition-colors"
                      >
                        <span
                          className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            checked
                              ? 'bg-[#0B5CAD] border-[#0B5CAD] text-white'
                              : 'border-slate-300 bg-white'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-semibold text-slate-900 truncate">
                            {d.label}
                          </div>
                          <div className="text-xs text-slate-500 truncate tabular-nums">
                            {d.model} · {d.androidVersion} ·{' '}
                            {d.isDefaultSms ? 'ROLE_SMS' : 'In-App'}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="bg-white rounded-2xl border border-slate-200 p-6">
              <h2 className="text-base font-bold text-slate-900">
                {t('መልዕክት ፃፍ', 'Compose Message')}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {t('የሚላከው በ', 'Sending as')}{' '}
                <strong className="text-slate-800">{companyName}</strong> ·{' '}
                {selectedIds.length} {t('ተመርጠዋል', 'selected')}
              </p>

              <textarea
                rows={5}
                value={messageDraft}
                onChange={(e) => setMessageDraft(e.target.value)}
                placeholder={t('መልዕክትዎን እዚህ ይፃፉ...', 'Write your message here...')}
                className="w-full mt-4 p-4 rounded-xl bg-slate-100 text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#0B5CAD]/30 resize-none"
              />

              <div className="mt-2 flex items-center justify-between text-xs text-slate-400 tabular-nums">
                <span>
                  {t('1-way መልዕክት (Owner → Message App)', 'One-way message delivery')}
                </span>
                <span>{messageDraft.length}</span>
              </div>

              {/* Per-message notification sound choice */}
              <div className="mt-5 space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  {t('Notification ድምፅ (Sound)', 'Notification Sound')}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setPlaySound(true)}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                      playSound
                        ? 'bg-[#EAF2FB] border-[#0B5CAD] text-[#0B5CAD]'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>{t('ድምፅ ይኑረው', 'With Sound')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlaySound(false)}
                    className={`min-h-[42px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                      !playSound
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <BellOff className="w-3.5 h-3.5" />
                    <span>{t('ድምፅ አይኑረው (ዝምታ)', 'Silent')}</span>
                  </button>
                </div>
              </div>

              {/* Per-message delivery target choice */}
              <div className="mt-4 space-y-2">
                <div className="text-xs font-semibold text-slate-700">
                  {t('የሚገባበት ቦታ (Target App)', 'Deliver To')}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      ['owner_app', t('RamChat ብቻ', 'RamChat Only')],
                      ['phone_sms', t('የስልኩ SMS', 'Phone SMS')],
                      ['both', t('ሁለቱም', 'Both')],
                    ] as Array<[DirectSmsDeliveryTarget, string]>
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setDeliveryTarget(value)}
                      className={`min-h-[42px] px-2 rounded-xl border text-xs font-semibold transition-colors ${
                        deliveryTarget === value
                          ? 'bg-[#EAF2FB] border-[#0B5CAD] text-[#0B5CAD]'
                          : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {(deliveryTarget === 'phone_sms' || deliveryTarget === 'both') && (
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {t(
                      'የስልኩ SMS inbox ውስጥ እንዲገባ መሣሪያው ላይ ROLE_SMS (Default SMS) መፈቀድ አለበት።',
                      'Writing to the phone SMS inbox requires the app to hold Android ROLE_SMS.'
                    )}
                  </p>
                )}
              </div>

              <button
                type="button"
                disabled={sending || selectedIds.length === 0 || !messageDraft.trim()}
                onClick={() => void handleSend()}
                className="w-full mt-5 min-h-[48px] rounded-xl bg-[#0B5CAD] text-white text-sm font-semibold hover:bg-[#094a8c] disabled:opacity-45 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>
                  {sending
                    ? t('እየተላከ ነው...', 'Sending...')
                    : t(`በ "${companyName}" ላክ`, `Send as "${companyName}"`)}
                </span>
              </button>

              {!isOnline && (
                <div className="mt-4 p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs text-amber-800">
                  <WifiOff className="w-4 h-4 shrink-0" />
                  <span>
                    {t(
                      'Offline ነዎት — የሚልኩት መልዕክት ተቀምጦ internet ሲመለስ በራሱ ይላካል።',
                      'You are offline — messages will be queued and auto-sent when reconnected.'
                    )}
                  </span>
                </div>
              )}

              {sendFeedback && (
                <p className="mt-3 text-xs font-medium text-slate-700">{sendFeedback}</p>
              )}

              {outbox.length > 0 && (
                <div className="mt-5 pt-4 border-t border-slate-100 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <Clock className="w-3.5 h-3.5 text-amber-600" />
                      <span>
                        {t('Offline Queue (በመጠበቅ ላይ)', 'Offline Queue')} ({outbox.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={flushingOutbox || !isOnline}
                      onClick={() => void flushOutbox()}
                      className="text-xs font-semibold text-[#0B5CAD] hover:underline disabled:opacity-45 flex items-center gap-1"
                    >
                      <RefreshCw
                        className={`w-3 h-3 ${flushingOutbox ? 'animate-spin' : ''}`}
                      />
                      <span>{t('አሁን ላክ', 'Retry now')}</span>
                    </button>
                  </div>
                  <div className="space-y-2">
                    {outbox.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] text-slate-500 truncate">
                            {item.deviceLabels.join(', ')} · {formatShortTime(item.createdAt)}
                          </div>
                          <p className="text-xs text-slate-800 mt-1 line-clamp-2 whitespace-pre-wrap">
                            {item.body}
                          </p>
                          <div className="text-[11px] text-slate-500 mt-1">
                            {item.playSound ? t('በድምፅ', 'Sound ON') : t('ዝምታ', 'Silent')} ·{' '}
                            {item.deliveryTarget === 'both'
                              ? t('RamChat + SMS', 'RamChat + SMS')
                              : item.deliveryTarget === 'phone_sms'
                                ? t('የስልኩ SMS', 'Phone SMS')
                                : t('RamChat ብቻ', 'RamChat Only')}
                          </div>
                          {item.lastError && (
                            <p className="text-[11px] text-red-600 mt-1">{item.lastError}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveQueuedItem(item.id)}
                          aria-label={t('አጥፋ', 'Remove queued message')}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        )}

        {/* DEVICES VIEW */}
        {view === 'devices' && (
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            {devices.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500">
                {t('ምንም መሣሪያ አልተመዘገበም።', 'No devices registered yet.')}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {devices.map((d) => (
                  <div
                    key={d.deviceId}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 flex-1">
                      {renamingId === d.deviceId ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            className="h-9 px-3 rounded-lg bg-slate-100 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B5CAD]/30"
                          />
                          <button
                            type="button"
                            onClick={() => void handleRenameDevice(d.deviceId)}
                            className="h-9 px-3 rounded-lg bg-[#0B5CAD] text-white text-xs font-semibold"
                          >
                            {t('አስቀምጥ', 'Save')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setRenamingId(null)}
                            className="h-9 px-3 rounded-lg bg-slate-100 text-slate-700 text-xs font-semibold"
                          >
                            {t('ተው', 'Cancel')}
                          </button>
                        </div>
                      ) : (
                        <div className="text-sm font-bold text-slate-900">{d.label}</div>
                      )}
                      <div className="text-xs text-slate-500 mt-1 tabular-nums">
                        {d.model} · {d.androidVersion} ·{' '}
                        {d.isDefaultSms ? 'Default SMS' : 'Not Default'} ·{' '}
                        {d.hasFcmToken ? 'FCM ready' : 'Pull sync'} ·{' '}
                        {formatShortTime(d.lastSeenAt)}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5 truncate">
                        {d.deviceId}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedIds([d.deviceId]);
                          setView('send');
                        }}
                        className="min-h-[38px] px-3 rounded-lg bg-[#EAF2FB] text-[#0B5CAD] text-xs font-semibold hover:bg-[#d8e8f9]"
                      >
                        {t('መልዕክት ላክ', 'Message')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(d.deviceId);
                          setRenameDraft(d.label);
                        }}
                        aria-label="Rename device"
                        className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center hover:bg-slate-200"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteDevice(d.deviceId)}
                        aria-label="Delete device"
                        className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-100 text-red-600 flex items-center justify-center hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* HISTORY VIEW */}
        {view === 'history' && (
          <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-sm font-bold text-slate-900">
                {t('የተላኩ መልዕክቶች', 'All Sent Messages')} ({filteredMessages.length})
              </div>
              <select
                value={historyFilterDevice}
                onChange={(e) => setHistoryFilterDevice(e.target.value)}
                className="h-10 px-3 rounded-lg bg-slate-100 text-xs font-medium text-slate-800 focus:outline-none"
              >
                <option value="">{t('ሁሉም መሣሪያዎች', 'All devices')}</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            {filteredMessages.length === 0 ? (
              <div className="p-12 text-center text-sm text-slate-500">
                {t('እስካሁን የተላከ መልዕክት የለም።', 'No messages sent yet.')}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredMessages.map((m) => (
                  <div key={m.id} className="p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
                      <span>
                        <strong className="text-slate-900">{m.senderName}</strong> →{' '}
                        {m.deviceLabel || m.deviceId}
                      </span>
                      <span className="flex items-center gap-1.5">
                        {m.status === 'read' || m.status === 'delivered' ? (
                          <CheckCheck className="w-3.5 h-3.5 text-[#0B5CAD]" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        {statusLabel(m.status)} · {formatShortTime(m.createdAt)}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {m.body}
                    </p>
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      {m.playSound === false ? t('ዝምታ (Silent)', 'Silent') : t('በድምፅ (Sound)', 'Sound ON')} ·{' '}
                      {m.deliveryTarget === 'both'
                        ? t('RamChat + የስልኩ SMS', 'RamChat + Phone SMS')
                        : m.deliveryTarget === 'phone_sms'
                          ? t('የስልኩ SMS ብቻ', 'Phone SMS Only')
                          : t('RamChat ብቻ', 'RamChat Only')}
                    </p>
                    {m.pushError && (
                      <p className="mt-1.5 text-xs text-amber-700">{m.pushError}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* LIVE TEST DEVICE SIMULATOR */}
        {view === 'test-device' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <h2 className="text-base font-bold text-slate-900">
                {t('የAndroid Message App API ሙከራ', 'Register Test Android Device')}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                {t(
                  'ይህ በቀጥታ እውነተኛውን /api/directsms/device/register endpoint በመጠቀም ልዩ deviceId እና deviceToken ይፈጥራል።',
                  'Calls the real /api/directsms/device/register endpoint to create a unique deviceId and hashed deviceToken.'
                )}
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t('የመሣሪያ ስም', 'Device Label')}
                </label>
                <input
                  type="text"
                  value={simLabel}
                  onChange={(e) => setSimLabel(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl bg-slate-100 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B5CAD]/30"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  {t('Model', 'Model')}
                </label>
                <input
                  type="text"
                  value={simModel}
                  onChange={(e) => setSimModel(e.target.value)}
                  className="w-full h-11 px-4 rounded-xl bg-slate-100 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0B5CAD]/30"
                />
              </div>
              <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simDefaultSms}
                  onChange={(e) => setSimDefaultSms(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#0B5CAD]"
                />
                <span>{t('Default SMS Role (ROLE_SMS)', 'Default SMS Role (ROLE_SMS)')}</span>
              </label>

              <button
                type="button"
                disabled={simBusy}
                onClick={() => void handleRegisterSimDevice()}
                className="w-full min-h-[46px] rounded-xl bg-[#0B5CAD] text-white text-sm font-semibold hover:bg-[#094a8c] disabled:opacity-50"
              >
                {simDevice
                  ? t('መሣሪያውን አዘምን (Re-register)', 'Update Registered Device')
                  : t('መሣሪያውን መዝግብ (Register)', 'Register Test Device')}
              </button>

              {simNote && <p className="text-xs font-medium text-slate-700">{simNote}</p>}
            </section>

            <section className="bg-white rounded-2xl border border-slate-200 p-6">
              <div className="flex items-center justify-between gap-2 mb-4">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Inbox className="w-4 h-4 text-[#0B5CAD]" />
                  <span>{t('የመሣሪያው Inbox', 'Device Inbox')}</span>
                </h2>
                {simDevice && (
                  <button
                    type="button"
                    disabled={simBusy}
                    onClick={() => void handlePullSimInbox()}
                    className="min-h-[36px] px-3 rounded-lg bg-slate-100 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                  >
                    {t('መልዕክቶችን ጫን', 'Pull Inbox')}
                  </button>
                )}
              </div>

              {!simDevice ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  {t('መጀመሪያ የሙከራ መሣሪያ ይመዝግቡ።', 'Register a test device first.')}
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="text-xs text-slate-500 font-mono truncate">
                    {simDevice.deviceId}
                  </div>
                  {simDevice.messages.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">
                      {t(
                        'ምንም መልዕክት የለም። ከ"Send" ትር መልዕክት ልከው "Pull Inbox" ይጫኑ።',
                        'No messages yet. Send one from the Send tab, then tap Pull Inbox.'
                      )}
                    </p>
                  ) : (
                    <>
                      <div className="divide-y divide-slate-100">
                        {simDevice.messages.map((m) => (
                          <div key={m.id} className="py-3">
                            <div className="flex items-center justify-between text-xs text-slate-500">
                              <span className="font-semibold text-slate-900">{m.senderName}</span>
                              <span>
                                {statusLabel(m.status)} · {formatShortTime(m.createdAt)}
                              </span>
                            </div>
                            <p className="text-sm text-slate-800 mt-1">{m.body}</p>
                            <p className="text-[11px] text-slate-500 mt-1">
                              {m.playSound === false ? t('ዝምታ', 'Silent') : t('በድምፅ', 'Sound ON')} ·{' '}
                              {m.deliveryTarget === 'both'
                                ? t('RamChat + የስልኩ SMS', 'RamChat + Phone SMS')
                                : m.deliveryTarget === 'phone_sms'
                                  ? t('የስልኩ SMS', 'Phone SMS')
                                  : t('RamChat ብቻ', 'RamChat Only')}
                            </p>
                          </div>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 pt-2">
                        <button
                          type="button"
                          disabled={simBusy}
                          onClick={() => void handleAckSimMessages('delivered')}
                          className="min-h-[42px] rounded-xl bg-slate-100 text-xs font-semibold text-slate-800 hover:bg-slate-200"
                        >
                          {t('ደርሷል በል (Delivered)', 'Ack Delivered')}
                        </button>
                        <button
                          type="button"
                          disabled={simBusy}
                          onClick={() => void handleAckSimMessages('read')}
                          className="min-h-[42px] rounded-xl bg-[#0B5CAD] text-white text-xs font-semibold hover:bg-[#094a8c]"
                        >
                          {t('ተነቧል በል (Read)', 'Ack Read')}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
