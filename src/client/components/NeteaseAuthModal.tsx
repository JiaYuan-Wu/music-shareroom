import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, KeyRound, Loader2, LogOut, QrCode, RefreshCw, X } from 'lucide-react';
import type { ApiResponse, NeteaseAuthStatus } from '../../shared/types';

export interface NeteaseAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  authStatus: NeteaseAuthStatus | null;
  onAuthSuccess: (sessionToken: string, auth: NeteaseAuthStatus) => void;
  onLogout: () => void;
}

type AuthTab = 'qrcode' | 'cookie';
type QrPollStatus = 'PENDING' | 'SCANNED' | 'CONFIRMED' | 'EXPIRED' | 'REFUSED';

export const NeteaseAuthModal: React.FC<NeteaseAuthModalProps> = ({
  isOpen,
  onClose,
  authStatus,
  onAuthSuccess,
  onLogout,
}) => {
  const [tab, setTab] = useState<AuthTab>('qrcode');

  // QR state
  const [qrKey, setQrKey] = useState<string | null>(null);
  const [qrImageDataUrl, setQrImageDataUrl] = useState<string | null>(null);
  const [qrStatus, setQrStatus] = useState<QrPollStatus>('PENDING');
  const [qrLoading, setQrLoading] = useState(false);

  // Cookie state (kept ephemeral, cleared immediately after submit)
  const [cookieText, setCookieText] = useState('');
  const [cookieLoading, setCookieLoading] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchQrCode = useCallback(async () => {
    setQrLoading(true);
    setErrorMsg(null);
    setQrStatus('PENDING');
    try {
      const res = await fetch('/api/netease/auth/qrcode', { method: 'POST' });
      const json = (await res.json()) as ApiResponse<{
        qrKey: string;
        qrImageDataUrl: string;
        expiresInSec: number;
      }>;
      if (!json.ok) {
        setErrorMsg(json.error.message || '生成网易云二维码失败');
        setQrKey(null);
        setQrImageDataUrl(null);
      } else {
        setQrKey(json.data.qrKey);
        setQrImageDataUrl(json.data.qrImageDataUrl);
      }
    } catch {
      setErrorMsg('网络异常，无法生成二维码');
    } finally {
      setQrLoading(false);
    }
  }, []);

  // Auto-load QR code when modal opens on qrcode tab
  useEffect(() => {
    if (isOpen && tab === 'qrcode' && !qrKey && !qrLoading) {
      void fetchQrCode();
    }
  }, [isOpen, tab, qrKey, qrLoading, fetchQrCode]);

  // Poll QR status
  useEffect(() => {
    if (!isOpen || tab !== 'qrcode' || !qrKey) return;
    if (qrStatus === 'CONFIRMED' || qrStatus === 'EXPIRED' || qrStatus === 'REFUSED') return;

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(
          `/api/netease/auth/qrcode/status?qrKey=${encodeURIComponent(qrKey)}`,
        );
        const json = (await res.json()) as ApiResponse<{
          status: QrPollStatus;
          sessionToken?: string;
          auth?: NeteaseAuthStatus;
        }>;
        if (!json.ok) return;

        setQrStatus(json.data.status);
        if (json.data.status === 'CONFIRMED' && json.data.sessionToken && json.data.auth) {
          onAuthSuccess(json.data.sessionToken, json.data.auth);
          onClose();
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [isOpen, tab, qrKey, qrStatus, onAuthSuccess, onClose]);

  const handleCookieSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawCookie = cookieText.trim();
    if (!rawCookie) return;

    setCookieLoading(true);
    setErrorMsg(null);

    try {
      const res = await fetch('/api/netease/auth/cookie', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cookie: rawCookie }),
      });
      const json = (await res.json()) as ApiResponse<{
        sessionToken: string;
        auth: NeteaseAuthStatus;
      }>;
      if (!json.ok) {
        setErrorMsg(json.error.message || 'Cookie 校验失败');
      } else {
        setCookieText('');
        onAuthSuccess(json.data.sessionToken, json.data.auth);
        onClose();
      }
    } catch {
      setErrorMsg('网络异常，Cookie 登录失败');
    } finally {
      setCookieLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-100">网易云音乐账号授权</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {authStatus?.authenticated && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5">
            <div className="flex items-center gap-2 text-xs text-rose-200">
              <CheckCircle2 className="h-4 w-4 text-rose-400" />
              <span>
                已登录: {authStatus.nickname || authStatus.uid || '网易云用户'}
                {authStatus.authMode ? ` (${authStatus.authMode})` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2 py-1 text-xs text-slate-300 hover:bg-rose-500/20 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" />
              退出
            </button>
          </div>
        )}

        {/* Mode tabs */}
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-950/70 p-1">
          <button
            type="button"
            onClick={() => {
              setTab('qrcode');
              setErrorMsg(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'qrcode'
                ? 'bg-rose-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <QrCode className="h-4 w-4" />
            网易云扫码登录
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('cookie');
              setErrorMsg(null);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
              tab === 'cookie'
                ? 'bg-rose-500 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <KeyRound className="h-4 w-4" />
            粘贴 Cookie 登录
          </button>
        </div>

        {errorMsg && (
          <div className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {errorMsg}
          </div>
        )}

        {tab === 'qrcode' ? (
          <div className="flex flex-col items-center py-2 text-center">
            <div className="flex h-48 w-48 items-center justify-center overflow-hidden rounded-2xl border border-slate-700 bg-white p-2">
              {qrLoading ? (
                <Loader2 className="h-8 w-8 animate-spin text-slate-700" />
              ) : qrImageDataUrl ? (
                <img
                  src={qrImageDataUrl}
                  alt="网易云登录二维码"
                  className="h-full w-full object-contain"
                />
              ) : (
                <span className="text-xs text-slate-500">暂无二维码</span>
              )}
            </div>

            <p className="mt-3 text-xs text-slate-300">
              {qrStatus === 'PENDING' && '请使用网易云音乐 App 扫描二维码授权'}
              {qrStatus === 'SCANNED' && '已扫码，请在手机上确认登录'}
              {qrStatus === 'CONFIRMED' && '登录成功！'}
              {qrStatus === 'EXPIRED' && '二维码已过期，请刷新重试'}
              {qrStatus === 'REFUSED' && '已拒绝授权，请重新扫码'}
            </p>

            <button
              type="button"
              onClick={fetchQrCode}
              disabled={qrLoading}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              刷新二维码
            </button>
          </div>
        ) : (
          <form onSubmit={handleCookieSubmit} className="flex flex-col gap-3">
            <p className="text-xs leading-relaxed text-slate-400">
              从浏览器开发者工具复制网易云音乐 Cookie（需包含{' '}
              <code className="rounded bg-slate-800 px-1 text-rose-300">MUSIC_U</code>
              ）。前端仅保存脱敏后的 sessionToken，绝不持久化原始 Cookie。
            </p>
            <textarea
              rows={4}
              value={cookieText}
              onChange={(e) => setCookieText(e.target.value)}
              placeholder="MUSIC_U=...;"
              className="w-full rounded-xl border border-slate-700 bg-slate-950/80 p-3 font-mono text-xs text-slate-100 placeholder-slate-600 outline-none focus:border-rose-500"
            />
            <button
              type="submit"
              disabled={cookieLoading || !cookieText.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cookieLoading && <Loader2 className="h-4 w-4 animate-spin" />}
              验证并登录
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
