import type {
  AudioQuality,
  ErrorCode,
  NeteaseAuthStatus,
  PlaylistSummary,
  Track,
} from '../../shared/types.js';

export type NeteaseQRLoginState =
  | 'PENDING'
  | 'SCANNED'
  | 'CONFIRMED'
  | 'EXPIRED'
  | 'REFUSED';

export interface NeteaseCookieData {
  cookieString: string;
  uid: string;
  nickname?: string;
}

export interface NeteaseSessionData {
  sessionToken: string;
  cookieString: string;
  uid: string;
  nickname?: string;
  authMode: 'qrcode' | 'cookie' | 'mock';
  createdAt: number;
}

export interface NeteaseQRLoginInitResult {
  qrKey: string;
  qrImageDataUrl: string;
  expiresInSec: number;
}

export interface NeteaseQRLoginStatusResult {
  status: NeteaseQRLoginState;
  cookieData?: NeteaseCookieData;
  message?: string;
}

export type NeteaseStreamResolveResult =
  | {
      type: 'url';
      url: string;
      contentType?: string;
      headers?: Record<string, string>;
    }
  | {
      type: 'buffer';
      buffer: Buffer;
      contentType: string;
    };

export interface INeteaseMusicAdapter {
  initQrLogin(): Promise<NeteaseQRLoginInitResult>;
  checkQrLogin(qrKey: string): Promise<NeteaseQRLoginStatusResult>;
  parseCookie(cookieStr: string): Promise<NeteaseCookieData>;
  getUserPlaylists(session: NeteaseSessionData): Promise<PlaylistSummary[]>;
  getPlaylistTracks(
    playlistId: string,
    session?: NeteaseSessionData,
  ): Promise<Track[]>;
  resolvePlayUrl(
    id: string | number,
    session?: NeteaseSessionData,
    quality?: AudioQuality,
  ): Promise<NeteaseStreamResolveResult>;
  getLyric(id: string): Promise<string>;
}

export interface NeteaseAuthStatusResponse extends NeteaseAuthStatus {
  authenticated: boolean;
}

export class NeteaseMusicError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;

  constructor(code: ErrorCode, message: string, statusCode = 400) {
    super(message);
    this.name = 'NeteaseMusicError';
    this.code = code;
    this.statusCode = statusCode;
  }
}
