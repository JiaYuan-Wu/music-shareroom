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
  const nextLines =
    activeIndex >= 0
      ? lines.slice(activeIndex + 1, activeIndex + 3)
      : lines.slice(0, 2);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-x-0 bottom-28 z-0 flex flex-col items-center justify-end gap-1 px-4 pb-2 text-center select-none lg:bottom-20"
    >
      {prevLine && (
        <p className="max-w-3xl truncate text-xs text-slate-300/25 transition-all duration-300 sm:text-sm">
          {prevLine.text}
        </p>
      )}
      {activeLine && (
        <p className="max-w-4xl truncate bg-gradient-to-r from-emerald-300/40 via-teal-100/55 to-emerald-300/40 bg-clip-text text-lg font-bold tracking-wide text-transparent transition-all duration-300 sm:text-2xl lg:text-3xl">
          {activeLine.text}
        </p>
      )}
      {nextLines.map((line, idx) => (
        <p
          key={`${line.timeSec}-${idx}`}
          className="max-w-3xl truncate text-xs text-slate-300/20 transition-all duration-300 sm:text-sm"
        >
          {line.text}
        </p>
      ))}
    </div>
  );
};
