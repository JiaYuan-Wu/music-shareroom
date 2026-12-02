import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import type { AudioQuality, PlaylistSummary, Track } from '../../shared/types.js';
import { parseNeteaseCookieString } from './adapter.js';
import {
  NeteaseMusicError,
  type INeteaseMusicAdapter,
  type NeteaseCookieData,
  type NeteaseQRLoginInitResult,
  type NeteaseQRLoginState,
  type NeteaseQRLoginStatusResult,
  type NeteaseSessionData,
  type NeteaseStreamResolveResult,
} from './types.js';

const MOCK_NETEASE_TRACKS: Track[] = [
  {
    mid: '186016',
    id: 186016,
    title: '晴天 (Netease Mock)',
    artist: '周杰伦',
    album: '叶惠美',
    coverUrl: 'https://p2.music.126.net/mock-cover-1.jpg',
    durationSec: 269,
    source: 'netease',
  },
  {
    mid: '1901371647',
    id: 1901371647,
    title: '孤勇者 (Netease Mock)',
    artist: '陈奕迅',
    album: '孤勇者',
    coverUrl: 'https://p2.music.126.net/mock-cover-2.jpg',
    durationSec: 256,
    source: 'netease',
  },
  {
    mid: '999999',
    id: 999999,
    title: 'VIP 受限测试曲目 (unavailable)',
    artist: '测试歌手',
    album: '测试专辑',
    durationSec: 180,
    source: 'netease',
  },
];

const MOCK_NETEASE_PLAYLISTS: Array<
  PlaylistSummary & { trackIds: string[] }
> = [
  {
    id: 'ne_pl_favorites',
    title: '我喜欢的网易云音乐 (Mock)',
    coverUrl: 'https://p2.music.126.net/mock-pl-1.jpg',
    songCount: 2,
    trackIds: ['186016', '1901371647'],
  },
  {
    id: 'ne_pl_coding',
    title: '深夜写代码歌单 (Mock)',
    songCount: 2,
    trackIds: ['1901371647', '999999'],
  },
];

function createSilentWavBuffer(durationSec = 1): Buffer {
  const sampleRate = 8000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const dataSize = sampleRate * numChannels * (bitsPerSample / 8) * durationSec;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * numChannels * (bitsPerSample / 8), 28);
  buffer.writeUInt16LE(numChannels * (bitsPerSample / 8), 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  return buffer;
}

const DEFAULT_MOCK_WAV = createSilentWavBuffer(1);

export class MockNeteaseMusicAdapter implements INeteaseMusicAdapter {
  private readonly qrStates = new Map<
    string,
    { polls: number; forcedState?: NeteaseQRLoginState }
  >();

  setQrState(qrKey: string, state: NeteaseQRLoginState): void {
    const existing = this.qrStates.get(qrKey) ?? { polls: 0 };
    existing.forcedState = state;
    this.qrStates.set(qrKey, existing);
  }

  async initQrLogin(): Promise<NeteaseQRLoginInitResult> {
    const qrKey = `mock_ne_qr_${randomUUID().slice(0, 8)}`;
    this.qrStates.set(qrKey, { polls: 0 });
    const qrImageDataUrl = await QRCode.toDataURL(
      `https://music.163.com/login?codekey=${qrKey}`,
      { width: 220, margin: 1 },
    );
    return {
      qrKey,
      qrImageDataUrl,
      expiresInSec: 120,
    };
  }

  async checkQrLogin(qrKey: string): Promise<NeteaseQRLoginStatusResult> {
    const entry = this.qrStates.get(qrKey);
    if (!entry) {
      return { status: 'EXPIRED', message: '二维码不存在或已过期' };
    }

    if (entry.forcedState) {
      if (entry.forcedState === 'CONFIRMED') {
        return {
          status: 'CONFIRMED',
          cookieData: {
            cookieString:
              'MUSIC_U=mock_netease_qr_secret_token; __csrf=mock_csrf_token',
            uid: '123456789',
            nickname: 'Mock网易云VIP',
          },
        };
      }
      return { status: entry.forcedState };
    }

    entry.polls += 1;
    if (entry.polls === 1) {
      return { status: 'PENDING', message: '等待扫码' };
    }
    if (entry.polls === 2) {
      return { status: 'SCANNED', message: '已扫码，等待手机端确认' };
    }

    return {
      status: 'CONFIRMED',
      cookieData: {
        cookieString:
          'MUSIC_U=mock_netease_qr_secret_token; __csrf=mock_csrf_token',
        uid: '123456789',
        nickname: 'Mock网易云VIP',
      },
    };
  }

  async parseCookie(cookieStr: string): Promise<NeteaseCookieData> {
    const { cookieString } = parseNeteaseCookieString(cookieStr);
    const uidMatch = /(?:^|;\s*)__uid=(\d+)/.exec(cookieString);
    return {
      cookieString,
      uid: uidMatch ? uidMatch[1] : '8877665544',
      nickname: 'Mock网易云用户',
    };
  }

  async getUserPlaylists(
    _session: NeteaseSessionData,
  ): Promise<PlaylistSummary[]> {
    return MOCK_NETEASE_PLAYLISTS.map(({ trackIds: _ids, ...summary }) => ({
      ...summary,
    }));
  }

  async getPlaylistTracks(
    playlistId: string,
    _session?: NeteaseSessionData,
  ): Promise<Track[]> {
    const pl = MOCK_NETEASE_PLAYLISTS.find((item) => item.id === playlistId);
    if (!pl) {
      return [];
    }
    return pl.trackIds
      .map((id) => MOCK_NETEASE_TRACKS.find((t) => t.mid === id))
      .filter((t): t is Track => Boolean(t));
  }

  async resolvePlayUrl(
    id: string | number,
    _session?: NeteaseSessionData,
    _quality?: AudioQuality,
  ): Promise<NeteaseStreamResolveResult> {
    const key = String(id).trim();
    if (key === '999999' || key === 'mock_ne_unavailable') {
      throw new NeteaseMusicError(
        'ERR_SONG_UNAVAILABLE',
        '该网易云曲目暂无可用播放链接（可能受 VIP 或版权限制）',
        404,
      );
    }

    return {
      type: 'buffer',
      buffer: DEFAULT_MOCK_WAV,
      contentType: 'audio/wav',
    };
  }

  async getLyric(id: string): Promise<string> {
    if (!String(id).trim()) {
      return '';
    }
    return [
      '[00:00.00]晴天 (Netease Mock) - 周杰伦',
      '[00:04.50]刮风这天 我试过握着你手',
      '[00:10.00]但偏偏 雨渐渐 大到我看你不见',
      '[00:16.50]还要多久 我才能在你身边',
    ].join('\n');
  }
}
