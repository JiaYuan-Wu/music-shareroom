import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import type { AudioQuality, PlaylistSummary, Track } from '../../shared/types.js';
import { parseQQCookieString } from './adapter.js';
import {
  QQMusicError,
  type IQQMusicAdapter,
  type QQCookieData,
  type QQSessionData,
  type QRLoginInitResult,
  type QRLoginState,
  type QRLoginStatusResult,
  type StreamResolveResult,
} from './types.js';

const MOCK_TRACKS: Track[] = [
  {
    mid: 'mock_001',
    id: 1001,
    title: '晴天',
    artist: '周杰伦',
    album: '叶惠美',
    coverUrl: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000000MkMNI19ClKG.jpg',
    durationSec: 269,
    source: 'mock',
  },
  {
    mid: 'mock_002',
    id: 1002,
    title: '稻香',
    artist: '周杰伦',
    album: '魔杰座',
    coverUrl: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000002Neh8l0NzvoT.jpg',
    durationSec: 223,
    source: 'mock',
  },
  {
    mid: 'mock_003',
    id: 1003,
    title: '夜曲',
    artist: '周杰伦',
    album: '十一月的萧邦',
    coverUrl: 'https://y.gtimg.cn/music/photo_new/T002R300x300M0000024bjiL2aocxT.jpg',
    durationSec: 226,
    source: 'mock',
  },
  {
    mid: 'mock_004',
    id: 1004,
    title: '富士山下',
    artist: '陈奕迅',
    album: 'What\'s Going On...?',
    durationSec: 259,
    source: 'mock',
  },
  {
    mid: 'mock_unavailable',
    id: 1999,
    title: '版权受限测试曲目 (unavailable)',
    artist: '测试歌手',
    album: '测试专辑',
    durationSec: 180,
    source: 'mock',
  },
];

const MOCK_PLAYLISTS: Array<PlaylistSummary & { trackMids: string[] }> = [
  {
    id: 'mock_pl_favorites',
    title: '我喜欢的音乐 (Mock)',
    coverUrl: 'https://y.gtimg.cn/music/photo_new/T002R300x300M000000MkMNI19ClKG.jpg',
    songCount: 3,
    trackMids: ['mock_001', 'mock_002', 'mock_003'],
  },
  {
    id: 'mock_pl_work',
    title: '写代码专享 BGM (Mock)',
    songCount: 2,
    trackMids: ['mock_002', 'mock_004'],
  },
];

/**
 * 生成合法的 PCM WAV 静音音频缓冲区，用于离线测试音频流与 Range 请求。
 */
