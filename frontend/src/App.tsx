import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { downloadProof, verifyDraw, type DrawReveal } from "./drawProof";
import { hostRoomUrl, participantRoomUrl, postJson } from "./roomApi";
type Client = {
  team_name: string;
  is_you: boolean;
  is_hidden: boolean;
  client_id?: string;
};
type Result = {
  team_name: string;
  rank?: number;
  is_you: boolean;
  receipt_id?: string;
  client_id?: string;
  received_at?: number;
};
type Audit = DrawReveal;
type Msg = Record<string, unknown> & { type: string };
const params = new URLSearchParams(location.search);
const pathSegment = location.pathname.split("/").filter(Boolean).pop();
const roomId =
  params.get("room") ||
  (pathSegment && pathSegment !== "host" ? pathSegment : "") ||
  "main";
const hostMode = location.pathname.endsWith("/host");
const room = /^[A-Za-z0-9_-]{1,48}$/.test(roomId) ? roomId : "main";
const base = participantRoomUrl(room);
const hostBase = hostRoomUrl(room);
export default function App() {
  const [conn, setConn] = useState("connecting"),
    [status, setStatus] = useState("disabled"),
    [clients, setClients] = useState<Client[]>([]),
    [timeline, setTimeline] = useState<Result[]>([]),
    [name, setName] = useState(
      localStorage.getItem("signal-name:" + room) || "",
    ),
    [invite, setInvite] = useState(
      params.get("invite") || decodeURIComponent(location.hash.slice(1)),
    ),
    [joined, setJoined] = useState(false),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [challenge, setChallenge] = useState(""),
    [round, setRound] = useState(""),
    [armed, setArmed] = useState(false),
    [receipt, setReceipt] = useState(""),
    [rosterInput, setRosterInput] = useState(""),
    [roster, setRoster] = useState<string[]>([]),
    [prepared, setPrepared] = useState<{
      round_id: string;
      draw_commitment: string;
    } | null>(null),
    [interruptOpen, setInterruptOpen] = useState(false),
    [interruptReason, setInterruptReason] = useState(""),
    [inviteLinks, setInviteLinks] = useState<
      { team: string; url: string; id: string }[]
    >([]),
    [commitment, setCommitment] = useState<string>(() => {
      try {
        return (
          JSON.parse(localStorage.getItem("signal-proof:" + room) || "null")
            ?.commitment || ""
        );
      } catch {
        return "";
      }
    }),
    [auditCommitment, setAuditCommitment] = useState<string>(() => {
      try {
        return (
          JSON.parse(localStorage.getItem("signal-proof:" + room) || "null")
            ?.commitment || ""
        );
      } catch {
        return "";
      }
    }),
    [audit, setAudit] = useState<Audit | null>(() => {
      try {
        return (
          JSON.parse(localStorage.getItem("signal-proof:" + room) || "null")
            ?.audit || null
        );
      } catch {
        return null;
      }
    }),
    [verification, setVerification] = useState("");
  const [inviteStatus, setInviteStatus] = useState<
    { team: string; id: string | null; redeemed: boolean }[]
  >([]);
  const socket = useRef<WebSocket | null>(null);
  const roundRef = useRef("");
  const commitmentRef = useRef("");
  useEffect(() => {
    commitmentRef.current = commitment;
  }, [commitment]);
  const self = useMemo(() => clients.find((c) => c.is_you), [clients]);
  const onMessage = useCallback((m: Msg) => {
    switch (m.type) {
      case "registration_bootstrap":
        setStatus(String(m.status));
        if (typeof m.session_team_name === "string")
          setName(m.session_team_name);
        setClients((m.clients as Client[]) || []);
        setTimeline((m.receipts as Result[]) || []);
        const bootstrapRound = String(m.round_id || "");
        const receipts =
          (m.my_receipts as { round_id: string; receipt_id: string }[]) || [];
        const latestDrawObj =
          m.latest_draw && typeof m.latest_draw === "object"
            ? (m.latest_draw as { round_id?: string })
            : null;
        const targetReceiptRound =
          m.status === "enabled"
            ? bootstrapRound
            : String(latestDrawObj?.round_id || bootstrapRound);
        const ownReceipt = targetReceiptRound
          ? receipts.find((item) => item.round_id === targetReceiptRound)
          : receipts[0];
        setReceipt(ownReceipt?.receipt_id || "");
        if (
          m.status !== "enabled" &&
          m.latest_draw &&
          typeof m.latest_draw === "object" &&
          "audit_hash" in m.latest_draw
        ) {
          const raw = m.latest_draw as Audit;
          const latest: Audit = {
            round_id: raw.round_id,
            seed: raw.seed,
            receipts: raw.receipts,
            selected_receipt_id: raw.selected_receipt_id,
            audit_hash: raw.audit_hash,
          };
          const commitVal = String(m.draw_commitment || "");
          setAudit(latest);
          setAuditCommitment(commitVal);
          localStorage.setItem(
            "signal-proof:" + room,
            JSON.stringify({
              audit: latest,
              commitment: commitVal,
            }),
          );
        } else if (
          m.status !== "enabled" &&
          m.latest_draw &&
          typeof m.latest_draw === "object" &&
          "reason" in m.latest_draw
        ) {
          setAudit(null);
          setAuditCommitment("");
          setVerification(
            "Round voided: " +
              String((m.latest_draw as { reason: string }).reason),
          );
        }
        if (Array.isArray(m.receipts)) {
          const own = (
            m.receipts as {
              receipt_id: string;
              client_id: string;
              team_name: string;
            }[]
          ).find((x) =>
            (m.clients as Client[] | undefined)?.some(
              (c) => c.is_you && c.team_name === x.team_name,
            ),
          );
          if (own) setReceipt(own.receipt_id);
        }
        if (bootstrapRound) {
          roundRef.current = bootstrapRound;
          setRound(bootstrapRound);
          if (m.status === "enabled") {
            setAudit((current) =>
              current && current.round_id !== bootstrapRound ? null : current,
            );
          }
        }
        if (m.draw_commitment) setCommitment(String(m.draw_commitment));
        if (m.prepared_draw && typeof m.prepared_draw === "object") {
          const pending = m.prepared_draw as {
            round_id: string;
            draw_commitment: string;
          };
          setPrepared(pending);
          setCommitment(pending.draw_commitment);
        }
        if (m.challenge) setChallenge(String(m.challenge));
        setArmed(m.status === "enabled");
        break;
      case "connected_clients_update":
        setClients((m.clients as Client[]) || []);
        break;
      case "buzz_timeline_update":
        setTimeline((m.timeline as Result[]) || []);
        break;
      case "receipt_update": {
        const incoming = m.receipt as Result;
        setTimeline((v) =>
          incoming.receipt_id &&
          v.some((item) => item.receipt_id === incoming.receipt_id)
            ? v
            : v.concat(incoming),
        );
        break;
      }
      case "draw_prepared":
        setPrepared({
          round_id: String(m.round_id),
          draw_commitment: String(m.draw_commitment),
        });
        setCommitment(String(m.draw_commitment));
        break;
      case "buzzer_enabled": {
        const nextRound = String(m.round_id || "");
        const sameRound = roundRef.current === nextRound;
        roundRef.current = nextRound;
        setPrepared(null);
        setStatus("enabled");
        setChallenge(String(m.challenge || ""));
        setRound(nextRound);
        setCommitment(String(m.draw_commitment || ""));
        setAudit(null);
        setAuditCommitment("");
        setVerification("Commitment published. Waiting for the draw reveal.");
        setArmed(true);
        if (!sameRound) setReceipt("");
        break;
      }
      case "buzzer_disabled":
        setStatus("disabled");
        setArmed(false);
        break;
      case "buzzer_unavailable":
        setStatus("unavailable");
        setNotice(String(m.reason || "Room unavailable"));
        setArmed(false);
        break;
      case "buzz_accepted":
        setBusy(false);
        setReceipt(String(m.receipt_id || ""));
        setNotice(
          m.duplicate
            ? "Your saved receipt was restored."
            : "Buzz accepted. Your durable receipt is saved.",
        );
        break;
      case "buzz_rejected":
        setBusy(false);
        setNotice(String(m.reason || m.code || "Buzz rejected"));
        break;
      case "draw_reveal": {
        const reveal: Audit = {
          round_id: String(m.round_id || ""),
          seed: String(m.seed || ""),
          receipts: (m.receipts as Audit["receipts"]) || [],
          selected_receipt_id:
            typeof m.selected_receipt_id === "string"
              ? m.selected_receipt_id
              : null,
          audit_hash: String(m.audit_hash || ""),
        };
        setStatus("disabled");
        setArmed(false);
        setTimeline(reveal.receipts as Result[]);
        setAuditCommitment((prev) => commitmentRef.current || prev);
        setAudit(reveal);
        break;
      }
      case "draw_voided":
        setStatus("disabled");
        setArmed(false);
        setTimeline((m.receipts as Result[]) || []);
        setAudit(null);
        setAuditCommitment("");
        setVerification("Round voided: " + String(m.reason || "interrupted"));
        break;
      case "error":
        setBusy(false);
        setNotice(String(m.message || "Request failed"));
    }
  }, []);
  useEffect(() => {
    if (audit && auditCommitment)
      localStorage.setItem(
        "signal-proof:" + room,
        JSON.stringify({ audit, commitment: auditCommitment }),
      );
  }, [audit, auditCommitment]);
  useEffect(() => {
    let stopped = false,
      timer = 0;
    const connect = () => {
      if (stopped || (!hostMode && !joined)) {
        setConn("disconnected");
        return;
      }
      setConn("connecting");
      const scheme = location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(
        scheme +
          "//" +
          location.host +
          (hostMode ? hostBase : base) +
          "/socket",
      );
      socket.current = ws;
      ws.onopen = () => setConn("connected");
      ws.onmessage = (e) => {
        try {
          onMessage(JSON.parse(e.data) as Msg);
        } catch {}
      };
      ws.onerror = () => ws.close();
      ws.onclose = () => {
        if (!stopped) {
          setConn("disconnected");
          setArmed(false);
          timer = window.setTimeout(connect, 1200);
        }
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      socket.current?.close();
    };
  }, [base, hostBase, hostMode, joined, onMessage]);
  useEffect(() => {
    if (!hostMode) return;
    fetch(hostBase + "/roster", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.roster) {
          setRoster(d.roster.map((x: { team_name: string }) => x.team_name));
          setInviteStatus(
            d.roster.map(
              (x: {
                team_name: string;
                invite_id: string | null;
                invite_redeemed_at: number | null;
              }) => ({
                team: x.team_name,
                id: x.invite_id,
                redeemed: !!x.invite_redeemed_at,
              }),
            ),
          );
        }
      })
      .catch(() => {});
  }, [hostBase, hostMode]);
  useEffect(() => {
    if (hostMode || params.get("invite")) return;
    fetch(base, { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.session_team_name) {
          setName(d.session_team_name);
          localStorage.setItem("signal-name:" + room, d.session_team_name);
          setJoined(true);
        }
      })
      .catch(() => {});
  }, [base, hostMode]);
  useEffect(() => {
    if (!audit || !auditCommitment) return;
    verifyDraw(room, auditCommitment, audit)
      .then((ok) => {
        const receiptIncluded =
          !receipt ||
          audit.receipts.some((item) => item.receipt_id === receipt);
        setVerification(
          ok && receiptIncluded
            ? "Verified: commitment, selection, and audit hash match." +
                (receipt ? " Your receipt is included." : "")
            : ok
              ? "The draw verifies, but your saved receipt is missing from its eligible receipts."
              : "Could not verify this draw. The published proof does not match.",
        );
      })
      .catch(() => setVerification("Could not verify draw in this browser."));
  }, [audit, auditCommitment, receipt, room]);
  const send = (m: object) => {
    if (socket.current?.readyState === WebSocket.OPEN)
      socket.current.send(JSON.stringify(m));
    else setNotice("Reconnecting… try again in a moment.");
  };
  const join = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await fetch(base + "/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ invite: invite.trim() }),
      });
      const d = await r.json();
      if (!r.ok)
        throw Error(d.message || d.error || "Invite could not be used");
      setName(d.team_name);
      localStorage.setItem("signal-name:" + room, d.team_name);
      setJoined(true);
      history.replaceState(
        null,
        "",
        location.pathname + "?room=" + encodeURIComponent(room),
      );
      setNotice("Joined as " + d.team_name);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not join room");
    } finally {
      setBusy(false);
    }
  };
  const hostPost = <T,>(path: string, body: object) =>
    postJson<T>(hostBase + "/" + path, body);
  const addRoster = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const d = await hostPost<{ team_name: string }>("roster", {
        team_name: rosterInput.trim(),
      });
      setRoster((v) => [...v, d.team_name]);
      setRosterInput("");
      setNotice(d.team_name + " added to roster");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not add team");
    }
  };
  const makeInvite = async (team: string) => {
    try {
      const d = await hostPost<{
        invite_id: string;
        invite: string;
        expires_at: number;
      }>("invites", { team_name: team });
      const u = new URL(location.origin + "/");
      u.searchParams.set("room", room);
      u.searchParams.delete("host");
      u.searchParams.delete("invite");
      u.hash = d.invite;
      const url = u.toString();
      setInviteStatus((items) => [
        { team, id: d.invite_id, redeemed: false },
        ...items.filter((item) => item.team !== team),
      ]);
      setInviteLinks((v) => [
        { team, url, id: d.invite_id },
        ...v.filter((x) => x.team !== team),
      ]);
      try {
        await navigator.clipboard?.writeText(url);
        setNotice("Invite link copied for " + team);
      } catch {
        setNotice("Invite link created for " + team + " (copy below)");
      }
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not create invite");
    }
  };
  const revokeInvite = async (inviteId: string) => {
    try {
      const response = await fetch(
        hostBase + "/invites/" + encodeURIComponent(inviteId),
        { method: "DELETE", credentials: "same-origin" },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(
          result.message || result.error || "Could not revoke invite",
        );
      setInviteLinks((items) => items.filter((item) => item.id !== inviteId));
      setInviteStatus((items) =>
        items.map((item) =>
          item.id === inviteId ? { ...item, id: null } : item,
        ),
      );
      setNotice("Unused invite revoked");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Could not revoke invite",
      );
    }
  };
  const buzz = () => {
    if (!armed || busy || receipt) return;
    setBusy(true);
    setNotice("Sending buzz…");
    send({ type: "buzz", round_id: round, challenge });
  };
  const hostAction = (type: string) => send({ type });
  const prepareRound = async () => {
    try {
      const value = await hostPost<{
        round_id: string;
        draw_commitment: string;
      }>("prepare", {});
      setPrepared(value);
      setCommitment(value.draw_commitment);
      setNotice("Commitment published. Open it when ready.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Could not prepare round");
    }
  };
  const startRound = () => {
    if (prepared) send({ type: "enable_buzzer", round_id: prepared.round_id });
    else void prepareRound();
  };
  const interruptRound = (event: FormEvent) => {
    event.preventDefault();
    const reason = interruptReason.trim();
    if (!reason || !round) return;
    send({ type: "disable_buzzer", round_id: round, reason });
    setInterruptOpen(false);
    setInterruptReason("");
    setNotice("Interruption submitted; this round will be recorded as void.");
  };
  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href={"/?room=" + encodeURIComponent(room)}>
          <span className="brand-mark">S</span>
          <span>
            SIGNAL<span className="brand-sub">LIVE BUZZER</span>
          </span>
        </a>
        <div className="top-meta">
          <span className={"connection " + conn}>
            <i />
            {conn === "connected"
              ? "Connected"
              : conn === "connecting"
                ? "Reconnecting"
                : "Offline"}
          </span>
          <span className="room-pill">
            ROOM <b>{room}</b>
          </span>
          <a
            className="mode-link"
            href={
              hostMode
                ? "/?room=" + encodeURIComponent(room)
                : "/host?room=" + encodeURIComponent(room)
            }
          >
            {hostMode ? "Participant view" : "Host view"} ↗
          </a>
        </div>
      </header>
      <section className="hero">
        <div className="eyebrow">
          <span className="live-dot" /> FAIR PLAY, PROVEN
        </div>
        <h1>{hostMode ? "Run the room." : "Ready when it counts."}</h1>
        <p>
          {hostMode
            ? "Control the round, invite teams, and publish a verifiable draw."
            : "Join your team and buzz when the host opens the round."}
        </p>
      </section>
      {notice && (
        <div className="notice" role="status" aria-live="polite">
          {notice}
          <button aria-label="Dismiss notice" onClick={() => setNotice("")}>
            ×
          </button>
        </div>
      )}
      {hostMode ? (
        <div className="grid host-grid">
          <section className="panel">
            <div className="panel-head">
              <div>
                <div className="eyebrow">ROOM CONTROL</div>
                <h2>Round console</h2>
              </div>
              <span className={"status-chip " + status}>
                {status === "enabled"
                  ? "ROUND LIVE"
                  : status === "unavailable"
                    ? "UNAVAILABLE"
                    : "STANDBY"}
              </span>
            </div>
            <div className={"round-state " + status}>
              <div className="round-ring">
                <span>{status === "enabled" ? "LIVE" : "◎"}</span>
              </div>
              <div>
                <b>
                  {status === "enabled"
                    ? "Buzzers are open"
                    : status === "unavailable"
                      ? "Room unavailable"
                      : "Waiting for the next round"}
                </b>
                <small>
                  {status === "enabled"
                    ? "Teams can submit one buzz each"
                    : clients.length + " teams connected"}
                </small>
              </div>
            </div>
            <div className="action-row">
              <button
                className="primary"
                disabled={conn !== "connected" || status === "enabled"}
                onClick={startRound}
              >
                {prepared ? "Start prepared round" : "Prepare next round"}{" "}
                <span>↗</span>
              </button>
              <button
                className="secondary"
                disabled={status !== "enabled"}
                onClick={() => {
                  setInterruptReason("");
                  setInterruptOpen(true);
                }}
              >
                Interrupt
              </button>
              <button
                className="icon-button"
                aria-label="Clear visible timeline"
                title="Clear visible timeline"
                onClick={() => {
                  if (
                    confirm(
                      "Clear the visible timeline? Receipts and audit history stay saved.",
                    )
                  )
                    hostAction("reset_timeline");
                }}
              >
                ↻
              </button>
            </div>
            {prepared && status !== "enabled" && (
              <div className="prepared-proof">
                <small>PRE-PUBLISHED COMMITMENT</small>
                <code>{prepared.draw_commitment}</code>
                <button
                  className="secondary"
                  onClick={() =>
                    navigator.clipboard
                      ?.writeText(prepared.draw_commitment)
                      .then(() => setNotice("Commitment copied"))
                  }
                >
                  Copy
                </button>
              </div>
            )}
            {interruptOpen && (
              <form className="interrupt-form" onSubmit={interruptRound}>
                <label htmlFor="interrupt-reason">
                  Why are you interrupting this round?
                </label>
                <textarea
                  id="interrupt-reason"
                  value={interruptReason}
                  onChange={(event) => setInterruptReason(event.target.value)}
                  minLength={3}
                  maxLength={160}
                  required
                  placeholder="For example: a participant lost connection"
                />
                <small>
                  This confirmation records the reason and voids the open draw.
                </small>
                <div>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setInterruptOpen(false)}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="danger"
                    disabled={interruptReason.trim().length < 3}
                  >
                    Confirm interruption
                  </button>
                </div>
              </form>
            )}
            <p className="fineprint">
              Interrupting an open round voids it and records why. The winner is
              selected from accepted receipts when the fixed window closes.
            </p>
          </section>
          <section className="panel">
            <div className="panel-head">
              <div>
                <div className="eyebrow">TEAM ACCESS</div>
                <h2>Roster & invites</h2>
              </div>
              <span className="count">{clients.length} online</span>
            </div>
            <form className="inline-form" onSubmit={addRoster}>
              <label className="sr-only" htmlFor="team-name">
                Team name
              </label>
              <input
                id="team-name"
                value={rosterInput}
                onChange={(e) => setRosterInput(e.target.value)}
                maxLength={40}
                placeholder="Add a team to the roster"
                required
              />
              <button className="secondary">Add team</button>
            </form>
            <div className="team-list">
              {Array.from(
                new Set(roster.concat(clients.map((c) => c.team_name))),
              ).map((team) => (
                <div className="team-row" key={team}>
                  <div className="avatar">{team.slice(0, 1).toUpperCase()}</div>
                  <div className="team-name">
                    {team}
                    <small>
                      {clients.some((c) => c.team_name === team)
                        ? "Connected"
                        : "Invited roster"}
                    </small>
                  </div>
                  <button
                    className="invite-btn"
                    onClick={() => makeInvite(team)}
                  >
                    Create invite ↗
                  </button>
                  {inviteStatus.find((entry) => entry.team === team)?.id &&
                    !inviteStatus.find((entry) => entry.team === team)
                      ?.redeemed && (
                      <button
                        className="invite-btn"
                        onClick={() =>
                          revokeInvite(
                            inviteStatus.find((entry) => entry.team === team)!
                              .id!,
                          )
                        }
                      >
                        Revoke invite
                      </button>
                    )}
                  {hostMode &&
                    clients.find((c) => c.team_name === team)?.client_id && (
                      <button
                        className="invite-btn"
                        onClick={() =>
                          send({
                            type: "disconnect_client",
                            client_id: clients.find((c) => c.team_name === team)
                              ?.client_id,
                          })
                        }
                      >
                        Disconnect
                      </button>
                    )}
                </div>
              ))}
              {!roster.length && !clients.length && (
                <div className="empty">
                  Add approved teams, then create a single-use invite for each.
                </div>
              )}
            </div>
            {!!inviteLinks.length && (
              <div className="invite-output">
                <b>Latest invites</b>
                {inviteLinks.map((i) => (
                  <div key={i.id}>
                    <span>{i.team}</span>
                    <button
                      onClick={() =>
                        navigator.clipboard
                          ?.writeText(i.url)
                          .then(() => setNotice("Invite copied"))
                      }
                    >
                      Copy link
                    </button>
                    <button onClick={() => revokeInvite(i.id)}>Revoke</button>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="panel span-two">
            <div className="panel-head">
              <div>
                <div className="eyebrow">LIVE ACTIVITY</div>
                <h2>Responses</h2>
              </div>
              <span className="count">{timeline.length} receipts</span>
            </div>
            <Timeline items={timeline} />
          </section>
          <AuditPanel
            audit={audit}
            commitment={audit ? auditCommitment || commitment : commitment}
            verification={verification}
            receipt={receipt}
          />
        </div>
      ) : (
        <div className="grid player-grid">
          {!joined ? (
            <section className="panel join-panel">
              <div className="eyebrow">PARTICIPANT ACCESS</div>
              <h2>Join your team</h2>
              <p>
                Use the single-use invite link from your host. Your session
                reconnects automatically on this device.
              </p>
              <form onSubmit={join}>
                <label htmlFor="invite">Invite code</label>
                <input
                  id="invite"
                  value={invite}
                  onChange={(e) => setInvite(e.target.value)}
                  placeholder="Paste your invite code"
                  autoComplete="off"
                  required
                />
                <button className="primary" disabled={busy}>
                  {busy ? "Joining…" : "Join room"} <span>↗</span>
                </button>
              </form>
            </section>
          ) : (
            <section className="panel player-panel">
              <div className="player-head">
                <div>
                  <div className="eyebrow">YOUR TEAM</div>
                  <h2>{self?.team_name || name}</h2>
                </div>
                <span className="status-chip">
                  {status === "enabled"
                    ? "ROUND OPEN"
                    : status === "unavailable"
                      ? "UNAVAILABLE"
                      : "STANDBY"}
                </span>
              </div>
              <div
                className={"buzzer-wrap " + (armed && !receipt ? "armed" : "")}
              >
                <button
                  className="buzzer"
                  onClick={buzz}
                  disabled={!armed || busy || !!receipt}
                  aria-label={receipt ? "Buzz receipt recorded" : "Buzz now"}
                >
                  <span>{receipt ? "✓" : busy ? "…" : "BUZZ"}</span>
                </button>
              </div>
              <div className="buzzer-caption" aria-live="polite">
                {receipt
                  ? "Your buzz is recorded for this round."
                  : status === "enabled"
                    ? "The round is open. Buzz once when you’re ready."
                    : "Wait for the host to open the round."}
              </div>
              {receipt && (
                <div className="receipt">
                  <span>Durable receipt</span>
                  <code>{receipt}</code>
                </div>
              )}
              <p className="fineprint center">
                One accepted buzz per team. Your receipt is stored by the room
                and restored after reconnecting.
              </p>
            </section>
          )}
          <section className="panel activity-panel">
            <div className="panel-head">
              <div>
                <div className="eyebrow">ROOM ACTIVITY</div>
                <h2>Responses</h2>
              </div>
              <span className="count">{clients.length} connected</span>
            </div>
            <Timeline items={timeline} />
          </section>
          <AuditPanel
            audit={audit}
            commitment={audit ? auditCommitment || commitment : commitment}
            verification={verification}
            receipt={receipt}
          />
        </div>
      )}
      <footer>
        <span>Signal · Durable receipts, independently auditable draws</span>
        <a
          href={
            hostMode
              ? "/?room=" + encodeURIComponent(room)
              : "/host?room=" + encodeURIComponent(room)
          }
        >
          {hostMode ? "Participant view" : "Host controls"} ↗
        </a>
      </footer>
    </main>
  );
}
function Timeline({ items }: { items: Result[] }) {
  return (
    <div className="timeline">
      {!items.length ? (
        <p className="empty">
          No accepted buzzes yet. Results appear as teams respond.
        </p>
      ) : (
        items.map((x, i) => (
          <div
            className={"result " + (x.is_you ? "you" : "")}
            key={x.receipt_id || `${x.team_name}-${i}`}
          >
            <span className="result-team">
              {x.team_name}
              {x.is_you && <small>YOUR TEAM</small>}
            </span>
            <span className="reaction">Receipt saved</span>
          </div>
        ))
      )}
    </div>
  );
}
function AuditPanel({
  audit,
  commitment,
  verification,
  receipt,
}: {
  audit: Audit | null;
  commitment: string;
  verification: string;
  receipt: string;
}) {
  return (
    <section className="panel audit-panel span-two">
      <div className="panel-head">
        <div>
          <div className="eyebrow">PUBLIC PROOF</div>
          <h2>Verifiable draw</h2>
        </div>
        <span
          className={
            "verify-chip " +
            (verification.startsWith("Verified")
              ? "ok"
              : verification.startsWith("Could")
                ? "bad"
                : "")
          }
        >
          {verification.startsWith("Verified")
            ? "VERIFIED"
            : audit
              ? "CHECKING"
              : "WAITING"}
        </span>
      </div>
      {audit?.selected_receipt_id && (
        <div className="winner-card">
          <small>SELECTED WINNER</small>
          <strong>
            {audit.receipts.find(
              (r) => r.receipt_id === audit.selected_receipt_id,
            )?.team_name || audit.selected_receipt_id}
          </strong>
        </div>
      )}
      <p>
        Every round publishes a commitment before buzzes arrive. After close,
        this browser checks the revealed seed and eligible receipts with
        WebCrypto.
      </p>
      <div className="proof-grid">
        <div>
          <small>ROUND</small>
          <code>{audit?.round_id || "—"}</code>
        </div>
        <div>
          <small>COMMITMENT</small>
          <code>{commitment || "Published when round opens"}</code>
        </div>
        <div>
          <small>SEED & RECEIPTS</small>
          <code>
            {audit
              ? audit.seed + " · " + audit.receipts.length + " eligible"
              : "Revealed after round closes"}
          </code>
        </div>
        <div>
          <small>WINNING RECEIPT</small>
          <code>{audit?.selected_receipt_id || "—"}</code>
        </div>
        {receipt && (
          <div>
            <small>YOUR RECEIPT</small>
            <code>{receipt}</code>
          </div>
        )}
      </div>
      {audit && (
        <button
          className="secondary download-proof"
          onClick={() => downloadProof(room, commitment, audit)}
        >
          Download proof ↓
        </button>
      )}
      <div
        className={
          "verification " +
          (verification.startsWith("Verified")
            ? "ok"
            : verification.startsWith("Could")
              ? "bad"
              : "")
        }
        role="status"
      >
        {verification ||
          "The draw audit appears here when the round is finalized."}
      </div>
    </section>
  );
}
