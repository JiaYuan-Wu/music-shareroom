export interface Track {
  mid: string;          // QQ音乐歌曲 songmid（或唯一标识）
  id?: number;          // 数字 songid（可选）
  title: string;        // 歌名
  artist: string;       // 歌手（多个以 " / " 拼接）
  album?: string;       // 专辑名
  coverUrl?: string;    // 封面图 URL
  durationSec: number;  // 时长（秒），未知时为 0
  source: 'qq' | 'netease' | 'mock';
}

export interface QueueItem {
  queueId: string;      // 队列项唯一 ID（UUID/nanoid）
  track: Track;
  addedBy: string;      // 点歌人昵称
  addedAt: number;      // Unix ms
  isRecommended?: boolean;
}

export type PlaylistSource = 'qq' | 'netease';
export type PlaylistPlaybackMode = 'sequence' | 'shuffle';

export interface PlaylistQueueItem {
  playlistQueueId: string;
  playlistId: string;
  playlistTitle: string;
  playlistSource: PlaylistSource;
  coverUrl?: string;
  tracks: Track[];
  playbackMode: PlaylistPlaybackMode;
  playbackOrder: number[];
  nextTrackIndex: number;
  addedBy: string;
  addedAt: number;
}

export interface PlaylistDescriptor {
  playlistId: string;
  playlistTitle: string;
  playlistSource: PlaylistSource;
  coverUrl?: string;
}

export interface PlaybackState {
  status: 'playing' | 'paused' | 'idle';
  currentItem: QueueItem | null;
  playUrl: string | null;       // 当前可播放音频直链（或后端代理路径）
  positionSec: number;          // 上次状态变更时的基准播放位置（秒）
  updatedAt: number;            // 基准时间戳（服务端 Date.now() ms）
}

export type PlayMode = 'sequence' | 'single_loop';
export type AudioQuality = 'standard' | 'hq' | 'sq';
export type AudioEffectPreset = 'flat' | 'bass' | 'vocal' | 'pop' | 'live';

export interface ChatMessage {
  id: string;
  clientId: string;
  nickname: string;
  text: string;
  sentAt: number;
}

export interface RoomMember {
  clientId: string;
  nickname: string;
  joinedAt: number;
}

export interface RoomSnapshot {
  roomId: string;               // 默认主房间为 "main"
  playback: PlaybackState;
  queue: QueueItem[];
  playlistQueue: PlaylistQueueItem[];
  activePlaylistQueueId: string | null;
  recommendQueue: QueueItem[];
  history: QueueItem[];
  playMode: PlayMode;
  autoRecommend: boolean;
  chatMessages: ChatMessage[];
  members: RoomMember[];
  serverTime: number;           // 服务端当前时间 Date.now()，用于客户端时钟对齐
}

export interface PlaylistSummary {
  id: string;                   // 歌单 disstid / dirid
  dirId?: number;               // QQ 音乐自建歌单目录 ID（用于加歌接口）
  title: string;
  coverUrl?: string;
  songCount: number;
}

export interface QQAuthStatus {
  authenticated: boolean;
  uin?: string;                 // 脱敏或展示用 QQ 号
  nickname?: string;
  authMode?: 'qrcode' | 'cookie' | 'mock';
  expiresHint?: string;
}

export interface NeteaseAuthStatus {
  authenticated: boolean;
  uid?: string;                 // 脱敏或展示用网易云用户 ID
  nickname?: string;
  authMode?: 'qrcode' | 'cookie' | 'mock';
  expiresHint?: string;
}

export type ErrorCode =
  | 'ERR_ROOM_NOT_FOUND'
  | 'ERR_SONG_UNAVAILABLE'
  | 'ERR_QQ_AUTH_EXPIRED'
  | 'ERR_QQ_AUTH_REQUIRED'
  | 'ERR_NETEASE_AUTH_EXPIRED'
  | 'ERR_NETEASE_AUTH_REQUIRED'
  | 'ERR_INVALID_PAYLOAD'
  | 'ERR_UPSTREAM_FAILED';

export type ApiResponse<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string } };

export type WsServerMessage =
  | { type: 'ROOM_SNAPSHOT'; payload: RoomSnapshot }
  | { type: 'PLAYBACK_SYNC'; payload: { playback: PlaybackState; serverTime: number } }
  | { type: 'QUEUE_UPDATED'; payload: { queue: QueueItem[] } }
  | { type: 'MEMBERS_UPDATED'; payload: { members: RoomMember[] } }
  | { type: 'CHAT_MESSAGE'; payload: ChatMessage }
  | { type: 'ERROR'; payload: { code: ErrorCode; message: string } }
  | { type: 'PONG'; payload: { clientTime: number; serverTime: number } };

export type WsClientMessage =
  | { type: 'PING'; payload: { clientTime: number } }
  | { type: 'ENQUEUE'; payload: { track: Track; playNext?: boolean } }
  | {
      type: 'ENQUEUE_PLAYLIST_GROUP';
      payload: PlaylistDescriptor & { tracks: Track[]; playbackMode: PlaylistPlaybackMode };
    }
  | { type: 'REMOVE_PLAYLIST_GROUP'; payload: { playlistQueueId: string } }
  | { type: 'PLAY' }
  | { type: 'PAUSE' }
  | { type: 'SEEK'; payload: { positionSec: number } }
  | { type: 'NEXT' }
  | { type: 'TRACK_ENDED'; payload: { queueId: string } }
  | { type: 'REMOVE_QUEUE_ITEM'; payload: { queueId: string } }
  | { type: 'SEND_CHAT'; payload: { text: string } }
  | { type: 'SET_PLAY_MODE'; payload: { playMode: PlayMode } }
  | { type: 'SET_AUTO_RECOMMEND'; payload: { enabled: boolean } }
  | { type: 'REQUEUE_HISTORY'; payload: { queueId: string; playNext?: boolean } }
  | { type: 'PLAY_RECOMMEND_ITEM'; payload: { queueId: string } }
  | { type: 'REMOVE_RECOMMEND_ITEM'; payload: { queueId: string } }
  | { type: 'REFRESH_RECOMMEND' }
  // The server validates unknown JSON message types at runtime. This open shape
  // keeps older clients type-checkable while their messages are rejected as unknown.
  | { type: string; [key: string]: unknown };
