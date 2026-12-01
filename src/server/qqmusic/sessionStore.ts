import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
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
  private readonly persistPath: string | null;

  constructor(persistPath?: string) {
    if (persistPath !== undefined) {
      this.persistPath = persistPath.trim() ? persistPath : null;
    } else if (process.env.NODE_ENV !== 'test') {
      this.persistPath = resolve(process.cwd(), '.data/qq_sessions.json');
    } else {
      this.persistPath = null;
    }
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!this.persistPath || !existsSync(this.persistPath)) {
      return;
    }
    try {
      const raw = readFileSync(this.persistPath, 'utf8');
      const parsed = JSON.parse(raw) as
        | QQSessionData[]
        | { sessions?: unknown[]; latestActiveToken?: string | null };
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.sessions)
          ? parsed.sessions
          : [];
      for (const item of list) {
        if (
          item &&
          typeof item === 'object' &&
          typeof (item as QQSessionData).sessionToken === 'string' &&
          typeof (item as QQSessionData).cookieString === 'string' &&
          typeof (item as QQSessionData).uin === 'string' &&
          typeof (item as QQSessionData).qqmusicKey === 'string'
        ) {
          const s = item as QQSessionData;
          this.sessions.set(s.sessionToken, s);
        }
      }
      if (
        !Array.isArray(parsed) &&
        typeof parsed?.latestActiveToken === 'string' &&
        this.sessions.has(parsed.latestActiveToken)
      ) {
        this.latestActiveToken = parsed.latestActiveToken;
      } else {
        this.getLatestActiveSession();
      }
    } catch {
      // 文件损坏或不可读时安全忽略
    }
  }

  private persistToDisk(): void {
    if (!this.persistPath) {
      return;
    }
    try {
      mkdirSync(dirname(this.persistPath), { recursive: true });
      const payload = {
        latestActiveToken: this.latestActiveToken,
        sessions: Array.from(this.sessions.values()),
      };
      writeFileSync(this.persistPath, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // 忽略落盘异常，避免阻断主流程
    }
  }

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
    this.persistToDisk();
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
    if (deleted) {
      this.persistToDisk();
    }
    return deleted;
  }

  clear(): void {
    this.sessions.clear();
    this.latestActiveToken = null;
    this.persistToDisk();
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
