import { randomUUID } from 'node:crypto';
import axios, { type AxiosInstance } from 'axios';
import QRCode from 'qrcode';
import type { AudioQuality, PlaylistSummary, Track } from '../../shared/types.js';
import {
  QQMusicError,
  type IQQMusicAdapter,
  type QQCookieData,
  type QQSessionData,
  type QRLoginInitResult,
  type QRLoginStatusResult,
  type StreamResolveResult,
} from './types.js';

const QQ_HEADERS = {
  Referer: 'https://y.qq.com/',
  Origin: 'https://y.qq.com',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
};

interface PendingQrSession {
  qrsig: string;
  ptqrtoken: number;
  createdAt: number;
}

function normalizeUin(raw: string | undefined): string {
  if (!raw) return '';
  const stripped = raw.trim().replace(/^o0*/i, '');
  return /^\d+$/.test(stripped) ? stripped : '';
}

function calcPtqrToken(qrsig: string): number {
  let e = 0;
  for (let i = 0; i < qrsig.length; i += 1) {
    e += (e << 5) + qrsig.charCodeAt(i);
  }
  return 2147483647 & e;
}

function calcGtk(skey: string): number {
  let hash = 5381;
  for (let i = 0; i < skey.length; i += 1) {
    hash += (hash << 5) + skey.charCodeAt(i);
  }
  return hash & 0x7fffffff;
}

function serializeCookieMap(cookieMap: Map<string, string>): string {
  return Array.from(cookieMap.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function extractCookieMap(cookieStr: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const part of cookieStr.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key && value) {
      map.set(key, value);
    }
  }
  return map;
}

function mergeSetCookies(
  existing: Map<string, string>,
  setCookieHeaders: string[] | undefined,
): void {
  if (!setCookieHeaders) return;
  for (const header of setCookieHeaders) {
    const firstPart = header.split(';')[0];
    if (!firstPart) continue;
    const idx = firstPart.indexOf('=');
    if (idx <= 0) continue;
    const key = firstPart.slice(0, idx).trim();
    const val = firstPart.slice(idx + 1).trim();
    if (key && val) {
      existing.set(key, val);
    }
  }
}

