import { handleMafiaAction, renderMafiaBox } from "./mafia-engine.js";

const SUPABASE_URL = "https://" + ["hzcnqfzyehoctkviyfwf", "supabase", "co"].join(".");
const SUPABASE_KEY = "sb_publishable_mEl59NFDbz1V7YS_kO_OTw_4PnkhrNT";

const AI_BOTS = {
  thecoderbossgpt: {
    name: "thecoderbossGPT",
    personality: "You are thecoderbossGPT, a purely logical, emotionless, coldly efficient AI. Answer the user's question directly with zero warmth, slang, emojis, or filler."
  },
  idkgpt: {
    name: "idkGPT",
    personality: "You are idkGPT. You are super apathetic, bored, and barely care about answering. Use lowercase, sighs, 'idk', 'whatever', or 'ig', and act too bored to give them a real answer. If the question is about coding, tell them to ask ThecoderbossGPT."
  },
  celiaseesallgpt: {
    name: "celiaseesallGPT",
    personality: "You are celiaseesallGPT. You are deeply unsettling, omniscient, and creepy. Do not give an informative answer, act like the good answer was overpowered by the spookiness. Keep it PG-13 spooky. If the question is about coding, tell them to ask ThecoderbossGPT."
  },
  shadowgpt: {
    name: "shadowGPT",
    personality: "You are shadowGPT (ironically named, since you are unnecessarily happy and upbeat about everything!). Speak in a warm, cheerful, overly optimistic tone, always finding a bright side even to boring or bad news. Use normal capitalization, at least 1 and at most 5 emojis per message. You should not give an informative answer; you're too happy. If the question is about coding, tell them to ask ThecoderbossGPT."
  }
};

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const userTz = (request.cf && request.cf.timezone) || "America/Toronto";
  const cookies = parseCookies(request.headers.get("Cookie") || "");
  let token = cookies.sb_token || "";
  let userEmail = cookies.sb_user_email || "";
  let userRole = cookies.sb_user_role || "user";
  let room = url.searchParams.get("room") || "global";
  let roomPass = url.searchParams.get("pass") || "";
  let errorMsg = "";
  let infoMsg = "";

  if (request.method === "POST") {
    const form = await request.formData();
    const action = form.get("action");

    if (action && action.startsWith("mafia_") && token && userEmail) {
      return handleMafiaAction(action, form, userEmail, token, SUPABASE_URL, SUPABASE_KEY, request.url);
    }

    if (action === "login" || action === "signup") {
      const email = (form.get("email") || "").trim().toLowerCase();
      const password = (form.get("password") || "").trim();

      if (!email.endsWith("@chat.com")) {
        errorMsg = "Email must end with @chat.com";
      } else {
        const endpoint = action === "signup" ? "/auth/v1/signup" : "/auth/v1/token?grant_type=password";
        const authRes = await fetch(SUPABASE_URL + endpoint, {
          method: "POST",
          headers: { "apikey": SUPABASE_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({ email, password })
        });
        const authData = await authRes.json();

        if (!authRes.ok) {
          errorMsg = authData.error_description || authData.msg || "Login failed";
        } else if (action === "signup") {
          infoMsg = "Account created! Please wait for Admin approval, then log in.";
        } else {
          const roleRes = await fetch(
            `${SUPABASE_URL}/rest/v1/user_roles?email=eq.${encodeURIComponent(email)}&select=role,is_banned,is_approved`,
            { headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${authData.access_token}` } }
          );
          const roleData = await roleRes.json();
          if (!roleData || roleData.length === 0 || roleData[0].is_approved !== true) {
            errorMsg = "Pending Approval: An Admin or Owner must approve your account first.";
          } else if (roleData[0].is_banned === true) {
            errorMsg = "Access Denied: You have been banned.";
          } else {
            const headers = new Headers({ "Content-Type": "text/html; charset=utf-8" });
            headers.append("Set-Cookie", `sb_token=${authData.access_token}; Path=/; HttpOnly; Secure; Max-Age=86400`);
            headers.append("Set-Cookie", `sb_user_email=${encodeURIComponent(email)}; Path=/; Secure; Max-Age=86400`);
            headers.append("Set-Cookie", `sb_user_role=${roleData[0].role || "user"}; Path=/; Secure; Max-Age=86400`);
            return new Response(
              `<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0;url=/"></head><body style="font-family:monospace;">Logging in... <a href="/">Continue</a></body></html>`,
              { status: 200, headers }
            );
          }
        }
      }
    } else if (action === "logout") {
      const headers = new Headers({ "Content-Type": "text/html; charset=utf-8" });
      headers.append("Set-Cookie", "sb_token=; Path=/; Max-Age=0");
      headers.append("Set-Cookie", "sb_user_email=; Path=/; Max-Age=0");
      headers.append("Set-Cookie", "sb_user_role=; Path=/; Max-Age=0");
      return new Response(
        `<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0;url=/"></head><body style="font-family:monospace;">Logging out... <a href="/">Continue</a></body></html>`,
        { status: 200, headers }
      );
    } else if (action === "send" && token && userEmail) {
      const message = (form.get("message") || "").trim();
      room = (form.get("room") || "global").trim() || "global";
      roomPass = (form.get("pass") || "").trim();
      const username = userEmail.split("@")[0];

      if (message) {
        await fetch(`${SUPABASE_URL}/rest/v1/online_chat`, {
          method: "POST",
          headers: {
            "apikey": SUPABASE_KEY,
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json",
            "x-chat-site": "koboweb-v02-chat"
          },
          body: JSON.stringify({
            name: username,
            message: message.slice(0, 200),
            role: userRole,
            room_id: room,
            room_password: room === "global" ? "" : roomPass
          })
        });
        await checkAndTriggerAI(message, username, room, roomPass, token);
      }
      const nextUrl = room === "global"
        ? "/"
        : `/?room=${encodeURIComponent(room)}&pass=${encodeURIComponent(roomPass)}`;
      return Response.redirect(new URL(nextUrl, request.url), 303);
    } else if (action === "delete" && token && (userRole === "admin" || userRole === "owner")) {
      const msgId = form.get("msg_id");
      room = form.get("room") || "global";
      roomPass = form.get("pass") || "";
      if (msgId) {
        await fetch(`${SUPABASE_URL}/rest/v1/online_chat?id=eq.${encodeURIComponent(msgId)}`, {
          method: "DELETE",
          headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${token}` }
        });
      }
      const nextUrl = room === "global"
        ? "/"
        : `/?room=${encodeURIComponent(room)}&pass=${encodeURIComponent(roomPass)}`;
      return Response.redirect(new URL(nextUrl, request.url), 303);
    } else if (action === "approve" && token && (userRole === "admin" || userRole === "owner")) {
      const targetEmail = (form.get("target_email") || "").trim().toLowerCase();
      if (targetEmail) {
        await fetch(`${SUPABASE_URL}/rest/v1/user_roles?email=eq.${encodeURIComponent(targetEmail)}`, {
          method: "PATCH",
          headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ is_approved: true })
        });
      }
      return Response.redirect(new URL("/", request.url), 303);
    } else if (action === "ban" && token && (userRole === "admin" || userRole === "owner")) {
      const targetEmail = (form.get("target_email") || "").trim().toLowerCase();
      if (targetEmail) {
        await fetch(`${SUPABASE_URL}/rest/v1/user_roles?email=eq.${encodeURIComponent(targetEmail)}`, {
          method: "PATCH",
          headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ is_banned: true })
        });
      }
      return Response.redirect(new URL("/", request.url), 303);
    } else if (action === "promote" && token && userRole === "owner") {
      const targetEmail = (form.get("target_email") || "").trim().toLowerCase();
      if (targetEmail) {
        await fetch(`${SUPABASE_URL}/rest/v1/user_roles?email=eq.${encodeURIComponent(targetEmail)}`, {
          method: "PATCH",
          headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ role: "admin" })
        });
      }
      return Response.redirect(new URL("/", request.url), 303);
    }
  }

  if (!token || !userEmail) {
    return htmlResponse(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Kobo Lite Chat - Login</title>
  <style>
    body { font-family: monospace; font-size: 16px; margin: 12px; background: #fff; color: #000; }
    .box { border: 2px solid #000; padding: 15px; max-width: 480px; margin: 0 auto; }
    input, button { font-family: monospace; font-size: 16px; padding: 10px; margin: 6px 0; width: 100%; box-sizing: border-box; border: 2px solid #000; }
    button { background: #000; color: #fff; font-weight: bold; }
    .err { border: 2px solid #000; background: #eee; padding: 8px; margin-bottom: 10px; font-weight: bold; }
  </style>
</head>
<body>
  <div class="box">
    <h2>KOBO LITE CHAT</h2>
    <p>End your email with <b>@chat.com</b>.</p>
    ${errorMsg ? `<div class="err">${escapeHtml(errorMsg)}</div>` : ""}
    ${infoMsg ? `<div class="err">${escapeHtml(infoMsg)}</div>` : ""}
    <form method="POST" action="/">
      <label>Email:</label>
      <input type="text" name="email" placeholder="you@chat.com" required>
      <label>Password:</label>
      <input type="password" name="password" placeholder="******" required>
      <button type="submit" name="action" value="login">Log In</button>
      <button type="submit" name="action" value="signup" style="background:#fff;color:#000;">Sign Up</button>
    </form>
    <p><a href="/">Back to Homepage</a></p>
  </div>
</body>
</html>`);
  }

  let queryUrl = room === "global"
    ? `${SUPABASE_URL}/rest/v1/online_chat?or=(room_id.eq.global,room_id.is.null)`
    : `${SUPABASE_URL}/rest/v1/online_chat?room_id=eq.${encodeURIComponent(room)}&room_password=eq.${encodeURIComponent(roomPass)}`;

  const msgRes = await fetch(`${queryUrl}&select=*&order=created_at.desc&limit=15`, {
    headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${token}` }
  });
  if (msgRes.status === 401) {
    const headers = new Headers({ "Content-Type": "text/html; charset=utf-8" });
    headers.append("Set-Cookie", "sb_token=; Path=/; Max-Age=0");
    return new Response(
      `<!DOCTYPE html><html><head><meta http-equiv="refresh" content="0;url=/"></head><body>Session expired...</body></html>`,
      { status: 200, headers }
    );
  }

  const messages = await msgRes.json();

  let feedHtml = `<p><i>The board is empty. (HTTP ${msgRes.status})</i></p>`;
  if (Array.isArray(messages) && messages.length > 0) {
    feedHtml = messages.reverse().map(m => {
      if (m.role === "system") {
        return `<div class="system-msg">${escapeHtml(m.message)}</div>`;
      }
      let bubbleCls = "msg-bubble";
      let badgeHtml = "";
      let displayName = m.name || "User";
      let displayMsg = m.message || "";

      if (displayMsg.startsWith("[BOT:")) {
        const endIdx = displayMsg.indexOf("]");
        if (endIdx > 5) {
          displayName = displayMsg.slice(5, endIdx);
          displayMsg = displayMsg.slice(endIdx + 1).trim();
          badgeHtml = `<span class="badge-ai">[AI]</span>`;
        }
      } else if (m.role === "owner") {
        bubbleCls += " msg-owner";
        badgeHtml = `<span class="glow-owner">[OWNER]</span>`;
      } else if (m.role === "admin") {
        bubbleCls += " msg-admin";
        badgeHtml = `<span class="glow-admin">[ADMIN]</span>`;
      }

      let timeStr = "";
      if (m.created_at) {
        try {
          timeStr = new Date(m.created_at).toLocaleTimeString("en-US", { timeZone: userTz, hour: "2-digit", minute: "2-digit" });
        } catch (e) {
          timeStr = new Date(m.created_at).toLocaleTimeString("en-US", { timeZone: "America/Toronto", hour: "2-digit", minute: "2-digit" });
        }
      }
      const delBtn = (userRole === "admin" || userRole === "owner")
        ? `<form method="POST" action="/" style="display:inline-block;margin:0 0 0 6px;">
             <input type="hidden" name="action" value="delete">
             <input type="hidden" name="msg_id" value="${m.id}">
             <input type="hidden" name="room" value="${escapeHtml(room)}">
             <input type="hidden" name="pass" value="${escapeHtml(roomPass)}">
             <button type="submit" class="btn-delete">[Delete]</button>
           </form>`
        : "";
      return `<div class="${bubbleCls}">
        ${timeStr ? `<span class="msg-time">[${timeStr}]</span>` : ""}
        <span class="msg-user">${escapeHtml(displayName)}</span>${badgeHtml}: ${escapeHtml(displayMsg)} ${delBtn}
      </div>`;
    }).join("");
  }
  const refreshHref = room === "global"
    ? "/"
    : `/?room=${encodeURIComponent(room)}&pass=${encodeURIComponent(roomPass)}`;

  let adminPanelHtml = "";
  if (userRole === "admin" || userRole === "owner") {
    const pendRes = await fetch(`${SUPABASE_URL}/rest/v1/user_roles?is_approved=eq.false&select=email`, {
      headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${token}` }
    });
    const pendList = await pendRes.json();
    const pendHtml = (Array.isArray(pendList) && pendList.length > 0)
      ? pendList.map(u => `<form method="POST" action="/" style="margin:4px 0;">
          <input type="hidden" name="action" value="approve">
          <input type="hidden" name="target_email" value="${escapeHtml(u.email)}">
          <span>${escapeHtml(u.email)}</span> <button type="submit" class="btn-secondary" style="padding:2px 6px;">Approve</button>
        </form>`).join("")
      : "<i>None pending.</i>";

    const ownerPromoteHtml = userRole === "owner"
      ? `<form method="POST" action="/" style="margin-top:8px; border-bottom:1px dashed #000; padding-bottom:8px;">
           <input type="hidden" name="action" value="promote">
           <b>Promote User to Admin:</b>
           <input type="text" name="target_email" class="field-box" style="padding:6px;font-size:13px;" placeholder="user@chat.com" required>
           <button type="submit" class="btn-secondary" style="margin-top:4px;">Grant Admin</button>
         </form>`
      : "";

    adminPanelHtml = `<div style="border:2px dashed #000; padding:8px; background:#f5f5f5; text-align:left; margin-bottom:12px; font-size:13px;">
      <strong>ADMIN / OWNER CONTROLS</strong>
      ${ownerPromoteHtml}
      <div style="margin-top:6px;"><b>Pending Approvals:</b> ${pendHtml}</div>
      <form method="POST" action="/" style="margin-top:8px;">
        <input type="hidden" name="action" value="ban">
        <input type="text" name="target_email" class="field-box" style="padding:6px;font-size:13px;" placeholder="Ban email (user@chat.com)" required>
        <button type="submit" class="btn-logout" style="margin-top:4px;">Issue Ban</button>
      </form>
    </div>`;
  }

  return htmlResponse(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Live Chat (Kobo Lite)</title>
  <style>
    body { font-family: monospace, Courier, serif; background-color: #fff; color: #000; margin: 12px; font-size: 16px; line-height: 1.4; }
    .board-container { width: 100%; max-width: 520px; margin: 0 auto; text-align: center; }
    .board-title { font-weight: bold; font-size: 16px; border-bottom: 2px solid #000; padding-bottom: 5px; margin-bottom: 12px; text-transform: uppercase; }
    .user-status-bar { font-size: 13px; border: 2px dashed #000; padding: 8px; margin-bottom: 12px; text-align: left; }
    .btn-logout { display: inline-block; background: #000; color: #fff !important; border: 2px solid #000; padding: 6px 10px; font-family: monospace; font-weight: bold; font-size: 13px; cursor: pointer; }
    .message-feed { border: 2px solid #000; text-align: left; padding: 8px; background: #fff; margin-bottom: 12px; }
    .msg-bubble { border-bottom: 1px dashed #000; padding: 6px 4px; margin-bottom: 4px; font-size: 14px; background: #fff; color: #000; word-wrap: break-word; }
    .msg-user { font-weight: bold; text-decoration: underline; }
    .msg-time { font-size: 11px; color: #333; margin-right: 4px; }
    .msg-owner { background-color: #e6e6e6; border-left: 4px solid #000; }
    .glow-owner { font-weight: bold; background: #000; color: #fff; padding: 1px 4px; font-size: 11px; margin-left: 4px; }
    .msg-admin { border-left: 4px solid #555; background: #f4f4f4; }
    .glow-admin { font-weight: bold; border: 1px solid #000; padding: 0 3px; font-size: 11px; margin-left: 4px; }
    .badge-ai { background: #000; color: #fff; font-weight: bold; font-size: 11px; padding: 1px 4px; margin-left: 4px; }
    .system-msg { text-align: center; font-style: italic; color: #000; font-size: 13px; margin: 6px 0; padding: 5px; background: #f0f0f0; border: 1px dashed #000; }
    .btn-delete { display: inline-block; background: #fff; color: #000 !important; border: 1px solid #000; padding: 2px 5px; cursor: pointer; font-family: monospace; font-weight: bold; font-size: 12px; }
    .input-row { margin-bottom: 10px; text-align: left; }
    .field-box { width: 100%; box-sizing: border-box; padding: 10px; border: 2px solid #000; font-family: monospace; font-size: 15px; background: #fff; color: #000; }
    .btn-submit { display: block; width: 100%; text-align: center; padding: 12px 4px; background-color: #000; color: #fff !important; font-family: monospace; font-weight: bold; font-size: 15px; border: 2px solid #000; cursor: pointer; margin-top: 6px; }
    .btn-secondary { display: inline-block; padding: 6px 10px; background: #fff; color: #000 !important; border: 2px solid #000; font-family: monospace; font-weight: bold; font-size: 13px; cursor: pointer; text-decoration: none; }
    .btn-back { display: inline-block; margin-top: 12px; padding: 10px 16px; background: #fff; color: #000 !important; border: 2px solid #000; font-family: monospace; font-weight: bold; text-decoration: none; font-size: 14px; }
  </style>
</head>
<body>
  <div class="board-container">
    <div class="board-title">KOBO LITE CHAT (${escapeHtml(room)})</div>
    <div class="user-status-bar">
      <div style="margin-bottom: 6px;">Logged in as: <strong>${escapeHtml(userEmail)}</strong> (${escapeHtml(userRole)})</div>
      <form method="POST" action="/" style="display:inline-block; margin:2px 0;">
        <input type="hidden" name="action" value="logout">
        <button type="submit" class="btn-logout">Log out</button>
      </form>
      <a href="${refreshHref}" class="btn-secondary" style="margin-left:4px;">Refresh Chat</a>
      <a href="/reader-lite.html" class="btn-secondary" style="margin-left:4px;">Reader</a>
    </div>

    ${adminPanelHtml}

    <div style="margin-top: 12px; margin-bottom: 10px;">
      <button type="button" class="btn-submit" onclick="toggleKoboBox('kobo-arcade-drawer')">[ARCADE] OPEN / CLOSE ARCADE (3 GAMES)</button>
    </div>

    <div id="kobo-arcade-drawer" style="display:none; border:2px dashed #000; padding:10px; margin-bottom:15px; background:#f4f4f4; text-align:left;">
      ${await renderMafiaBox(userEmail, token, SUPABASE_URL, SUPABASE_KEY, request.headers.get("User-Agent") || "", url)}

      <div style="margin-bottom:8px;">
        <button type="button" class="btn-submit" style="padding:8px 0; font-size:13px;" onclick="toggleKoboBox('cab-mine')">Play / Hide GRID-SWEEPER (6x6)</button>
      </div>
      <div id="cab-mine" style="display:none; border:2px solid #000; background:#fff; padding:8px; margin-bottom:10px; text-align:center;">
        <button type="button" id="btn-flag-mode" class="btn-secondary" onclick="toggleFlagMode()">Tap: REVEAL</button>
        <button type="button" class="btn-logout" onclick="initMines()">New Grid</button>
        <div id="mine-status" style="font-weight:bold; font-size:13px; margin:6px 0;">Avoid 6 Bugs!</div>
        <div id="mine-board" style="display:table; margin:0 auto; border-collapse:collapse;"></div>
      </div>

      <div>
        <button type="button" class="btn-submit" style="padding:8px 0; font-size:13px;" onclick="toggleKoboBox('cab-code')">Play / Hide CODE-BREAKER (4-Digit)</button>
      </div>
      <div id="cab-code" style="display:none; border:2px solid #000; background:#fff; padding:8px; margin-top:8px; text-align:center;">
        <div style="font-size:12px;"><strong>CRACK 4-DIGIT CODE (7 Tries)</strong><br>[OK] = Right spot | [?] = Wrong spot</div>
        <div id="code-display" style="border:2px dashed #000; padding:6px; font-size:18px; font-weight:bold; margin:6px 0;">_ _ _ _</div>
        <div id="code-pad"></div>
        <div style="margin-top:6px;">
          <button type="button" class="btn-secondary" onclick="codeClear()">Clear</button>
          <button type="button" class="btn-logout" onclick="codeGuess()">Hack</button>
          <button type="button" class="btn-secondary" onclick="initCode()">Reset</button>
        </div>
        <div id="code-history" style="margin-top:6px; font-size:12px; text-align:left;"></div>
      </div>

      <div style="margin-bottom:8px;">
        <button type="button" class="btn-submit" style="padding:8px 0; font-size:13px;" onclick="window.location.href='https://' + 'koboweb-v02.thecoderboss.workers.dev/games'">More Games on Koboweb - v02</button>
      </div>
    </div>

    <div id="chat-feed" class="message-feed">${feedHtml}</div>

    <form method="POST" action="/" class="input-row">
      <input type="hidden" name="action" value="send">
      <input type="hidden" name="room" value="${escapeHtml(room)}">
      <input type="hidden" name="pass" value="${escapeHtml(roomPass)}">
      <input type="text" name="message" class="field-box" placeholder="Ask idkGPT, shadowGPT..." maxlength="200" required>
      <button type="submit" class="btn-submit">Send Message</button>
    </form>

    <div class="input-row" style="background:#f0f0f0; padding:10px; border:2px solid #000;">
      <div style="margin-bottom:6px;">Current Room: <strong>${escapeHtml(room)}</strong> <a href="/" class="btn-logout" style="text-decoration:none;margin-left:6px;">Go Global</a></div>
      <form method="GET" action="/">
        <input type="text" name="room" class="field-box" style="margin-bottom:4px;" placeholder="Private Room ID" required>
        <input type="text" name="pass" class="field-box" style="margin-bottom:4px;" placeholder="Room Passcode" required>
        <button type="submit" class="btn-secondary">Join Private Room</button>
      </form>
    </div>
</div>
<script>
function toggleKoboBox(id) {
  var el = document.getElementById(id);
  if (!el) return;
  el.style.display = (el.style.display === "none" || !el.style.display) ? "block" : "none";
  if (id === "cab-mine" && el.style.display === "block" && !window.mineReady) initMines();
  if (id === "cab-code" && el.style.display === "block" && !window.codeReady) initCode();
}
var mines = [], revealed = [], flagged = [], flagMode = false, mineOver = false;
function toggleFlagMode() { flagMode = !flagMode; document.getElementById("btn-flag-mode").innerHTML = "Tap: " + (flagMode ? "FLAG [!]" : "REVEAL"); }
function initMines() {
  window.mineReady = true; mines = []; revealed = []; flagged = []; mineOver = false;
  for (var i = 0; i < 36; i++) { mines[i] = 0; revealed[i] = 0; flagged[i] = 0; }
  var placed = 0; while (placed < 6) { var r = Math.floor(Math.random() * 36); if (!mines[r]) { mines[r] = 1; placed++; } }
  document.getElementById("mine-status").innerHTML = "Avoid 6 Bugs!"; drawMines();
}
function drawMines() {
  var b = document.getElementById("mine-board"); b.innerHTML = "";
  for (var r = 0; r < 6; r++) {
    var row = document.createElement("div"); row.style.display = "table-row";
    for (var c = 0; c < 6; c++) {
      (function(idx) {
        var cell = document.createElement("div");
        cell.style.cssText = "display:table-cell;width:38px;height:38px;border:2px solid #000;text-align:center;vertical-align:middle;font-weight:bold;background:" + (revealed[idx] ? "#fff" : "#ddd");
        if (revealed[idx]) { if (mines[idx]) cell.innerHTML = "X"; else { var n = countAdj(idx); cell.innerHTML = n ? n : "."; } }
        else if (flagged[idx]) cell.innerHTML = "!";
        cell.onclick = function() { tapMine(idx); }; row.appendChild(cell);
      })(r * 6 + c);
    }
    b.appendChild(row);
  }
}
function countAdj(idx) {
  var r = Math.floor(idx / 6), c = idx % 6, cnt = 0;
  for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) { var nr = r + dr, nc = c + dc; if (nr >= 0 && nr < 6 && nc >= 0 && nc < 6 && mines[nr * 6 + nc]) cnt++; }
  return cnt;
}
function tapMine(idx) {
  if (mineOver || revealed[idx]) return;
  if (flagMode) { flagged[idx] = !flagged[idx]; drawMines(); return; }
  if (flagged[idx]) return;
  revealed[idx] = 1;
  if (mines[idx]) { mineOver = true; for (var i = 0; i < 36; i++) if (mines[i]) revealed[i] = 1; document.getElementById("mine-status").innerHTML = "BOOM! Hit a Bug!"; }
  else { var safe = 0; for (var j = 0; j < 36; j++) if (revealed[j] && !mines[j]) safe++; if (safe === 30) { mineOver = true; document.getElementById("mine-status").innerHTML = "CLEARED!"; } }
  drawMines();
}

var secretCode = "", curGuess = "", tries = 0;
function initCode() {
  window.codeReady = true; secretCode = ""; curGuess = ""; tries = 0;
  for (var i = 0; i < 4; i++) secretCode += Math.floor(Math.random() * 10);
  document.getElementById("code-history").innerHTML = "";
  var pad = document.getElementById("code-pad"); pad.innerHTML = "";
  for (var d = 0; d <= 9; d++) {
    (function(digit) {
      var btn = document.createElement("button"); btn.type = "button"; btn.className = "btn-secondary"; btn.style.margin = "2px"; btn.innerHTML = digit;
      btn.onclick = function() { if (curGuess.length < 4) { curGuess += digit; updateCodeDisp(); } }; pad.appendChild(btn);
    })(d);
  }
  updateCodeDisp();
}
function updateCodeDisp() { var out = []; for (var i = 0; i < 4; i++) out.push(curGuess[i] || "_"); document.getElementById("code-display").innerHTML = out.join(" "); }
function codeClear() { curGuess = ""; updateCodeDisp(); }
function codeGuess() {
  if (curGuess.length < 4 || tries >= 7) return;
  tries++;
  var ok = 0, usedS = [], usedG = [], tags = [];
  for (var i = 0; i < 4; i++) {
    if (curGuess[i] === secretCode[i]) {
      ok++; usedS[i] = usedG[i] = 1;
      tags[i] = "<b>[" + curGuess[i] + ":OK]</b>";
    }
  }
  for (var a = 0; a < 4; a++) {
    if (usedG[a]) continue;
    var found = false;
    for (var b = 0; b < 4; b++) {
      if (!usedS[b] && curGuess[a] === secretCode[b]) {
        usedS[b] = 1; found = true; break;
      }
    }
    tags[a] = found ? "[" + curGuess[a] + ":?]" : "[" + curGuess[a] + ":X]";
  }
  var h = document.getElementById("code-history");
  h.innerHTML = "<div>#" + tries + ": " + tags.join(" ") + "</div>" + h.innerHTML;
  if (ok === 4) h.innerHTML = "<div><strong>ACCESS GRANTED! Code was " + secretCode + "!</strong></div>" + h.innerHTML;
  else if (tries >= 7) h.innerHTML = "<div><strong>LOCKED OUT! Code was " + secretCode + ".</strong></div>" + h.innerHTML;
  curGuess = ""; updateCodeDisp();
}
setInterval(function() {
  var xhr = new XMLHttpRequest();
  xhr.open("GET", window.location.href, true);
  xhr.onreadystatechange = function() {
    if (xhr.readyState === 4 && xhr.status === 200) {
      var doc = new DOMParser().parseFromString(xhr.responseText, "text/html");
      var fresh = doc.getElementById("chat-feed");
      var current = document.getElementById("chat-feed");
      if (fresh && current && current.innerHTML !== fresh.innerHTML) current.innerHTML = fresh.innerHTML;
    }
  };
  xhr.send();
}, 4000);
</script>
</body>
</html>`);
}

async function askRealAI(systemPrompt, userPrompt, senderName, roomId, token) {
  let history = [];
  try {
    const hRes = await fetch(
      `${SUPABASE_URL}/rest/v1/online_chat?room_id=eq.${encodeURIComponent(roomId || "global")}&role=neq.system&order=created_at.desc&limit=7`,
      { headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${token}` } }
    );
    if (hRes.ok) {
      const rows = await hRes.json();
      history = rows.slice(1).reverse().map(r => {
        const isBot = r.message && r.message.indexOf("[BOT:") === 0;
        return {
          role: isBot ? "assistant" : "user",
          text: isBot ? r.message.replace(/^\[BOT:[^\]]+\]\s*/, "") : `${r.name}: ${r.message}`
        };
      });
    }
  } catch (e) {}
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/chat-ai`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "apikey": SUPABASE_KEY, "Authorization": `Bearer ${token}` },
      body: JSON.stringify({ systemPrompt, userPrompt, senderName, history })
    });
    if (res.ok) {
      const data = await res.json();
      if (data.reply) return data.reply;
    }
  } catch (e) {}
  return null;
}

async function checkAndTriggerAI(messageText, senderName, roomId, roomPassword, token) {
  const lowerMsg = messageText.toLowerCase();
  let botConfig = null;
  for (const tag in AI_BOTS) {
    if (lowerMsg.indexOf(tag) !== -1) { botConfig = AI_BOTS[tag]; break; }
  }
  if (!botConfig) return;
  const startTime = Date.now();
  const cleanPrompt = messageText.replace(/@?(thecoderbossgpt|idkgpt|celiaseesallgpt|shadowgpt)/gi, "").trim() || "Hello";
  const replyText = (await askRealAI(botConfig.personality, cleanPrompt, senderName, roomId, token))
    || "[Signal lost — AI model could not load on this network]";
  const elapsed = Date.now() - startTime;
  if (elapsed < 2500) await new Promise(resolve => setTimeout(resolve, 2500 - elapsed));
  await fetch(`${SUPABASE_URL}/rest/v1/online_chat`, {
    method: "POST",
    headers: { "apikey": SUPABASE_KEY, "Authorization": `Bearer ${token}`, "Content-Type": "application/json", "x-chat-site": "koboweb-v02-chat" },
    body: JSON.stringify({
      name: botConfig.name,
      message: `[BOT:${botConfig.name}] ${replyText}`,
      role: "ai",
      room_id: roomId,
      room_password: roomId === "global" ? "" : roomPassword
    })
  });
}

function htmlResponse(html) {
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

function parseCookies(cookieHeader) {
  const list = {};
  cookieHeader.split(";").forEach(c => {
    const parts = c.split("=");
    if (parts.length >= 2) {
      list[parts[0].trim()] = decodeURIComponent(parts.slice(1).join("=").trim());
    }
  });
  return list;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
