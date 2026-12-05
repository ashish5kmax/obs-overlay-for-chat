(function () {
  "use strict";

  const API_URL = "http://127.0.0.1:3000";
  const params = new URLSearchParams(window.location.search);
  const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const sessionID = params.get("session") || hashParams.get("session");

  const pendingMessages = [];
  const processedRows = new WeakSet();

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
    if (row.querySelector(".gta-stars")) return;

    const nameBar = row.querySelector(".hl-name, .name-bg");
    const avatar = getAvatarWrapper(row);
    const target =
      nameBar ||
      (avatar && avatar.tagName === "IMG" && avatar.parentElement
        ? avatar.parentElement
        : avatar);

    if (!target) {
      console.warn("GTA Stars: Could not find name bar or avatar", {
        row,
        nameBar,
        avatar
      });
      return;
    }

    const stars = document.createElement("span");
    stars.className = `gta-stars gta-level-${level}`;
    stars.textContent = "★".repeat(level);
    stars.setAttribute("aria-label", `${level} GTA stars`);

    if (getComputedStyle(target).position === "static") {
      target.style.position = "relative";
    }

    target.appendChild(stars);
  }

  async function applyRank(row, userId) {
    if (processedRows.has(row)) return;
    processedRows.add(row);

    try {
      // Give the Node server time to record this chat message.
      await new Promise((resolve) => setTimeout(resolve, 1100));

      const rank = await getViewerRank(userId);
      const count = rank?.chat_count;
      if (count == null) return;

      const level = rank?.star_level
        ? Number(rank.star_level)
        : getLevel(Number(count));
      addStars(row, level);
    } catch (error) {
      processedRows.delete(row);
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
        applyRank(row, event.userId);
        pendingMessages.splice(i, 1);
      }
    }
  }

  function connectSSN() {
    if (!sessionID) {
      console.error("GTA Stars: SSN session ID not found in URL.", window.location.href);
      return;
    }

    const ws = new WebSocket(`wss://io.socialstream.ninja/join/${sessionID}/4`);

    ws.addEventListener("open", () => {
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