export function parseQQCookieString(cookieStr: string): QQCookieData {
  if (typeof cookieStr !== 'string' || !cookieStr.trim()) {
    throw new QQMusicError(
      'ERR_INVALID_PAYLOAD',
      'Cookie 不能为空',
      400,
    );
  }
  const map = extractCookieMap(cookieStr);
  const rawUin = map.get('uin') ?? map.get('p_uin') ?? map.get('wxuin');
  const uin = normalizeUin(rawUin);
  const qqmusicKey =
    map.get('qqmusic_key') ?? map.get('qm_keyst') ?? '';

  if (!uin || !qqmusicKey) {
    throw new QQMusicError(
      'ERR_INVALID_PAYLOAD',
      'Cookie 缺少有效的 uin 或 qqmusic_key / qm_keyst',
      400,
    );
  }

  const normalizedCookie = Array.from(map.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

  return {
    cookieString: normalizedCookie,
    uin,
    qqmusicKey,
  };
}

function mapSongToTrack(song: Record<string, unknown>): Track | null {
  const mid = String(song.mid ?? song.songmid ?? '').trim();
  const title = String(song.name ?? song.songname ?? song.title ?? '').trim();
  if (!mid || !title) {
    return null;
  }

  const singersRaw = Array.isArray(song.singer) ? song.singer : [];
  const artist =
    singersRaw
      .map((s) =>
        typeof s === 'object' && s !== null
          ? String((s as Record<string, unknown>).name ?? '').trim()
          : '',
      )
      .filter(Boolean)
      .join(' / ') || '未知歌手';

  const albumObj =
    typeof song.album === 'object' && song.album !== null
      ? (song.album as Record<string, unknown>)
      : null;
  const album =
    String(albumObj?.name ?? song.albumname ?? '').trim() || undefined;
  const albumMid = String(albumObj?.mid ?? song.albummid ?? '').trim();
  const coverUrl = albumMid
    ? `https://y.gtimg.cn/music/photo_new/T002R300x300M000${albumMid}.jpg`
    : undefined;

  const durationRaw = Number(song.interval ?? song.duration ?? 0);
  const durationSec =
    Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : 0;
  const idRaw = Number(song.id ?? song.songid);

  return {
    mid,
    id: Number.isFinite(idRaw) && idRaw > 0 ? idRaw : undefined,
    title,
    artist,
    album,
    coverUrl,
    durationSec,
    source: 'qq',
  };
}

const RECOMMEND_TOPLIST_IDS = [26, 27, 4, 62] as const;

export function shuffleTracks(tracks: Track[]): Track[] {
  const copy = [...tracks];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export class QQMusicAdapter implements IQQMusicAdapter {
  private readonly http: AxiosInstance;
  private readonly qrSessions = new Map<string, PendingQrSession>();

  constructor(httpClient?: AxiosInstance) {
    this.http =
      httpClient ??
      axios.create({
        timeout: 10000,
        headers: QQ_HEADERS,
      });
  }

  async parseCookie(cookieStr: string): Promise<QQCookieData> {
    return parseQQCookieString(cookieStr);
  }

  async search(keyword: string, limit = 20): Promise<Track[]> {
    const clean = keyword.trim();
    if (!clean) {
      throw new QQMusicError(
        'ERR_INVALID_PAYLOAD',
        '搜索关键词不能为空',
        400,
      );
    }
    const safeLimit = Math.min(Math.max(1, Math.floor(limit)), 50);
    try {
      const resp = await this.http.get(
        'https://c.y.qq.com/soso/fcgi-bin/client_search_cp',
        {
          params: {
            w: clean,
            p: 1,
            n: safeLimit,
            format: 'json',
            new_json: 1,
          },
          headers: QQ_HEADERS,
        },
      );

      const list: unknown[] = resp.data?.data?.song?.list ?? [];

      return list
        .filter((item): item is Record<string, unknown> =>
          typeof item === 'object' && item !== null,
        )
        .map(mapSongToTrack)
        .filter((t): t is Track => t !== null)
        .slice(0, safeLimit);
    } catch (err) {
      if (err instanceof QQMusicError) throw err;
      throw new QQMusicError(
        'ERR_UPSTREAM_FAILED',
        'QQ 音乐搜索接口请求失败',
        502,
      );
    }
  }

  async initQrLogin(): Promise<QRLoginInitResult> {
    try {
      const resp = await this.http.get<ArrayBuffer>(
        'https://ssl.ptlogin2.qq.com/ptqrshow',
        {
          params: {
            appid: '716027609',
            e: 2,
            l: 'M',
            s: 3,
            d: 72,
            v: 4,
            t: Math.random(),
            daid: '383',
            pt_3rd_aid: '100497308',
          },
          responseType: 'arraybuffer',
        },
      );

      const setCookies = resp.headers['set-cookie'] as string[] | undefined;
      const cookieMap = new Map<string, string>();
      mergeSetCookies(cookieMap, setCookies);
      const qrsig = cookieMap.get('qrsig') ?? '';
      if (!qrsig) {
        throw new QQMusicError(
          'ERR_UPSTREAM_FAILED',
          '未能获取 QQ 登录二维码签名',
          502,
        );
      }

      const qrKey = randomUUID();
      this.qrSessions.set(qrKey, {
        qrsig,
        ptqrtoken: calcPtqrToken(qrsig),
        createdAt: Date.now(),
      });

      const base64 = Buffer.from(resp.data).toString('base64');
      const qrImageDataUrl = base64
        ? `data:image/png;base64,${base64}`
        : await QRCode.toDataURL(`https://y.qq.com/?qrKey=${qrKey}`);

      return {
        qrKey,
        qrImageDataUrl,
        expiresInSec: 120,
      };
    } catch (err) {
      if (err instanceof QQMusicError) throw err;
      throw new QQMusicError(
        'ERR_UPSTREAM_FAILED',
        '获取 QQ 登录二维码失败',
        502,
      );
    }
  }

  async checkQrLogin(qrKey: string): Promise<QRLoginStatusResult> {
    const pending = this.qrSessions.get(qrKey);
    if (!pending) {
      return { status: 'EXPIRED', message: '二维码已失效或不存在' };
    }

    try {
      const resp = await this.http.get<string>(
        'https://ssl.ptlogin2.qq.com/ptqrlogin',
        {
          params: {
            u1: 'https://graph.qq.com/oauth2.0/login_jump',
            ptqrtoken: pending.ptqrtoken,
            ptredirect: 0,
            h: 1,
            t: 1,
            g: 1,
            from_ui: 1,
            ptlang: 2052,
            action: `0-0-${Date.now()}`,
            js_ver: 20102616,
            js_type: 1,
            pt_uistyle: 40,
            aid: '716027609',
            daid: '383',
            pt_3rd_aid: '100497308',
          },
          headers: {
            ...QQ_HEADERS,
            Cookie: `qrsig=${pending.qrsig}`,
            Referer: 'https://xui.ptlogin2.qq.com/',
          },
          responseType: 'text',
        },
      );

      const body = String(resp.data ?? '');
      const match = body.match(/ptuiCB\(([^)]+)\)/);
      if (!match) {
        return { status: 'PENDING' };
      }

      const args = match[1]
        .split(',')
        .map((item) => item.trim().replace(/^['"]|['"]$/g, ''));
      const code = args[0];
      const jumpUrl = args[2] ?? '';
      const nickname = args[5] || undefined;

      if (code === '66') {
        return { status: 'PENDING' };
      }
      if (code === '67') {
        return { status: 'SCANNED' };
      }
      if (code === '65') {
        this.qrSessions.delete(qrKey);
        return { status: 'EXPIRED' };
      }
      if (code === '68') {
        this.qrSessions.delete(qrKey);
        return { status: 'REFUSED' };
      }
      if (code === '0') {
        const cookieMap = new Map<string, string>();
        mergeSetCookies(
          cookieMap,
          resp.headers?.['set-cookie'] as string[] | undefined,
        );

        if (jumpUrl) {
          const jumpResp = await this.http.get(jumpUrl, {
            maxRedirects: 0,
            validateStatus: (s) => s >= 200 && s < 400,
            headers: {
              ...QQ_HEADERS,
              Cookie: serializeCookieMap(cookieMap),
            },
          });
          mergeSetCookies(
            cookieMap,
            jumpResp.headers?.['set-cookie'] as string[] | undefined,
          );
        }

        if (!cookieMap.get('qqmusic_key') && !cookieMap.get('qm_keyst')) {
          const pSkey = cookieMap.get('p_skey') ?? cookieMap.get('skey') ?? '';
          const form = new URLSearchParams({
            response_type: 'code',
            client_id: '100497308',
            redirect_uri:
              'https://y.qq.com/portal/wx_redirect.html?login_type=1&surl=https://y.qq.com/',
            scope: 'get_user_info,get_app_friends',
            state: 'state',
            switch: '',
            from_ptlogin: '1',
            src: '1',
            update_auth: '1',
            openapi: '80901010',
            g_tk: String(calcGtk(pSkey)),
            auth_time: String(Date.now()),
            ui: randomUUID(),
          });

          const authResp = await this.http.post(
            'https://graph.qq.com/oauth2.0/authorize',
            form,
            {
              maxRedirects: 0,
              validateStatus: (s) => s >= 200 && s < 400,
              headers: {
                ...QQ_HEADERS,
                Cookie: serializeCookieMap(cookieMap),
                Referer: 'https://xui.ptlogin2.qq.com/',
              },
            },
          );
          mergeSetCookies(
            cookieMap,
            authResp.headers?.['set-cookie'] as string[] | undefined,
          );

          const location = String(authResp.headers?.location ?? '');
          let authCode = '';
          if (location) {
            try {
              authCode =
                new URL(location, 'https://y.qq.com').searchParams.get('code') ??
                '';
            } catch {
              const codeMatch = location.match(/[?&]code=([^&]+)/);
              authCode = codeMatch ? decodeURIComponent(codeMatch[1]) : '';
            }
          }

          if (authCode) {
            const loginResp = await this.http.post(
              'https://u.y.qq.com/cgi-bin/musicu.fcg',
              {
                comm: {
                  g_tk: 5381,
                  platform: 'yqq',
                  format: 'json',
                  ct: 24,
                  cv: 0,
                },
                req: {
                  module: 'QQConnectLogin.LoginServer',
                  method: 'QQLogin',
                  param: { code: authCode },
                },
              },
              {
                headers: {
                  ...QQ_HEADERS,
                  Cookie: serializeCookieMap(cookieMap),
                },
              },
            );
            mergeSetCookies(
              cookieMap,
              loginResp.headers?.['set-cookie'] as string[] | undefined,
            );

            const loginData = loginResp.data?.req?.data;
            if (loginData?.musickey) {
              const musicKey = String(loginData.musickey);
              cookieMap.set('qqmusic_key', musicKey);
              cookieMap.set('qm_keyst', musicKey);
            }
            if (loginData?.musicid && !cookieMap.get('uin')) {
              cookieMap.set('uin', String(loginData.musicid));
            }
          }
        }

        if (!cookieMap.get('qqmusic_key') && !cookieMap.get('qm_keyst')) {
          throw new QQMusicError(
            'ERR_UPSTREAM_FAILED',
            'QQ 扫码已确认，但换取 QQ 音乐凭证失败，请改用“粘贴 Cookie 登录”',
            502,
          );
        }

        this.qrSessions.delete(qrKey);
        const cookieStr = serializeCookieMap(cookieMap);
        const parsed = parseQQCookieString(cookieStr);
        return {
          status: 'CONFIRMED',
          cookieData: { ...parsed, nickname },
        };
      }

      return { status: 'PENDING' };
    } catch (err) {
      if (err instanceof QQMusicError) throw err;
      throw new QQMusicError(
        'ERR_UPSTREAM_FAILED',
        '查询 QQ 扫码状态失败',
        502,
      );
    }
  }

  async getUserPlaylists(session: QQSessionData): Promise<PlaylistSummary[]> {
    try {
      const resp = await this.http.get(
        'https://c.y.qq.com/rsc/fcgi-bin/fcg_user_created_diss',
        {
          params: {
            hostuin: session.uin,
            sin: 0,
            size: 30,
            format: 'json',
            inCharset: 'utf8',
            outCharset: 'utf-8',
          },
          headers: {
            ...QQ_HEADERS,
            Cookie: session.cookieString,
          },
        },
      );

      if (resp.data?.code === 1000 || resp.data?.code === -1000) {
        throw new QQMusicError(
          'ERR_QQ_AUTH_EXPIRED',
          'QQ 音乐登录态已失效，请重新登录',
          401,
        );
      }

      const rawList: unknown[] = resp.data?.data?.disslist ?? [];
      return rawList
        .filter(
          (item): item is Record<string, unknown> =>
            typeof item === 'object' && item !== null,
        )
        .filter((item) => String(item.tid ?? item.dissid ?? '0') !== '0')
        .map((item) => ({
          id: String(item.tid ?? item.dissid),
          dirId: Number(item.dirid) || undefined,
          title: String(item.diss_name ?? item.title ?? '未命名歌单'),
          coverUrl: item.diss_cover ? String(item.diss_cover) : undefined,
          songCount: Number(item.song_cnt ?? item.songnum ?? 0) || 0,
        }));
    } catch (err) {
      if (err instanceof QQMusicError) throw err;
      throw new QQMusicError(
        'ERR_UPSTREAM_FAILED',
        '拉取 QQ 音乐歌单失败',
        502,
      );
    }
  }

  async getPlaylistTracks(
    playlistId: string,
    session?: QQSessionData,
  ): Promise<Track[]> {
    const cleanId = playlistId.trim();
    if (!cleanId) {
      throw new QQMusicError(
        'ERR_INVALID_PAYLOAD',
        '歌单 ID 不能为空',
        400,
      );
    }
    try {
      const resp = await this.http.get(
        'https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg',
        {
          params: {
            type: 1,
            json: 1,
            utf8: 1,
            onlysong: 0,
            new_format: 1,
            disstid: cleanId,
            format: 'json',
            inCharset: 'utf8',
            outCharset: 'utf-8',
          },
          headers: {
            ...QQ_HEADERS,
            ...(session ? { Cookie: session.cookieString } : {}),
          },
        },
      );

      const songList: unknown[] =
        resp.data?.cdlist?.[0]?.songlist ?? [];
      return songList
        .filter(
          (item): item is Record<string, unknown> =>
            typeof item === 'object' && item !== null,
        )
        .map(mapSongToTrack)
        .filter((t): t is Track => t !== null);
    } catch (err) {
      if (err instanceof QQMusicError) throw err;
      throw new QQMusicError(
        'ERR_UPSTREAM_FAILED',
        '拉取歌单曲目失败',
        502,
      );
    }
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
    session: QQSessionData,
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

    const form = new URLSearchParams({
      loginUin: session.uin,
      hostUin: '0',
      format: 'json',
      inCharset: 'utf8',
      outCharset: 'utf-8',
      notice: '0',
      platform: 'yqq.post',
      needNewCode: '0',
      uin: session.uin,
      midlist: cleanMid,
      typelist: '13',
      dirid: String(dirId ?? cleanPlaylistId),
      formsender: '4',
      source: '153',
      r2: '0',
      r3: '1',
      utf8: '1',
      g_tk: String(calcGtk(session.qqmusicKey)),
    });

    try {
      const resp = await this.http.post(
        'https://c.y.qq.com/splcloud/fcgi-bin/fcg_music_add2songdir.fcg',
        form,
        {
          headers: {
            ...QQ_HEADERS,
            'Content-Type': 'application/x-www-form-urlencoded',
            Cookie: session.cookieString,
            Referer: 'https://y.qq.com/',
          },
        },
      );

      const code = Number(resp.data?.code);
      if (code === 1000 || code === -1000) {
        throw new QQMusicError(
          'ERR_QQ_AUTH_EXPIRED',
          'QQ 音乐登录态已失效，请重新登录',
          401,
        );
      }
      if (code !== 0) {
        const msg =
          typeof resp.data?.msg === 'string' && resp.data.msg.trim()
            ? resp.data.msg.trim()
            : '收藏歌曲到歌单失败';
        throw new QQMusicError('ERR_UPSTREAM_FAILED', msg, 502);
      }

      return {
        added: true,
        playlistId: cleanPlaylistId,
        mid: cleanMid,
      };
    } catch (err) {
      if (err instanceof QQMusicError) throw err;
      throw new QQMusicError(
        'ERR_UPSTREAM_FAILED',
        '收藏歌曲到歌单失败',
        502,
      );
    }
  }

  private normalizeQuality(quality?: AudioQuality | string): AudioQuality {
    if (quality === 'hq' || quality === 'sq' || quality === 'standard') {
      return quality;
    }
    return 'standard';
  }

  private getQualityFilenames(mid: string, quality: AudioQuality): string[] {
    if (quality === 'sq') {
      return [`F000${mid}.flac`, `M800${mid}.mp3`, `M500${mid}.mp3`];
    }
    if (quality === 'hq') {
      return [`M800${mid}.mp3`, `M500${mid}.mp3`];
    }
    return [];
  }

  private inferContentType(purl: string): string {
    const lower = purl.toLowerCase();
    if (lower.includes('.flac')) return 'audio/flac';
    if (lower.includes('.m4a') || lower.includes('.mp4')) return 'audio/mp4';
    return 'audio/mpeg';
  }

  private async requestVkey(
    cleanMid: string,
    session?: QQSessionData,
    filenames?: string[],
  ): Promise<{ purl: string; sip: string } | null> {
    const hasFilenames = Boolean(filenames && filenames.length > 0);
    const resp = await this.http.post(
      'https://u.y.qq.com/cgi-bin/musicu.fcg',
      {
        comm: {
          uin: session?.uin ?? '0',
          format: 'json',
          ct: 24,
          cv: 0,
        },
        req: {
          module: 'music.vkey.GetVkey',
          method: 'UrlGetVkey',
          param: {
            guid: 'music-shareroom',
            songmid: hasFilenames ? filenames!.map(() => cleanMid) : [cleanMid],
            songtype: hasFilenames ? filenames!.map(() => 0) : [0],
            ...(hasFilenames ? { filename: filenames } : {}),
            uin: session?.uin ?? '0',
            loginflag: session ? 1 : 0,
            platform: '20',
          },
        },
      },
      {
        headers: {
          ...QQ_HEADERS,
          'Content-Type': 'application/json',
          ...(session ? { Cookie: session.cookieString } : {}),
        },
      },
    );

    const list: unknown[] = Array.isArray(resp.data?.req?.data?.midurlinfo)
      ? resp.data.req.data.midurlinfo
      : [];
    const matched = list.find(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' &&
        item !== null &&
        Boolean(String((item as Record<string, unknown>).purl ?? '').trim()),
    );
    if (!matched) {
      return null;
    }
    const purl = String(matched.purl ?? '').trim();
    const sip: string =
      resp.data?.req?.data?.sip?.[0] || 'https://ws.stream.qqmusic.qq.com/';
    return { purl, sip };
  }

  async resolvePlayUrl(
    mid: string,
    session?: QQSessionData,
    quality?: AudioQuality,
  ): Promise<StreamResolveResult> {
    const cleanMid = mid.trim();
    if (!cleanMid) {
      throw new QQMusicError(
        'ERR_INVALID_PAYLOAD',
        '歌曲 mid 不能为空',
        400,
      );
    }

    const safeQuality = this.normalizeQuality(quality);
    const filenames = this.getQualityFilenames(cleanMid, safeQuality);

    try {
      let resolved =
        filenames.length > 0
          ? await this.requestVkey(cleanMid, session, filenames)
          : null;

      if (!resolved) {
        resolved = await this.requestVkey(cleanMid, session);
      }

      if (!resolved || !resolved.purl) {
        throw new QQMusicError(
          'ERR_SONG_UNAVAILABLE',
          '该歌曲暂无版权、需要 VIP 权限或播放链接解析失败',
          404,
        );
      }

      const base = resolved.sip.endsWith('/')
        ? resolved.sip
        : `${resolved.sip}/`;
      return {
        type: 'url',
        url: `${base}${resolved.purl}`,
        contentType: this.inferContentType(resolved.purl),
        headers: { Referer: 'https://y.qq.com/' },
      };
    } catch (err) {
      if (err instanceof QQMusicError) throw err;
      throw new QQMusicError(
        'ERR_SONG_UNAVAILABLE',
        '歌曲播放链接解析失败',
        404,
      );
    }
  }

  async getRecommendTracks(session?: QQSessionData): Promise<Track[]> {
    // 策略 1：优先从 QQ 音乐动态推荐歌单随机选取 1~2 个歌单拉取曲目
    try {
      const resp = await this.http.post(
        'https://u.y.qq.com/cgi-bin/musicu.fcg',
        {
          comm: {
            uin: session?.uin ?? '0',
            ct: 24,
            cv: 0,
          },
          recomPlaylist: {
            module: 'playlist.HotRecommendServer',
            method: 'get_new_hot_recommend',
            param: {
              cmd: 0,
              page: Math.floor(Math.random() * 5),
              daily_page: 0,
              size: 12,
            },
          },
        },
        {
          headers: {
            ...QQ_HEADERS,
            'Content-Type': 'application/json',
            ...(session ? { Cookie: session.cookieString } : {}),
          },
        },
      );

      const rawGrids: unknown[] = Array.isArray(resp.data?.recomPlaylist?.data?.grids)
        ? resp.data.recomPlaylist.data.grids
        : [];
      const gridIds = rawGrids
        .map((grid) => {
          if (typeof grid !== 'object' || grid === null) return '';
          const id = (grid as Record<string, unknown>).id;
          return typeof id === 'number' || typeof id === 'string' ? String(id).trim() : '';
        })
        .filter((id) => id.length > 0);

      if (gridIds.length > 0) {
        const shuffledIds = [...gridIds];
        for (let i = shuffledIds.length - 1; i > 0; i -= 1) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffledIds[i], shuffledIds[j]] = [shuffledIds[j], shuffledIds[i]];
        }
        const pickCount = shuffledIds.length > 1 && Math.random() < 0.5 ? 2 : 1;
        const selectedIds = shuffledIds.slice(0, pickCount);

        const collected: Track[] = [];
        const seenMids = new Set<string>();
        for (const gridId of selectedIds) {
          try {
            const list = await this.getPlaylistTracks(gridId, session);
            for (const track of list) {
              if (!seenMids.has(track.mid)) {
                seenMids.add(track.mid);
                collected.push(track);
              }
            }
          } catch {
            // 单个歌单拉取失败时继续尝试另一个选中歌单
          }
        }
        if (collected.length > 0) {
          return shuffleTracks(collected);
        }
      }
    } catch {
      // 动态推荐歌单接口异常时走动态榜单补充
    }

    // 策略 2：动态榜单补充（热歌 26 / 新歌 27 / 流行指数 4 / 飙升 62）
    try {
      const topId =
        RECOMMEND_TOPLIST_IDS[Math.floor(Math.random() * RECOMMEND_TOPLIST_IDS.length)];
      const resp = await this.http.get('https://u.y.qq.com/cgi-bin/musicu.fcg', {
        params: {
          data: JSON.stringify({
            detail: {
              module: 'musicToplist.ToplistInfoServer',
              method: 'GetDetail',
              param: { topId, offset: 0, num: 50 },
            },
            comm: { ct: 24, cv: 0 },
          }),
        },
        headers: {
          ...QQ_HEADERS,
          ...(session ? { Cookie: session.cookieString } : {}),
        },
      });

      const songInfoList: unknown[] = Array.isArray(resp.data?.detail?.data?.songInfoList)
        ? resp.data.detail.data.songInfoList
        : [];
      const tracks = songInfoList
        .filter(
          (item): item is Record<string, unknown> =>
            typeof item === 'object' && item !== null,
        )
        .map(mapSongToTrack)
        .filter((t): t is Track => t !== null);

      if (tracks.length > 0) {
        return shuffleTracks(tracks);
      }
    } catch {
      // 动态榜单异常时走最后公开歌单兜底
    }

    // 策略 3：最后兜底公开歌单
    for (const fallbackDisstid of ['3778678', '2646688496']) {
      try {
        const tracks = await this.getPlaylistTracks(fallbackDisstid, session);
        if (tracks.length > 0) {
          return shuffleTracks(tracks);
        }
      } catch {
        // 继续尝试下一个公开兜底歌单
      }
    }

    throw new QQMusicError(
      'ERR_UPSTREAM_FAILED',
      '获取 QQ 音乐推荐歌曲失败',
      502,
    );
  }

  async getLyric(mid: string, session?: QQSessionData): Promise<string> {
    const cleanMid = mid.trim();
    if (!cleanMid) {
      return '';
    }
    try {
      const resp = await this.http.get(
        'https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg',
        {
          params: {
            songmid: cleanMid,
            format: 'json',
            nobase64: 1,
          },
          headers: {
            ...QQ_HEADERS,
            ...(session ? { Cookie: session.cookieString } : {}),
          },
        },
      );
      return String(resp.data?.lyric ?? '');
    } catch {
      return '';
    }
  }
}
