'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';

interface IncomingMessage {
  id: string;
  senderName: string;
  text: string;
  time: string;
  receivedAtMs: number;
}

const TEN_MINUTES_MS = 10 * 60 * 1000;
const LONG_PRESS_TOGGLE_MS = 60 * 1000; // 1 minute continuous hold

function formatNowTime(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

declare global {
  interface Window {
    onRamChatIncoming?: (payload: {
      id?: string;
      senderName?: string;
      body?: string;
      createdAt?: string;
    }) => void;
    RamChatBridge?: {
      exitApp?: () => void;
    };
  }
}

export default function CompanionAppPreview() {
  const [messages, setMessages] = useState<IncomingMessage[]>([]);
  const [showMessages, setShowMessages] = useState(false);

  const holdTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const pressingRef = useRef(false);

  useEffect(() => {
    window.onRamChatIncoming = (payload) => {
      const sender = String(payload?.senderName || '').trim();
      const text = String(payload?.body || '').trim();
      if (!text) return;

      const parsedTime = payload?.createdAt ? Date.parse(payload.createdAt) : NaN;
      const receivedAtMs = Number.isFinite(parsedTime) ? parsedTime : Date.now();
      if (Date.now() - receivedAtMs >= TEN_MINUTES_MS) return;

      const id = String(payload?.id || `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
      const time = formatNowTime();

      setMessages((prev) => {
        if (prev.some((m) => m.id === id)) return prev;
        const fresh = prev.filter((m) => Date.now() - m.receivedAtMs < TEN_MINUTES_MS);
        return [...fresh, { id, senderName: sender, text, time, receivedAtMs }];
      });
    };

    const cleanupTimer = window.setInterval(() => {
      const now = Date.now();
      setMessages((prev) => {
        const next = prev.filter((m) => now - m.receivedAtMs < TEN_MINUTES_MS);
        return next.length === prev.length ? prev : next;
      });
    }, 15_000);

    return () => {
      delete window.onRamChatIncoming;
      window.clearInterval(cleanupTimer);
      if (holdTimerRef.current !== null) {
        window.clearTimeout(holdTimerRef.current);
      }
    };
  }, []);

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const handlePressStart = () => {
    if (pressingRef.current) return;
    pressingRef.current = true;
    longPressTriggeredRef.current = false;
    clearHoldTimer();
    holdTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      holdTimerRef.current = null;
      setShowMessages((v) => !v);
    }, LONG_PRESS_TOGGLE_MS);
  };

  const handlePressEnd = () => {
    if (!pressingRef.current) return;
    pressingRef.current = false;
    clearHoldTimer();
    if (!longPressTriggeredRef.current) {
      if (window.RamChatBridge && typeof window.RamChatBridge.exitApp === 'function') {
        window.RamChatBridge.exitApp();
      } else if (window.history.length > 1) {
        window.history.back();
      }
    }
    longPressTriggeredRef.current = false;
  };

  const handlePressCancel = () => {
    pressingRef.current = false;
    clearHoldTimer();
    longPressTriggeredRef.current = false;
  };

  return (
    <main className="h-[100dvh] w-full bg-slate-950 text-slate-100 flex flex-col overflow-hidden select-none">
      <div className="px-4 py-3 shrink-0">
        <button
          type="button"
          onPointerDown={handlePressStart}
          onPointerUp={handlePressEnd}
          onPointerLeave={handlePressCancel}
          onPointerCancel={handlePressCancel}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Back"
          className="w-10 h-10 rounded-xl text-slate-300 hover:bg-slate-800/70 hover:text-white flex items-center justify-center transition touch-none select-none"
        >
          <ArrowLeft className="w-5 h-5 pointer-events-none" />
        </button>
      </div>

      {showMessages && (
        <div className="flex-1 px-4 sm:px-6 pb-6 overflow-y-auto flex flex-col gap-3">
          {messages.map((msg) => (
            <div key={msg.id} className="flex justify-start">
              <div className="max-w-[85%] sm:max-w-[65%] rounded-2xl rounded-bl-none bg-slate-800 border border-slate-700 px-4 py-3 text-sm leading-relaxed text-slate-100 select-text">
                {msg.senderName && (
                  <div className="text-[11px] font-semibold text-indigo-300 mb-1">
                    {msg.senderName}
                  </div>
                )}
                <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                <div className="text-[10px] mt-1.5 text-right text-slate-400 tabular-nums">
                  {msg.time}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
