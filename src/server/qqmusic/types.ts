import type {
  AudioQuality,
  ErrorCode,
  PlaylistSummary,
  QQAuthStatus,
  Track,
} from '../../shared/types.js';

export type QRLoginState =
  | 'PENDING'
  | 'SCANNED'
  | 'CONFIRMED'
  | 'EXPIRED'
  | 'REFUSED';

export interface QQCookieData {
  cookieString: string;
  uin: string;
  qqmusicKey: string;
  nickname?: string;
}

export interface QQSessionData {
  sessionToken: string;
  cookieString: string;
  uin: string;
  qqmusicKey: string;
  nickname?: string;
  authMode: 'qrcode' | 'cookie' | 'mock';
  createdAt: number;
}

export interface QRLoginInitResult {
  qrKey: string;
  qrImageDataUrl: string;
  expiresInSec: number;
}

export interface QRLoginStatusResult {
  status: QRLoginState;
  cookieData?: QQCookieData;
  message?: string;
}

export type StreamResolveResult =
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

export interface IQQMusicAdapter {
  search(keyword: string, limit?: number): Promise<Track[]>;
  initQrLogin(): Promise<QRLoginInitResult>;
  checkQrLogin(qrKey: string): Promise<QRLoginStatusResult>;
  parseCookie(cookieStr: string): Promise<QQCookieData>;
  getUserPlaylists(session: QQSessionData): Promise<PlaylistSummary[]>;
  getPlaylistTracks(
    playlistId: string,
    session?: QQSessionData,
  ): Promise<Track[]>;
  addTrackToPlaylist(
    playlistId: string,
    track: {
      mid: string;
      id?: number;
      title?: string;
      artist?: string;
      album?: string;
      coverUrl?: string;
      durationSec?: number;
    },
    session: QQSessionData,
    dirId?: number,
  ): Promise<{ added: true; playlistId: string; mid: string }>;
  resolvePlayUrl(
    mid: string,
    session?: QQSessionData,
    quality?: AudioQuality,
  ): Promise<StreamResolveResult>;
  getRecommendTracks(session?: QQSessionData): Promise<Track[]>;
  getLyric(mid: string, session?: QQSessionData): Promise<string>;
}

export interface QQAuthStatusResponse extends QQAuthStatus {
  authenticated: boolean;
}

export class QQMusicError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;

  constructor(code: ErrorCode, message: string, statusCode = 400) {
    super(message);
    this.name = 'QQMusicError';
    this.code = code;
    this.statusCode = statusCode;
  }
}
