import { useEffect, useRef, useState } from 'react';
import {
  Languages,
  Loader2,
  MessageSquare,
  Pause,
  Play,
  Send,
  Square,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  deleteAgentChatMessage,
  sanitizeChatChannel,
  sendAgentChatMessage,
  signInWithGoogle,
  subscribeToAgentChat,
  type AgentChatMessage,
} from '../utils/firebase';
import { TRANSLATION_LANGUAGES, translateTextAi } from '../utils/ai';
import {
  createSpeechPlayer,
  resolveSpeechLocale,
  type SpeechPlayer,
  type SpeechPlayerState,
} from '../utils/speech';
import { VoiceRecorderButton } from './VoiceRecorderButton';

interface AgentChatDrawerProps {
  open: boolean;
  user: User | null;
  activeCaseCode?: string;
  embedded?: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const BASE_CHANNELS = [
  { id: 'general', label: 'General Ops', desc: 'Desk-wide coordination' },
  { id: 'osint', label: 'OSINT Desk', desc: 'Open-source leads & sweeps' },
  { id: 'geoint', label: 'GEOINT Lab', desc: 'Satellite & map markers' },
  { id: 'reports', label: 'Reports', desc: 'Review & publishing' },
];

export function AgentChatDrawer({
  open,
  user,
  activeCaseCode,
  embedded = false,
  onClose,
  onNotify,
}: AgentChatDrawerProps) {
  const [channel, setChannel] = useState('general');
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [localDraftMsgs, setLocalDraftMsgs] = useState<AgentChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // Translation & Voice Playback
  const [targetLangCode, setTargetLangCode] = useState('en');
  const [translatedById, setTranslatedById] = useState<Record<string, string>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [speechState, setSpeechState] = useState<SpeechPlayerState>({
    status: 'idle',
    chunkIndex: 0,
    totalChunks: 0,
    activeId: null,
    activeText: '',
    usedFallbackVoice: false,
    error: null,
  });

  const endRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<SpeechPlayer | null>(null);

  const channels = activeCaseCode
    ? [
        ...BASE_CHANNELS,
        {
          id: sanitizeChatChannel(`case-${activeCaseCode}`),
          label: activeCaseCode,
          desc: 'Active case room',
        },
      ]
    : BASE_CHANNELS;

  useEffect(() => {
    const player = createSpeechPlayer((next) => setSpeechState(next));
    playerRef.current = player;
    return () => {
      player.stop();
      playerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!open || !user || !user.emailVerified) {
      setMessages([]);
      return;
    }
    setError(null);
    const unsub = subscribeToAgentChat(
      channel,
      (list) => setMessages(list),
      () => {
        setError('Unable to sync live agent chat right now.');
      }
    );
    return () => unsub();
  }, [open, user, channel]);

  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages.length, localDraftMsgs.length]);

  useEffect(() => {
    if (!open) {
      playerRef.current?.stop();
    }
  }, [open]);

  if (!open) return null;

  const isCloudLive = Boolean(user && user.emailVerified);
  const displayedMessages = isCloudLive
    ? messages
    : localDraftMsgs.filter((m) => m.channel === channel);

  const selectedLang =
    TRANSLATION_LANGUAGES.find((l) => l.code === targetLangCode) ?? TRANSLATION_LANGUAGES[0];

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    setError(null);

    if (!isCloudLive || !user) {
      const localMsg: AgentChatMessage = {
        id: `local-${Date.now()}`,
        senderId: 'local-user',
        senderName: 'The Demigod (Local Draft)',
        channel,
        text: clean,
        createdAtIso: new Date().toISOString(),
      };
      setLocalDraftMsgs((prev) => [...prev, localMsg]);
      setDraft('');
      return;
    }

    setSending(true);
    try {
      await sendAgentChatMessage(user, channel, clean);
      setDraft('');
    } catch {
      setError('Could not send message. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  const handleTranslateMessage = async (msg: AgentChatMessage) => {
    setTranslatingId(msg.id);
    try {
      const res = await translateTextAi({
        text: msg.text,
        targetLanguage: selectedLang.label,
      });
      setTranslatedById((prev) => ({
        ...prev,
        [msg.id]: res.translatedText,
      }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setTranslatingId(null);
    }
  };

  const handleDelete = async (msg: AgentChatMessage) => {
    if (!isCloudLive) {
      setLocalDraftMsgs((prev) => prev.filter((m) => m.id !== msg.id));
      return;
    }
    try {
      await deleteAgentChatMessage(msg.id);
      onNotify('Deleted message.');
    } catch {
      setError('Could not delete message.');
    }
  };

  const handleSignIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await signInWithGoogle();
    } catch {
      setError('Sign-in was cancelled or blocked.');
    } finally {
      setSigningIn(false);
    }
  };

  const chatBody = (
    <div className="flex-1 flex flex-col min-w-0 min-h-0">
      {/* Top channel bar */}
      <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E6EA] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 overflow-x-auto desk-scroll md:hidden">
          {channels.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setChannel(c.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                channel === c.id
                  ? 'bg-[#0F4C5C] text-white'
                  : 'bg-white border border-[#E2E6EA] text-slate-600 hover:text-slate-900'
              }`}
            >
              #{c.label}
            </button>
          ))}
        </div>
        <div className="hidden md:flex items-center gap-2 text-xs text-slate-700 font-semibold">
          <span>#{channels.find((c) => c.id === channel)?.label ?? channel}</span>
          <span className="font-normal text-slate-400">
            · {channels.find((c) => c.id === channel)?.desc}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px]">
          <label className="inline-flex items-center gap-1.5 text-slate-600">
            <Languages className="h-3.5 w-3.5 text-[#0F4C5C]" />
            <span>Translate:</span>
            <select
              value={targetLangCode}
              onChange={(e) => setTargetLangCode(e.target.value)}
              aria-label="Chat translation language"
              className="bg-white border border-[#E2E6EA] rounded px-1.5 py-0.5 text-[11px]"
            >
              {TRANSLATION_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          {speechState.status !== 'idle' && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  speechState.status === 'paused'
                    ? playerRef.current?.resume()
                    : playerRef.current?.pause()
                }
                className="px-1.5 py-0.5 rounded border border-[#E2E6EA] bg-white text-slate-700 font-medium inline-flex items-center gap-1"
              >
                {speechState.status === 'paused' ? (
                  <Play className="h-2.5 w-2.5" />
                ) : (
                  <Pause className="h-2.5 w-2.5" />
                )}
                {speechState.status === 'paused' ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={() => playerRef.current?.stop()}
                className="px-1.5 py-0.5 rounded border border-[#E2E6EA] bg-white text-red-700 font-medium"
              >
                <Square className="h-2.5 w-2.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Sign-in Prompt when signed out */}
      {!isCloudLive && (
        <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 text-xs text-amber-900 shrink-0">
          <span>Sign in with Google to chat in real time with other agents.</span>
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleSignIn()}
            className="px-2.5 py-1 rounded bg-[#0F4C5C] text-white text-[11px] font-medium hover:bg-[#0A3642] whitespace-nowrap"
          >
            {signingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="mx-3 mt-2 p-2 rounded bg-red-50 border border-red-200 text-xs text-red-800 shrink-0">
          {error}
        </div>
      )}

      {/* Messages */}
      <div className="flex-1 overflow-y-auto desk-scroll p-4 space-y-3 bg-[#F3F5F8]">
        {displayedMessages.length === 0 ? (
          <div className="text-center py-16 px-4 space-y-2">
            <MessageSquare className="h-8 w-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-600">
              No messages in #{channels.find((c) => c.id === channel)?.label ?? channel} yet.
            </p>
            <p className="text-xs text-slate-400">
              Send a coordination update or record a voice note below.
            </p>
          </div>
        ) : (
          displayedMessages.map((msg) => {
            const isMine = user ? msg.senderId === user.uid : msg.senderId === 'local-user';
            const translated = translatedById[msg.id];
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[82%] rounded-lg px-3.5 py-2.5 text-xs space-y-1 shadow-xs border ${
                    isMine
                      ? 'bg-[#0F4C5C] text-white border-[#0A3642]'
                      : 'bg-white text-slate-800 border-[#E2E6EA]'
                  }`}
                >
                  <div
                    className={`flex items-center justify-between gap-3 text-[10px] font-mono ${
                      isMine ? 'text-[#BCE8F0]' : 'text-slate-400'
                    }`}
                  >
                    <span className="truncate font-sans font-semibold">{msg.senderName}</span>
                    <span>{msg.createdAtIso.slice(11, 16)}Z</span>
                  </div>
                  <p className="whitespace-pre-wrap leading-relaxed break-words text-[13px]">{msg.text}</p>
                  {translated && (
                    <p
                      className={`pt-1 mt-1 border-t text-xs italic whitespace-pre-wrap ${
                        isMine
                          ? 'border-white/20 text-[#E6F7FA]'
                          : 'border-[#E2E6EA] text-slate-600'
                      }`}
                    >
                      {translated}
                    </p>
                  )}
                  <div
                    className={`flex items-center gap-2.5 pt-0.5 text-[10px] ${
                      isMine ? 'text-[#BCE8F0]' : 'text-slate-500'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={translatingId === msg.id}
                      onClick={() => void handleTranslateMessage(msg)}
                      className="inline-flex items-center gap-0.5 hover:underline"
                    >
                      <Languages className="h-2.5 w-2.5" />
                      {translatingId === msg.id ? '...' : selectedLang.code.toUpperCase()}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        playerRef.current?.play({
                          text: translated || msg.text,
                          locale: translated ? selectedLang.speechLocale : resolveSpeechLocale('auto'),
                          id: msg.id,
                        })
                      }
                      className="inline-flex items-center gap-0.5 hover:underline"
                    >
                      <Volume2 className="h-2.5 w-2.5" />
                      Play
                    </button>
                    {isMine && (
                      <button
                        type="button"
                        onClick={() => void handleDelete(msg)}
                        aria-label="Delete message"
                        className="ml-auto inline-flex items-center gap-0.5 hover:text-red-300"
                      >
                        <Trash2 className="h-2.5 w-2.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      {/* Composer with Reliable HD Voice Recorder */}
      <form
        onSubmit={(e) => void handleSend(e)}
        className="p-3 bg-white border-t border-[#E2E6EA] space-y-2 shrink-0"
      >
        <div className="flex flex-wrap items-end gap-2">
          <VoiceRecorderButton
            compact
            label="Voice"
            onTranscript={(text) =>
              setDraft((prev) => (prev.trim() ? `${prev.trim()} ${text}` : text))
            }
            onError={(msg) => setError(msg)}
          />
          <textarea
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Message #${channels.find((c) => c.id === channel)?.label ?? channel}...`}
            aria-label="Chat message input"
            className="flex-1 min-w-[160px] text-xs border border-[#E2E6EA] rounded-lg px-3 py-2 resize-none max-h-24 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            aria-label="Send message"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-50 text-white text-xs font-medium shrink-0"
          >
            {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
      </form>
    </div>
  );

  if (embedded) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 h-[calc(100dvh-4rem-env(safe-area-inset-top))] flex flex-col">
        <div className="flex-1 min-h-[520px] bg-white rounded-xl border border-[#E2E6EA] shadow-xs overflow-hidden flex flex-col">
          {/* Header */}
          <div className="bg-[#0B1220] text-white px-5 py-4 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <MessageSquare className="h-4 w-4 text-[#6FD0DF] shrink-0" />
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold truncate">
                  Live Agent Chat
                </h2>
                <p className="text-[11px] font-mono text-slate-300 truncate">
                  {isCloudLive ? 'Real-time cloud sync active across desk agents' : 'Sign in for multi-agent cloud sync'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex-1 flex min-h-0">
            {/* Desktop channel rail */}
            <aside className="hidden md:flex w-56 flex-col border-r border-[#E2E6EA] bg-[#F8FAFC] p-3 gap-1 shrink-0">
              <p className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                Channels
              </p>
              {channels.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setChannel(c.id)}
                  className={`w-full text-left px-3 py-2 rounded-lg text-xs transition-colors ${
                    channel === c.id
                      ? 'bg-[#0F4C5C] text-white font-semibold'
                      : 'text-slate-700 hover:bg-slate-200/60 font-medium'
                  }`}
                >
                  <div className="truncate">#{c.label}</div>
                  <div
                    className={`text-[10px] truncate ${
                      channel === c.id ? 'text-[#CBEBF2]' : 'text-slate-400'
                    }`}
                  >
                    {c.desc}
                  </div>
                </button>
              ))}
            </aside>
            {chatBody}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-slate-950/45"
      role="dialog"
      aria-modal="true"
      aria-label="Live Agent Chat"
    >
      <div className="w-full max-w-md bg-white h-full shadow-2xl border-l border-[#E2E6EA] flex flex-col">
        <div className="bg-[#0B1220] text-white px-4 py-3.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <MessageSquare className="h-4 w-4 text-[#6FD0DF] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold truncate">
                Live Agent Chat
              </h2>
              <p className="text-[10px] font-mono text-slate-300 truncate">
                {isCloudLive ? 'Cloud real-time sync active' : 'Sign in for multi-agent sync'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close agent chat"
            className="p-1.5 rounded hover:bg-white/10 text-slate-300 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {chatBody}
      </div>
    </div>
  );
}
