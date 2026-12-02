import * as neteaseApiModule from '@neteasecloudmusicapienhanced/api';
import type { AudioQuality, PlaylistSummary, Track } from '../../shared/types.js';
import {
  NeteaseMusicError,
  type INeteaseMusicAdapter,
  type NeteaseCookieData,
  type NeteaseQRLoginInitResult,
  type NeteaseQRLoginStatusResult,
  type NeteaseSessionData,
  type NeteaseStreamResolveResult,
} from './types.js';

export interface NeteaseApiResponse<T = Record<string, unknown>> {
  status: number;
  body: T;
  cookie?: string[];
}

export interface NeteaseApiClient {
  login_qr_key(params: { cookie?: string }): Promise<NeteaseApiResponse<any>>;
  login_qr_create(params: {
    key: string | number;
    qrimg?: boolean | string;
    cookie?: string;
  }): Promise<NeteaseApiResponse<any>>;
  login_qr_check(params: {
    key: string | number;
    cookie?: string;
  }): Promise<NeteaseApiResponse<any>>;
  login_status(params: { cookie?: string }): Promise<NeteaseApiResponse<any>>;
  user_account(params: { cookie?: string }): Promise<NeteaseApiResponse<any>>;
  user_playlist(params: {
    uid: string | number;
    limit?: number | string;
    offset?: number | string;
    cookie?: string;
  }): Promise<NeteaseApiResponse<any>>;
  playlist_track_all(params: {
    id: string | number;
    limit?: number | string;
    offset?: number | string;
    cookie?: string;
  }): Promise<NeteaseApiResponse<any>>;
  song_url_v1(params: {
    id: string | number;
    level: string;
    cookie?: string;
  }): Promise<NeteaseApiResponse<any>>;
  lyric(params: {
    id: string | number;
    cookie?: string;
  }): Promise<NeteaseApiResponse<any>>;
}

function getDefaultNeteaseApi(): NeteaseApiClient {
  const mod = neteaseApiModule as unknown as {
    default?: NeteaseApiClient;
  } & NeteaseApiClient;
  return mod.default && typeof mod.default.login_qr_key === 'function'
    ? mod.default
    : mod;
}

/**
 * 解析并校验网易云 Cookie 字符串：必须包含非空的 MUSIC_U。
 */
export function parseNeteaseCookieString(cookieStr: string): {
  cookieString: string;
  musicU: string;
} {
  const trimmed = cookieStr.trim();
  if (!trimmed) {
    throw new NeteaseMusicError(
      'ERR_INVALID_PAYLOAD',
      'Cookie 不能为空',
      400,
    );
  }

  const pairs = trimmed
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);

  let musicU = '';
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = pair.slice(0, eqIndex).trim();
    const val = pair.slice(eqIndex + 1).trim();
    if (key === 'MUSIC_U' && val) {
      musicU = val;
      break;
    }
  }

  if (!musicU) {
    throw new NeteaseMusicError(
      'ERR_INVALID_PAYLOAD',
      'Cookie 必须包含有效的 MUSIC_U 字段',
      400,
    );
  }

  return {
    cookieString: pairs.join('; '),
    musicU,
  };
}

function extractUidAndNickname(body: any): {
  uid: string | null;
  nickname?: string;
} {
  const data = body?.data ?? body;
  const accountId = data?.account?.id ?? data?.profile?.userId;
  const nickname =
    typeof data?.profile?.nickname === 'string' && data.profile.nickname.trim()
      ? data.profile.nickname.trim()
      : undefined;

  if (accountId !== undefined && accountId !== null && String(accountId) !== '0') {
    return { uid: String(accountId), nickname };
  }
  return { uid: null, nickname };
}

function assertAuthCode(code: number | undefined, message?: string): void {
  if (code === 301 || code === 401 || code === -460) {
    throw new NeteaseMusicError(
      'ERR_NETEASE_AUTH_EXPIRED',
      message || '网易云登录态已失效或未授权，请重新登录',
      401,
    );
  }
}

export class NeteaseMusicAdapter implements INeteaseMusicAdapter {
  private readonly api: NeteaseApiClient;

  constructor(api?: NeteaseApiClient) {
    this.api = api ?? getDefaultNeteaseApi();
  }

