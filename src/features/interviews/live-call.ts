import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from "@google/genai";

export type Turn = { speaker: "candidate" | "interviewer"; text: string };

type Events = {
  onText: (speaker: Turn["speaker"], text: string, finished?: boolean) => void;
  onTurnComplete: () => void;
  onDisconnect: (reason: string) => void;
};

function encodeBase64(bytes: Uint8Array) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export class LiveCall {
  private context = new AudioContext({ sampleRate: 16000 });
  private stream?: MediaStream;
  private microphone?: AudioWorkletNode;
  private session?: Session;
  private sources = new Set<AudioBufferSourceNode>();
  private nextPlayback = 0;
  private stopped = false;
  private muted = false;
  private finishing = false;
  private finishTurn?: () => void;
  private resumeHandle?: string;
  private connection = 0;
  private reconnecting = false;

  constructor(private events: Events) {}

  async prepareMicrophone() {
    await this.context.resume();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    if (this.stopped) {
      stream.getTracks().forEach(track => track.stop());
      throw new Error("Call cancelled.");
    }
    this.stream = stream;
    await this.context.audioWorklet.addModule("/interview-microphone.js");
    const microphone = new AudioWorkletNode(this.context, "interview-microphone");
    this.microphone = microphone;
    this.context.createMediaStreamSource(stream).connect(microphone);
    // The worklet outputs silence. Connecting it keeps capture active.
    microphone.connect(this.context.destination);
    microphone.port.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
      if (!this.session || this.stopped || this.muted) return;
      this.session.sendRealtimeInput({
        audio: { mimeType: "audio/pcm;rate=16000", data: encodeBase64(new Uint8Array(data)) },
      });
    };
  }

  mute(muted: boolean) {
    this.muted = muted;
    this.stream?.getAudioTracks().forEach(track => { track.enabled = !muted; });
    if (muted) this.session?.sendRealtimeInput({ audioStreamEnd: true });
  }

  async connect(token: string) {
    const client = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: "v1alpha" } });
    const open = async (handle?: string, previousSession?: Session): Promise<void> => {
      const connection = ++this.connection;
      const active = () => connection === this.connection && !this.stopped;
      let setupComplete = false;
      const connectionState: { session?: Session } = {};
      const activate = () => {
        const connected = connectionState.session;
        if (!setupComplete || !connected || !active() || this.session === connected) return;
        this.session = connected;
        this.reconnecting = false;
        previousSession?.close();
        if (!handle) connected.sendClientContent({ turns: "Please begin the interview.", turnComplete: true });
      };
      const session = await client.live.connect({
        model: "gemini-live-1",
        config: {
          responseModalities: [Modality.AUDIO],
          sessionResumption: handle ? { handle } : {},
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (!active()) return;
            if (message.setupComplete) {
              setupComplete = true;
              activate();
            }
            const update = message.sessionResumptionUpdate;
            if (update) this.resumeHandle = update.resumable ? update.newHandle : undefined;
            if (!this.finishing && message.goAway && this.resumeHandle && !this.reconnecting) {
              this.reconnecting = true;
              const oldSession = this.session;
              void open(this.resumeHandle, oldSession).catch(() => {
                this.reconnecting = false;
                if (!this.stopped) this.events.onDisconnect("Voice session could not reconnect.");
              });
              return;
            }
            const content = message.serverContent;
            if (!content) return;
            if (content.interrupted) this.stopPlayback();
            if (content.inputTranscription?.text || content.inputTranscription?.finished) {
              this.events.onText(
                "candidate",
                content.inputTranscription.text ?? "",
                content.inputTranscription.finished,
              );
            }
            if (!this.finishing && (content.outputTranscription?.text || content.outputTranscription?.finished)) {
              this.events.onText(
                "interviewer",
                content.outputTranscription.text ?? "",
                content.outputTranscription.finished,
              );
            }
            for (const part of content.modelTurn?.parts ?? []) {
              const audio = part.inlineData;
              if (!this.finishing && audio?.data && audio.mimeType?.startsWith("audio/pcm")) {
                const rate = Number(/rate=(\d+)/.exec(audio.mimeType)?.[1] ?? 24000);
                this.play(audio.data, rate);
              }
            }
            if (content.turnComplete) {
              this.events.onTurnComplete();
              this.finishTurn?.();
            }
          },
          onerror: event => {
            if (active()) this.events.onDisconnect(event.message || "Voice connection failed.");
          },
          onclose: event => {
            if (active()) this.events.onDisconnect(event.reason || "Voice session ended.");
          },
        },
      });
      if (!active()) { session.close(); return; }
      connectionState.session = session;
      activate();
    };
    await open();
  }

  private play(encoded: string, rate: number) {
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (!sampleCount) return;
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, sampleCount);
    const buffer = this.context.createBuffer(1, samples.length, rate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      channel[i] = samples[i] / 32768;
    }
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    source.onended = () => { this.sources.delete(source); source.disconnect(); };
    this.sources.add(source);
    this.nextPlayback = Math.max(this.nextPlayback, this.context.currentTime);
    source.start(this.nextPlayback);
    this.nextPlayback += buffer.duration;
  }

  private stopPlayback() {
    this.sources.forEach(source => source.stop());
    this.sources.clear();
    this.nextPlayback = 0;
  }

  async finish() {
    if (this.stopped || !this.session) { this.stop(); return; }
    this.finishing = true;
    this.stopPlayback();
    // Give transcription a short opportunity to flush the final spoken answer.
    try {
      await new Promise<void>(resolve => {
        const timeout = setTimeout(resolve, 1500);
        this.finishTurn = () => { clearTimeout(timeout); resolve(); };
        this.mute(true);
      });
    } finally {
      this.finishTurn = undefined;
      this.stop();
    }
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.reconnecting = false;
    this.microphone?.disconnect();
    this.stream?.getTracks().forEach(track => track.stop());
    this.session?.close();
    this.stopPlayback();
    void this.context.close();
  }
}
