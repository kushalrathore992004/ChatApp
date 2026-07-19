/**
 * Main chat application script.
 * Handles: auth guard, socket connection, contact/group rendering,
 * connection requests (LinkedIn-style), real-time messaging (text + media),
 * typing indicators, seen status, notifications, emoji picker, message search,
 * profile editing, and group creation.
 */

(() => {
  // ---------- Auth guard ----------
  if (!AuthStore.isLoggedIn()) {
    window.location.href = 'login.html';
    return;
  }

  const me = AuthStore.getUser();

  // ---------- State ----------
  let socket = null;
  let users = [];
  let groups = [];
  let incomingRequests = [];
  let outgoingRequests = [];
  let onlineUserIds = new Set();
  let currentChat = null; // { type: 'user'|'group', id, name, avatar }
  let messagesCache = {}; // key: `user:<id>` or `group:<id>` -> array of messages
  let typingTimeout = null;
  let isTyping = false;
  let unreadCounts = {}; // key -> count
  let notifCount = 0;
  let activeTab = 'chats';
  let pendingAttachment = null; // { url, mimeType, size, originalName, messageType } staged before send

  // ---------- DOM references ----------
  const contactList = document.getElementById('contactList');
  const searchInput = document.getElementById('searchInput');
  const noChatSelected = document.getElementById('noChatSelected');
  const activeChatEl = document.getElementById('activeChat');
  const chatAvatar = document.getElementById('chatAvatar');
  const chatName = document.getElementById('chatName');
  const chatSubtext = document.getElementById('chatSubtext');
  const messagesContainer = document.getElementById('messagesContainer');
  const messageInput = document.getElementById('messageInput');
  const sendBtn = document.getElementById('sendBtn');
  const emojiBtn = document.getElementById('emojiBtn');
  const emojiPicker = document.getElementById('emojiPicker');
  const themeToggle = document.getElementById('themeToggle');
  const logoutBtn = document.getElementById('logoutBtn');
  const profileBtn = document.getElementById('profileBtn');
  const notifBtn = document.getElementById('notifBtn');
  const notifBadge = document.getElementById('notifBadge');
  const newGroupBtn = document.getElementById('newGroupBtn');
  const backBtn = document.getElementById('backBtn');
  const appRoot = document.getElementById('appRoot');
  const chatSearchBtn = document.getElementById('chatSearchBtn');
  const attachBtn = document.getElementById('attachBtn');
  const attachFileInput = document.getElementById('attachFileInput');
  const attachmentPreviewBar = document.getElementById('attachmentPreviewBar');
  const requestsBadge = document.getElementById('requestsBadge');

  // ---------- Theme toggle icon sync ----------
  themeToggle.textContent = document.body.classList.contains('dark') ? '☀️' : '🌙';
  themeToggle.addEventListener('click', () => {
    ThemeManager.toggle();
    themeToggle.textContent = document.body.classList.contains('dark') ? '☀️' : '🌙';
  });

  // ==========================================================
  // SOCKET.IO CONNECTION
  // ==========================================================
  function initSocket() {
    socket = io({ auth: { token: AuthStore.getToken() } });

    socket.on('connect_error', (err) => {
      console.error('Socket connection error:', err.message);
      if (err.message.includes('Authentication')) {
        showToast('Session expired. Please log in again.', 'error');
        AuthStore.clear();
        setTimeout(() => (window.location.href = 'login.html'), 1500);
      }
    });

    socket.on('users:online-list', (ids) => {
      onlineUserIds = new Set(ids);
      renderContactList();
    });

    socket.on('user:online', ({ userId }) => {
      onlineUserIds.add(userId);
      renderContactList();
      updateChatHeaderPresence(userId);
    });

    socket.on('user:offline', ({ userId }) => {
      onlineUserIds.delete(userId);
      renderContactList();
      updateChatHeaderPresence(userId);
    });

    socket.on('message:receive', (msg) => {
      handleIncomingMessage(msg);
    });

    socket.on('notification:new-message', ({ from, preview }) => {
      const isViewingSender = currentChat && currentChat.type === 'user' && currentChat.id === from.id;
      if (!isViewingSender) {
        notifCount += 1;
        updateNotifBadge();
        showToast(`${from.username}: ${preview}`, 'info');
        tryBrowserNotification(from.username, preview);
      }
    });

    socket.on('typing:start', ({ userId, groupId }) => {
      if (currentChat && ((currentChat.type === 'user' && currentChat.id === userId) || (currentChat.type === 'group' && currentChat.id === groupId))) {
        showTypingIndicator();
      }
      updateContactTypingPreview(userId, groupId, true);
    });

    socket.on('typing:stop', ({ userId, groupId }) => {
      if (currentChat && ((currentChat.type === 'user' && currentChat.id === userId) || (currentChat.type === 'group' && currentChat.id === groupId))) {
        hideTypingIndicator();
      }
      updateContactTypingPreview(userId, groupId, false);
    });

    socket.on('message:seen-update', ({ by, chatWith, groupId }) => {
      if (currentChat && ((currentChat.type === 'user' && (currentChat.id === by || currentChat.id === chatWith)) || (currentChat.type === 'group' && currentChat.id === groupId))) {
        markLocalMessagesSeen(by);
      }
    });

    // ---------- Connection request real-time events ----------
    socket.on('connection:request-received', ({ from }) => {
      showToast(`${from.username} sent you a connection request`, 'info');
      refreshEverything();
    });

    socket.on('connection:accepted', ({ by }) => {
      showToast(`${by.username} accepted your connection request`, 'success');
      refreshEverything();
    });
  }

  function tryBrowserNotification(title, body) {
    if (!('Notification' in window)) return;
    if (Notification.permission === 'granted') {
      new Notification(title, { body, icon: '' });
    } else if (Notification.permission !== 'denied') {
      Notification.requestPermission();
    }
  }

  function updateNotifBadge() {
    if (notifCount > 0) {
      notifBadge.textContent = notifCount > 9 ? '9+' : notifCount;
      notifBadge.style.display = 'flex';
    } else {
      notifBadge.style.display = 'none';
    }
  }

  notifBtn.addEventListener('click', () => {
    notifCount = 0;
    updateNotifBadge();
  });

  // ==========================================================
  // DATA LOADING
  // ==========================================================
  async function loadUsers() {
    try {
      const data = await apiRequest('/users');
      users = data.users;
      renderContactList();
    } catch (error) {
      showToast(error.message || 'Failed to load contacts', 'error');
    }
  }

  async function loadGroups() {
    try {
      const data = await apiRequest('/groups');
      groups = data.groups;
      renderContactList();
    } catch (error) {
      showToast(error.message || 'Failed to load groups', 'error');
    }
  }

  async function loadConnectionsData() {
    try {
      const [incomingData, outgoingData] = await Promise.all([
        apiRequest('/connections/requests/incoming'),
        apiRequest('/connections/requests/outgoing')
      ]);
      incomingRequests = incomingData.requests;
      outgoingRequests = outgoingData.requests;
      updateRequestsBadge();
      renderContactList();
    } catch (error) {
      showToast(error.message || 'Failed to load connection requests', 'error');
    }
  }

  // Refetches users + connection requests together and repaints whichever
  // tab is currently visible. Called after every connect/accept/reject action
  // so the UI is always consistent no matter which tab triggered the change.
  async function refreshEverything() {
    await Promise.all([loadUsers(), loadConnectionsData()]);
  }

  function updateRequestsBadge() {
    if (!requestsBadge) return;
    const count = incomingRequests.length;
    if (count > 0) {
      requestsBadge.textContent = count > 9 ? '9+' : count;
      requestsBadge.style.display = 'inline-flex';
    } else {
      requestsBadge.style.display = 'none';
    }
  }

  // ==========================================================
  // CONNECTION REQUEST ACTIONS
  // ==========================================================
  async function sendConnectionRequest(userId) {
    try {
      const data = await apiRequest(`/connections/request/${userId}`, { method: 'POST' });
      showToast('Connection request sent', 'success');
      socket.emit('connection:request-sent', { recipientId: userId, connection: data.connection });
      await refreshEverything();
    } catch (error) {
      showToast(error.message || 'Failed to send connection request', 'error');
    }
  }

  async function acceptConnectionRequest(connectionId, otherUserId) {
    try {
      const data = await apiRequest(`/connections/${connectionId}/accept`, { method: 'PUT' });
      showToast('Connection accepted', 'success');
      socket.emit('connection:request-accepted', { otherUserId, connection: data.connection });
      await refreshEverything();
    } catch (error) {
      showToast(error.message || 'Failed to accept request', 'error');
    }
  }

  async function rejectConnectionRequest(connectionId) {
    try {
      await apiRequest(`/connections/${connectionId}/reject`, { method: 'PUT' });
      showToast('Request rejected', 'info');
      await refreshEverything();
    } catch (error) {
      showToast(error.message || 'Failed to reject request', 'error');
    }
  }

  // ==========================================================
  // CONTACT LIST RENDERING
  // ==========================================================
  function renderContactList() {
    const query = searchInput.value.trim().toLowerCase();

    if (activeTab === 'chats') {
      // Only show connected users in the main chat list — matches contacts, not the full directory
      let filtered = users.filter((u) => u.connectionStatus === 'connected' && u.username.toLowerCase().includes(query));
      if (filtered.length === 0) {
        contactList.innerHTML = `<div class="empty-state"><div class="icon">👥</div><p>No connections yet.</p><p style="font-size:0.8rem;">Find people in the <strong>Discover</strong> tab and send a connection request.</p></div>`;
        return;
      }
      contactList.innerHTML = filtered.map(renderUserContactItem).join('');
    } else if (activeTab === 'discover') {
      // Everyone else, with a connect/pending/accept button instead of opening a chat
      let filtered = users.filter((u) => u.username.toLowerCase().includes(query));
      if (filtered.length === 0) {
        contactList.innerHTML = `<div class="empty-state"><div class="icon">🔎</div><p>No users found</p></div>`;
        return;
      }
      contactList.innerHTML = filtered.map(renderDiscoverContactItem).join('');
    } else if (activeTab === 'requests') {
      contactList.innerHTML = renderRequestsTab();
    } else if (activeTab === 'groups') {
      let filtered = groups.filter((g) => g.name.toLowerCase().includes(query));
      if (filtered.length === 0) {
        contactList.innerHTML = `<div class="empty-state"><div class="icon">👨‍👩‍👧‍👦</div><p>No groups yet. Create one!</p></div>`;
        return;
      }
      contactList.innerHTML = filtered.map(renderGroupContactItem).join('');
    }

    attachContactClickHandlers();
    attachConnectionButtonHandlers();
  }

  function renderUserContactItem(user) {
    const isOnline = onlineUserIds.has(user._id);
    const isActive = currentChat && currentChat.type === 'user' && currentChat.id === user._id;
    const key = `user:${user._id}`;
    const unread = unreadCounts[key] || 0;

    return `
      <div class="contact-item ${isActive ? 'active' : ''}" data-type="user" data-id="${user._id}">
        ${buildAvatarHtml(user.username, user.avatar, user._id)}
        <span class="status-dot ${isOnline ? 'online' : ''}"></span>
        <div class="contact-info">
          <div class="row1">
            <span class="name">${escapeHtml(user.username)}</span>
            ${unread > 0 ? `<span class="badge" style="position:static;">${unread}</span>` : `<span class="time">${isOnline ? 'Online' : timeAgo(user.lastSeen)}</span>`}
          </div>
          <div class="preview" id="preview-user-${user._id}">${escapeHtml(user.bio || '')}</div>
        </div>
      </div>`;
  }

  // Discover tab: shows every other user with a connection-status-aware action button
  function renderDiscoverContactItem(user) {
    const isOnline = onlineUserIds.has(user._id);
    let actionHtml = '';

    switch (user.connectionStatus) {
      case 'connected':
        actionHtml = `<button class="btn btn-small" data-action="open-chat" data-id="${user._id}">Message</button>`;
        break;
      case 'pending_sent':
        actionHtml = `<button class="btn btn-small" disabled>Pending</button>`;
        break;
      case 'pending_received':
        actionHtml = `
          <button class="btn btn-small btn-primary" data-action="accept" data-connection-id="${user.connectionId}" data-user-id="${user._id}">Accept</button>
          <button class="btn btn-small" data-action="reject" data-connection-id="${user.connectionId}">Reject</button>`;
        break;
      default:
        actionHtml = `<button class="btn btn-small btn-primary" data-action="connect" data-id="${user._id}">Connect</button>`;
    }

    return `
      <div class="contact-item no-click" data-type="user-discover" data-id="${user._id}">
        ${buildAvatarHtml(user.username, user.avatar, user._id)}
        <span class="status-dot ${isOnline ? 'online' : ''}"></span>
        <div class="contact-info">
          <div class="row1">
            <span class="name">${escapeHtml(user.username)}</span>
          </div>
          <div class="preview">${escapeHtml(user.bio || '')}</div>
        </div>
        <div class="contact-actions">${actionHtml}</div>
      </div>`;
  }

  function renderRequestsTab() {
    let html = '';

    html += `<div class="requests-section-title">Incoming (${incomingRequests.length})</div>`;
    if (incomingRequests.length === 0) {
      html += `<div class="empty-state"><p style="font-size:0.85rem;">No incoming requests</p></div>`;
    } else {
      html += incomingRequests
        .map(
          (req) => `
        <div class="contact-item no-click">
          ${buildAvatarHtml(req.requester.username, req.requester.avatar, req.requester._id)}
          <div class="contact-info">
            <div class="row1"><span class="name">${escapeHtml(req.requester.username)}</span></div>
            <div class="preview">${escapeHtml(req.requester.bio || '')}</div>
          </div>
          <div class="contact-actions">
            <button class="btn btn-small btn-primary" data-action="accept" data-connection-id="${req._id}" data-user-id="${req.requester._id}">Accept</button>
            <button class="btn btn-small" data-action="reject" data-connection-id="${req._id}">Reject</button>
          </div>
        </div>`
        )
        .join('');
    }

    html += `<div class="requests-section-title">Sent (${outgoingRequests.length})</div>`;
    if (outgoingRequests.length === 0) {
      html += `<div class="empty-state"><p style="font-size:0.85rem;">No outgoing requests</p></div>`;
    } else {
      html += outgoingRequests
        .map(
          (req) => `
        <div class="contact-item no-click">
          ${buildAvatarHtml(req.recipient.username, req.recipient.avatar, req.recipient._id)}
          <div class="contact-info">
            <div class="row1"><span class="name">${escapeHtml(req.recipient.username)}</span></div>
            <div class="preview">Pending</div>
          </div>
        </div>`
        )
        .join('');
    }

    return html;
  }

  function renderGroupContactItem(group) {
    const isActive = currentChat && currentChat.type === 'group' && currentChat.id === group._id;
    return `
      <div class="contact-item ${isActive ? 'active' : ''}" data-type="group" data-id="${group._id}">
        ${buildAvatarHtml(group.name, group.avatar, group._id)}
        <div class="contact-info">
          <div class="row1">
            <span class="name">${escapeHtml(group.name)}</span>
            <span class="time">${group.members.length} members</span>
          </div>
          <div class="preview" id="preview-group-${group._id}">${escapeHtml(group.description || 'Group chat')}</div>
        </div>
      </div>`;
  }

  function attachContactClickHandlers() {
    contactList.querySelectorAll('.contact-item[data-type="user"], .contact-item[data-type="group"]').forEach((item) => {
      item.addEventListener('click', () => {
        const type = item.dataset.type;
        const id = item.dataset.id;
        if (type === 'user') {
          const user = users.find((u) => u._id === id);
          openUserChat(user);
        } else {
          const group = groups.find((g) => g._id === id);
          openGroupChat(group);
        }
      });
    });
  }

  // Handles Connect / Accept / Reject / Message buttons inside contact items
  // (stopPropagation isn't needed since these items use class "no-click" and
  // don't have a row-level click handler attached).
  function attachConnectionButtonHandlers() {
    contactList.querySelectorAll('[data-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const action = btn.dataset.action;
        if (action === 'connect') {
          sendConnectionRequest(btn.dataset.id);
        } else if (action === 'accept') {
          acceptConnectionRequest(btn.dataset.connectionId, btn.dataset.userId);
        } else if (action === 'reject') {
          rejectConnectionRequest(btn.dataset.connectionId);
        } else if (action === 'open-chat') {
          const user = users.find((u) => u._id === btn.dataset.id);
          if (user) {
            document.querySelector('[data-tab="chats"]').click();
            openUserChat(user);
          }
        }
      });
    });
  }

  function updateContactTypingPreview(userId, groupId, isTypingNow) {
    const el = groupId ? document.getElementById(`preview-group-${groupId}`) : document.getElementById(`preview-user-${userId}`);
    if (!el) return;
    if (isTypingNow) {
      el.textContent = 'typing...';
      el.classList.add('typing');
    } else {
      el.classList.remove('typing');
      const user = users.find((u) => u._id === userId);
      const group = groups.find((g) => g._id === groupId);
      if (groupId && group) el.textContent = group.description || 'Group chat';
      else if (user) el.textContent = user.bio || '';
    }
  }

  function updateChatHeaderPresence(userId) {
    if (currentChat && currentChat.type === 'user' && currentChat.id === userId) {
      chatSubtext.textContent = onlineUserIds.has(userId) ? 'Online' : 'Offline';
    }
  }

  // ---------- Tabs ----------
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.tab === 'messages') {
        openModal('searchModal');
        return;
      }
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      activeTab = btn.dataset.tab;
      renderContactList();
    });
  });

  searchInput.addEventListener('input', debounce(renderContactList, 150));

  // ==========================================================
  // OPENING A CONVERSATION
  // ==========================================================
  async function openUserChat(user) {
    if (user.connectionStatus !== 'connected') {
      showToast('You need to connect with this user before messaging them', 'error');
      return;
    }

    currentChat = { type: 'user', id: user._id, name: user.username, avatar: user.avatar };
    unreadCounts[`user:${user._id}`] = 0;

    showActiveChat();
    chatAvatar.outerHTML = buildAvatarHtml(user.username, user.avatar, user._id, 'chatAvatarSwap');
    // re-fetch reference since outerHTML replaced the node
    const newAvatarEl = document.querySelector('.chat-header .avatar');
    newAvatarEl.id = 'chatAvatar';

    chatName.textContent = user.username;
    chatSubtext.textContent = onlineUserIds.has(user._id) ? 'Online' : `Last seen ${timeAgo(user.lastSeen)}`;

    await loadConversationHistory(user._id, 'user');
    renderContactList();

    socket.emit('message:seen', { senderId: user._id });
  }

  async function openGroupChat(group) {
    currentChat = { type: 'group', id: group._id, name: group.name, avatar: group.avatar };

    showActiveChat();
    chatAvatar.outerHTML = buildAvatarHtml(group.name, group.avatar, group._id, 'chatAvatarSwap');
    const newAvatarEl = document.querySelector('.chat-header .avatar');
    newAvatarEl.id = 'chatAvatar';

    chatName.textContent = group.name;
    chatSubtext.textContent = `${group.members.length} members`;

    await loadConversationHistory(group._id, 'group');
    renderContactList();

    socket.emit('group:join', group._id);
    socket.emit('message:seen', { groupId: group._id });
  }

  function showActiveChat() {
    noChatSelected.style.display = 'none';
    activeChatEl.style.display = 'flex';
    appRoot.classList.add('chat-open');
  }

  backBtn.addEventListener('click', () => {
    appRoot.classList.remove('chat-open');
  });

  async function loadConversationHistory(id, type) {
    const key = `${type}:${id}`;
    try {
      const endpoint = type === 'user' ? `/messages/${id}` : `/messages/group/${id}`;
      const data = await apiRequest(endpoint);
      messagesCache[key] = data.messages;
      renderMessages();
    } catch (error) {
      showToast(error.message || 'Failed to load messages', 'error');
    }
  }

  // ==========================================================
  // MESSAGE RENDERING
  // ==========================================================
  function renderMediaBubble(msg) {
    const att = msg.attachment;
    if (!att || !att.url) return '';

    const caption = msg.content ? `<div class="media-caption">${escapeHtml(msg.content)}</div>` : '';

    if (msg.messageType === 'image') {
      return `<a href="${att.url}" target="_blank" rel="noopener"><img class="message-media-image" src="${att.url}" alt="image attachment" /></a>${caption}`;
    }
    if (msg.messageType === 'video') {
      return `<video class="message-media-video" src="${att.url}" controls></video>${caption}`;
    }
    if (msg.messageType === 'audio') {
      return `<audio class="message-media-audio" src="${att.url}" controls></audio>${caption}`;
    }
    // generic file
    const name = att.originalName || 'Download file';
    return `<a class="message-media-file" href="${att.url}" target="_blank" rel="noopener" download="${escapeHtml(name)}">📎 ${escapeHtml(name)}</a>${caption}`;
  }

  function renderMessages() {
    if (!currentChat) return;
    const key = `${currentChat.type}:${currentChat.id}`;
    const messages = messagesCache[key] || [];

    let html = '';
    let lastDate = null;

    messages.forEach((msg) => {
      const msgDate = new Date(msg.createdAt).toDateString();
      if (msgDate !== lastDate) {
        html += `<div class="date-divider"><span>${formatDateDivider(msg.createdAt)}</span></div>`;
        lastDate = msgDate;
      }

      const isSent = msg.sender._id === me.id || msg.sender._id === me._id || msg.sender === me.id;
      const senderName = msg.sender.username || 'Unknown';
      const senderAvatar = msg.sender.avatar;
      const senderId = msg.sender._id || msg.sender;

      const seenIndicator =
        isSent && msg.seenBy && msg.seenBy.length > 0
          ? `<span class="seen-check seen">✓✓</span>`
          : isSent
          ? `<span class="seen-check">✓</span>`
          : '';

      const isMedia = msg.messageType && msg.messageType !== 'text';
      const bubbleContent = isMedia ? renderMediaBubble(msg) : escapeHtml(msg.content);
      const bubbleClass = isMedia ? 'message-bubble message-bubble-media' : 'message-bubble';

      html += `
        <div class="message-row ${isSent ? 'sent' : 'received'}">
          ${!isSent ? buildAvatarHtml(senderName, senderAvatar, senderId) : ''}
          <div>
            ${currentChat.type === 'group' && !isSent ? `<div style="font-size:0.75rem;color:var(--accent);font-weight:600;margin-bottom:2px;">${escapeHtml(senderName)}</div>` : ''}
            <div class="${bubbleClass}">${bubbleContent}</div>
            <div class="message-meta">
              <span>${formatTime(msg.createdAt)}</span>
              ${seenIndicator}
            </div>
          </div>
        </div>`;
    });

    messagesContainer.innerHTML = html;
    scrollToBottom();
  }

  function scrollToBottom() {
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
  }

  function handleIncomingMessage(msg) {
    const senderId = msg.sender._id || msg.sender;
    const isGroupMsg = !!msg.group;
    const key = isGroupMsg ? `group:${msg.group}` : `user:${senderId === (me.id || me._id) ? msg.receiver : senderId}`;

    if (!messagesCache[key]) messagesCache[key] = [];
    // Avoid duplicate render if this is our own echoed message already appended optimistically
    const alreadyExists = messagesCache[key].some((m) => m._id === msg._id);
    if (!alreadyExists) messagesCache[key].push(msg);

    const isCurrentlyViewing =
      currentChat &&
      ((isGroupMsg && currentChat.type === 'group' && currentChat.id === msg.group) ||
        (!isGroupMsg && currentChat.type === 'user' && (currentChat.id === senderId || currentChat.id === msg.receiver)));

    if (isCurrentlyViewing) {
      renderMessages();
      if (senderId !== (me.id || me._id)) {
        socket.emit('message:seen', isGroupMsg ? { groupId: msg.group } : { senderId });
      }
    } else if (!isGroupMsg && senderId !== (me.id || me._id)) {
      unreadCounts[`user:${senderId}`] = (unreadCounts[`user:${senderId}`] || 0) + 1;
      renderContactList();
    }
  }

  function markLocalMessagesSeen(viewerId) {
    if (!currentChat) return;
    const key = `${currentChat.type}:${currentChat.id}`;
    const messages = messagesCache[key] || [];
    messages.forEach((m) => {
      if (!m.seenBy) m.seenBy = [];
      if (!m.seenBy.includes(viewerId)) m.seenBy.push(viewerId);
    });
    renderMessages();
  }

  // ==========================================================
  // TYPING INDICATOR (LOCAL DISPLAY)
  // ==========================================================
  function showTypingIndicator() {
    if (document.getElementById('typingBubble')) return;
    const bubble = document.createElement('div');
    bubble.id = 'typingBubble';
    bubble.className = 'message-row received';
    bubble.innerHTML = `<div class="typing-indicator-bubble"><span></span><span></span><span></span></div>`;
    messagesContainer.appendChild(bubble);
    scrollToBottom();
  }

  function hideTypingIndicator() {
    const bubble = document.getElementById('typingBubble');
    if (bubble) bubble.remove();
  }

  // ==========================================================
  // SENDING MESSAGES (text + media)
  // ==========================================================
  function buildOutgoingPayload() {
    if (!currentChat) return null;
    return currentChat.type === 'user' ? { receiverId: currentChat.id } : { groupId: currentChat.id };
  }

  function sendCurrentMessage() {
    const content = messageInput.value.trim();
    if (!currentChat) return;
    if (!content && !pendingAttachment) return; // nothing to send

    const payload = { ...buildOutgoingPayload(), content };

    if (pendingAttachment) {
      payload.messageType = pendingAttachment.messageType;
      payload.attachment = {
        url: pendingAttachment.url,
        mimeType: pendingAttachment.mimeType,
        size: pendingAttachment.size,
        originalName: pendingAttachment.originalName
      };
    }

    socket.emit('message:send', payload, (ack) => {
      if (!ack || !ack.success) {
        showToast((ack && ack.message) || 'Failed to send message', 'error');
      }
    });

    messageInput.value = '';
    messageInput.style.height = 'auto';
    clearPendingAttachment();
    stopTypingSignal();
  }

  sendBtn.addEventListener('click', sendCurrentMessage);

  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendCurrentMessage();
    }
  });

  messageInput.addEventListener('input', () => {
    messageInput.style.height = 'auto';
    messageInput.style.height = `${Math.min(messageInput.scrollHeight, 120)}px`;

    if (!currentChat) return;

    if (!isTyping) {
      isTyping = true;
      socket.emit('typing:start', buildOutgoingPayload());
    }

    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(stopTypingSignal, 1500);
  });

  function stopTypingSignal() {
    if (isTyping && currentChat) {
      isTyping = false;
      socket.emit('typing:stop', buildOutgoingPayload());
    }
  }

  // ---------- Media attachment (image/video/audio/file) ----------
  function clearPendingAttachment() {
    pendingAttachment = null;
    attachmentPreviewBar.innerHTML = '';
    attachmentPreviewBar.style.display = 'none';
    attachFileInput.value = '';
  }

  function renderAttachmentPreview() {
    if (!pendingAttachment) return;
    const { messageType, url, originalName } = pendingAttachment;

    let previewHtml = '';
    if (messageType === 'image') {
      previewHtml = `<img src="${url}" alt="preview" />`;
    } else if (messageType === 'video') {
      previewHtml = `<video src="${url}" muted></video>`;
    } else if (messageType === 'audio') {
      previewHtml = `<span class="attach-icon">🎵</span>`;
    } else {
      previewHtml = `<span class="attach-icon">📎</span>`;
    }

    attachmentPreviewBar.innerHTML = `
      <div class="attachment-preview-item">
        ${previewHtml}
        <span class="attachment-name">${escapeHtml(originalName)}</span>
        <button type="button" id="removeAttachmentBtn" title="Remove">✕</button>
      </div>`;
    attachmentPreviewBar.style.display = 'flex';

    document.getElementById('removeAttachmentBtn').addEventListener('click', clearPendingAttachment);
  }

  attachBtn.addEventListener('click', () => {
    if (!currentChat) {
      showToast('Open a conversation first', 'error');
      return;
    }
    attachFileInput.click();
  });

  attachFileInput.addEventListener('change', async () => {
    const file = attachFileInput.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('media', file);

    try {
      showToast('Uploading...', 'info', 1200);
      const data = await apiRequest('/messages/upload', { method: 'POST', body: formData, isFormData: true });
      pendingAttachment = {
        messageType: data.messageType,
        url: data.attachment.url,
        mimeType: data.attachment.mimeType,
        size: data.attachment.size,
        originalName: data.attachment.originalName
      };
      renderAttachmentPreview();
    } catch (error) {
      showToast(error.message || 'Failed to upload file', 'error');
      attachFileInput.value = '';
    }
  });

  // ==========================================================
  // EMOJI PICKER
  // ==========================================================
  const EMOJIS = [
    '😀', '😁', '😂', '🤣', '😊', '😍', '😘', '😜', '🤩', '🤔',
    '😎', '😢', '😭', '😡', '🥳', '👍', '👎', '👏', '🙏', '💪',
    '❤️', '💔', '🔥', '✨', '🎉', '👋', '🙌', '😴', '🤗', '😇',
    '🥰', '😅', '🤯', '😱', '🤝', '💯', '⭐', '🌟', '☀️', '🌙'
  ];

  emojiPicker.innerHTML = EMOJIS.map((e) => `<button type="button">${e}</button>`).join('');

  emojiBtn.addEventListener('click', () => {
    emojiPicker.classList.toggle('show');
  });

  emojiPicker.addEventListener('click', (e) => {
    if (e.target.tagName === 'BUTTON') {
      messageInput.value += e.target.textContent;
      messageInput.focus();
    }
  });

  document.addEventListener('click', (e) => {
    if (!emojiPicker.contains(e.target) && e.target !== emojiBtn) {
      emojiPicker.classList.remove('show');
    }
  });

  // ==========================================================
  // MODALS (generic open/close)
  // ==========================================================
  function openModal(id) {
    document.getElementById(id).classList.add('show');
  }
  function closeModal(id) {
    document.getElementById(id).classList.remove('show');
  }
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.remove('show');
    });
  });

  // ==========================================================
  // PROFILE MODAL
  // ==========================================================
  const profileAvatarPreview = document.getElementById('profileAvatarPreview');
  const profileUsername = document.getElementById('profileUsername');
  const profileBio = document.getElementById('profileBio');
  const profileStatus = document.getElementById('profileStatus');
  const profileForm = document.getElementById('profileForm');
  const avatarFileInput = document.getElementById('avatarFileInput');

  profileBtn.addEventListener('click', () => {
    const user = AuthStore.getUser();
    profileAvatarPreview.outerHTML = buildAvatarHtml(user.username, user.avatar, user.id || user._id, '');
    document.getElementById('profileAvatarPreview') || (() => {})();
    // re-select since outerHTML replaced the node; give it the same id back
    const swapped = document.querySelector('.profile-avatar-upload .avatar');
    swapped.id = 'profileAvatarPreview';

    profileUsername.value = user.username;
    profileBio.value = user.bio || '';
    profileStatus.value = user.status || 'online';
    openModal('profileModal');
  });

  profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await apiRequest('/users/profile', {
        method: 'PUT',
        body: { username: profileUsername.value.trim(), bio: profileBio.value.trim(), status: profileStatus.value }
      });
      AuthStore.setUser(data.user);
      showToast('Profile updated successfully', 'success');
      closeModal('profileModal');
    } catch (error) {
      showToast(error.message || 'Failed to update profile', 'error');
    }
  });

  avatarFileInput.addEventListener('change', async () => {
    const file = avatarFileInput.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('avatar', file);

    try {
      const data = await apiRequest('/users/avatar', { method: 'POST', body: formData, isFormData: true });
      AuthStore.setUser(data.user);
      showToast('Avatar updated', 'success');
      const swapped = document.querySelector('.profile-avatar-upload .avatar');
      swapped.outerHTML = buildAvatarHtml(data.user.username, data.user.avatar, data.user._id);
      document.querySelector('.profile-avatar-upload .avatar').id = 'profileAvatarPreview';
    } catch (error) {
      showToast(error.message || 'Failed to upload avatar', 'error');
    }
  });

  // ==========================================================
  // GROUP CREATION MODAL
  // ==========================================================
  const memberChecklist = document.getElementById('memberChecklist');
  const groupForm = document.getElementById('groupForm');
  const groupNameInput = document.getElementById('groupName');

  newGroupBtn.addEventListener('click', () => {
    // Only connected users can be added to a group you create
    const connectedUsers = users.filter((u) => u.connectionStatus === 'connected');
    memberChecklist.innerHTML = connectedUsers
      .map(
        (u) => `
        <label class="member-check-item">
          ${buildAvatarHtml(u.username, u.avatar, u._id)}
          <span>${escapeHtml(u.username)}</span>
          <input type="checkbox" value="${u._id}" />
        </label>`
      )
      .join('');
    if (connectedUsers.length === 0) {
      memberChecklist.innerHTML = `<p style="font-size:0.85rem;color:var(--text-muted);">Connect with people first to add them to a group.</p>`;
    }
    openModal('groupModal');
  });

  groupForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const selected = Array.from(memberChecklist.querySelectorAll('input:checked')).map((i) => i.value);

    if (selected.length === 0) {
      showToast('Select at least one member', 'error');
      return;
    }

    try {
      const data = await apiRequest('/groups', {
        method: 'POST',
        body: { name: groupNameInput.value.trim(), members: selected }
      });
      groups.unshift(data.group);
      socket.emit('group:join', data.group._id);
      showToast('Group created!', 'success');
      closeModal('groupModal');
      groupForm.reset();

      document.querySelector('[data-tab="groups"]').click();
      openGroupChat(data.group);
    } catch (error) {
      showToast(error.message || 'Failed to create group', 'error');
    }
  });

  // ==========================================================
  // GLOBAL MESSAGE SEARCH MODAL
  // ==========================================================
  const messageSearchInput = document.getElementById('messageSearchInput');
  const messageSearchResults = document.getElementById('messageSearchResults');

  messageSearchInput.addEventListener(
    'input',
    debounce(async () => {
      const q = messageSearchInput.value.trim();
      if (!q) {
        messageSearchResults.innerHTML = '';
        return;
      }
      try {
        const data = await apiRequest(`/messages/search?q=${encodeURIComponent(q)}`);
        if (data.messages.length === 0) {
          messageSearchResults.innerHTML = `<p style="color:var(--text-muted);text-align:center;padding:20px;">No results found</p>`;
          return;
        }
        messageSearchResults.innerHTML = data.messages
          .map(
            (m) => `
            <div style="padding:10px;border-bottom:1px solid var(--border-color);">
              <div style="font-weight:600;font-size:0.85rem;">${escapeHtml(m.sender.username)}</div>
              <div style="font-size:0.85rem;color:var(--text-secondary);">${escapeHtml(m.content)}</div>
              <div style="font-size:0.7rem;color:var(--text-muted);margin-top:2px;">${formatTime(m.createdAt)} · ${formatDateDivider(m.createdAt)}</div>
            </div>`
          )
          .join('');
      } catch (error) {
        showToast(error.message || 'Search failed', 'error');
      }
    }, 300)
  );

  chatSearchBtn.addEventListener('click', () => openModal('searchModal'));

  // ==========================================================
  // LOGOUT
  // ==========================================================
  logoutBtn.addEventListener('click', async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch (e) {
      // ignore network errors on logout, clear locally regardless
    }
    if (socket) socket.disconnect();
    AuthStore.clear();
    window.location.href = 'login.html';
  });

  // ==========================================================
  // INIT
  // ==========================================================
  async function init() {
    initSocket();
    await Promise.all([loadUsers(), loadGroups(), loadConnectionsData()]);
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
  }

  init();
})();