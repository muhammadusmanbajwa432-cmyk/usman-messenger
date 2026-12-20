(function () {
  const S = window.__INITIAL_STATE__ || {};
  const state = {
    user: S.user,
    token: S.token || localStorage.getItem("usman_token") || "",
    conversations: S.conversations || [],
    contacts: S.contacts || [],
    calls: S.calls || [],
    settings: S.settings || {},
    channels: S.channels || [],
    statusUpdates: S.statusUpdates || [],
    activeNav: "chats",
    activeFilter: "all",
    showArchived: false,
    searchQuery: "",
    selectedChatId: null,
    replyTo: null,
    activeCall: null,
    callMuted: false,
    callVideoOn: false,
  };

  let ws = null;
  let pc = null;
  let localStream = null;
  let remoteStream = null;
  let pendingIce = [];
  let ringInterval = null;
  let audioCtx = null;

  const $ = (id) => document.getElementById(id);

  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add("hidden"), 2800);
  }

  async function api(path, opts = {}) {
    const headers = {
      "X-Requested-With": "UsmanMessenger",
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
      ...(state.token ? { Authorization: "Bearer " + state.token } : {}),
      ...(opts.headers || {}),
    };
    const res = await fetch(path, {
      ...opts,
      headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 401) {
        window.location.reload();
      }
      throw new Error(data.error || "Request failed");
    }
    return data;
  }

  function upsertConversation(conv) {
    const idx = state.conversations.findIndex((c) => c.id === conv.id);
    if (idx >= 0) {
      state.conversations[idx] = conv;
    } else {
      state.conversations.unshift(conv);
    }
  }

  // Server labels use the server's time zone, so format in the viewer's own.
  function localTime(iso, fallback) {
    const date = new Date(iso || "");
    return Number.isNaN(date.getTime())
      ? fallback || ""
      : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }

  function getSelectedChat() {
    return state.conversations.find((c) => c.id === state.selectedChatId) || null;
  }

  // Navigation
  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeNav = btn.dataset.nav;
      document.querySelectorAll("[data-nav]").forEach((b) =>
        b.classList.toggle("active", b.dataset.nav === state.activeNav)
      );
      document.querySelectorAll(".sidebar-section").forEach((sec) =>
        sec.classList.toggle("hidden", sec.id !== "view-" + state.activeNav)
      );
      if (state.activeNav === "updates") renderUpdates();
      if (state.activeNav === "calls") renderCalls();
      if (state.activeNav === "settings") renderSettings();
    });
  });

  // Filters & Search
  document.querySelectorAll("[data-filter]").forEach((chip) => {
    chip.addEventListener("click", () => {
      state.activeFilter = chip.dataset.filter;
      state.showArchived = false;
      $("btnToggleArchived").classList.remove("active");
      document.querySelectorAll("[data-filter]").forEach((c) =>
        c.classList.toggle("active", c.dataset.filter === state.activeFilter)
      );
      renderChatList();
    });
  });

  $("btnToggleArchived").addEventListener("click", () => {
    state.showArchived = !state.showArchived;
    $("btnToggleArchived").classList.toggle("active", state.showArchived);
    renderChatList();
  });

  $("chatSearchInput").addEventListener("input", (e) => {
    state.searchQuery = e.target.value.trim().toLowerCase();
    renderChatList();
  });

  function renderChatList() {
    const totalUnread = state.conversations.reduce((sum, c) => sum + (c.unreadCount || 0), 0);
    const badge = $("navUnreadBadge");
    badge.textContent = totalUnread;
    badge.classList.toggle("hidden", totalUnread <= 0);

    const list = state.conversations.filter((c) => {
      if (state.showArchived ? !c.isArchived : c.isArchived) return false;
      if (state.activeFilter === "unread" && !(c.unreadCount > 0)) return false;
      if (state.activeFilter === "favorites" && !c.isFavorite) return false;
      if (state.activeFilter === "groups" && !c.isGroup) return false;
      if (state.searchQuery) {
        const hay = `${c.name} ${c.username || ""} ${c.lastMessageText || ""}`.toLowerCase();
        if (!hay.includes(state.searchQuery)) return false;
      }
      return true;
    });

    list.sort((a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0));

    const container = $("chatListContainer");
    if (!list.length) {
      container.innerHTML = `<div style="padding:36px 20px;text-align:center;color:var(--text-secondary);font-size:13.5px;">No matching conversations.</div>`;
      return;
    }

    container.innerHTML = list
      .map((c) => {
        const active = c.id === state.selectedChatId ? "active" : "";
        const pinIcon = c.isPinned ? `<span class="material-symbols-outlined" style="font-size:14px;color:var(--gold);">push_pin</span>` : "";
        const unread = c.unreadCount > 0 ? `<span class="unread-pill">${c.unreadCount}</span>` : "";
        const online = c.isOnline ? `<span class="online-dot"></span>` : "";
        return `
          <button class="chat-item ${active}" data-chat-id="${esc(c.id)}">
            <div class="avatar">${esc(c.initials)}${online}</div>
            <div class="chat-item-body">
              <div class="chat-item-top">
                <span class="chat-item-name">${esc(c.name)}</span>
                <span class="chat-item-time">${pinIcon} ${esc(localTime(c.messages?.at(-1)?.createdAt, c.lastMessageTime))}</span>
              </div>
              <div class="chat-item-bottom">
                <span class="chat-item-preview">${esc(c.lastMessageText || "No messages yet")}</span>
                ${unread}
              </div>
            </div>
          </button>`;
      })
      .join("");

    container.querySelectorAll("[data-chat-id]").forEach((btn) => {
      btn.addEventListener("click", () => selectChat(btn.dataset.chatId));
    });
  }

  async function selectChat(chatId) {
    state.selectedChatId = chatId;
    state.replyTo = null;
    $("replyBanner").classList.add("hidden");
    $("threadPane").classList.add("mobile-open");
    renderChatList();
    renderThread();

    const chat = getSelectedChat();
    if (chat && chat.unreadCount > 0) {
      try {
        const res = await api(`/api/conversations/${encodeURIComponent(chatId)}/read`, { method: "POST" });
        if (res.conversation) {
          upsertConversation(res.conversation);
          renderChatList();
          renderThread();
        }
      } catch {}
    }
  }

  $("btnMobileBack").addEventListener("click", () => {
    $("threadPane").classList.remove("mobile-open");
  });

  function renderMessageBody(m) {
    const att = m.attachment || {};
    if (m.kind === "photo") {
      if (att.photoDataUrl) {
        return `<img src="${esc(att.photoDataUrl)}" alt="Photo" style="max-width:260px;border-radius:10px;display:block;margin-bottom:6px;" /><div>${esc(m.text)}</div>`;
      }
      const variant = att.photoVariant || "lahore-sunset";
      return `<div class="photo-art ${esc(variant)}">${esc(att.caption || "Photo")}</div><div>${esc(m.text)}</div>`;
    }
    if (m.kind === "document") {
      return `
        <div style="display:flex;align-items:center;gap:10px;padding:8px 10px;background:rgba(255,255,255,0.05);border-radius:10px;margin-bottom:4px;">
          <span class="material-symbols-outlined" style="color:var(--gold);">description</span>
          <div>
            <div style="font-weight:600;font-size:13px;">${esc(att.fileName || "Document.pdf")}</div>
            <div style="font-size:11.5px;color:var(--text-muted);">${esc(att.fileSize || "1.2 MB")}</div>
          </div>
        </div>
        ${m.text ? `<div>${esc(m.text)}</div>` : ""}`;
    }
    if (m.kind === "voice") {
      return `
        <div style="display:flex;align-items:center;gap:10px;">
          <span class="material-symbols-outlined" style="color:var(--gold);">graphic_eq</span>
          <span style="font-size:13px;">Voice note (${att.durationSeconds || 8}s)</span>
        </div>`;
    }
    if (m.kind === "order") {
      return `
        <div style="border:1px solid var(--border-gold);border-radius:10px;padding:8px 10px;">
          <div style="font-weight:700;color:var(--gold);font-size:12.5px;">Order ${esc(att.orderNumber || "#UM-1042")}</div>
          <div style="font-size:13px;margin-top:2px;">${esc(att.orderItems || m.text)}</div>
          <div style="font-size:11.5px;color:var(--text-secondary);margin-top:2px;">Status: ${esc(att.orderStatus || "Confirmed")}</div>
        </div>`;
    }
    return `<div>${esc(m.text)}</div>`;
  }

  function renderThread() {
    const chat = getSelectedChat();
    if (!chat) {
      $("threadEmpty").classList.remove("hidden");
      $("threadActive").classList.add("hidden");
      return;
    }
    $("threadEmpty").classList.add("hidden");
    $("threadActive").classList.remove("hidden");

    $("threadAvatar").textContent = chat.initials || "UM";
    $("threadName").textContent = chat.name;
    $("threadSubtitle").textContent = chat.isGroup
      ? `${chat.membersCount || chat.participantIds.length} members`
      : chat.isOnline
      ? "Online"
      : chat.lastSeen
      ? `Last seen ${chat.lastSeen}`
      : chat.username || chat.phone || "";

    $("btnAudioCall").classList.toggle("hidden", !!chat.isGroup || !chat.peerUserId);
    $("btnVideoCall").classList.toggle("hidden", !!chat.isGroup || !chat.peerUserId);

    const box = $("threadMessages");
    const e2eeHtml = `
      <div class="e2ee-pill" id="pillE2ee">
        <span class="material-symbols-outlined" style="font-size:15px;">lock</span>
        Messages and calls are end-to-end encrypted. Tap to verify.
      </div>`;

    const msgsHtml = (chat.messages || [])
      .map((m) => {
        const cls = m.isMe ? "me" : "them";
        const sender = !m.isMe && chat.isGroup ? `<div class="msg-sender">${esc(m.senderName)}</div>` : "";
        const reply = m.replyTo
          ? `<div class="msg-reply-box"><strong>${esc(m.replyTo.senderName)}</strong><div>${esc(m.replyTo.snippet)}</div></div>`
          : "";
        const tick = m.isMe
          ? `<span class="material-symbols-outlined" style="font-size:14px;color:${m.status === "read" ? "var(--gold)" : "var(--text-muted)"};">${m.status === "sent" ? "check" : "done_all"}</span>`
          : "";
        const star = m.starred ? `<span class="material-symbols-outlined" style="font-size:13px;color:var(--gold);">star</span>` : "";
        const reactions = (m.reactions || []).length
          ? `<div class="reaction-strip">${m.reactions.map((r) => `<span class="reaction-pill">${esc(r)}</span>`).join("")}</div>`
          : "";

        return `
          <div class="msg-row ${cls}">
            <div class="msg-bubble">
              ${sender}
              ${reply}
              ${renderMessageBody(m)}
              <div class="msg-meta">${star}<span>${esc(localTime(m.createdAt, m.timestamp))}</span>${tick}</div>
            </div>
            ${reactions}
            <div class="msg-actions">
              <button class="msg-action-btn" data-reply="${esc(m.id)}" title="Reply">↩</button>
              <button class="msg-action-btn" data-react="${esc(m.id)}" data-emoji="❤️">❤️</button>
              <button class="msg-action-btn" data-react="${esc(m.id)}" data-emoji="👍">👍</button>
              <button class="msg-action-btn" data-star="${esc(m.id)}" title="Star">★</button>
            </div>
          </div>`;
      })
      .join("");

    box.innerHTML = e2eeHtml + msgsHtml;
    box.scrollTop = box.scrollHeight;

    $("pillE2ee").addEventListener("click", openE2eeModal);
    box.querySelectorAll("[data-reply]").forEach((b) =>
      b.addEventListener("click", () => {
        const msg = chat.messages.find((x) => x.id === b.dataset.reply);
        if (!msg) return;
        state.replyTo = { id: msg.id, senderName: msg.senderName, snippet: msg.text || msg.kind };
        $("replyBannerAuthor").textContent = "Replying to " + msg.senderName;
        $("replyBannerSnippet").textContent = msg.text || msg.kind;
        $("replyBanner").classList.remove("hidden");
        $("composerInput").focus();
      })
    );
    box.querySelectorAll("[data-react]").forEach((b) =>
      b.addEventListener("click", async () => {
        try {
          const res = await api(`/api/messages/${encodeURIComponent(b.dataset.react)}/react`, {
            method: "POST",
            body: { emoji: b.dataset.emoji },
          });
          if (res.conversation) {
            upsertConversation(res.conversation);
            renderThread();
          }
        } catch (err) {
          showToast(err.message);
        }
      })
    );
    box.querySelectorAll("[data-star]").forEach((b) =>
      b.addEventListener("click", async () => {
        try {
          const res = await api(`/api/messages/${encodeURIComponent(b.dataset.star)}/star`, { method: "POST" });
          if (res.conversation) {
            upsertConversation(res.conversation);
            renderThread();
          }
        } catch (err) {
          showToast(err.message);
        }
      })
    );
  }

  $("btnCancelReply").addEventListener("click", () => {
    state.replyTo = null;
    $("replyBanner").classList.add("hidden");
  });

  // Send message
  async function sendPayload(payload) {
    const chat = getSelectedChat();
    if (!chat) return;
    try {
      const res = await api(`/api/conversations/${encodeURIComponent(chat.id)}/messages`, {
        method: "POST",
        body: { ...payload, replyTo: state.replyTo || undefined },
      });
      state.replyTo = null;
      $("replyBanner").classList.add("hidden");
      if (res.conversation) {
        upsertConversation(res.conversation);
        renderChatList();
        renderThread();
      }
    } catch (err) {
      showToast(err.message);
    }
  }

  $("composerForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("composerInput");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    await sendPayload({ kind: "text", text });
  });

  // Modals helper
  function openModal(title, html) {
    $("modalTitle").textContent = title;
    $("modalBody").innerHTML = html;
    $("modalBackdrop").classList.remove("hidden");
  }
  function closeModal() {
    $("modalBackdrop").classList.add("hidden");
    $("modalBody").innerHTML = "";
  }
  $("btnCloseModal").addEventListener("click", closeModal);
  $("modalBackdrop").addEventListener("click", (e) => {
    if (e.target === $("modalBackdrop")) closeModal();
  });

  // Attach menu
  $("btnAttachMenu").addEventListener("click", () => {
    if (!getSelectedChat()) return;
    openModal(
      "Send Attachment",
      `
      <div style="display:grid;gap:10px;">
        <button class="btn btn-ghost" id="attPhotoPreset">Send Scenic Photo (Lahore Sunset)</button>
        <button class="btn btn-ghost" id="attDoc">Send Sample PDF Document</button>
        <button class="btn btn-ghost" id="attVoice">Send Voice Note (8s)</button>
        <button class="btn btn-ghost" id="attOrder">Send Order Card (#UM-1042)</button>
      </div>`
    );
    $("attPhotoPreset").addEventListener("click", async () => {
      closeModal();
      await sendPayload({ kind: "photo", text: "Evening view in Lahore", attachment: { photoVariant: "lahore-sunset", caption: "Lahore Sunset" } });
    });
    $("attDoc").addEventListener("click", async () => {
      closeModal();
      await sendPayload({ kind: "document", text: "Project Specification", attachment: { fileName: "Usman-Spec.pdf", fileSize: "1.4 MB" } });
    });
    $("attVoice").addEventListener("click", async () => {
      closeModal();
      await sendPayload({ kind: "voice", text: "Voice note", attachment: { durationSeconds: 8 } });
    });
    $("attOrder").addEventListener("click", async () => {
      closeModal();
      await sendPayload({ kind: "order", text: "2x Artisan Chai Box", attachment: { orderNumber: "#UM-1042", orderItems: "2x Artisan Chai Box", orderStatus: "Confirmed" } });
    });
  });

  // Chat options modal
  $("btnChatActions").addEventListener("click", () => {
    const chat = getSelectedChat();
    if (!chat) return;
    openModal(
      chat.name,
      `
      <div style="display:grid;gap:10px;">
        <button class="btn btn-ghost" data-flag="isPinned">${chat.isPinned ? "Unpin Chat" : "Pin Chat"}</button>
        <button class="btn btn-ghost" data-flag="isFavorite">${chat.isFavorite ? "Remove from Favorites" : "Add to Favorites"}</button>
        <button class="btn btn-ghost" data-flag="isMuted">${chat.isMuted ? "Unmute Notifications" : "Mute Notifications"}</button>
        <button class="btn btn-ghost" data-flag="isArchived">${chat.isArchived ? "Unarchive Chat" : "Archive Chat"}</button>
        <button class="btn btn-ghost" id="btnMarkUnread">Mark as Unread</button>
      </div>`
    );
    $("modalBody").querySelectorAll("[data-flag]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const flag = btn.dataset.flag;
        try {
          const res = await api(`/api/conversations/${encodeURIComponent(chat.id)}`, {
            method: "PATCH",
            body: { [flag]: !chat[flag] },
          });
          if (res.conversation) upsertConversation(res.conversation);
          closeModal();
          renderChatList();
          renderThread();
        } catch (err) {
          showToast(err.message);
        }
      });
    });
    $("btnMarkUnread").addEventListener("click", async () => {
      try {
        const res = await api(`/api/conversations/${encodeURIComponent(chat.id)}/unread`, { method: "POST" });
        if (res.conversation) upsertConversation(res.conversation);
        closeModal();
        renderChatList();
      } catch (err) {
        showToast(err.message);
      }
    });
  });

  // E2EE Modal
  function openE2eeModal() {
    const chat = getSelectedChat();
    if (!chat) return;
    openModal(
      "End-to-End Encryption",
      `
      <p style="font-size:13.5px;color:var(--text-secondary);margin-top:0;">
        Verify this safety number with <strong>${esc(chat.name)}</strong> to confirm your chat is private.
      </p>
      <div class="mono" style="background:var(--bg-base);border:1px solid var(--border-gold);border-radius:14px;padding:16px;text-align:center;font-size:16px;letter-spacing:2px;color:var(--gold);">
        ${esc(chat.safetyNumber || "48219 73041 99204 11852")}
      </div>`
    );
  }
  $("btnE2eeModal").addEventListener("click", openE2eeModal);

  // QR Modal
  $("btnOpenQr").addEventListener("click", () => {
    openModal(
      "Your Usman Messenger Profile",
      `
      <div style="text-align:center;">
        <div class="avatar lg" style="margin:0 auto 12px;">${esc(state.user.initials)}</div>
        <div style="font-weight:700;font-size:18px;">${esc(state.user.displayName)}</div>
        <div class="mono" style="color:var(--gold);margin-top:4px;">${esc(state.user.username)}</div>
        <div style="font-size:13px;color:var(--text-secondary);margin-top:4px;">${esc(state.user.phone)}</div>
        <div style="margin-top:16px;padding:14px;background:var(--bg-base);border-radius:14px;border:1px solid var(--border-subtle);font-size:12.5px;color:var(--text-secondary);">
          Share your <strong>${esc(state.user.username)}</strong> handle so friends can find and message you instantly.
        </div>
      </div>`
    );
  });

  // New Chat / Save Contact / New Group Modal
  $("btnNewChat").addEventListener("click", () => openNewChatModal("contacts"));

  function openNewChatModal(tab) {
    openModal(
      "New Conversation",
      `
      <div class="segmented">
        <button class="segmented-btn ${tab === "contacts" ? "active" : ""}" id="ncTabContacts">Find / Contacts</button>
        <button class="segmented-btn ${tab === "save" ? "active" : ""}" id="ncTabSave">Save Contact</button>
      </div>
      <div id="ncBody"></div>`
    );
    $("ncTabContacts").addEventListener("click", () => openNewChatModal("contacts"));
    $("ncTabSave").addEventListener("click", () => openNewChatModal("save"));

    const body = $("ncBody");
    if (tab === "contacts") {
      body.innerHTML = `
        <div class="field-group">
          <input class="input" id="userSearchInput" placeholder="Search registered users by @username or name..." />
        </div>
        <div id="userSearchResults" style="display:grid;gap:8px;max-height:300px;overflow-y:auto;"></div>`;

      const renderResults = (users) => {
        const box = $("userSearchResults");
        if (!users.length) {
          box.innerHTML = `<div style="color:var(--text-secondary);font-size:13px;padding:12px 0;">Type to search registered users or save a new contact.</div>`;
          return;
        }
        box.innerHTML = users
          .map(
            (u) => `
            <button class="chat-item" data-start-user="${esc(u.id)}">
              <div class="avatar sm">${esc(u.initials)}</div>
              <div class="chat-item-body">
                <div class="chat-item-name">${esc(u.displayName)}</div>
                <div class="chat-item-preview">${esc(u.username)} · ${esc(u.phone)}</div>
              </div>
            </button>`
          )
          .join("");
        box.querySelectorAll("[data-start-user]").forEach((btn) => {
          btn.addEventListener("click", async () => {
            try {
              const res = await api("/api/conversations", {
                method: "POST",
                body: { peerUserId: btn.dataset.startUser },
              });
              if (res.conversation) {
                upsertConversation(res.conversation);
                closeModal();
                selectChat(res.conversation.id);
              }
            } catch (err) {
              showToast(err.message);
            }
          });
        });
      };

      const registeredContacts = state.contacts
        .filter((c) => c.isRegistered && c.registeredUserId)
        .map((c) => ({
          id: c.registeredUserId,
          displayName: c.name,
          username: c.registeredUsername || c.username,
          phone: c.phone,
          initials: c.initials,
        }));
      renderResults(registeredContacts);

      let t = null;
      $("userSearchInput").addEventListener("input", (e) => {
        clearTimeout(t);
        const q = e.target.value.trim();
        if (!q) return renderResults(registeredContacts);
        t = setTimeout(async () => {
          try {
            const res = await api("/api/users/search?q=" + encodeURIComponent(q));
            renderResults(res.users || []);
          } catch {}
        }, 220);
      });
    } else {
      body.innerHTML = `
        <form id="saveContactForm">
          <div class="field-group">
            <label class="field-label">Name</label>
            <input class="input" id="scName" required placeholder="Ali Raza" />
          </div>
          <div class="field-group">
            <label class="field-label">Phone</label>
            <input class="input" id="scPhone" required placeholder="+92 300 1234567" />
          </div>
          <div class="field-group">
            <label class="field-label">@username (optional)</label>
            <input class="input" id="scUsername" placeholder="@ali.raza" />
          </div>
          <button type="submit" class="btn btn-primary btn-full">Save Contact</button>
        </form>`;
      $("saveContactForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          const res = await api("/api/contacts", {
            method: "POST",
            body: {
              name: $("scName").value.trim(),
              phone: $("scPhone").value.trim(),
              username: $("scUsername").value.trim(),
            },
          });
          if (res.contact) state.contacts.unshift(res.contact);
          if (res.conversations) state.conversations = res.conversations;
          closeModal();
          renderChatList();
          showToast("Contact saved");
        } catch (err) {
          showToast(err.message);
        }
      });
    }
  }

  // Mark all read
  $("btnMarkAllRead").addEventListener("click", async () => {
    try {
      const res = await api("/api/conversations/mark-all-read", { method: "POST" });
      if (res.conversations) {
        state.conversations = res.conversations;
        renderChatList();
        renderThread();
        showToast("All chats marked as read");
      }
    } catch (err) {
      showToast(err.message);
    }
  });

  // Camera / Status shortcut
  $("btnOpenCamera").addEventListener("click", () => openAddStatusModal());
  $("btnAddStatus").addEventListener("click", () => openAddStatusModal());

  function openAddStatusModal() {
    openModal(
      "Post Status Update",
      `
      <form id="statusForm">
        <div class="field-group">
          <label class="field-label">Caption</label>
          <input class="input" id="statusCaption" required placeholder="What's on your mind?" />
        </div>
        <button type="submit" class="btn btn-primary btn-full">Share Status</button>
      </form>`
    );
    $("statusForm").addEventListener("submit", (e) => {
      e.preventDefault();
      state.statusUpdates.unshift({
        id: "st-" + Date.now(),
        name: state.user.displayName,
        initials: state.user.initials,
        time: "Just now",
        caption: $("statusCaption").value.trim(),
        variant: "chai-table",
        viewed: false,
      });
      closeModal();
      if (state.activeNav === "updates") renderUpdates();
      showToast("Status update posted");
    });
  }

  // Updates View
  function renderUpdates() {
    const box = $("updatesContainer");
    const statusHtml = state.statusUpdates
      .map(
        (s) => `
        <button class="chat-item" data-story="${esc(s.id)}">
          <div class="avatar" style="${s.viewed ? "" : "border-width:2px;border-color:var(--gold);"}">${esc(s.initials)}</div>
          <div class="chat-item-body">
            <div class="chat-item-name">${esc(s.name)}</div>
            <div class="chat-item-preview">${esc(s.time)} — ${esc(s.caption)}</div>
          </div>
        </button>`
      )
      .join("");

    const channelsHtml = state.channels
      .map(
        (ch) => `
        <div class="section-card">
          <div class="row-between">
            <div style="display:flex;align-items:center;gap:10px;">
              <div class="avatar sm">${esc(ch.initials)}</div>
              <div>
                <div style="font-weight:700;font-size:14px;">${esc(ch.name)}</div>
                <div style="font-size:12px;color:var(--text-secondary);">${esc(ch.followers)}</div>
              </div>
            </div>
            <button class="chip ${ch.followed ? "active" : ""}" data-follow="${esc(ch.id)}">${ch.followed ? "Following" : "Follow"}</button>
          </div>
          <div style="font-size:13px;color:var(--text-secondary);margin-top:8px;">${esc(ch.latestPost)}</div>
        </div>`
      )
      .join("");

    box.innerHTML = `<div style="padding:8px 12px;font-size:12px;font-weight:700;color:var(--gold);">STATUS</div>${statusHtml}<div style="padding:14px 12px 4px;font-size:12px;font-weight:700;color:var(--gold);">CHANNELS</div>${channelsHtml}`;

    box.querySelectorAll("[data-story]").forEach((b) =>
      b.addEventListener("click", () => {
        const st = state.statusUpdates.find((x) => x.id === b.dataset.story);
        if (!st) return;
        st.viewed = true;
        openModal(
          st.name,
          `<div class="photo-art ${esc(st.variant)}" style="width:100%;height:220px;">${esc(st.time)}</div><p style="margin-bottom:0;">${esc(st.caption)}</p>`
        );
        renderUpdates();
      })
    );
    box.querySelectorAll("[data-follow]").forEach((b) =>
      b.addEventListener("click", () => {
        const ch = state.channels.find((x) => x.id === b.dataset.follow);
        if (ch) {
          ch.followed = !ch.followed;
          renderUpdates();
        }
      })
    );
  }

  // Calls View
  function renderCalls() {
    const box = $("callsContainer");
    if (!state.calls.length) {
      box.innerHTML = `<div style="padding:36px 20px;text-align:center;color:var(--text-secondary);font-size:13.5px;">No recent calls yet.</div>`;
      return;
    }
    box.innerHTML = state.calls
      .map(
        (c) => `
        <div class="chat-item">
          <div class="avatar sm">${esc(c.peerInitials || "UM")}</div>
          <div class="chat-item-body">
            <div class="chat-item-name">${esc(c.peerName || "Unknown")}</div>
            <div class="chat-item-preview">${esc(c.direction)} ${esc(c.callType)} · ${esc(c.status)} · ${esc(c.timestamp || "")}</div>
          </div>
          <button class="icon-btn gold" data-redial="${esc(c.peerUserId)}" data-type="${esc(c.callType)}">
            <span class="material-symbols-outlined">${c.callType === "video" ? "videocam" : "call"}</span>
          </button>
        </div>`
      )
      .join("");

    box.querySelectorAll("[data-redial]").forEach((b) =>
      b.addEventListener("click", () => initiateCall(b.dataset.redial, b.dataset.type))
    );
  }

  $("btnClearCalls").addEventListener("click", async () => {
    try {
      await api("/api/calls", { method: "DELETE" });
      state.calls = [];
      renderCalls();
      showToast("Call log cleared");
    } catch (err) {
      showToast(err.message);
    }
  });

  // Settings View
  function renderSettings() {
    const s = state.settings;
    $("settingsContainer").innerHTML = `
      <div class="section-card">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:14px;">
          <div class="avatar lg">${esc(state.user.initials)}</div>
          <div>
            <div style="font-weight:700;font-size:16px;">${esc(state.user.displayName)}</div>
            <div class="mono" style="font-size:12.5px;color:var(--gold);">${esc(state.user.username)}</div>
            <div style="font-size:12px;color:var(--text-secondary);">${esc(state.user.phone)}</div>
          </div>
        </div>
        <form id="profileSettingsForm">
          <div class="field-group">
            <label class="field-label">Display Name</label>
            <input class="input" id="setDisplayName" value="${esc(state.user.displayName)}" />
          </div>
          <div class="field-group">
            <label class="field-label">About</label>
            <input class="input" id="setAbout" value="${esc(state.user.about || "")}" />
          </div>
          <button type="submit" class="btn btn-primary btn-full">Save Profile</button>
        </form>
      </div>

      <div class="section-card">
        <div class="row-between" style="margin-bottom:12px;">
          <div>
            <div style="font-weight:600;font-size:14px;">Read Receipts</div>
            <div style="font-size:12px;color:var(--text-secondary);">Show gold checkmarks when read</div>
          </div>
          <button class="toggle-switch ${s.readReceipts ? "on" : ""}" data-toggle="readReceipts"></button>
        </div>
        <div class="row-between">
          <div>
            <div style="font-weight:600;font-size:14px;">Message Tones</div>
            <div style="font-size:12px;color:var(--text-secondary);">Play subtle alert on new messages</div>
          </div>
          <button class="toggle-switch ${s.messageTones ? "on" : ""}" data-toggle="messageTones"></button>
        </div>
      </div>

      <div class="section-card">
        <button id="btnSignOut" class="btn btn-danger btn-full">Sign Out</button>
      </div>`;

    $("profileSettingsForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const res = await api("/api/settings", {
          method: "PATCH",
          body: {
            displayName: $("setDisplayName").value.trim(),
            about: $("setAbout").value.trim(),
          },
        });
        if (res.user) state.user = res.user;
        if (res.settings) state.settings = res.settings;
        renderSettings();
        showToast("Profile updated");
      } catch (err) {
        showToast(err.message);
      }
    });

    $("settingsContainer").querySelectorAll("[data-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const key = btn.dataset.toggle;
        try {
          const res = await api("/api/settings", {
            method: "PATCH",
            body: { [key]: !state.settings[key] },
          });
          if (res.settings) state.settings = res.settings;
          renderSettings();
        } catch (err) {
          showToast(err.message);
        }
      });
    });

    $("btnSignOut").addEventListener("click", async () => {
      try {
        await api("/api/auth/logout", { method: "POST" });
      } catch {}
      localStorage.removeItem("usman_token");
      window.location.href = "/";
    });
  }

  // WebRTC & Calls
  function startRingtone() {
    stopRingtone();
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const beep = () => {
        if (!audioCtx) return;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.value = 440;
        gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.35);
      };
      beep();
      ringInterval = setInterval(beep, 1800);
    } catch {}
  }

  function stopRingtone() {
    if (ringInterval) clearInterval(ringInterval);
    ringInterval = null;
  }

  function cleanupCall() {
    stopRingtone();
    if (pc) {
      pc.close();
      pc = null;
    }
    if (localStream) {
      localStream.getTracks().forEach((t) => t.stop());
      localStream = null;
    }
    remoteStream = null;
    pendingIce = [];
    state.activeCall = null;
    $("callOverlay").classList.add("hidden");
    $("remoteVideo").srcObject = null;
    $("localVideo").srcObject = null;
  }

  function renderCallOverlay() {
    const c = state.activeCall;
    if (!c) return $("callOverlay").classList.add("hidden");
    $("callOverlay").classList.remove("hidden");
    $("callPeerName").textContent = c.peerName || "Call";
    $("callAudioAvatar").textContent = c.peerInitials || "UM";
    $("callStatusText").textContent =
      c.status === "incoming"
        ? `Incoming ${c.callType} call...`
        : c.status === "ringing"
        ? "Ringing..."
        : "Connected";
    $("btnCallAccept").classList.toggle("hidden", c.status !== "incoming");
    const isVideo = c.callType === "video" && c.status === "connected";
    $("remoteVideo").classList.toggle("hidden", !isVideo);
    $("localVideo").classList.toggle("hidden", !isVideo);
    $("callAudioAvatar").classList.toggle("hidden", isVideo);
  }

  async function setupPeerConnection(callId, callType) {
    pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
    remoteStream = new MediaStream();
    $("remoteVideo").srcObject = remoteStream;
    pc.ontrack = (e) => e.streams[0]?.getTracks().forEach((t) => remoteStream.addTrack(t));
    pc.onicecandidate = (e) => {
      if (e.candidate && ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "webrtc:ice", callId, candidate: e.candidate }));
      }
    };
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: callType === "video" });
      localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
      $("localVideo").srcObject = localStream;
    } catch {
      showToast("Microphone/camera access unavailable");
    }
  }

  function initiateCall(targetUserId, callType, conversationId) {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return showToast("Connecting to call server...");
    }
    ws.send(JSON.stringify({ type: "call:initiate", targetUserId, callType, conversationId }));
  }

  $("btnAudioCall").addEventListener("click", () => {
    const chat = getSelectedChat();
    if (chat?.peerUserId) initiateCall(chat.peerUserId, "audio", chat.id);
  });
  $("btnVideoCall").addEventListener("click", () => {
    const chat = getSelectedChat();
    if (chat?.peerUserId) initiateCall(chat.peerUserId, "video", chat.id);
  });

  $("btnCallAccept").addEventListener("click", () => {
    if (!state.activeCall) return;
    stopRingtone();
    ws?.send(JSON.stringify({ type: "call:accept", callId: state.activeCall.callId }));
  });

  $("btnCallEnd").addEventListener("click", () => {
    if (!state.activeCall) return cleanupCall();
    const type = state.activeCall.status === "incoming" ? "call:reject" : "call:end";
    ws?.send(JSON.stringify({ type, callId: state.activeCall.callId }));
    cleanupCall();
  });

  $("btnCallMute").addEventListener("click", () => {
    state.callMuted = !state.callMuted;
    localStream?.getAudioTracks().forEach((t) => (t.enabled = !state.callMuted));
    $("btnCallMute").innerHTML = `<span class="material-symbols-outlined">${state.callMuted ? "mic_off" : "mic"}</span>`;
  });

  $("btnCallVideoToggle").addEventListener("click", () => {
    state.callVideoOn = !state.callVideoOn;
    localStream?.getVideoTracks().forEach((t) => (t.enabled = state.callVideoOn));
  });

  async function markRead(chatId) {
    const res = await api(`/api/conversations/${encodeURIComponent(chatId)}/read`, { method: "POST" });
    if (!res.conversation) return;
    upsertConversation(res.conversation);
    renderChatList();
  }

  // Reload anything that arrived while the live connection was down.
  async function resync() {
    try {
      const data = await api("/api/bootstrap");
      const before = JSON.stringify(getSelectedChat());
      // A live message may have arrived while this response was on its way.
      const local = new Map(state.conversations.map((c) => [c.id, c]));
      state.conversations = (data.conversations || []).map((c) => {
        const current = local.get(c.id);
        return current && current.messages.length > c.messages.length ? current : c;
      });
      state.contacts = data.contacts || [];
      state.calls = data.calls || [];
      renderChatList();
      if (state.activeNav === "calls") renderCalls();
      const chat = getSelectedChat();
      if (JSON.stringify(chat) === before) return;
      renderThread();
      if (chat?.unreadCount > 0) {
        await markRead(chat.id);
      }
    } catch {
      showToast("Could not refresh messages. Retrying when reconnected.");
    }
  }

  // WebSocket Connection
  function connectWs() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    ws = new WebSocket(`${proto}//${window.location.host}/ws`);
    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "auth", token: state.token }));
    };
    ws.onmessage = async (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === "auth:ok" || msg.type === "resync") {
        await resync();
      } else if (msg.type === "auth:error") {
        window.location.reload();
      } else if (msg.type === "message:new" && msg.conversation) {
        upsertConversation(msg.conversation);
        renderChatList();
        if (state.selectedChatId === msg.conversationId) {
          renderThread();
          markRead(msg.conversationId).catch(() => {});
        } else {
          ws.send(JSON.stringify({ type: "message:ack", messageId: msg.messageId }));
        }
      } else if (msg.type === "conversation:updated" && msg.conversation) {
        upsertConversation(msg.conversation);
        renderChatList();
        if (state.selectedChatId === msg.conversation.id) renderThread();
      } else if (msg.type === "user:presence") {
        state.conversations.forEach((c) => {
          if (c.peerUserId === msg.userId) {
            c.isOnline = msg.isOnline;
            if (msg.lastSeen) c.lastSeen = msg.lastSeen;
          }
        });
        renderChatList();
        renderThread();
      } else if (msg.type === "calls:updated") {
        state.calls = msg.calls || [];
        if (state.activeNav === "calls") renderCalls();
      } else if (msg.type === "call:ringing") {
        state.activeCall = {
          callId: msg.callId,
          callType: msg.callType,
          status: "ringing",
          isCaller: true,
          peerName: msg.callee?.displayName,
          peerInitials: msg.callee?.initials,
        };
        startRingtone();
        renderCallOverlay();
      } else if (msg.type === "call:incoming") {
        state.activeCall = {
          callId: msg.callId,
          callType: msg.callType,
          status: "incoming",
          isCaller: false,
          peerName: msg.caller?.displayName,
          peerInitials: msg.caller?.initials,
        };
        startRingtone();
        renderCallOverlay();
      } else if (msg.type === "call:accepted" && state.activeCall) {
        stopRingtone();
        state.activeCall.status = "connected";
        renderCallOverlay();
        await setupPeerConnection(state.activeCall.callId, state.activeCall.callType);
        if (state.activeCall.isCaller && pc) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          ws.send(JSON.stringify({ type: "webrtc:offer", callId: state.activeCall.callId, sdp: offer }));
        }
      } else if (msg.type === "webrtc:offer" && pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        for (const c of pendingIce) await pc.addIceCandidate(new RTCIceCandidate(c));
        pendingIce = [];
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        ws.send(JSON.stringify({ type: "webrtc:answer", callId: msg.callId, sdp: ans }));
      } else if (msg.type === "webrtc:answer" && pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        for (const c of pendingIce) await pc.addIceCandidate(new RTCIceCandidate(c));
        pendingIce = [];
      } else if (msg.type === "webrtc:ice" && msg.candidate) {
        if (pc?.remoteDescription) {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } else {
          pendingIce.push(msg.candidate);
        }
      } else if (msg.type === "call:ended" || msg.type === "call:rejected" || msg.type === "call:missed") {
        if (msg.message) showToast(msg.message);
        cleanupCall();
      } else if (msg.type === "call:error") {
        showToast(msg.error || "Call error");
        cleanupCall();
      }
    };
    ws.onclose = () => {
      setTimeout(connectWs, 2500);
    };
  }

  // Init
  renderChatList();
  connectWs();
})();
