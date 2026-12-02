import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, Sparkles } from 'lucide-react';
import type { ChatMessage } from '../../shared/types';

export interface ChatPanelProps {
  messages: ChatMessage[];
  currentNickname: string;
  danmakuEnabled: boolean;
  onToggleDanmaku: () => void;
  onSendChat: (text: string) => void;
}

function formatMessageTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return '';
  const date = new Date(ts);
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${mins}`;
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  messages,
  currentNickname,
  danmakuEnabled,
  onToggleDanmaku,
  onSendChat,
}) => {
  const [draft, setDraft] = useState('');
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendChat(trimmed);
    setDraft('');
  };

  return (
    <section className="flex h-full min-h-0 flex-col rounded-2xl border border-white/10 bg-slate-900/65 p-4 shadow-xl shadow-black/30 backdrop-blur-xl">
      <div className="mb-2.5 flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <MessageSquare className="h-4 w-4 shrink-0 text-emerald-400" />
          <h2 className="truncate text-sm font-semibold text-slate-100">房间聊天 & 弹幕</h2>
          <span className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-slate-400">
            {messages.length}
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleDanmaku}
          aria-pressed={danmakuEnabled}
          className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-medium transition ${
            danmakuEnabled
              ? 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
              : 'border border-white/10 bg-white/5 text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          飘屏弹幕 {danmakuEnabled ? '开' : '关'}
        </button>
      </div>

      <div className="mb-2.5 flex min-h-[160px] flex-1 flex-col gap-2 overflow-y-auto rounded-xl border border-white/10 bg-slate-950/55 p-3 lg:min-h-0">
        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center text-center text-xs text-slate-500">
            <p>还没有人说话，发一条弹幕打个招呼吧~</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMe = msg.nickname === currentNickname;
            return (
              <div key={msg.id} className="flex items-baseline gap-2 text-xs leading-relaxed">
                <span className="shrink-0 font-mono text-[11px] text-slate-500">
                  {formatMessageTime(msg.sentAt)}
                </span>
                <span
                  className={`shrink-0 font-semibold ${
                    isMe ? 'text-emerald-400' : 'text-sky-300'
                  }`}
                >
                  {msg.nickname}:
                </span>
                <span className="min-w-0 break-words text-slate-200">{msg.text}</span>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      <form onSubmit={handleSubmit} className="flex shrink-0 items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={200}
          placeholder="发送聊天消息或飘屏弹幕..."
          className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/75 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 outline-none transition focus:border-emerald-400/60"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="发送消息"
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
        >
          <Send className="h-3.5 w-3.5" />
          发送
        </button>
      </form>
    </section>
  );
};