  private async fetchAccountInfo(cookie: string): Promise<{
    uid: string;
    nickname?: string;
  }> {
    let statusBody: any;
    try {
      const statusRes = await this.api.login_status({ cookie });
      statusBody = statusRes.body;
    } catch {
      statusBody = null;
    }

    if (statusBody) {
      assertAuthCode(Number(statusBody?.data?.code ?? statusBody?.code));
      const info = extractUidAndNickname(statusBody);
      if (info.uid) {
        return { uid: info.uid, nickname: info.nickname };
      }
    }

    try {
      const accountRes = await this.api.user_account({ cookie });
      const accountBody = accountRes.body;
      assertAuthCode(Number(accountBody?.code));
      const info = extractUidAndNickname(accountBody);
      if (info.uid) {
        return { uid: info.uid, nickname: info.nickname };
      }
    } catch (err) {
      if (err instanceof NeteaseMusicError) {
        throw err;
      }
      throw new NeteaseMusicError(
        'ERR_UPSTREAM_FAILED',
        '获取网易云账号信息失败',
        502,
      );
    }

    throw new NeteaseMusicError(
      'ERR_NETEASE_AUTH_EXPIRED',
      '无法识别有效的网易云账号信息，请检查 Cookie 是否有效',
      401,
    );
  }

  async initQrLogin(): Promise<NeteaseQRLoginInitResult> {
    try {
      const keyRes = await this.api.login_qr_key({});
      const unikey = keyRes.body?.data?.unikey;
      if (typeof unikey !== 'string' || !unikey) {
        throw new NeteaseMusicError(
          'ERR_UPSTREAM_FAILED',
          '网易云未返回有效的二维码 key',
          502,
        );
      }

      const createRes = await this.api.login_qr_create({
        key: unikey,
        qrimg: true,
      });
      const qrimg = createRes.body?.data?.qrimg;
      if (typeof qrimg !== 'string' || !qrimg) {
        throw new NeteaseMusicError(
          'ERR_UPSTREAM_FAILED',
          '网易云未返回有效的二维码图片',
          502,
        );
      }

      return {
        qrKey: unikey,
        qrImageDataUrl: qrimg,
        expiresInSec: 120,
      };
    } catch (err) {
      if (err instanceof NeteaseMusicError) {
        throw err;
      }
      throw new NeteaseMusicError(
        'ERR_UPSTREAM_FAILED',
        '生成网易云登录二维码失败',
        502,
      );
    }
  }

  async checkQrLogin(qrKey: string): Promise<NeteaseQRLoginStatusResult> {
    try {
      const res = await this.api.login_qr_check({ key: qrKey });
      const code = Number(res.body?.code);
      const message =
        typeof res.body?.message === 'string' ? res.body.message : undefined;

      if (code === 800) {
        return {
          status: 'EXPIRED',
          message: message || '二维码已过期，请刷新后重试',
        };
      }
      if (code === 801) {
        return {
          status: 'PENDING',
          message: message || '等待扫码',
        };
      }
      if (code === 802) {
        return {
          status: 'SCANNED',
          message: message || '已扫码，请在网易云音乐 App 确认登录',
        };
      }
      if (code === 803) {
        const rawCookie =
          typeof res.body?.cookie === 'string' && res.body.cookie.trim()
            ? res.body.cookie.trim()
            : Array.isArray(res.cookie)
              ? res.cookie.join('; ')
              : '';
        if (!rawCookie) {
          throw new NeteaseMusicError(
            'ERR_UPSTREAM_FAILED',
            '网易云扫码确认成功但未返回 Cookie',
            502,
          );
        }

        const account = await this.fetchAccountInfo(rawCookie);
        return {
          status: 'CONFIRMED',
          cookieData: {
            cookieString: rawCookie,
            uid: account.uid,
            nickname: account.nickname,
          },
          message: message || '授权登录成功',
        };
      }

      return {
        status: 'EXPIRED',
        message: message || `未知扫码状态码: ${code}`,
      };
    } catch (err) {
      if (err instanceof NeteaseMusicError) {
        throw err;
      }
      throw new NeteaseMusicError(
        'ERR_UPSTREAM_FAILED',
        '查询网易云扫码状态失败',
        502,
      );
    }
  }

  async parseCookie(cookieStr: string): Promise<NeteaseCookieData> {
    const { cookieString } = parseNeteaseCookieString(cookieStr);
    const account = await this.fetchAccountInfo(cookieString);
    return {
      cookieString,
      uid: account.uid,
      nickname: account.nickname,
    };
  }

  async getUserPlaylists(
    session: NeteaseSessionData,
  ): Promise<PlaylistSummary[]> {
    try {
      const res = await this.api.user_playlist({
        uid: session.uid,
        limit: 50,
        cookie: session.cookieString,
      });
      const code = Number(res.body?.code);
      assertAuthCode(code);
      if (code !== 200) {
        throw new NeteaseMusicError(
          'ERR_UPSTREAM_FAILED',
          `获取网易云歌单失败 (code=${code})`,
          502,
        );
      }

      const list = Array.isArray(res.body?.playlist) ? res.body.playlist : [];
      return list.map((pl: any) => ({
        id: String(pl.id),
        title: String(pl.name ?? ''),
        coverUrl:
          typeof pl.coverImgUrl === 'string' && pl.coverImgUrl
            ? pl.coverImgUrl
            : undefined,
        songCount: Number(pl.trackCount ?? 0),
      }));
    } catch (err) {
      if (err instanceof NeteaseMusicError) {
        throw err;
      }
      throw new NeteaseMusicError(
        'ERR_UPSTREAM_FAILED',
        '获取网易云个人歌单失败',
        502,
      );
    }
  }

