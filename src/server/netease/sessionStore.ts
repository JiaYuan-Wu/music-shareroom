import { randomUUID } from 'node:crypto';
import type { NeteaseAuthStatus } from '../../shared/types.js';
import type { NeteaseSessionData } from './types.js';

export interface CreateNeteaseSessionInput {
  cookieString: string;
  uid: string;
  nickname?: string;
  authMode: 'qrcode' | 'cookie' | 'mock';
}

function maskUid(uid: string): string {
  const clean = uid.trim();
  if (clean.length <= 4) {
    return '****';
  }
  return `${clean.slice(0, 2)}****${clean.slice(-2)}`;
}

/**
 * 内存会话存储：管理 sessionToken 到网易云登录态的映射。
 * 严格禁止向外部返回原始 cookieString 或 MUSIC_U。
 */
export class NeteaseSessionStore {
  private readonly sessions = new Map<string, NeteaseSessionData>();
  private latestActiveToken: string | null = null;

  createSession(input: CreateNeteaseSessionInput): NeteaseSessionData {
    const sessionToken = randomUUID();
    const session: NeteaseSessionData = {
      sessionToken,
      cookieString: input.cookieString,
      uid: input.uid,
      nickname: input.nickname,
      authMode: input.authMode,
      createdAt: Date.now(),
    };
    this.sessions.set(sessionToken, session);
    this.latestActiveToken = sessionToken;
    return session;
  }

  getSession(sessionToken?: string | null): NeteaseSessionData | null {
    if (!sessionToken) {
      return null;
    }
    return this.sessions.get(sessionToken) ?? null;
  }

  getLatestActiveSession(): NeteaseSessionData | null {
    if (this.latestActiveToken) {
      const latest = this.sessions.get(this.latestActiveToken);
      if (latest) {
        return latest;
      }
    }
    let fallback: NeteaseSessionData | null = null;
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

  toAuthStatus(
    session: NeteaseSessionData | null | undefined,
  ): NeteaseAuthStatus {
    if (!session) {
      return { authenticated: false };
    }
    return {
      authenticated: true,
      uid: maskUid(session.uid),
      nickname: session.nickname,
      authMode: session.authMode,
      expiresHint: '会话有效',
    };
  }
}
