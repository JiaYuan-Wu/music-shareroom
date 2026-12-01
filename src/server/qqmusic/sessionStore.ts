import { randomUUID } from 'node:crypto';
import type { QQAuthStatus } from '../../shared/types.js';
import type { QQSessionData } from './types.js';

export interface CreateSessionInput {
  cookieString: string;
  uin: string;
  qqmusicKey: string;
  nickname?: string;
  authMode: 'qrcode' | 'cookie' | 'mock';
}

function maskUin(uin: string): string {
  const clean = uin.trim();
  if (clean.length <= 4) {
    return '****';
  }
  return `${clean.slice(0, 2)}****${clean.slice(-2)}`;
}

/**
 * 内存会话存储：管理 sessionToken 到 QQ 登录态的映射。
 * 严格禁止向外部返回原始 cookieString 或 qqmusicKey。
 */
export class SessionStore {
  private readonly sessions = new Map<string, QQSessionData>();
  private latestActiveToken: string | null = null;

  createSession(input: CreateSessionInput): QQSessionData {
    const sessionToken = randomUUID();
    const session: QQSessionData = {
      sessionToken,
      cookieString: input.cookieString,
      uin: input.uin,
      qqmusicKey: input.qqmusicKey,
      nickname: input.nickname,
      authMode: input.authMode,
      createdAt: Date.now(),
    };
    this.sessions.set(sessionToken, session);
    this.latestActiveToken = sessionToken;
    return session;
  }

  getSession(sessionToken?: string | null): QQSessionData | null {
    if (!sessionToken) {
      return null;
    }
    return this.sessions.get(sessionToken) ?? null;
  }

  getLatestActiveSession(): QQSessionData | null {
    if (this.latestActiveToken) {
      const latest = this.sessions.get(this.latestActiveToken);
      if (latest) {
        return latest;
      }
    }
    let fallback: QQSessionData | null = null;
    for (const session of this.sessions.values()) {
      if (!fallback || session.createdAt >= fallback.createdAt) {
        fallback = session;
      }
    }
    this.latestActiveToken = fallback?.sessionToken ?? null;
    return fallback;
  }

  deleteSession(sessionToken: string): boolean {
    const deleted = this.sessions.delete(sessionToken);
    if (this.latestActiveToken === sessionToken) {
      this.latestActiveToken = null;
      this.getLatestActiveSession();
    }
    return deleted;
  }

  clear(): void {
    this.sessions.clear();
    this.latestActiveToken = null;
  }

  toAuthStatus(session: QQSessionData | null | undefined): QQAuthStatus {
    if (!session) {
      return { authenticated: false };
    }
    return {
      authenticated: true,
      uin: maskUin(session.uin),
      nickname: session.nickname,
      authMode: session.authMode,
      expiresHint: '会话有效',
    };
  }
}