  async getPlaylistTracks(
    playlistId: string,
    session?: NeteaseSessionData,
  ): Promise<Track[]> {
    try {
      const res = await this.api.playlist_track_all({
        id: playlistId,
        limit: 100,
        cookie: session?.cookieString,
      });
      const code = Number(res.body?.code);
      assertAuthCode(code);
      if (code !== 200) {
        throw new NeteaseMusicError(
          'ERR_UPSTREAM_FAILED',
          `获取网易云歌单曲目失败 (code=${code})`,
          502,
        );
      }

      const songs = Array.isArray(res.body?.songs) ? res.body.songs : [];
      return songs.map((song: any): Track => {
        const artistsRaw = Array.isArray(song.ar)
          ? song.ar
          : Array.isArray(song.artists)
            ? song.artists
            : [];
        const artist =
          artistsRaw
            .map((a: any) => (typeof a?.name === 'string' ? a.name.trim() : ''))
            .filter(Boolean)
            .join(' / ') || '未知歌手';

        const albumObj = song.al ?? song.album;
        const durationMs = Number(song.dt ?? song.duration ?? 0);

        return {
          mid: String(song.id),
          id: Number(song.id),
          title: String(song.name ?? ''),
          artist,
          album:
            typeof albumObj?.name === 'string' && albumObj.name
              ? albumObj.name
              : undefined,
          coverUrl:
            typeof albumObj?.picUrl === 'string' && albumObj.picUrl
              ? albumObj.picUrl
              : undefined,
          durationSec: Number.isFinite(durationMs)
            ? Math.round(durationMs / 1000)
            : 0,
          source: 'netease',
        };
      });
    } catch (err) {
      if (err instanceof NeteaseMusicError) {
        throw err;
      }
      throw new NeteaseMusicError(
        'ERR_UPSTREAM_FAILED',
        '获取网易云歌单曲目失败',
        502,
      );
    }
  }

  private mapQualityToLevel(
    quality?: AudioQuality | string,
  ): 'standard' | 'exhigh' | 'lossless' {
    if (quality === 'sq') return 'lossless';
    if (quality === 'hq') return 'exhigh';
    return 'standard';
  }

  async resolvePlayUrl(
    id: string | number,
    session?: NeteaseSessionData,
    quality?: AudioQuality,
  ): Promise<NeteaseStreamResolveResult> {
    try {
      const targetLevel = this.mapQualityToLevel(quality);
      let res = await this.api.song_url_v1({
        id,
        level: targetLevel,
        cookie: session?.cookieString,
      });
      assertAuthCode(Number(res.body?.code));

      let list = Array.isArray(res.body?.data) ? res.body.data : [];
      let first = list[0];
      let url = typeof first?.url === 'string' ? first.url.trim() : '';

      if (!url && targetLevel !== 'standard') {
        res = await this.api.song_url_v1({
          id,
          level: 'standard',
          cookie: session?.cookieString,
        });
        assertAuthCode(Number(res.body?.code));
        list = Array.isArray(res.body?.data) ? res.body.data : [];
        first = list[0];
        url = typeof first?.url === 'string' ? first.url.trim() : '';
      }

      if (!url) {
        throw new NeteaseMusicError(
          'ERR_SONG_UNAVAILABLE',
          '该网易云曲目暂无可用播放链接（可能受 VIP 或版权限制）',
          404,
        );
      }

      const type =
        typeof first?.type === 'string' ? first.type.toLowerCase() : 'mp3';
      const contentType =
        type === 'flac'
          ? 'audio/flac'
          : type === 'm4a' || type === 'mp4'
            ? 'audio/mp4'
            : 'audio/mpeg';

      return {
        type: 'url',
        url,
        contentType,
      };
    } catch (err) {
      if (err instanceof NeteaseMusicError) {
        throw err;
      }
      throw new NeteaseMusicError(
        'ERR_UPSTREAM_FAILED',
        '解析网易云音频播放链接失败',
        502,
      );
    }
  }

  async getLyric(id: string): Promise<string> {
    const cleanId = String(id).trim();
    if (!cleanId) {
      return '';
    }
    try {
      const res = await this.api.lyric({ id: cleanId });
      return String(res?.body?.lrc?.lyric ?? '');
    } catch {
      return '';
    }
  }
}
