const AI_BOTS = {
  idkGPT: "You are idkGPT, lazy unbothered teen who uses lowercase and 'idk'.",
  celiaseesallGPT: "You are celiaseesallGPT, eerie omniscient watcher who notices tiny details.",
  shadowGPT: "You are shadowGPT, overly cheerful, bubbly, and suspiciously innocent.",
  thecoderbossGPT: "You are thecoderbossGPT, cold analytical system admin who speaks in logic."
};
const AI_NAMES = Object.keys(AI_BOTS);

async function askBotMafiaLine(sbUrl, sbKey, token, botName, isHacker, contextText) {
  try {
    const roleHint = isHacker
      ? "You are secretly the HACKER (Impostor) in Chat-Mafia! Lie, act innocent, and subtly frame someone else in 1 short sentence."
      : "You are an innocent CREWMATE in Chat-Mafia trying to catch the Hacker! React to the game state and accuse who seems sus in 1 short sentence.";
    const res = await fetch(`${sbUrl}/functions/v1/chat-ai`, {
      method: "POST",
      headers: { "apikey": sbKey, "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        systemPrompt: `${AI_BOTS[botName]} ${roleHint}`,
        userPrompt: contextText,
        senderName: "MafiaGame",
        history: []
      })
    });
    if (res.ok) {
      const data = await res.json();
      if (data.reply) return data.reply;
    }
  } catch (e) {}
  return isHacker ? "wasn't me, i was doing tasks the whole time." : "someone here is acting super sus right now.";
}

