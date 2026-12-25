import { useState } from 'react';
import { Hash, Plus, Send } from 'lucide-react';
import type {
  CommsChannel,
  CommsMessage,
  IntelCase,
  MapPin,
  MessagePriority,
} from '../types/intel';
import { getAgentById } from '../data/seedData';
import { Avatar } from './Avatar';

interface CommsViewProps {
  channels: CommsChannel[];
  messages: CommsMessage[];
  cases: IntelCase[];
  pins: MapPin[];
  onPostMessage: (msg: Omit<CommsMessage, 'id' | 'authorId' | 'timestamp' | 'replies'>) => void;
  onReply: (messageId: string, text: string) => void;
  onCreateChannel: (name: string, description: string) => void;
  onNotify: (msg: string) => void;
}

export function CommsView({
  channels,
  messages,
  cases,
  pins,
  onPostMessage,
  onReply,
  onCreateChannel,
  onNotify,
}: CommsViewProps) {
  const [activeChannelId, setActiveChannelId] = useState(channels[0]?.id ?? 'ch-briefing');
  const [search, setSearch] = useState('');
  const [priority, setPriority] = useState<MessagePriority>('Routine');
  const [draft, setDraft] = useState('');
  const [linkedCaseId, setLinkedCaseId] = useState('');
  const [linkedPinId, setLinkedPinId] = useState('');
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');

  const [showNewChannel, setShowNewChannel] = useState(false);
  const [channelName, setChannelName] = useState('');
  const [channelDesc, setChannelDesc] = useState('');

  const activeChannel = channels.find((c) => c.id === activeChannelId) ?? channels[0];
  const channelMessages = messages.filter((m) => {
    if (m.channelId !== activeChannel?.id) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      m.text.toLowerCase().includes(q) ||
      getAgentById(m.authorId).name.toLowerCase().includes(q)
    );
  });

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || !activeChannel) return;
    onPostMessage({
      channelId: activeChannel.id,
      priority,
      text: draft.trim(),
      linkedCaseId: linkedCaseId || undefined,
      linkedPinId: linkedPinId || undefined,
    });
    setDraft('');
    setPriority('Routine');
    setLinkedPinId('');
    onNotify(`Posted message to ${activeChannel.name}.`);
  };

  const handleReplySubmit = (e: React.FormEvent, messageId: string) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    onReply(messageId, replyText.trim());
    setReplyText('');
    setReplyOpenId(null);
  };

  const handleCreateChannel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelName.trim()) return;
    onCreateChannel(channelName.trim(), channelDesc.trim() || 'Operational channel.');
    setChannelName('');
    setChannelDesc('');
    setShowNewChannel(false);
  };

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col md:flex-row overflow-hidden">
      {/* Channels List */}
      <aside className="w-full md:w-64 lg:w-72 shrink-0 bg-white border-b md:border-b-0 md:border-r border-[#E2E6EA] flex flex-col max-h-[30vh] md:max-h-full">
        <div className="px-4 py-3.5 border-b border-[#E2E6EA] flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900">Channels</h2>
          <button
            type="button"
            onClick={() => setShowNewChannel((v) => !v)}
            aria-label="Create communication channel"
            className="p-1 text-slate-500 hover:text-[#0F4C5C] rounded"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        {showNewChannel && (
          <form onSubmit={handleCreateChannel} className="p-3 bg-[#F8F9FA] border-b border-[#E2E6EA] space-y-2">
            <input
              type="text"
              value={channelName}
              onChange={(e) => setChannelName(e.target.value)}
              placeholder="Channel name"
              aria-label="New channel name"
              className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-1.5"
            />
            <input
              type="text"
              value={channelDesc}
              onChange={(e) => setChannelDesc(e.target.value)}
              placeholder="Purpose (optional)"
              aria-label="New channel description"
              className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-1.5"
            />
            <button
              type="submit"
              className="w-full py-1.5 rounded bg-[#0F4C5C] text-white text-xs font-medium"
            >
              Create Channel
            </button>
          </form>
        )}

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {channels.map((ch) => {
            const active = ch.id === activeChannel?.id;
            const count = messages.filter((m) => m.channelId === ch.id).length;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => setActiveChannelId(ch.id)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left text-sm transition-colors ${
                  active
                    ? 'bg-[#0F4C5C]/10 text-[#0F4C5C] font-medium'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Hash className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{ch.name}</span>
                </span>
                <span className="font-mono text-[11px] tabular-nums opacity-70">{count}</span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Channel Feed & Composer */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#F6F7F8]">
        <div className="px-5 py-3.5 bg-white border-b border-[#E2E6EA] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h1 className="font-display text-base font-semibold text-slate-900 truncate">
              {activeChannel?.name}
            </h1>
            <p className="text-xs text-slate-500 truncate">{activeChannel?.description}</p>
          </div>
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Filter channel messages"
            placeholder="Filter messages..."
            className="text-xs bg-white border border-[#E2E6EA] rounded-md px-3 py-1.5 w-full sm:w-52 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
          />
        </div>

        <div className="flex-1 overflow-y-auto desk-scroll p-4 sm:p-6 space-y-4">
          {channelMessages.length === 0 ? (
            <div className="bg-white border border-[#E2E6EA] rounded-lg p-8 text-center text-sm text-slate-500">
              No dispatches in this channel yet. Post a briefing below.
            </div>
          ) : (
            channelMessages.map((msg) => {
              const author = getAgentById(msg.authorId);
              const linkedCase = cases.find((c) => c.id === msg.linkedCaseId);
              const linkedPin = pins.find((p) => p.id === msg.linkedPinId);
              const priorityStyle =
                msg.priority === 'Flash'
                  ? 'text-red-700 font-semibold'
                  : msg.priority === 'Priority'
                  ? 'text-amber-700 font-semibold'
                  : 'text-slate-500';

              return (
                <article
                  key={msg.id}
                  className="bg-white border border-[#E2E6EA] rounded-lg p-4 sm:p-5 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <Avatar agent={author} size="md" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span className="font-semibold text-slate-900">{author.name}</span>
                        <span className="text-slate-400">·</span>
                        <span className={priorityStyle}>{msg.priority}</span>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {msg.timestamp}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                        {msg.text}
                      </p>
                      {(linkedCase || linkedPin) && (
                        <p className="pt-1 text-xs text-[#0F4C5C] font-mono">
                          {linkedCase ? `Case: ${linkedCase.code}` : ''}
                          {linkedCase && linkedPin ? ' · ' : ''}
                          {linkedPin ? `Pin: ${linkedPin.title}` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Replies */}
                  {msg.replies.length > 0 && (
                    <div className="ml-12 pt-3 border-t border-[#E2E6EA] space-y-2.5">
                      {msg.replies.map((rep) => {
                        const repAuthor = getAgentById(rep.authorId);
                        return (
                          <div key={rep.id} className="flex items-start gap-2.5 text-xs">
                            <Avatar agent={repAuthor} size="sm" />
                            <div>
                              <span className="font-semibold text-slate-900">{repAuthor.name}</span>{' '}
                              <span className="font-mono text-slate-400 tabular-nums">
                                {rep.timestamp}
                              </span>
                              <p className="mt-0.5 text-slate-700 leading-relaxed">{rep.text}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="ml-12">
                    {replyOpenId === msg.id ? (
                      <form
                        onSubmit={(e) => handleReplySubmit(e, msg.id)}
                        className="flex gap-2"
                      >
                        <input
                          type="text"
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          aria-label="Reply text"
                          placeholder="Write reply..."
                          className="flex-1 text-xs border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
                          autoFocus
                        />
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-md bg-[#0F4C5C] text-white text-xs font-medium"
                        >
                          Reply
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setReplyOpenId(msg.id);
                          setReplyText('');
                        }}
                        className="text-xs font-medium text-slate-500 hover:text-[#0F4C5C]"
                      >
                        Reply ({msg.replies.length})
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>

        {/* Message Composer */}
        <form
          onSubmit={handleSend}
          className="p-4 bg-white border-t border-[#E2E6EA] space-y-2.5 shrink-0"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              aria-label="Message priority"
              value={priority}
              onChange={(e) => setPriority(e.target.value as MessagePriority)}
              className="bg-white border border-[#E2E6EA] rounded-md px-2 py-1.5"
            >
              <option value="Routine">Routine</option>
              <option value="Priority">Priority</option>
              <option value="Flash">Flash</option>
            </select>
            <select
              aria-label="Attach case reference"
              value={linkedCaseId}
              onChange={(e) => setLinkedCaseId(e.target.value)}
              className="bg-white border border-[#E2E6EA] rounded-md px-2 py-1.5 max-w-[180px]"
            >
              <option value="">Attach case (optional)</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code}
                </option>
              ))}
            </select>
            <select
              aria-label="Attach map pin"
              value={linkedPinId}
              onChange={(e) => setLinkedPinId(e.target.value)}
              className="bg-white border border-[#E2E6EA] rounded-md px-2 py-1.5 max-w-[180px]"
            >
              <option value="">Attach pin (optional)</option>
              {pins.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="Dispatch message"
              placeholder={`Post update to ${activeChannel?.name ?? 'channel'}...`}
              className="flex-1 text-sm border border-[#E2E6EA] rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-sm font-medium whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              Send
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
