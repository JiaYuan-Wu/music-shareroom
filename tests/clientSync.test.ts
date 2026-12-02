import { describe, expect, it } from 'vitest';
import type { AudioEffectPreset, PlaybackState, QueueItem, Track } from '../src/shared/types';
import {
  computeTargetPositionSec,
  flushPendingTrackEndedMessage,
  parseRoomIdFromPath,
  sendOrQueueTrackEndedMessage,
  shouldSeekCorrection,
  type PendingTrackEndedMessage,
  type TrackEndedSocket,
} from '../src/client/hooks/useRoomSync';
import { AUDIO_EFFECT_PRESETS } from '../src/client/hooks/useAudioEffects';
import { buildStreamUrl, clampVolume } from '../src/client/components/PlayerBar';
import {
  findActiveLyricIndex,
  parseLrc,
} from '../src/client/components/LyricsBackground';

function makeQueueItem(durationSec: number): QueueItem {
  return {
    queueId: 'q-1',
    addedBy: 'Tester',
    addedAt: 1000,
    track: {
      mid: 'mid-001',
      title: 'Test Song',
      artist: 'Test Artist',
      durationSec,
      source: 'mock',
    },
  };
}

describe('clientSync clock & seek helpers', () => {
  it('TC-01: computes accurate target position in playing & paused states with serverTimeOffsetMs', () => {
    const playingState: PlaybackState = {
      status: 'playing',
      currentItem: makeQueueItem(240),
      playUrl: '/api/qq/stream/mid-001',
      positionSec: 30,
      updatedAt: 100_000,
    };

    // Client clock is 500ms behind server (serverTimeOffsetMs = +500)
    // At nowMs = 104_500, estimated server now = 105_000 => elapsed = 5s => target = 35s
    expect(computeTargetPositionSec(playingState, 500, 104_500)).toBeCloseTo(35, 3);

    // Clamps to track durationSec when elapsed exceeds total duration
    expect(computeTargetPositionSec(playingState, 0, 500_000)).toBe(240);

    // Paused state stays at positionSec regardless of elapsed time
    const pausedState: PlaybackState = {
      ...playingState,
      status: 'paused',
      positionSec: 42.5,
    };
    expect(computeTargetPositionSec(pausedState, 500, 200_000)).toBe(42.5);
  });

  it('TC-02: safely returns 0 without NaN when idle, currentItem is null, or durationSec is 0', () => {
    const idleState: PlaybackState = {
      status: 'idle',
      currentItem: null,
      playUrl: null,
      positionSec: 12,
      updatedAt: 100_000,
    };
    expect(computeTargetPositionSec(idleState, 0, 105_000)).toBe(0);

    const nullItemPlaying: PlaybackState = {
      status: 'playing',
      currentItem: null,
      playUrl: null,
      positionSec: 10,
      updatedAt: 100_000,
    };
    expect(computeTargetPositionSec(nullItemPlaying, 200, 105_000)).toBe(0);

    const zeroDurationPlaying: PlaybackState = {
      status: 'playing',
      currentItem: makeQueueItem(0),
      playUrl: '/api/qq/stream/mid-001',
      positionSec: 15,
      updatedAt: 100_000,
    };
    const result = computeTargetPositionSec(zeroDurationPlaying, 100, 105_000);
    expect(result).toBe(0);
    expect(Number.isNaN(result)).toBe(false);

    const nanFieldsState: PlaybackState = {
      status: 'playing',
      currentItem: makeQueueItem(Number.NaN),
      playUrl: null,
      positionSec: Number.NaN,
      updatedAt: Number.NaN,
    };
    const nanResult = computeTargetPositionSec(nanFieldsState, Number.NaN, Number.NaN);
    expect(nanResult).toBe(0);
    expect(Number.isNaN(nanResult)).toBe(false);
  });

  it('TC-03: triggers seek correction only when drift exceeds threshold (2s)', () => {
    // Within or equal to 2s threshold -> no seek
    expect(shouldSeekCorrection(10.0, 11.5, 2)).toBe(false);
    expect(shouldSeekCorrection(10.0, 12.0, 2)).toBe(false);
    expect(shouldSeekCorrection(12.0, 10.0, 2)).toBe(false);

    // Strictly greater than 2s -> trigger seek
    expect(shouldSeekCorrection(10.0, 12.1, 2)).toBe(true);
    expect(shouldSeekCorrection(15.5, 12.0, 2)).toBe(true);

    // Non-finite inputs -> safe false
    expect(shouldSeekCorrection(Number.NaN, 10, 2)).toBe(false);
    expect(shouldSeekCorrection(10, Number.POSITIVE_INFINITY, 2)).toBe(false);
  });

  it('parses roomId from root and /room/:id paths', () => {
    expect(parseRoomIdFromPath('/')).toBe('main');
    expect(parseRoomIdFromPath('/room/jazz-lounge')).toBe('jazz-lounge');
    expect(parseRoomIdFromPath('/room/%E5%A4%9C%E6%9B%B2/')).toBe('夜曲');
  });
});