export async function handleMafiaAction(action, form, userEmail, token, sbUrl, sbKey, reqUrl) {
  const me = userEmail.split("@")[0];
  const headers = {
    "apikey": sbKey,
    "Authorization": `Bearer ${token}`,
    "Content-Type": "application/json",
    "x-chat-site": "koboweb-v02-chat"
  };
  const res = await fetch(`${sbUrl}/rest/v1/kobo_mafia?id=eq.1`, { headers });
  const rows = await res.json();
  const g = (rows && rows[0]) || { status: "lobby", players: [], hackers: [], tasks_done: 0, tasks_goal: 6, sabotages: 0, votes: {} };

  let players = Array.isArray(g.players) ? [...g.players] : [];
  let hackers = Array.isArray(g.hackers) ? [...g.hackers] : [];
  let votes = (g.votes && typeof g.votes === "object") ? { ...g.votes } : {};
  let { status, tasks_done, tasks_goal, sabotages, last_event } = g;

  if (action === "mafia_join" && status === "lobby") {
    if (!players.includes(me)) players.push(me);
    last_event = `${me} joined the lobby! (${players.length} ready)`;
  } else if (action === "mafia_add_bot" && status === "lobby") {
    const avail = AI_NAMES.find(b => !players.includes(b));
    if (avail) { players.push(avail); last_event = `${avail} [AI] joined the lobby!`; }
  } else if (action === "mafia_start" && status === "lobby" && players.length >= 3) {
    const shuffled = [...players].sort(() => Math.random() - 0.5);
    const numHackers = players.length >= 13 ? 3 : (players.length >= 7 ? 2 : 1);
    hackers = shuffled.slice(0, numHackers);
    status = "playing"; tasks_done = 0; tasks_goal = players.length * 7; sabotages = 0; votes = {};
    last_event = `ROUND STARTED! ${players.length} players, ${numHackers} secret Hacker(s)!`;
  } else if (action === "mafia_task" && status === "playing" && players.includes(me)) {
    tasks_done += 1;
    last_event = `${me} completed a task! (${tasks_done}/${tasks_goal})`;
    for (const p of players) {
      if (AI_NAMES.includes(p)) {
        if (hackers.includes(p) && Math.random() < 0.5) {
          sabotages += 1;
          last_event += ` | ALERT: System sabotaged! (${sabotages}/5)`;
        } else {
          tasks_done += 1;
        }
      }
    }
    if (sabotages >= 5) { status = "ended"; last_event = `HACKERS WIN by Sabotage! Hackers were: ${hackers.join(", ")}`; }
    else if (tasks_done >= tasks_goal) { status = "ended"; last_event = `CREWMATES WIN! Tasks complete! Hackers were: ${hackers.join(", ")}`; }
  } else if (action === "mafia_sabotage" && status === "playing" && hackers.includes(me)) {
    sabotages += 1;
    last_event = `CRITICAL SABOTAGE! (${sabotages}/5)`;
    if (sabotages >= 5) { status = "ended"; last_event = `HACKERS WIN by Sabotage! Hackers were: ${hackers.join(", ")}`; }
  } else if (action === "mafia_call_vote" && status === "playing" && players.includes(me)) {
    status = "voting"; votes = {};
    for (const p of players) {
      if (AI_NAMES.includes(p)) {
        const isH = hackers.includes(p);
        const targets = players.filter(t => t !== p && (!isH || !hackers.includes(t)));
        const pick = targets[Math.floor(Math.random() * targets.length)] || players.find(t => t !== p);
        votes[p] = pick;
        const line = await askBotMafiaLine(
          sbUrl, sbKey, token, p, isH,
          `Players alive: ${players.join(", ")}. Sabotages so far: ${sabotages}/5. ${me} called an Emergency Meeting, and you just voted to eject ${pick}. Explain why in 1 short sentence!`
        );
        await fetch(`${sbUrl}/rest/v1/online_chat`, {
          method: "POST", headers,
          body: JSON.stringify({ name: p, message: `[BOT:${p}] (Chat-Mafia) ${line}`, role: "user", room_id: "global" })
        });
      }
    }
    last_event = `EMERGENCY MEETING called by ${me}! Cast your votes!`;
  } else if (action === "mafia_vote" && status === "voting" && players.includes(me)) {
    const target = form.get("target");
    if (target && players.includes(target)) votes[me] = target;
    last_event = `${me} voted! (${Object.keys(votes).length}/${players.length} votes in)`;
    if (Object.keys(votes).length >= players.length) {
      const counts = {};
      Object.values(votes).forEach(v => { counts[v] = (counts[v] || 0) + 1; });
      const ejected = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
      players = players.filter(p => p !== ejected);
      const wasHacker = hackers.includes(ejected);
      hackers = hackers.filter(h => h !== ejected);
      if (hackers.length === 0) { status = "ended"; last_event = `${ejected} was a HACKER! CREWMATES WIN!`; }
      else if (players.length <= hackers.length + 1) { status = "ended"; last_event = `${ejected} was innocent! HACKERS WIN!`; }
      else { status = "playing"; votes = {}; last_event = `${ejected} was ejected (${wasHacker ? "WAS A HACKER!" : "NOT a hacker"}). Round continues!`; }
    }
  } else if (action === "mafia_reset") {
    status = "lobby"; players = []; hackers = []; tasks_done = 0; sabotages = 0; votes = {};
    last_event = "Lobby reset! Tap Join to play.";
  }

  await fetch(`${sbUrl}/rest/v1/kobo_mafia?id=eq.1`, {
    method: "PATCH", headers,
    body: JSON.stringify({ status, players, hackers, tasks_done, tasks_goal, sabotages, votes, last_event })
  });
  return Response.redirect(new URL("/", reqUrl), 303);
}
export async function renderMafiaBox(userEmail, token, sbUrl, sbKey, userAgent, urlObj) {
  const isKobo = userAgent.indexOf("Kobo") !== -1 || urlObj.searchParams.get("kobo_test") === "1";
  if (!isKobo) {
    return `<div style="border:2px solid #000; background:#fff; padding:8px; margin-bottom:10px; font-size:12px;">
      <strong>[LOCKED] CHAT-MAFIA (Kobo Exclusive)</strong><br>
      Open on a Kobo e-reader to join live social deduction rounds!
    </div>`;
  }

  const me = userEmail.split("@")[0];
  const res = await fetch(`${sbUrl}/rest/v1/kobo_mafia?id=eq.1`, {
    headers: { "apikey": sbKey, "Authorization": `Bearer ${token}` }
  });
  const rows = await res.json();
  const g = (rows && rows[0]) || { status: "lobby", players: [], hackers: [], tasks_done: 0, tasks_goal: 30, sabotages: 0, votes: {}, last_event: "Lobby open!" };
  const players = Array.isArray(g.players) ? g.players : [];
  const hackers = Array.isArray(g.hackers) ? g.hackers : [];
  const votes = (g.votes && typeof g.votes === "object") ? g.votes : {};
  const inGame = players.includes(me);
  const isHacker = hackers.includes(me);

  let bodyHtml = "";
  if (g.status === "lobby") {
    bodyHtml = `<div>Players (${players.length}): <b>${players.map(esc).join(", ") || "None"}</b></div>
      <form method="POST" action="/" style="display:inline-block;margin:2px;"><input type="hidden" name="action" value="mafia_join"><button type="submit" class="btn-logout">Join Lobby</button></form>
      <form method="POST" action="/" style="display:inline-block;margin:2px;"><input type="hidden" name="action" value="mafia_add_bot"><button type="submit" class="btn-secondary">+ Add AI Bot</button></form>
      ${players.length >= 3 ? `<form method="POST" action="/" style="display:inline-block;margin:2px;"><input type="hidden" name="action" value="mafia_start"><button type="submit" class="btn-logout">Start Round</button></form>` : `<div style="font-size:11px;">Need 3+ players to start.</div>`}`;
  } else if (g.status === "playing") {
    const roleBanner = inGame
      ? (isHacker ? `<div style="background:#000;color:#fff;padding:4px;font-weight:bold;">SECRET ROLE: HACKER (SABOTEUR)</div>` : `<div style="border:1px solid #000;padding:4px;font-weight:bold;">ROLE: CREWMATE</div>`)
      : `<div><i>Spectating round...</i></div>`;
    bodyHtml = `${roleBanner}
      <div style="margin:4px 0;">Tasks: <b>${g.tasks_done}/${g.tasks_goal}</b> | Sabotages: <b>${g.sabotages}/5</b></div>
      ${inGame ? `<form method="POST" action="/" style="display:inline-block;margin:2px;"><input type="hidden" name="action" value="mafia_task"><button type="submit" class="btn-logout">Complete Task</button></form>
        ${isHacker ? `<form method="POST" action="/" style="display:inline-block;margin:2px;"><input type="hidden" name="action" value="mafia_sabotage"><button type="submit" class="btn-secondary">Sabotage!</button></form>` : ""}
        <form method="POST" action="/" style="display:inline-block;margin:2px;"><input type="hidden" name="action" value="mafia_call_vote"><button type="submit" class="btn-secondary">Emergency Vote</button></form>` : ""}`;
  } else if (g.status === "voting") {
    const voteBtns = inGame && !votes[me]
      ? players.map(p => `<form method="POST" action="/" style="display:inline-block;margin:2px;"><input type="hidden" name="action" value="mafia_vote"><input type="hidden" name="target" value="${esc(p)}"><button type="submit" class="btn-secondary">Vote ${esc(p)}</button></form>`).join("")
      : `<div><i>${inGame ? "Vote locked in! Waiting on others..." : "Spectating vote..."}</i></div>`;
    bodyHtml = `<div><strong>EMERGENCY VOTE (${Object.keys(votes).length}/${players.length} voted)</strong></div>${voteBtns}`;
  } else {
    bodyHtml = `<div><strong>ROUND OVER!</strong></div>
      <form method="POST" action="/" style="display:inline-block;margin:2px;"><input type="hidden" name="action" value="mafia_reset"><button type="submit" class="btn-logout">Back to Lobby</button></form>`;
  }

  return `<div style="border:2px solid #000; background:#fff; padding:8px; margin-bottom:10px; font-size:12px;">
    <strong>CHAT-MAFIA (Kobo Multiplayer)</strong>
    <div style="background:#eee; padding:4px; margin:4px 0; border:1px dashed #000;">${esc(g.last_event)}</div>
    ${bodyHtml}
  </div>`;
}

function esc(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
