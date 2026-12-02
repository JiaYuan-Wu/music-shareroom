import React from 'react';

export interface LyricLine {
  timeSec: number;
  text: string;
}

export interface LyricsBackgroundProps {
  lines: LyricLine[];
  currentSec: number;
  enabled?: boolean;
}

const TIME_TAG_REGEX = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

/**
 * 解析标准 LRC 文本为按时间升序排列的歌词行数组，过滤空行与无效时间戳。
 */
export function parseLrc(lrcText: string): LyricLine[] {
  if (typeof lrcText !== 'string' || !lrcText.trim()) {
    return [];
  }

  const result: LyricLine[] = [];
  const rawLines = lrcText.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const text = rawLine.replace(/\[[^\]]*\]/g, '').trim();
    if (!text) continue;

    TIME_TAG_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null = TIME_TAG_REGEX.exec(rawLine);
    while (match !== null) {
      const minutes = Number.parseInt(match[1], 10);
      const seconds = Number.parseInt(match[2], 10);
      const frac = match[3] ? Number.parseFloat(`0.${match[3]}`) : 0;

      if (
        Number.isFinite(minutes) &&
        Number.isFinite(seconds) &&
        Number.isFinite(frac)
      ) {
        result.push({
          timeSec: minutes * 60 + seconds + frac,
          text,
        });
      }
      match = TIME_TAG_REGEX.exec(rawLine);
    }
  }

  result.sort((a, b) => a.timeSec - b.timeSec);
  return result;
}

/**
 * 根据当前播放秒数定位高亮歌词索引；无匹配行时返回 -1。
 */
export function findActiveLyricIndex(
  lines: LyricLine[],
  currentSec: number,
): number {
  if (
    !Array.isArray(lines) ||
    lines.length === 0 ||
    !Number.isFinite(currentSec) ||
    currentSec < 0
  ) {
    return -1;
  }

  if (currentSec < lines[0].timeSec) {
    return -1;
  }

  let low = 0;
  let high = lines.length - 1;
  let active = -1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid].timeSec <= currentSec) {
      active = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }

  return active;
}

export const LyricsBackground: React.FC<LyricsBackgroundProps> = ({
  lines,
  currentSec,
  enabled = true,
}) => {
  if (!enabled || lines.length === 0) {
    return null;
  }

  const activeIndex = findActiveLyricIndex(lines, currentSec);
  const prevLine = activeIndex > 0 ? lines[activeIndex - 1] : null;
  const activeLine = activeIndex >= 0 ? lines[activeIndex] : null;
  const nextLine =
    activeIndex >= 0 ? (lines[activeIndex + 1] ?? null) : (lines[0] ?? null);

  return (
    <div
      aria-hidden="true"
      className="relative z-10 mx-auto w-full max-w-7xl shrink-0 px-3 pb-2 sm:px-6"
    >
      <div className="pointer-events-none select-none flex flex-col items-center justify-center gap-0.5 rounded-xl border border-white/5 bg-slate-900/40 px-4 py-2 text-center backdrop-blur-md">
        {prevLine && (
          <p className="w-full truncate text-xs text-slate-400/70 transition-all duration-300">
            {prevLine.text}
          </p>
        )}
        {activeLine && (
          <p className="w-full truncate text-sm font-semibold text-emerald-300/90 drop-shadow-[0_1px_8px_rgba(16,185,129,0.25)] transition-all duration-300 sm:text-base">
            {activeLine.text}
          </p>
        )}
        {nextLine && (
          <p className="w-full truncate text-xs text-slate-400/60 transition-all duration-300">
            {nextLine.text}
          </p>
        )}
      </div>
    </div>
  );
};