describe('clientSync deferred TRACK_ENDED delivery', () => {
  it('queues while connecting and flushes once when the socket opens', () => {
    const sent: string[] = [];
    const socket: TrackEndedSocket = {
      readyState: 0,
      send: (data) => sent.push(data),
    };
    const pending: { current: PendingTrackEndedMessage | null } = { current: null };

    sendOrQueueTrackEndedMessage(socket, 'main', 'queue-1', pending);
    expect(sent).toEqual([]);
    expect(pending.current).toEqual({ roomId: 'main', queueId: 'queue-1' });

    socket.readyState = 1;
    expect(flushPendingTrackEndedMessage(socket, 'main', pending)).toBe(true);
    expect(sent).toEqual([
      JSON.stringify({ type: 'TRACK_ENDED', payload: { queueId: 'queue-1' } }),
    ]);
    expect(pending.current).toBeNull();
    expect(flushPendingTrackEndedMessage(socket, 'main', pending)).toBe(false);
    expect(sent).toHaveLength(1);
  });

  it('keeps pending messages across reconnects and drops a message for a previous room', () => {
    const sent: string[] = [];
    const socket: TrackEndedSocket = {
      readyState: 0,
      send: (data) => sent.push(data),
    };
    const pending: { current: PendingTrackEndedMessage | null } = {
      current: { roomId: 'main', queueId: 'queue-1' },
    };

    expect(flushPendingTrackEndedMessage(socket, 'main', pending)).toBe(false);
    expect(pending.current).toEqual({ roomId: 'main', queueId: 'queue-1' });
    expect(flushPendingTrackEndedMessage(socket, 'other-room', pending)).toBe(false);
    expect(pending.current).toBeNull();
    expect(sent).toEqual([]);
  });

  it('sends immediately when connected and queues if sending races with a close', () => {
    const sent: string[] = [];
    const socket: TrackEndedSocket = {
      readyState: 1,
      send: (data) => sent.push(data),
    };
    const pending: { current: PendingTrackEndedMessage | null } = { current: null };

    sendOrQueueTrackEndedMessage(socket, 'main', 'queue-1', pending);
    expect(sent).toEqual([
      JSON.stringify({ type: 'TRACK_ENDED', payload: { queueId: 'queue-1' } }),
    ]);
    expect(pending.current).toBeNull();

    const closingSocket: TrackEndedSocket = {
      readyState: 1,
      send: () => {
        throw new Error('socket closed during send');
      },
    };
    sendOrQueueTrackEndedMessage(closingSocket, 'main', 'queue-2', pending);
    expect(pending.current).toEqual({ roomId: 'main', queueId: 'queue-2' });
  });
});

describe('buildStreamUrl', () => {
  it('TC-01: routes qq and netease tracks to their respective stream endpoints with matching session tokens', () => {
    const qqTrack: Track = {
      mid: 'qq-001',
      title: 'QQ Song',
      artist: 'Artist A',
      durationSec: 210,
      source: 'qq',
    };
    const neteaseTrack: Track = {
      mid: '186016',
      title: 'Netease Song',
      artist: 'Artist B',
      durationSec: 245,
      source: 'netease',
    };

    expect(
      buildStreamUrl(qqTrack, {
        qqSessionToken: 'qq_tok_123',
        neteaseSessionToken: 'ne_tok_456',
      }),
    ).toBe('/api/qq/stream/qq-001?session=qq_tok_123');

    expect(
      buildStreamUrl(neteaseTrack, {
        qqSessionToken: 'qq_tok_123',
        neteaseSessionToken: 'ne_tok_456',
      }),
    ).toBe('/api/netease/stream/186016?session=ne_tok_456');
  });

  it('TC-02: omits session query when token is absent and returns null for null/empty track', () => {
    const neteaseTrack: Track = {
      mid: 'ne/special 1',
      title: 'Special',
      artist: 'Artist',
      durationSec: 180,
      source: 'netease',
    };
    const qqTrack: Track = {
      mid: 'qq-002',
      title: 'QQ No Token',
      artist: 'Artist',
      durationSec: 180,
      source: 'qq',
    };

    expect(buildStreamUrl(neteaseTrack, {})).toBe('/api/netease/stream/ne%2Fspecial%201');
    expect(buildStreamUrl(qqTrack, { qqSessionToken: null, neteaseSessionToken: 'ne_only' })).toBe(
      '/api/qq/stream/qq-002',
    );
    expect(buildStreamUrl(null, { qqSessionToken: 'qq_tok', neteaseSessionToken: 'ne_tok' })).toBeNull();
    expect(
      buildStreamUrl(
        { ...qqTrack, mid: '' },
        { qqSessionToken: 'qq_tok', neteaseSessionToken: 'ne_tok' },
      ),
    ).toBeNull();
  });

  it('TC-01: appends quality parameter when quality is hq or sq', () => {
    const qqTrack: Track = {
      mid: 'qq-001',
      title: 'QQ Song',
      artist: 'Artist A',
      durationSec: 210,
      source: 'qq',
    };
    const neteaseTrack: Track = {
      mid: '186016',
      title: 'Netease Song',
      artist: 'Artist B',
      durationSec: 245,
      source: 'netease',
    };

    expect(
      buildStreamUrl(qqTrack, { qqSessionToken: 'qq_tok_123' }, 'sq'),
    ).toBe('/api/qq/stream/qq-001?session=qq_tok_123&quality=sq');

    expect(
      buildStreamUrl(neteaseTrack, { neteaseSessionToken: 'ne_tok_456' }, 'hq'),
    ).toBe('/api/netease/stream/186016?session=ne_tok_456&quality=hq');
  });

  it('TC-02: omits quality when standard and formats query cleanly without sessionToken', () => {
    const qqTrack: Track = {
      mid: 'qq-003',
      title: 'QQ Song',
      artist: 'Artist',
      durationSec: 180,
      source: 'qq',
    };

    expect(buildStreamUrl(qqTrack, {}, 'hq')).toBe('/api/qq/stream/qq-003?quality=hq');
    expect(buildStreamUrl(qqTrack, {}, 'standard')).toBe('/api/qq/stream/qq-003');
    expect(buildStreamUrl(qqTrack, { qqSessionToken: 'tok' }, 'standard')).toBe(
      '/api/qq/stream/qq-003?session=tok',
    );
  });
});

