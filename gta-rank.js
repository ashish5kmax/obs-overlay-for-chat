(function () {
  "use strict";

  const API_URL = "http://127.0.0.1:3000";
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const sessionID = params.get("session") || hashParams.get("session");

  const pendingMessages = [];
  const processedRows = new WeakSet();

  const statusBox = document.createElement("div");
  statusBox.id = "gta-stars-status";
  statusBox.style.cssText =
    "position:fixed;top:8px;right:8px;z-index:999999;background:#111;color:#0f0;padding:6px 10px;font:12px Arial;border:1px solid #0f0;pointer-events:none;";
  statusBox.textContent = "GTA JS: init";

  function setStatus(text) {
    if (document.body && !statusBox.isConnected) {
      document.body.appendChild(statusBox);
    }
    statusBox.textContent = "GTA JS: " + text;
  }

  function stripHtmlToText(htmlOrText) {
    const temp = document.createElement("div");
    temp.innerHTML = htmlOrText || "";
    return temp.textContent || "";
  }

  function normalize(value) {
    return stripHtmlToText(value)
      .replace(/^@+/, "")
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
    return Array.isArray(result.rank) ? result.rank[0] : result.rank;
  }

  function getAvatarWrapper(row) {
    return (
      row.querySelector(".hl-img, .avatar-wrapper") ||
      row.querySelector(":scope > img.hl-profile-pic") ||
      row.querySelector(".hl-profile-pic, .avatar")
    );
  }

  function addStars(row, level) {
    const avatar = getAvatarWrapper(row);
    if (!avatar || row.querySelector(".gta-stars")) {
      setStatus(`no avatar/dup (L${level})`);
      console.warn("GTA Stars: Could not find avatar or stars already exist", { row, avatar });
      return;
    }

    const target =
      avatar.tagName === "IMG" && avatar.parentElement ? avatar.parentElement : avatar;

    const stars = document.createElement("span");
    stars.className = `gta-stars gta-level-${level}`;
    stars.textContent = "★".repeat(level);
    stars.setAttribute("aria-label", `${level} GTA stars`);

    if (getComputedStyle(target).position === "static") {
      target.style.position = "relative";
    }

    target.appendChild(stars);
    setStatus(`added ${level} star(s)`);
    console.log("GTA Stars: Added level", level, "to", row);
  }

  async function applyRank(row, userId) {
    if (processedRows.has(row)) return;
    processedRows.add(row);

    try {
      await new Promise((resolve) => setTimeout(resolve, 1100));

      const rank = await getViewerRank(userId);
      const count = rank?.chat_count;
      if (count == null) {
        setStatus("missing chat_count");
        console.warn("GTA Stars: Missing chat_count in rank response", rank);
        return;
      }

      const level = rank?.star_level ? Number(rank.star_level) : getLevel(Number(count));
      addStars(row, level);
    } catch (error) {
      processedRows.delete(row);
      setStatus("API err: " + error.message);
      console.warn("GTA rank lookup failed:", error.message);
    }
  }

  function scanMessages() {
    const rows = document.querySelectorAll(".highlight-chat, .message");

    for (let i = pendingMessages.length - 1; i >= 0; i--) {
      const event = pendingMessages[i];
      const row = Array.from(rows).find((candidate) => {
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
        setStatus(`matched (${rows.length} rows)`);
        applyRank(row, event.userId);
        pendingMessages.splice(i, 1);
      } else {
        setStatus(`rows:${rows.length}, no match`);
        console.debug("GTA Stars: No matching DOM row yet for", event, "Rows found:", rows.length);
      }
    }
  }

  function connectSSN() {
    if (!sessionID) {
      setStatus("missing session in URL");
      console.error("GTA Stars: SSN session ID not found in URL.", window.location.href);
      return;
    }

    setStatus("connecting WS...");
    const ws = new WebSocket(`wss://io.socialstream.ninja/join/${sessionID}/4`);

    ws.addEventListener("open", () => {
      setStatus("WS open, waiting...");
      console.log("GTA Stars: Connected to SSN!", sessionID);
    });

    ws.addEventListener("message", (event) => {
      try {
        const data = JSON.parse(event.data);

        if (
          data.type !== "youtube" ||
          !data.userid ||
          !data.chatmessage ||
          !data.chatname
        ) {
          return;
        }

        setStatus("YT event recv");
        pendingMessages.push({
          userId: data.userid,
          username: data.chatname,
          message: data.chatmessage
        });

        while (pendingMessages.length > 100) {
          pendingMessages.shift();
        }

        scanMessages();
      } catch (error) {
        setStatus("WS parse err");
        console.warn("GTA Stars: Message processing error", error);
      }
    });

    ws.addEventListener("close", () => {
      setStatus("WS closed, retry...");
      console.warn("GTA Stars: SSN disconnected. Reconnecting...");
      setTimeout(connectSSN, 5000);
    });

    ws.addEventListener("error", () => {
      setStatus("WS error");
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
