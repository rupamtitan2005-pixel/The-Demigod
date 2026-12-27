import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Key,
  Languages,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  Pause,
  Play,
  Plus,
  Send,
  Shield,
  ShieldCheck,
  Square,
  Trash2,
  Unlock,
  Volume2,
  X,
  Zap,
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
import { encryptChatPayload, decryptChatPayload } from '../utils/crypto';
import {
  createSpeechPlayer,
  resolveSpeechLocale,
  type SpeechPlayer,
  type SpeechPlayerState,
} from '../utils/speech';
import { VoiceRecorderButton } from './VoiceRecorderButton';

export interface CustomChatRoom {
  id: string;
  label: string;
  desc: string;
  isEncrypted: boolean;
  createdAt: string;
  creatorName?: string;
}

interface AgentChatDrawerProps {
  open: boolean;
  user: User | null;
  activeCaseCode?: string;
  embedded?: boolean;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const BASE_CHANNELS = [
  { id: 'general', label: 'General Ops', desc: 'Desk-wide coordination', isEncrypted: false, isCustom: false },
  { id: 'osint', label: 'OSINT Desk', desc: 'Open-source leads & sweeps', isEncrypted: false, isCustom: false },
  { id: 'geoint', label: 'GEOINT Lab', desc: 'Satellite & map markers', isEncrypted: false, isCustom: false },
  { id: 'reports', label: 'Reports', desc: 'Review & publishing', isEncrypted: false, isCustom: false },
];

const CUSTOM_ROOMS_STORAGE_KEY = 'meridian_custom_chat_rooms_v1';
const PASSPHRASES_STORAGE_KEY = 'meridian_chat_passphrases_v1';

function loadStoredRooms(): CustomChatRoom[] {
  try {
    const raw = localStorage.getItem(CUSTOM_ROOMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveStoredRooms(rooms: CustomChatRoom[]): void {
  try {
    localStorage.setItem(CUSTOM_ROOMS_STORAGE_KEY, JSON.stringify(rooms));
  } catch {
    // Ignore storage errors
  }
}

function loadStoredPassphrases(): Record<string, string> {
  try {
    const raw = localStorage.getItem(PASSPHRASES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function saveStoredPassphrases(map: Record<string, string>): void {
  try {
    localStorage.setItem(PASSPHRASES_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

export function AgentChatDrawer({
  open,
  user,
  activeCaseCode,
  embedded = false,
  onClose,
  onNotify,
}: AgentChatDrawerProps) {
  const [channel, setChannel] = useState('general');
  const [customRooms, setCustomRooms] = useState<CustomChatRoom[]>(() => loadStoredRooms());
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [localDraftMsgs, setLocalDraftMsgs] = useState<AgentChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  // E2EE Passphrases & Encryption State
  const [passphrases, setPassphrases] = useState<Record<string, string>>(() => loadStoredPassphrases());
  const [encryptMode, setEncryptMode] = useState(false);
  const [decryptedTexts, setDecryptedTexts] = useState<Record<string, string>>({});
  const [decryptingIds, setDecryptingIds] = useState<Record<string, boolean>>({});

  // Modals
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [newRoomTitle, setNewRoomTitle] = useState('');
  const [newRoomId, setNewRoomId] = useState('');
  const [newRoomDesc, setNewRoomDesc] = useState('');
  const [newRoomEncrypted, setNewRoomEncrypted] = useState(true);
  const [newRoomPassphrase, setNewRoomPassphrase] = useState('');
  const [showNewPassphrase, setShowNewPassphrase] = useState(false);

  const [keyModalOpen, setKeyModalOpen] = useState(false);
  const [keyModalInput, setKeyModalInput] = useState('');
  const [showKeyModalInput, setShowKeyModalInput] = useState(false);

  // Attachments State
  const [attachment, setAttachment] = useState<{ url: string; name: string; type: 'image' | 'file' } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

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

  const allChannels = [
    ...BASE_CHANNELS,
    ...(activeCaseCode
      ? [
          {
            id: sanitizeChatChannel(`case-${activeCaseCode}`),
            label: activeCaseCode,
            desc: 'Active case intelligence room',
            isEncrypted: false,
            isCustom: false,
          },
        ]
      : []),
    ...customRooms.map((cr) => ({
      id: cr.id,
      label: cr.label,
      desc: cr.desc,
      isEncrypted: cr.isEncrypted,
      isCustom: true,
    })),
  ];

  const currentRoom = allChannels.find((c) => c.id === channel) ?? {
    id: channel,
    label: channel,
    desc: 'Encrypted intelligence room',
    isEncrypted: true,
    isCustom: true,
  };

  const currentPassphrase = passphrases[channel] || '';

  // Auto-enable encryptMode if current room is encrypted or has a passphrase
  useEffect(() => {
    if (currentRoom.isEncrypted || Boolean(currentPassphrase)) {
      setEncryptMode(true);
    } else {
      setEncryptMode(false);
    }
  }, [channel, currentRoom.isEncrypted, currentPassphrase]);

  // Audio player lifecycle
  useEffect(() => {
    const player = createSpeechPlayer((next) => setSpeechState(next));
    playerRef.current = player;
    return () => {
      player.stop();
      playerRef.current = null;
    };
  }, []);

  // Subscribe to live cloud messages
  useEffect(() => {
    if (!open || !user) {
      setMessages([]);
      return;
    }
    setError(null);
    const unsub = subscribeToAgentChat(
      channel,
      (list) => setMessages(list),
      () => {
        setError('Unable to sync live agent chat right now. Verify sign-in authorization.');
      }
    );
    return () => unsub();
  }, [open, user, channel]);

  // Scroll to bottom on message update
  useEffect(() => {
    if (open) {
      endRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages.length, localDraftMsgs.length]);

  // Stop audio on close
  useEffect(() => {
    if (!open) {
      playerRef.current?.stop();
    }
  }, [open]);

  // Auto-decrypt messages when passphrase is known
  useEffect(() => {
    if (!currentPassphrase) return;
    const activeList = user ? messages : localDraftMsgs.filter((m) => m.channel === channel);
    for (const msg of activeList) {
      if (msg.isEncrypted && msg.ciphertextB64 && msg.ivB64 && msg.saltB64 && !decryptedTexts[msg.id]) {
        void (async () => {
          try {
            const plain = await decryptChatPayload(
              {
                ciphertextB64: msg.ciphertextB64!,
                ivB64: msg.ivB64!,
                saltB64: msg.saltB64!,
              },
              currentPassphrase
            );
            setDecryptedTexts((prev) => ({ ...prev, [msg.id]: plain }));
          } catch {
            // Ignore auto-decrypt failures (e.g. wrong key)
          }
        })();
      }
    }
  }, [currentPassphrase, messages, localDraftMsgs, channel, user, decryptedTexts]);

  if (!open) return null;

  const isCloudLive = Boolean(user);
  const displayedMessages = isCloudLive
    ? messages
    : localDraftMsgs.filter((m) => m.channel === channel);

  const selectedLang =
    TRANSLATION_LANGUAGES.find((l) => l.code === targetLangCode) ?? TRANSLATION_LANGUAGES[0];

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 580 * 1024) {
      setError('Attachment must be under 580 KB for encrypted cloud sync.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const res = reader.result as string;
      const isImg = file.type.startsWith('image/');
      setAttachment({
        url: res,
        name: file.name,
        type: isImg ? 'image' : 'file',
      });
      setError(null);
    };
    reader.onerror = () => setError('Failed to read file attachment.');
    reader.readAsDataURL(file);
    if (e.target) e.target.value = '';
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = draft.trim();
    if (!clean && !attachment) return;
    setError(null);

    let chatText = clean || (attachment ? `Shared attachment: ${attachment.name}` : '');
    let isEncrypted = false;
    let ciphertextB64: string | undefined;
    let ivB64: string | undefined;
    let saltB64: string | undefined;

    if (encryptMode) {
      if (!currentPassphrase) {
        setError('Please configure a passphrase for this encrypted room first.');
        setKeyModalOpen(true);
        return;
      }
      try {
        const envelope = await encryptChatPayload(chatText, currentPassphrase);
        isEncrypted = true;
        ciphertextB64 = envelope.ciphertextB64;
        ivB64 = envelope.ivB64;
        saltB64 = envelope.saltB64;
        chatText = '[End-to-End Encrypted Message]';
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Encryption failed.');
        return;
      }
    }

    if (!isCloudLive || !user) {
      const localMsg: AgentChatMessage = {
        id: `local-${Date.now()}`,
        senderId: 'local-user',
        senderName: 'The Demigod (Local Draft)',
        channel,
        text: chatText,
        createdAtIso: new Date().toISOString(),
        attachmentUrl: attachment?.url,
        attachmentName: attachment?.name,
        attachmentType: attachment?.type,
        isEncrypted,
        ciphertextB64,
        ivB64,
        saltB64,
      };
      setLocalDraftMsgs((prev) => [...prev, localMsg]);
      if (isEncrypted && clean) {
        setDecryptedTexts((prev) => ({ ...prev, [localMsg.id]: clean }));
      }
      setDraft('');
      setAttachment(null);
      return;
    }

    setSending(true);
    try {
      await sendAgentChatMessage(user, channel, chatText, {
        attachmentUrl: attachment?.url,
        attachmentName: attachment?.name,
        attachmentType: attachment?.type,
        isEncrypted,
        ciphertextB64,
        ivB64,
        saltB64,
      });
      setDraft('');
      setAttachment(null);
    } catch {
      setError('Could not send message. Check your connection and try again.');
    } finally {
      setSending(false);
    }
  };

  const handleDecryptMessage = async (msg: AgentChatMessage) => {
    if (!msg.ciphertextB64 || !msg.ivB64 || !msg.saltB64) return;
    if (!currentPassphrase) {
      setKeyModalOpen(true);
      return;
    }
    setDecryptingIds((prev) => ({ ...prev, [msg.id]: true }));
    try {
      const plain = await decryptChatPayload(
        {
          ciphertextB64: msg.ciphertextB64,
          ivB64: msg.ivB64,
          saltB64: msg.saltB64,
        },
        currentPassphrase
      );
      setDecryptedTexts((prev) => ({ ...prev, [msg.id]: plain }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Decryption failed. Passphrase may be incorrect.');
    } finally {
      setDecryptingIds((prev) => ({ ...prev, [msg.id]: false }));
    }
  };

  const handleTranslateMessage = async (msg: AgentChatMessage, textToTranslate: string) => {
    setTranslatingId(msg.id);
    try {
      const res = await translateTextAi({
        text: textToTranslate,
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

  const handleCreateRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newRoomTitle.trim();
    if (!label) {
      setError('Please provide a room title.');
      return;
    }
    const slug = sanitizeChatChannel(newRoomId.trim() || label.toLowerCase().replace(/\s+/g, '-'));
    if (!slug) {
      setError('Invalid room identifier.');
      return;
    }
    if (newRoomEncrypted && !newRoomPassphrase.trim()) {
      setError('An end-to-end encrypted room requires a passphrase.');
      return;
    }

    const roomObj: CustomChatRoom = {
      id: slug,
      label,
      desc: newRoomDesc.trim() || (newRoomEncrypted ? 'End-to-End Encrypted Room' : 'Custom team channel'),
      isEncrypted: newRoomEncrypted,
      createdAt: new Date().toISOString(),
      creatorName: user?.displayName || 'Analyst',
    };

    const nextRooms = [...customRooms.filter((r) => r.id !== slug), roomObj];
    setCustomRooms(nextRooms);
    saveStoredRooms(nextRooms);

    if (newRoomEncrypted && newRoomPassphrase.trim()) {
      const nextPass = { ...passphrases, [slug]: newRoomPassphrase.trim() };
      setPassphrases(nextPass);
      saveStoredPassphrases(nextPass);
      setEncryptMode(true);
    }

    setChannel(slug);
    setCreateRoomOpen(false);
    setNewRoomTitle('');
    setNewRoomId('');
    setNewRoomDesc('');
    setNewRoomPassphrase('');
    setShowNewPassphrase(false);
    setError(null);
    onNotify(`Created chat room #${label}`);
  };

  const handleQuickCreateRoom = () => {
    const code = String(Math.floor(1000 + Math.random() * 9000));
    const slug = sanitizeChatChannel(`quick-${code}`);
    const roomObj: CustomChatRoom = {
      id: slug,
      label: `Quick Ops ${code}`,
      desc: 'Instant tactical room · Auto-purge: 5 days',
      isEncrypted: false,
      createdAt: new Date().toISOString(),
      creatorName: user?.displayName || 'Analyst',
    };

    const nextRooms = [...customRooms.filter((r) => r.id !== slug), roomObj];
    setCustomRooms(nextRooms);
    saveStoredRooms(nextRooms);
    setChannel(slug);
    setEncryptMode(false);
    setCreateRoomOpen(false);
    setError(null);
    onNotify(`Instant room #${roomObj.label} ready`);
  };

  const handleDeleteCustomRoom = (roomId: string, label: string) => {
    if (!window.confirm(`Delete custom room #${label}?`)) return;
    const nextRooms = customRooms.filter((r) => r.id !== roomId);
    setCustomRooms(nextRooms);
    saveStoredRooms(nextRooms);

    const nextPass = { ...passphrases };
    delete nextPass[roomId];
    setPassphrases(nextPass);
    saveStoredPassphrases(nextPass);

    if (channel === roomId) {
      setChannel('general');
    }
    onNotify(`Deleted room #${label}`);
  };

  const handleSaveKeyModal = () => {
    const clean = keyModalInput.trim();
    const next = { ...passphrases };
    if (clean) {
      next[channel] = clean;
    } else {
      delete next[channel];
    }
    setPassphrases(next);
    saveStoredPassphrases(next);
    setKeyModalOpen(false);
    setKeyModalInput('');
    onNotify(clean ? `E2EE passphrase updated for #${currentRoom.label}` : `Cleared passphrase for #${currentRoom.label}`);
  };

  const chatBody = (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50">
      {/* Top Channel Header */}
      <div className="px-4 py-3 bg-white border-b border-[#E2E6EA] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            {currentRoom.isEncrypted ? (
              <span className="p-1 rounded bg-teal-50 text-teal-700 border border-teal-200">
                <Lock className="h-4 w-4" />
              </span>
            ) : (
              <span className="p-1 rounded bg-slate-100 text-slate-600 border border-slate-200">
                <MessageSquare className="h-4 w-4" />
              </span>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-slate-900 text-sm truncate">
                  #{currentRoom.label}
                </h3>
                {currentRoom.isEncrypted && (
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-teal-100 text-teal-800 border border-teal-200">
                    <Shield className="h-2.5 w-2.5" />
                    AES-256-GCM
                  </span>
                )}
                {currentRoom.isCustom && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 text-slate-600">
                    Custom Room
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 truncate">{currentRoom.desc}</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Key configuration button */}
          <button
            type="button"
            onClick={() => {
              setKeyModalInput(currentPassphrase);
              setKeyModalOpen(true);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              currentPassphrase
                ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
            }`}
            title="Configure E2EE Passphrase"
          >
            <Key className="h-3.5 w-3.5" />
            <span>{currentPassphrase ? 'Key Active' : 'Set E2EE Key'}</span>
          </button>

          {/* 1-click instant quick room */}
          <button
            type="button"
            onClick={handleQuickCreateRoom}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors"
            title="Start an instant chat room with zero setup"
          >
            <Zap className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Quick Room</span>
          </button>

          {/* Create room button */}
          <button
            type="button"
            onClick={() => setCreateRoomOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Room</span>
          </button>

          {/* Translation selector */}
          <label className="hidden sm:inline-flex items-center gap-1.5 text-slate-600 text-xs">
            <Languages className="h-3.5 w-3.5 text-[#0F4C5C]" />
            <select
              value={targetLangCode}
              onChange={(e) => setTargetLangCode(e.target.value)}
              aria-label="Chat translation language"
              className="bg-white border border-[#E2E6EA] rounded px-1.5 py-1 text-xs"
            >
              {TRANSLATION_LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {/* Mobile Channel Strip */}
      <div className="md:hidden px-3 py-2 bg-slate-100 border-b border-[#E2E6EA] flex items-center gap-1.5 overflow-x-auto desk-scroll shrink-0">
        <button
          type="button"
          onClick={handleQuickCreateRoom}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-600 text-white shrink-0"
          title="Instant quick chat room"
        >
          <Zap className="h-3 w-3" />
          <span>Quick</span>
        </button>
        <button
          type="button"
          onClick={() => setCreateRoomOpen(true)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-[#0F4C5C] text-white shrink-0"
        >
          <Plus className="h-3 w-3" />
          <span>New</span>
        </button>
        {allChannels.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setChannel(c.id)}
            className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 ${
              channel === c.id
                ? 'bg-[#0F4C5C] text-white shadow-xs'
                : 'bg-white border border-[#E2E6EA] text-slate-600 hover:text-slate-900'
            }`}
          >
            {c.isEncrypted && <Lock className="h-2.5 w-2.5 text-teal-400" />}
            <span>#{c.label}</span>
          </button>
        ))}
      </div>

      {/* Sign-in prompt if not authenticated */}
      {!isCloudLive && (
        <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 text-xs text-amber-900 shrink-0">
          <span>Sign in with Google to sync encrypted live messages in real time with the team.</span>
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
        <div role="alert" className="mx-3 mt-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 shrink-0 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="p-0.5 text-red-500 hover:text-red-700">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto desk-scroll p-4 space-y-3">
        {displayedMessages.length === 0 ? (
          <div className="text-center py-16 px-4 space-y-2">
            <div className="h-12 w-12 rounded-full bg-slate-200/70 mx-auto flex items-center justify-center text-slate-500">
              <MessageSquare className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-slate-700">
              No messages in #{currentRoom.label} yet
            </p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              This channel is ready for mission coordination. Share intelligence notes, attach aerial photos or documents, or record voice memos below.
            </p>
          </div>
        ) : (
          displayedMessages.map((msg) => {
            const isMine = user ? msg.senderId === user.uid : msg.senderId === 'local-user';
            const decrypted = decryptedTexts[msg.id];
            const isEncryptedMsg = Boolean(msg.isEncrypted);
            const displayContent = isEncryptedMsg
              ? decrypted || '[End-to-End Encrypted Message]'
              : msg.text;
            const isDecrypting = decryptingIds[msg.id];
            const translated = translatedById[msg.id];

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`group max-w-[85%] sm:max-w-[72%] rounded-2xl px-4 py-3 text-xs space-y-2 shadow-sm border transition-all duration-150 ${
                    isMine
                      ? 'bg-[#0F4C5C] text-white border-[#0A3642] rounded-br-sm'
                      : 'bg-white text-slate-800 border-[#E2E6EA] rounded-bl-sm'
                  }`}
                >
                  {/* Sender & timestamp */}
                  <div className="flex items-center justify-between gap-4 text-[10px]">
                    <span
                      className={`font-semibold truncate ${
                        isMine ? 'text-teal-100' : 'text-slate-700'
                      }`}
                    >
                      {isMine ? 'You' : msg.senderName}
                    </span>
                    <span
                      className={`font-mono tabular-nums shrink-0 ${
                        isMine ? 'text-teal-200/80' : 'text-slate-400'
                      }`}
                    >
                      {new Date(msg.createdAtIso).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  {/* Encryption badge & decrypt trigger */}
                  {isEncryptedMsg && (
                    <div
                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-mono ${
                        decrypted
                          ? isMine
                            ? 'bg-teal-700/60 text-teal-100'
                            : 'bg-teal-50 text-teal-700 border border-teal-200'
                          : isMine
                          ? 'bg-amber-700/50 text-amber-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      <Lock className="h-2.5 w-2.5 shrink-0" />
                      <span>{decrypted ? 'E2EE Decrypted' : 'Encrypted with Key'}</span>
                      {!decrypted && (
                        <button
                          type="button"
                          disabled={isDecrypting}
                          onClick={() => void handleDecryptMessage(msg)}
                          className="ml-1 underline font-semibold hover:opacity-80"
                        >
                          {isDecrypting ? 'Decrypting...' : 'Decrypt'}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Main text content */}
                  <div className="whitespace-pre-wrap break-words leading-relaxed text-[13px]">
                    {displayContent}
                  </div>

                  {/* Attachment Preview */}
                  {msg.attachmentUrl && (
                    <div className="pt-1">
                      {msg.attachmentType === 'image' ? (
                        <div className="space-y-1">
                          <img
                            src={msg.attachmentUrl}
                            alt={msg.attachmentName || 'Attachment preview'}
                            className="max-h-56 rounded-lg object-contain bg-black/10 border border-white/20"
                          />
                          <div className="flex items-center justify-between text-[11px] opacity-80">
                            <span className="truncate">{msg.attachmentName}</span>
                            <a
                              href={msg.attachmentUrl}
                              download={msg.attachmentName || 'intel-photo.png'}
                              className="underline hover:opacity-100"
                            >
                              Download
                            </a>
                          </div>
                        </div>
                      ) : (
                        <div
                          className={`flex items-center justify-between gap-2 p-2 rounded-lg border ${
                            isMine
                              ? 'bg-teal-800/40 border-teal-700/60 text-teal-100'
                              : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="h-4 w-4 shrink-0 text-teal-400" />
                            <span className="truncate text-xs font-medium">
                              {msg.attachmentName || 'Document attachment'}
                            </span>
                          </div>
                          <a
                            href={msg.attachmentUrl}
                            download={msg.attachmentName || 'document.bin'}
                            className="text-xs underline font-semibold shrink-0 hover:opacity-80"
                          >
                            Save
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Translated text */}
                  {translated && (
                    <div
                      className={`text-[11px] p-2 rounded border leading-snug ${
                        isMine
                          ? 'bg-teal-900/50 border-teal-700 text-teal-100'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1 font-semibold text-[10px] opacity-75 mb-0.5">
                        <Languages className="h-3 w-3" />
                        <span>Translated ({selectedLang.label}):</span>
                      </div>
                      <p className="whitespace-pre-wrap">{translated}</p>
                    </div>
                  )}

                  {/* Actions toolbar */}
                  <div
                    className={`flex items-center justify-end gap-1 pt-0.5 transition-opacity duration-150 sm:opacity-60 sm:group-hover:opacity-100 ${
                      isMine ? 'text-teal-100' : 'text-slate-500'
                    }`}
                  >
                    {/* TTS Voice Readout */}
                    <button
                      type="button"
                      aria-label="Read message aloud"
                      onClick={() => {
                        const player = playerRef.current;
                        if (!player) return;
                        if (speechState.activeId === msg.id && speechState.status === 'speaking') {
                          player.pause();
                        } else if (
                          speechState.activeId === msg.id &&
                          speechState.status === 'paused'
                        ) {
                          player.resume();
                        } else {
                          player.play({
                            text: translated || displayContent,
                            locale: resolveSpeechLocale(targetLangCode),
                            id: msg.id,
                          });
                        }
                      }}
                      className={`p-1.5 rounded-md transition-colors ${
                        isMine ? 'hover:bg-white/15' : 'hover:bg-slate-100 hover:text-slate-900'
                      }`}
                      title="Speak message aloud"
                    >
                      {speechState.activeId === msg.id && speechState.status === 'speaking' ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {/* Translate trigger */}
                    <button
                      type="button"
                      aria-label="Translate message"
                      disabled={translatingId === msg.id}
                      onClick={() => void handleTranslateMessage(msg, displayContent)}
                      className={`p-1.5 rounded-md transition-colors ${
                        isMine ? 'hover:bg-white/15' : 'hover:bg-slate-100 hover:text-slate-900'
                      }`}
                      title={`Translate to ${selectedLang.label}`}
                    >
                      {translatingId === msg.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Languages className="h-3.5 w-3.5" />
                      )}
                    </button>

                    {/* Delete message (owner/sender) */}
                    {(isMine || !isCloudLive) && (
                      <button
                        type="button"
                        aria-label="Delete message"
                        onClick={() => void handleDelete(msg)}
                        className={`p-1.5 rounded-md transition-colors ${
                          isMine
                            ? 'text-red-200 hover:bg-red-500/30 hover:text-white'
                            : 'text-slate-400 hover:bg-red-50 hover:text-red-600'
                        }`}
                        title="Delete message"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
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

      {/* Attachment Staging Area */}
      {attachment && (
        <div className="px-4 py-2 bg-teal-50 border-t border-teal-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-xs text-teal-900">
            {attachment.type === 'image' ? (
              <ImageIcon className="h-4 w-4 text-teal-700 shrink-0" />
            ) : (
              <FileText className="h-4 w-4 text-teal-700 shrink-0" />
            )}
            <span className="truncate font-medium">{attachment.name}</span>
          </div>
          <button
            type="button"
            onClick={() => setAttachment(null)}
            className="p-1 rounded text-teal-700 hover:bg-teal-200/50"
            title="Remove attachment"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Message Composer */}
      <form
        onSubmit={(e) => void handleSend(e)}
        className="p-3 sm:p-4 bg-white border-t border-[#E2E6EA] shrink-0"
      >
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleFileSelect}
        />
        <div className="flex items-end gap-2 bg-[#F8FAFC] border border-[#DFE4EA] rounded-2xl p-2 focus-within:ring-2 focus-within:ring-[#0F4C5C]/40 focus-within:border-[#0F4C5C] transition-all">
          {/* File picker button */}
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Attach photo or document"
            className="p-2 rounded-xl hover:bg-slate-200/70 text-slate-600 hover:text-slate-900 shrink-0 transition-colors"
            title="Attach photo or file (max 580 KB)"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          {/* Voice recorder button */}
          <VoiceRecorderButton
            compact
            label="Voice"
            onTranscript={(txt) => setDraft((prev) => (prev ? `${prev} ${txt}` : txt))}
            onError={(msg) => setError(msg)}
          />

          {/* Compact E2EE toggle button */}
          <button
            type="button"
            onClick={() => {
              if (!encryptMode && !currentPassphrase) {
                setKeyModalInput('');
                setKeyModalOpen(true);
              } else {
                setEncryptMode((prev) => !prev);
              }
            }}
            aria-label={encryptMode ? 'Disable message encryption' : 'Encrypt outgoing message'}
            aria-pressed={encryptMode}
            title={
              encryptMode && currentPassphrase
                ? 'E2EE ON (AES-256-GCM · Auto-purge: 5d) — click to disable'
                : currentPassphrase
                  ? 'E2EE OFF — click to encrypt outgoing message'
                  : 'Set E2EE key & encrypt outgoing message (Auto-purge: 5d)'
            }
            className={`p-2 rounded-xl border shrink-0 transition-colors ${
              encryptMode && currentPassphrase
                ? 'bg-emerald-50 border-emerald-300 text-emerald-700 hover:bg-emerald-100'
                : 'border-transparent text-slate-500 hover:bg-slate-200/70 hover:text-slate-900'
            }`}
          >
            {encryptMode && currentPassphrase ? (
              <Lock className="h-4 w-4" />
            ) : (
              <Unlock className="h-4 w-4" />
            )}
          </button>

          {/* Textarea */}
          <div className="flex-1 min-w-0 relative">
            <textarea
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSend();
                }
              }}
              placeholder={
                encryptMode
                  ? `Encrypted message to #${currentRoom.label}...`
                  : `Message #${currentRoom.label}...`
              }
              className="w-full resize-none px-2 py-1.5 bg-transparent focus:outline-none text-xs sm:text-[13px] text-slate-900 placeholder:text-slate-400 max-h-32 desk-scroll"
            />
          </div>

          {/* Send Button */}
          <button
            type="submit"
            disabled={sending || (!draft.trim() && !attachment)}
            aria-label="Send message"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-40 text-white text-xs font-semibold shrink-0 transition-all shadow-xs"
          >
            {sending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            <span className="hidden sm:inline">Send</span>
          </button>
        </div>
      </form>

      {/* CREATE ROOM MODAL */}
      {createRoomOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-[#0B1220] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="h-5 w-5 text-teal-400" />
                <h3 className="font-semibold text-sm">Create Intelligence Chat Room</h3>
              </div>
              <button
                type="button"
                onClick={() => setCreateRoomOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateRoomSubmit} className="p-5 space-y-4 text-xs">
              <button
                type="button"
                onClick={handleQuickCreateRoom}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition-colors"
              >
                <Zap className="h-4 w-4" />
                <span>Start Instant Quick Room (No Info)</span>
              </button>
              <div className="flex items-center gap-2 text-[10px] uppercase tracking-wider text-slate-400">
                <span className="flex-1 border-t border-slate-200" />
                <span>or customize</span>
                <span className="flex-1 border-t border-slate-200" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Room Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Taskforce Levant, Red Cell Bravo"
                  value={newRoomTitle}
                  onChange={(e) => {
                    setNewRoomTitle(e.target.value);
                    if (!newRoomId) {
                      setNewRoomId(sanitizeChatChannel(e.target.value.toLowerCase().replace(/\s+/g, '-')));
                    }
                  }}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Channel ID (slug) *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. taskforce-levant"
                  value={newRoomId}
                  onChange={(e) => setNewRoomId(sanitizeChatChannel(e.target.value))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Room Purpose / Brief</label>
                <input
                  type="text"
                  placeholder="e.g. Operational coordination and classified field intelligence"
                  value={newRoomDesc}
                  onChange={(e) => setNewRoomDesc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                />
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={newRoomEncrypted}
                    onChange={(e) => setNewRoomEncrypted(e.target.checked)}
                    className="h-4 w-4 rounded text-teal-600 focus:ring-0"
                  />
                  <span>Enable Zero-Knowledge End-to-End Encryption (E2EE)</span>
                </label>

                {newRoomEncrypted && (
                  <div className="space-y-1.5 pt-1">
                    <label className="block font-medium text-slate-700">Room Passphrase *</label>
                    <div className="relative">
                      <input
                        type={showNewPassphrase ? 'text' : 'password'}
                        required={newRoomEncrypted}
                        placeholder="Choose a strong team passphrase..."
                        value={newRoomPassphrase}
                        onChange={(e) => setNewRoomPassphrase(e.target.value)}
                        className="w-full px-3 py-2 pr-9 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassphrase((p) => !p)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                      >
                        {showNewPassphrase ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Messages are encrypted client-side using AES-256-GCM before transmission. Only members with this passphrase can decrypt the communication.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateRoomOpen(false)}
                  className="px-4 py-2 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-100 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-[#0F4C5C] hover:bg-[#0A3642] text-white rounded-lg font-semibold"
                >
                  Create &amp; Enter Room
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* KEY CONFIGURATION MODAL */}
      {keyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="bg-[#0B1220] text-white px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Key className="h-4 w-4 text-teal-400" />
                <h3 className="font-semibold text-sm">E2EE Key for #{currentRoom.label}</h3>
              </div>
              <button
                type="button"
                onClick={() => setKeyModalOpen(false)}
                className="p-1 rounded text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">
                Enter the secret passphrase for this channel to decrypt received transmissions and encrypt outgoing updates.
              </p>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Passphrase</label>
                <div className="relative">
                  <input
                    type={showKeyModalInput ? 'text' : 'password'}
                    placeholder="Enter passphrase..."
                    value={keyModalInput}
                    onChange={(e) => setKeyModalInput(e.target.value)}
                    className="w-full px-3 py-2 pr-9 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKeyModalInput((p) => !p)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    {showKeyModalInput ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setKeyModalInput('');
                    const next = { ...passphrases };
                    delete next[channel];
                    setPassphrases(next);
                    saveStoredPassphrases(next);
                    setKeyModalOpen(false);
                    onNotify(`Cleared passphrase for #${currentRoom.label}`);
                  }}
                  className="text-red-600 hover:underline text-[11px]"
                >
                  Clear Passphrase
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setKeyModalOpen(false)}
                    className="px-3 py-1.5 border border-slate-300 rounded-lg text-slate-700 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveKeyModal}
                    className="px-3.5 py-1.5 bg-[#0F4C5C] hover:bg-[#0A3642] text-white rounded-lg font-semibold"
                  >
                    Save &amp; Decrypt
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  // Embedded view for the main "chat" route
  if (embedded) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 h-[calc(100dvh-4rem-env(safe-area-inset-top))] flex flex-col">
        <div className="flex-1 min-h-[520px] bg-white rounded-xl border border-[#E2E6EA] shadow-xs overflow-hidden flex flex-col">
          {/* Main Top Header */}
          <div className="bg-[#0B1220] text-white px-5 py-4 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-lg bg-teal-500/20 text-teal-400 border border-teal-500/30">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-semibold truncate">
                  Encrypted Live Chat &amp; Tactical War Rooms
                </h2>
                <p className="text-[11px] font-mono text-slate-300 truncate">
                  {isCloudLive
                    ? 'Cloud real-time broadcast with peer-to-peer AES-GCM encryption active'
                    : 'Sign in for multi-agent cloud broadcast · Local draft mode active'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleQuickCreateRoom}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-xs transition-colors"
                title="Start an instant room with no form"
              >
                <Zap className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Quick Room</span>
              </button>
              <button
                type="button"
                onClick={() => setCreateRoomOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold shadow-xs transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Chat Room</span>
              </button>
            </div>
          </div>

          <div className="flex-1 flex min-h-0">
            {/* Desktop Channel Sidebar */}
            <aside className="hidden md:flex w-64 flex-col border-r border-[#E2E6EA] bg-[#F8FAFC] p-3 gap-3 shrink-0 overflow-y-auto desk-scroll">
              <div className="flex items-center justify-between px-2 pt-1">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Mission Channels
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleQuickCreateRoom}
                    className="p-1 rounded text-emerald-700 hover:bg-emerald-100"
                    title="Instant quick room (no setup)"
                  >
                    <Zap className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreateRoomOpen(true)}
                    className="p-1 rounded text-[#0F4C5C] hover:bg-slate-200"
                    title="Create new chatroom"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Standard Base Channels */}
              <div className="space-y-1">
                {BASE_CHANNELS.map((c) => (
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
                    <div className="truncate flex items-center justify-between">
                      <span>#{c.label}</span>
                      {passphrases[c.id] && <Lock className="h-3 w-3 text-teal-300 shrink-0" />}
                    </div>
                    <div
                      className={`text-[10px] truncate ${
                        channel === c.id ? 'text-[#CBEBF2]' : 'text-slate-400'
                      }`}
                    >
                      {c.desc}
                    </div>
                  </button>
                ))}
              </div>

              {/* Custom & E2EE Rooms */}
              <div className="space-y-1 pt-2 border-t border-slate-200">
                <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center justify-between">
                  <span>Custom &amp; E2EE Rooms</span>
                  <span className="font-mono text-slate-400">{customRooms.length}</span>
                </div>

                {customRooms.length === 0 ? (
                  <div className="px-3 py-3 rounded-lg border border-dashed border-slate-300 text-center">
                    <p className="text-[11px] text-slate-500">No custom rooms yet.</p>
                    <button
                      type="button"
                      onClick={() => setCreateRoomOpen(true)}
                      className="mt-1 text-[11px] text-[#0F4C5C] font-semibold hover:underline"
                    >
                      + Create room
                    </button>
                  </div>
                ) : (
                  customRooms.map((cr) => (
                    <div
                      key={cr.id}
                      className={`group w-full flex items-center justify-between rounded-lg px-3 py-2 text-xs transition-colors ${
                        channel === cr.id
                          ? 'bg-[#0F4C5C] text-white font-semibold'
                          : 'text-slate-700 hover:bg-slate-200/60 font-medium'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setChannel(cr.id)}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="truncate flex items-center gap-1.5">
                          {cr.isEncrypted ? (
                            <Lock className="h-3 w-3 text-teal-400 shrink-0" />
                          ) : (
                            <span className="text-slate-400">#</span>
                          )}
                          <span className="truncate">{cr.label}</span>
                        </div>
                        <div
                          className={`text-[10px] truncate ${
                            channel === cr.id ? 'text-[#CBEBF2]' : 'text-slate-400'
                          }`}
                        >
                          {cr.desc}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteCustomRoom(cr.id, cr.label)}
                        className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/20 text-red-300 hover:text-red-600 transition-opacity"
                        title="Delete room"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </aside>
            {chatBody}
          </div>
        </div>
      </div>
    );
  }

  // Drawer / Floating modal version
  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-slate-950/50"
      role="dialog"
      aria-modal="true"
      aria-label="Live Agent Chat"
    >
      <div className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-[#E2E6EA] flex flex-col">
        <div className="bg-[#0B1220] text-white px-4 py-3.5 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <ShieldCheck className="h-4 w-4 text-[#6FD0DF] shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold truncate">
                Live Agent Chat &amp; E2EE
              </h2>
              <p className="text-[10px] font-mono text-slate-300 truncate">
                {isCloudLive ? 'Cloud real-time sync active' : 'Local draft mode'}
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