describe('AUDIO_EFFECT_PRESETS', () => {
  it('TC-01: defines all 5 audio effect presets with finite EQ gains', () => {
    const expectedKeys: AudioEffectPreset[] = ['flat', 'bass', 'vocal', 'pop', 'live'];
    expect(Object.keys(AUDIO_EFFECT_PRESETS).sort()).toEqual([...expectedKeys].sort());

    for (const key of expectedKeys) {
      const preset = AUDIO_EFFECT_PRESETS[key];
      expect(preset.id).toBe(key);
      expect(preset.label.length).toBeGreaterThan(0);
      expect(Number.isFinite(preset.lowGainDb)).toBe(true);
      expect(Number.isFinite(preset.midGainDb)).toBe(true);
      expect(Number.isFinite(preset.highGainDb)).toBe(true);
    }
  });
});

describe('clampVolume', () => {
  it('TC-01: preserves valid volume values within [0, 1]', () => {
    expect(clampVolume(0)).toBe(0);
    expect(clampVolume(0.25)).toBe(0.25);
    expect(clampVolume(0.5)).toBe(0.5);
    expect(clampVolume(1)).toBe(1);
  });

  it('TC-02: clamps out-of-range values and falls back to 1 on NaN/Infinity', () => {
    expect(clampVolume(-0.5)).toBe(0);
    expect(clampVolume(-10)).toBe(0);
    expect(clampVolume(1.5)).toBe(1);
    expect(clampVolume(100)).toBe(1);
    expect(clampVolume(Number.NaN)).toBe(1);
    expect(clampVolume(Number.POSITIVE_INFINITY)).toBe(1);
    expect(clampVolume(Number.NEGATIVE_INFINITY)).toBe(1);
  });
});

describe('LyricsBackground LRC helpers', () => {
  it('TC-01: parseLrc parses [mm:ss.xx] & [mm:ss.xxx], filters blank lines, and sorts ascending', () => {
    const rawLrc = [
      '[ti:晴天]',
      '[00:15.500]故事的小黄花',
      '[00:05.25]   ',
      '[00:10.00][01:02.30]从出生那年就飘着',
      '[00:01.20]前奏',
    ].join('\n');

    const lines = parseLrc(rawLrc);
    expect(lines).toEqual([
      { timeSec: 1.2, text: '前奏' },
      { timeSec: 10, text: '从出生那年就飘着' },
      { timeSec: 15.5, text: '故事的小黄花' },
      { timeSec: 62.3, text: '从出生那年就飘着' },
    ]);

    expect(findActiveLyricIndex(lines, 0.5)).toBe(-1);
    expect(findActiveLyricIndex(lines, 1.2)).toBe(0);
    expect(findActiveLyricIndex(lines, 12.0)).toBe(1);
    expect(findActiveLyricIndex(lines, 15.5)).toBe(2);
    expect(findActiveLyricIndex(lines, 120)).toBe(3);
  });

  it('TC-02: safely handles empty/instrumental LRC and invalid currentSec without throwing', () => {
    expect(parseLrc('')).toEqual([]);
    expect(parseLrc('[00:01.00]\n[ar:纯音乐]')).toEqual([]);
    expect(findActiveLyricIndex([], 10)).toBe(-1);
    expect(findActiveLyricIndex([{ timeSec: 5, text: 'line' }], -1)).toBe(-1);
    expect(findActiveLyricIndex([{ timeSec: 5, text: 'line' }], Number.NaN)).toBe(-1);
  });
});
