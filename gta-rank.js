
(function () {
  "use strict";

  const API_URL = "http://127.0.0.1:3000";
  const params = new URLSearchParams(window.location.search);
  const sessionID = params.get("session");

  const pendingMessages = [];
  const processedRows = new WeakSet();

  function normalize(value) {
    return (value || "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function getLevel(count) {
    if (count >= 1000) return 6;
    if (count >= 500) return 5;
    if (count >= 400) return 4;
    if (count >= 100) return 3;
    if (count >= 20) return 2;
    return 1;
  }

  async function getViewerRank(userId) {
    const response = await fetch(
      `${API_URL}/rank/${encodeURIComponent(userId)}`,
      { cache: "no-store" }
    );

    if (!response.ok) {
      throw new Error(`Rank API HTTP ${response.status}`);
    }

    const result = await response.json();
    return result.rank;
  }

  function getAvatarWrapper(row) {
    return row.querySelector(
      ".hl-img, .avatar-wrapper"
    ) || row.querySelector(":scope > img.hl-profile-pic");
  }

  function addStars(row, level) {
    const avatar = getAvatarWrapper(row);
    if (!avatar || row.querySelector(".gta-stars")) return;

    const stars = document.createElement("span");
    stars.className = `gta-stars gta-level-${level}`;
    stars.textContent = "★".repeat(level);
    stars.setAttribute("aria-label", `${level} GTA stars`);

    if (getComputedStyle(avatar).position === "static") {
      avatar.style.position = "relative";
    }

    avatar.appendChild(stars);
  }

  async function applyRank(row, userId) {
    if (processedRows.has(row)) return;

    processedRows.add(row);

    try {
      // Give the Node server time to record this chat message.
      await new Promise(resolve => setTimeout(resolve, 1100));

      const rank = await getViewerRank(userId);

      if (!rank || rank.chat_count == null) return;

      const level = getLevel(Number(rank.chat_count));
      addStars(row, level);

    } catch (error) {
      processedRows.delete(row);
      console.warn("GTA rank lookup failed:", error.message);
    }
  }

  function scanMessages() {
    const rows = document.querySelectorAll(
      ".highlight-chat, .message"
    );

    for (const event of pendingMessages) {
      const row = Array.from(rows).find(candidate => {
        if (processedRows.has(candidate)) return false;

        const name = candidate.querySelector(".hl-name, .name-bg");
        const message = candidate.querySelector(".hl-message, .text");

        if (!name || !message) return false;

        return (
          normalize(name.innerText) === normalize(event.username) &&
          normalize(message.innerText) === normalize(event.message)
        );
      });

      if (row) {
        applyRank(row, event.userId);
        pendingMessages.splice(pendingMessages.indexOf(event), 1);
      }
    }
  }

  function connectSSN() {
    if (!sessionID) {
      console.error("GTA Stars: SSN session ID not found in Dock URL.");
      return;
    }

    const ws = new WebSocket(
      `wss://io.socialstream.ninja/join/${sessionID}/4`
    );

    ws.addEventListener("open", () => {
      console.log("GTA Stars: Connected to SSN!");
    });

    ws.addEventListener("message", event => {
      try {
        const data = JSON.parse(event.data);

        if (
          data.type !== "youtube" ||
          !data.userid ||
          !data.chatmessage ||
          !data.chatname
        ) return;

        pendingMessages.push({
          userId: data.userid,
          username: data.chatname,
          message: data.chatmessage
        });

        // Keep the pending queue bounded.
        while (pendingMessages.length > 100) {
          pendingMessages.shift();
        }

        scanMessages();

      } catch (error) {
        console.warn("GTA Stars: Message processing error", error);
      }
    });

    ws.addEventListener("close", () => {
      console.warn("GTA Stars: SSN disconnected. Reconnecting...");
      setTimeout(connectSSN, 5000);
    });

    ws.addEventListener("error", () => {
      console.warn("GTA Stars: WebSocket connection error.");
    });
  }

  const observer = new MutationObserver(scanMessages);

  function start() {
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });

    connectSSN();

    console.log("GTA Chat Stars initialized!");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();

// TEMPORARY GTA CONNECTION TEST
(function () {
  const panel = document.createElement("div");
  panel.id = "gta-debug-panel";
  panel.style.cssText =
    "position:fixed;top:45px;right:10px;z-index:999999;background:#111;color:#00ff66;padding:12px;font:13px Arial;line-height:1.8;border:1px solid #00ff66;";
  panel.innerHTML = "GTA DEBUG<br>Starting...";
  document.body.appendChild(panel);

  const session = new URLSearchParams(location.search).get("session");

  function update(message) {
    panel.innerHTML = "GTA DEBUG<br>" + message;
  }

  if (!session) {
    update("ERROR: Session missing");
    return;
  }

  update("Session found<br>Connecting to SSN...");

  const ws = new WebSocket(
    `wss://io.socialstream.ninja/join/${session}/4`
  );

  ws.onopen = () => update("WebSocket CONNECTED<br>Waiting for chat...");
  ws.onerror = () => update("WebSocket ERROR");
  ws.onclose = () => update("WebSocket DISCONNECTED");

  ws.onmessage = (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }

    if (data.type === "youtube" && data.userid) {
      update(
        "WebSocket CONNECTED<br>" +
        "YouTube event RECEIVED<br>" +
        "User: " + data.chatname + "<br>" +
        "Rows found: " +
        document.querySelectorAll(".highlight-chat, .message").length
      );
    }
  };
})();
