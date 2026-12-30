"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon, MicIcon, MicOffIcon, PhoneOffIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createInterview, saveInterview } from "@/features/interviews/action";
import { ConversationMessages } from "@/features/interviews/components/ConversationMessages";
import { LiveCall, type Turn } from "@/features/interviews/live-call";

function duration(start: number) {
  return new Date(Math.max(0, Date.now() - start)).toISOString().slice(11, 19);
}

export default function StartCall({ jobInfoId, user }: {
  jobInfoId: string;
  user: { name: string; imageUrl: string };
}) {
  const router = useRouter();
  const [phase, setPhase] = useState<"idle" | "starting" | "live" | "ended" | "saving">("idle");
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [elapsed, setElapsed] = useState("00:00:00");
  const [turns, setTurns] = useState<Turn[]>([]);
  const call = useRef<LiveCall | null>(null);
  const id = useRef("");
  const started = useRef(0);
  const endedDuration = useRef("00:00:00");
  const transcript = useRef<Turn[]>([]);
  const lastTurnFinished = useRef(true);
  const pending = useRef(Promise.resolve());
  const saving = useRef(false);

  function persist(value: string) {
    const interviewId = id.current;
    const snapshot = transcript.current
      .map(turn => ({ ...turn, text: turn.text.trim() }))
      .filter(turn => turn.text.length > 0);
    if (!interviewId || !snapshot.length) return Promise.resolve();
    pending.current = pending.current.catch(() => {}).then(() =>
      saveInterview(interviewId, { transcript: snapshot, duration: value })
    );
    return pending.current;
  }

  useEffect(() => () => {
    call.current?.stop();
    call.current = null;
  }, []);

  useEffect(() => {
    if (phase !== "live") return;
    const timer = window.setInterval(() => setElapsed(duration(started.current)), 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  async function start() {
    if (call.current) return;
    setPhase("starting");
    setError("");
    try {
      const live = new LiveCall({
        onText(speaker, text, finished) {
          if (text) {
            const updated = [...transcript.current];
            const last = updated.at(-1);
            if (last?.speaker === speaker && !lastTurnFinished.current) {
              updated[updated.length - 1] = { speaker, text: last.text + text };
              transcript.current = updated;
              setTurns(updated);
            } else {
              const cleaned = text.trimStart();
              if (cleaned.trim().length > 0) {
                updated.push({ speaker, text: cleaned });
                transcript.current = updated;
                setTurns(updated);
              }
            }
            lastTurnFinished.current = Boolean(finished);
          } else if (finished) {
            lastTurnFinished.current = true;
          }
        },
        onTurnComplete() {
          lastTurnFinished.current = true;
          if (id.current && transcript.current.length) {
            void persist(duration(started.current)).catch(() => setError("Transcript save interrupted. End Call will retry."));
          }
        },
        onDisconnect(reason) {
          if (saving.current) return;
          endedDuration.current = duration(started.current);
          live.stop();
          setError(reason);
          setPhase("ended");
          if (id.current && transcript.current.length) {
            void persist(endedDuration.current).catch(() => setError("Could not save the transcript. Choose Save and finish to retry."));
          }
        },
      });
      call.current = live;
      await live.prepareMicrophone();
      if (call.current !== live) return;
      const result = await createInterview({ jobinfoid: jobInfoId });
      if (call.current !== live) return;
      if (result.error) throw new Error(result.message);
      id.current = result.id;
      started.current = Date.now();
      await live.connect(result.token);
      if (call.current === live) setPhase(previous => previous === "starting" ? "live" : previous);
    } catch (cause) {
      call.current?.stop();
      call.current = null;
      setPhase(id.current ? "ended" : "idle");
      setError(cause instanceof Error ? cause.message : "Could not start the interview.");
    }
  }

  async function finish() {
    if (saving.current) return;
    saving.current = true;
    if (phase === "live") endedDuration.current = duration(started.current);
    setPhase("saving");
    try {
      await call.current?.finish();
      if (!transcript.current.length) {
        router.replace(`/app/job-infos/${jobInfoId}/interviews`);
        return;
      }
      await persist(endedDuration.current);
      router.replace(`/app/job-infos/${jobInfoId}/interviews/${id.current}`);
    } catch (cause) {
      console.error("Failed to save interview:", cause);
      setError("Could not save the interview. Keep this page open and retry.");
      setPhase("ended");
    } finally {
      saving.current = false;
    }
  }

  if (phase === "idle" || phase === "starting") {
    return (
      <div className="flex flex-col justify-center items-center gap-4 h-screen-header px-4">
        {error && (
          <p role="alert" className="text-sm text-destructive text-center max-w-md">
            {error}
          </p>
        )}
        <Button size="lg" disabled={phase === "starting"} onClick={start}>
          {phase === "starting" ? (
            <>
              <Loader2Icon className="animate-spin" />
              Connecting...
            </>
          ) : (
            "Start Interview"
          )}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col-reverse overflow-y-auto overflow-x-hidden h-screen-header">
      <div className="container w-full py-6 flex flex-col items-center justify-end gap-4">
        {error && (
          <p role="alert" className="text-sm text-destructive text-center max-w-md">
            {error}
          </p>
        )}
        {turns.length > 0 ? (
          <ConversationMessages
            user={user}
            className="max-w-5xl"
            messages={turns.map(turn => ({
              isUser: turn.speaker === "candidate",
              content: [turn.text],
            }))}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            Listening... your interview will appear here.
          </p>
        )}
        <div className="sticky bottom-6 flex items-center gap-5 rounded-md border bg-background px-5 py-2 w-fit shadow-sm">
          {phase === "live" && (
            <Button
              variant="ghost"
              size="icon"
              className="-mx-2"
              onClick={() => {
                call.current?.mute(!muted);
                setMuted(!muted);
              }}
            >
              {muted ? <MicOffIcon className="text-destructive" /> : <MicIcon />}
              <span className="sr-only">{muted ? "Unmute" : "Mute"}</span>
            </Button>
          )}
          <span className="text-sm tabular-nums text-muted-foreground">
            {phase === "live" ? elapsed : endedDuration.current}
          </span>
          <Button
            variant={phase === "live" ? "ghost" : "default"}
            size={phase === "live" ? "icon" : "sm"}
            className={phase === "live" ? "-mx-2" : undefined}
            disabled={phase === "saving"}
            onClick={finish}
          >
            {phase === "live" ? (
              <>
                <PhoneOffIcon className="text-destructive" />
                <span className="sr-only">End Call</span>
              </>
            ) : phase === "saving" ? (
              <>
                <Loader2Icon className="animate-spin" />
                Saving...
              </>
            ) : (
              "Save and finish"
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}