export function createSilentWavBuffer(durationSec = 1): Buffer {
  const sampleRate = 8000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const dataSize = sampleRate * numChannels * (bitsPerSample / 8) * durationSec;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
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

export class MockQQMusicAdapter implements IQQMusicAdapter {
  private readonly qrStates = new Map<
    string,
    { polls: number; forcedState?: QRLoginState }
  >();
  private readonly extraTracks = new Map<string, Track>();
  private readonly playlists: Array<PlaylistSummary & { trackMids: string[] }> =
    MOCK_PLAYLISTS.map((pl) => ({
      ...pl,
      trackMids: [...pl.trackMids],
    }));

  setQrState(qrKey: string, state: QRLoginState): void {
    const existing = this.qrStates.get(qrKey) ?? { polls: 0 };
    existing.forcedState = state;
    this.qrStates.set(qrKey, existing);
  }

  async parseCookie(cookieStr: string): Promise<QQCookieData> {
    const parsed = parseQQCookieString(cookieStr);
    return {
      ...parsed,
      nickname: 'MockQQ用户',
    };
  }

  async search(keyword: string, limit = 20): Promise<Track[]> {
    const clean = keyword.trim().toLowerCase();
    if (!clean) {
      throw new QQMusicError(
        'ERR_INVALID_PAYLOAD',
        '搜索关键词不能为空',
        400,
      );
    }
    const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 50);
    const matched = MOCK_TRACKS.filter(
      (t) =>
        t.title.toLowerCase().includes(clean) ||
        t.artist.toLowerCase().includes(clean) ||
        (t.album?.toLowerCase().includes(clean) ?? false) ||
        t.mid.toLowerCase().includes(clean),
    );
    return matched.slice(0, safeLimit);
  }

  async initQrLogin(): Promise<QRLoginInitResult> {
    const qrKey = `mock_qr_${randomUUID()}`;
    this.qrStates.set(qrKey, { polls: 0 });
    const qrImageDataUrl = await QRCode.toDataURL(
      `https://music-shareroom.local/mock-qr/${qrKey}`,
    );
    return {
      qrKey,
      qrImageDataUrl,
      expiresInSec: 120,
    };
  }

  async checkQrLogin(qrKey: string): Promise<QRLoginStatusResult> {
    const entry = this.qrStates.get(qrKey);
    if (!entry) {
      return { status: 'EXPIRED', message: '二维码已过期' };
    }
    if (entry.forcedState) {
      const status = entry.forcedState;
      if (status === 'CONFIRMED') {
        return {
          status,
          cookieData: {
            cookieString: 'uin=o1008610086; qqmusic_key=mock_qr_secret_key;',
            uin: '1008610086',
            qqmusicKey: 'mock_qr_secret_key',
            nickname: 'Mock扫码VIP',
          },
        };
      }
      return { status };
    }

    entry.polls += 1;
    if (entry.polls === 1) {
      return { status: 'PENDING' };
    }
    if (entry.polls === 2) {
      return { status: 'SCANNED' };
    }

    this.qrStates.delete(qrKey);
    return {
      status: 'CONFIRMED',
      cookieData: {
        cookieString: 'uin=o1008610086; qqmusic_key=mock_qr_secret_key;',
        uin: '1008610086',
        qqmusicKey: 'mock_qr_secret_key',
        nickname: 'Mock扫码VIP',
      },
    };
  }

  async getUserPlaylists(_session: QQSessionData): Promise<PlaylistSummary[]> {
    return this.playlists.map(({ trackMids: _mids, ...summary }) => ({
      ...summary,
    }));
  }

  async getPlaylistTracks(
    playlistId: string,
    _session?: QQSessionData,
  ): Promise<Track[]> {
    const pl = this.playlists.find((p) => p.id === playlistId);
    if (!pl) {
      return MOCK_TRACKS.slice(0, 2);
    }
    const trackMap = new Map<string, Track>();
    for (const track of MOCK_TRACKS) {
      trackMap.set(track.mid, track);
    }
    for (const [mid, track] of this.extraTracks) {
      trackMap.set(mid, track);
    }
    return pl.trackMids
      .map((mid) => trackMap.get(mid))
      .filter((t): t is Track => Boolean(t));
  }

  async addTrackToPlaylist(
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
    _session: QQSessionData,
    dirId?: number,
  ): Promise<{ added: true; playlistId: string; mid: string }> {
    const cleanPlaylistId = playlistId.trim();
    const cleanMid = track.mid.trim();
    if (!cleanPlaylistId || !cleanMid) {
      throw new QQMusicError(
        'ERR_INVALID_PAYLOAD',
        '歌单 ID 与歌曲 mid 不能为空',
        400,
      );
    }

    const pl = this.playlists.find(
      (p) =>
        p.id === cleanPlaylistId ||
        (dirId !== undefined && p.dirId === dirId),
    );
    if (!pl) {
      throw new QQMusicError(
        'ERR_INVALID_PAYLOAD',
        '目标歌单不存在',
        400,
      );
    }

    if (
      !MOCK_TRACKS.some((t) => t.mid === cleanMid) &&
      !this.extraTracks.has(cleanMid)
    ) {
      this.extraTracks.set(cleanMid, {
        mid: cleanMid,
        id: track.id,
        title: track.title?.trim() || `Mock歌曲 ${cleanMid}`,
        artist: track.artist?.trim() || '未知歌手',
        album: track.album,
        coverUrl: track.coverUrl,
        durationSec: track.durationSec ?? 0,
        source: 'mock',
      });
    }

    if (!pl.trackMids.includes(cleanMid)) {
      pl.trackMids.push(cleanMid);
      pl.songCount = pl.trackMids.length;
    }

    return {
      added: true,
      playlistId: cleanPlaylistId,
      mid: cleanMid,
    };
  }

  async resolvePlayUrl(
    mid: string,
    _session?: QQSessionData,
    _quality?: AudioQuality,
  ): Promise<StreamResolveResult> {
    if (!mid.trim()) {
      throw new QQMusicError(
        'ERR_INVALID_PAYLOAD',
        '歌曲 mid 不能为空',
        400,
      );
    }
    if (mid === 'mock_unavailable' || mid === 'unavailable') {
      throw new QQMusicError(
        'ERR_SONG_UNAVAILABLE',
        '该歌曲暂无版权或 VIP 受限（Mock 不可播）',
        404,
      );
    }
    return {
      type: 'buffer',
      buffer: DEFAULT_MOCK_WAV,
      contentType: 'audio/wav',
    };
  }

  async getRecommendTracks(_session?: QQSessionData): Promise<Track[]> {
    return MOCK_TRACKS.filter((t) => t.mid !== 'mock_unavailable');
  }

  async getLyric(mid: string, _session?: QQSessionData): Promise<string> {
    if (!mid.trim()) {
      return '';
    }
    return [
      '[00:00.00]晴天 - 周杰伦',
      '[00:05.00]故事的小黄花',
      '[00:10.50]从出生那年就飘着',
      '[00:16.00]童年的荡秋千',
      '[00:22.00]随记忆一直晃到现在',
    ].join('\n');
  }
}
