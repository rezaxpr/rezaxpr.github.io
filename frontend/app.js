const API = "http://localhost:3000";

const $ = id => document.getElementById(id);

let token = localStorage.getItem("nova_token");
let me = null;
let selected = null;
let users = [];
let socket = null;
let typingTimer = null;

let mediaRecorder = null;
let audioChunks = [];
let recordingVoice = false;

let novaAISelected = false;


// ======================================================
// API
// ======================================================

async function api(path, options = {}) {
  const response = await fetch(API + path, {
    ...options,

    headers: {
      ...(options.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),

      ...(token
        ? {
            Authorization: "Bearer " + token
          }
        : {}),

      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.error || "Server error");
  }

  return data;
}


// ======================================================
// AUTH MESSAGE
// ======================================================

function msg(text) {
  const el = $("authMessage");

  if (el) {
    el.textContent = text || "";
  }
}


// ======================================================
// AUTH SWITCH
// ======================================================

function showAuth(register = false) {
  if ($("loginForm")) {
    $("loginForm").hidden = register;
  }

  if ($("registerForm")) {
    $("registerForm").hidden = !register;
  }
}

if ($("showRegister")) {
  $("showRegister").onclick = () => showAuth(true);
}

if ($("showLogin")) {
  $("showLogin").onclick = () => showAuth(false);
}


// ======================================================
// LOGIN
// ======================================================

if ($("loginBtn")) {
  $("loginBtn").onclick = async () => {
    try {
      const username = $("loginUser").value.trim();
      const password = $("loginPass").value;

      const data = await api("/api/login", {
        method: "POST",
        body: JSON.stringify({
          username,
          password
        })
      });

      token = data.token;

      localStorage.setItem("nova_token", token);

      const meData = await api("/api/me");

      me = meData.user;

      showMessenger();

    } catch (e) {
      msg(e.message);
      console.error("LOGIN ERROR:", e);
    }
  };
}


// ======================================================
// REGISTER
// ======================================================

if ($("registerBtn")) {
  $("registerBtn").onclick = async () => {
    try {
      const username = $("regUser").value.trim();
      const password = $("regPass").value;
      const displayName = $("regName").value.trim();

      const data = await api("/api/register", {
        method: "POST",

        body: JSON.stringify({
          username,
          password,
          displayName
        })
      });

      token = data.token;

      localStorage.setItem("nova_token", token);

      const meData = await api("/api/me");

      me = meData.user;

      showMessenger();

    } catch (e) {
      msg(e.message);
      console.error("REGISTER ERROR:", e);
    }
  };
}


// ======================================================
// START APP
// ======================================================

function showMessenger() {
  if ($("auth")) {
    $("auth").hidden = true;
  }

  if ($("app")) {
    $("app").hidden = false;
  }

  if ($("me") && me) {
    $("me").textContent =
      `${me.display_name || me.username} • @${me.username}`;
  }

  loadUsers();
  connectSocket();
  setupVoiceButton();
  setupMessageDelete();
  setupComposer();
  addNovaAIToUserList();
}


// ======================================================
// BOOT
// ======================================================

async function boot() {
  if (!token) {
    if ($("auth")) {
      $("auth").hidden = false;
    }

    if ($("app")) {
      $("app").hidden = true;
    }

    return;
  }

  try {
    const data = await api("/api/me");

    me = data.user;

    showMessenger();

  } catch (e) {
    console.error("BOOT ERROR:", e);

    localStorage.removeItem("nova_token");

    token = null;

    location.reload();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  boot();
});


// ======================================================
// LOGOUT
// ======================================================

if ($("logout")) {
  $("logout").onclick = () => {
    if (socket) {
      socket.disconnect();
    }

    localStorage.removeItem("nova_token");

    location.reload();
  };
}


// ======================================================
// USERS
// ======================================================

async function loadUsers(query = "") {
  try {
    const data = await api(
      "/api/users?q=" +
      encodeURIComponent(query)
    );

    users = data.users || [];

    renderUsers();

  } catch (e) {
    console.error("USERS ERROR:", e);
  }
}


// ======================================================
// SEARCH
// ======================================================

if ($("search")) {
  $("search").oninput = () => {
    loadUsers($("search").value);
  };
}


// ======================================================
// RENDER USERS
// ======================================================

function renderUsers() {
  const box = $("users");

  if (!box) {
    return;
  }

  box.innerHTML = "";

  // ------------------------------------------
  // NOVA AI
  // ------------------------------------------

  const ai = document.createElement("div");

  ai.className = "user nova-ai-user";

  ai.dataset.ai = "true";

  ai.innerHTML = `
    <div class="avatar nova-ai-avatar">
      ✨
    </div>

    <div class="user-info">
      <b>Nova AI</b>
      <span>دستیار هوشمند Nova</span>
    </div>
  `;

  ai.onclick = () => {
    openNovaAI();
  };

  box.appendChild(ai);


  // ------------------------------------------
  // NORMAL USERS
  // ------------------------------------------

  users.forEach(user => {
    const el = document.createElement("div");

    el.className = "user";

    el.dataset.id = user.id;

    const firstLetter =
      (user.username || "?")[0].toUpperCase();

    el.innerHTML = `
      <div class="avatar">
        ${escapeHtml(firstLetter)}
      </div>

      <div class="user-info">
        <b>
          ${escapeHtml(
            user.display_name || user.username
          )}
        </b>

        <span>
          @${escapeHtml(user.username)}
        </span>
      </div>
    `;

    el.onclick = () => {
      selectUser(user);
    };

    box.appendChild(el);
  });
}


// ======================================================
// ADD NOVA AI
// ======================================================

function addNovaAIToUserList() {
  renderUsers();
}


// ======================================================
// OPEN NOVA AI
// ======================================================

async function openNovaAI() {
  novaAISelected = true;
  selected = null;

  if ($("chatName")) {
    $("chatName").textContent = "Nova AI ✨";
  }

  if ($("messageInput")) {
    $("messageInput").disabled = false;
  }

  if ($("sendBtn")) {
    $("sendBtn").disabled = false;
  }

  const box = $("messages");

  if (!box) {
    return;
  }

  box.innerHTML = "";

  const welcome = document.createElement("div");

  welcome.className =
    "bubble nova-ai-message";

  welcome.innerHTML = `
    <strong>✨ Nova AI</strong>
    <br><br>
    سلام 👋
    <br>
    من Nova AI هستم.
    <br>
    هر سؤالی داری بپرس.
  `;

  box.appendChild(welcome);

  box.scrollTop = box.scrollHeight;
}


// ======================================================
// SELECT USER
// ======================================================

async function selectUser(user) {
  novaAISelected = false;

  selected = user;

  if ($("chatName")) {
    $("chatName").textContent =
      user.display_name ||
      user.username;
  }

  if ($("messageInput")) {
    $("messageInput").disabled = false;
  }

  if ($("sendBtn")) {
    $("sendBtn").disabled = false;
  }

  try {
    const data = await api(
      "/api/messages/" + user.id
    );

    renderMessages(
      data.messages || []
    );

  } catch (e) {
    console.error(
      "LOAD MESSAGES ERROR:",
      e
    );
  }
}


// ======================================================
// MESSAGES
// ======================================================

function renderMessages(list) {
  const box = $("messages");

  if (!box) {
    return;
  }

  box.innerHTML = "";

  list.forEach(message => {
    addMessage(message);
  });

  box.scrollTop = box.scrollHeight;
}


// ======================================================
// ADD MESSAGE
// ======================================================

function addMessage(message) {
  if (!message) {
    return;
  }

  const box = $("messages");

  if (!box) {
    return;
  }

  // ------------------------------------------
  // اگر چت معمولی است
  // ------------------------------------------

  if (!novaAISelected) {
    if (!selected) {
      return;
    }

    const isMine =
      Number(message.sender_id) ===
      Number(me.id);

    const isThisChat =
      (
        Number(message.sender_id) ===
          Number(me.id) &&
        Number(message.receiver_id) ===
          Number(selected.id)
      )
      ||
      (
        Number(message.sender_id) ===
          Number(selected.id) &&
        Number(message.receiver_id) ===
          Number(me.id)
      );

    if (!isThisChat) {
      return;
    }
  }

  const div =
    document.createElement("div");

  div.className =
    "bubble " +
    (
      !novaAISelected &&
      Number(message.sender_id) ===
        Number(me.id)
        ? "mine"
        : ""
    );

  div.dataset.messageId =
    message.id || "";


  // ------------------------------------------
  // VOICE
  // ------------------------------------------

  if (
    message.message_type === "voice"
  ) {
    div.innerHTML = `
      <div class="message-content">
        🎙️

        <audio
          controls
          src="${API}${escapeAttribute(
            message.media_url
          )}">
        </audio>
      </div>

      ${deleteButton(message)}
    `;

  } else {

    div.innerHTML = `
      <div class="message-content">
        ${escapeHtml(message.body || "")}
      </div>

      ${deleteButton(message)}
    `;
  }

  box.appendChild(div);

  box.scrollTop =
    box.scrollHeight;
}


// ======================================================
// DELETE BUTTON
// ======================================================

function deleteButton(message) {
  if (!me) {
    return "";
  }

  if (
    Number(message.sender_id) !==
    Number(me.id)
  ) {
    return "";
  }

  return `
    <button
      class="delete-message-btn"
      type="button"
      data-delete-id="${message.id}"
      title="حذف پیام">
      🗑️
    </button>
  `;
}


// ======================================================
// DELETE MESSAGE
// ======================================================

function setupMessageDelete() {
  document.addEventListener(
    "click",
    async event => {

      const button =
        event.target.closest(
          ".delete-message-btn"
        );

      if (!button) {
        return;
      }

      const messageId =
        button.dataset.deleteId;

      if (!messageId) {
        return;
      }

      const ok =
        confirm(
          "آیا می‌خواهی این پیام حذف شود؟"
        );

      if (!ok) {
        return;
      }

      try {
        await api(
          "/api/messages/" +
          messageId,
          {
            method: "DELETE"
          }
        );

        const messageElement =
          document.querySelector(
            `[data-message-id="${messageId}"]`
          );

        if (messageElement) {
          messageElement.remove();
        }

      } catch (e) {
        console.error(
          "DELETE MESSAGE ERROR:",
          e
        );

        alert(
          "حذف پیام انجام نشد: " +
          e.message
        );
      }
    }
  );
}


// ======================================================
// SEND MESSAGE
// ======================================================

function setupComposer() {
  const composer = $("composer");

  if (!composer) {
    return;
  }

  composer.onsubmit = async event => {
    event.preventDefault();

    const input =
      $("messageInput");

    if (!input) {
      return;
    }

    const text =
      input.value.trim();

    if (!text) {
      return;
    }


    // ------------------------------------------
    // NOVA AI
    // ------------------------------------------

    if (novaAISelected) {
      input.value = "";

      addNovaAIMessage(
        "در حال فکر کردن... ⏳",
        true
      );

      try {
        const data =
          await api(
            "/api/ai/chat",
            {
              method: "POST",

              body: JSON.stringify({
                message: text
              })
            }
          );

        removeLastThinkingMessage();

        addNovaAIMessage(
          data.answer ||
          data.message ||
          "Nova AI پاسخی دریافت نکرد."
        );

      } catch (e) {
        removeLastThinkingMessage();

        addNovaAIMessage(
          "خطا در اتصال به Nova AI: " +
          e.message
        );

        console.error(
          "NOVA AI ERROR:",
          e
        );
      }

      return;
    }


    // ------------------------------------------
    // NORMAL CHAT
    // ------------------------------------------

    if (!selected) {
      return;
    }

    input.value = "";

    try {
      await api(
        "/api/messages",
        {
          method: "POST",

          body: JSON.stringify({
            receiverId: selected.id,
            body: text
          })
        }
      );

    } catch (e) {
      console.error(
        "SEND MESSAGE ERROR:",
        e
      );

      alert(
        "ارسال پیام انجام نشد: " +
        e.message
      );
    }
  };
}


// ======================================================
// NOVA AI MESSAGE
// ======================================================

function addNovaAIMessage(
  answer,
  thinking = false
) {
  const box = $("messages");

  if (!box) {
    return;
  }

  const div =
    document.createElement("div");

  div.className =
    "bubble nova-ai-message";

  if (thinking) {
    div.dataset.thinking = "true";
  }

  div.innerHTML = `
    <strong>
      ✨ Nova AI
    </strong>

    <br><br>

    ${escapeHtml(answer)}
  `;

  box.appendChild(div);

  box.scrollTop =
    box.scrollHeight;
}


// ======================================================
// REMOVE THINKING
// ======================================================

function removeLastThinkingMessage() {
  const element =
    document.querySelector(
      '[data-thinking="true"]'
    );

  if (element) {
    element.remove();
  }
}


// ======================================================
// SOCKET.IO
// ======================================================

function connectSocket() {
  if (typeof io === "undefined") {
    console.warn(
      "Socket.IO not loaded"
    );

    return;
  }

  if (socket) {
    socket.disconnect();
  }

  socket =
    io(API, {
      auth: {
        token
      }
    });


  socket.on(
    "connect",
    () => {
      console.log(
        "Nova Socket connected"
      );
    }
  );


  socket.on(
    "message:new",
    message => {
      if (!novaAISelected) {
        addMessage(message);
      }
    }
  );


  socket.on(
    "message:sent",
    message => {
      if (!novaAISelected) {
        addMessage(message);
      }
    }
  );


  socket.on(
    "message:deleted",
    message => {

      if (!message) {
        return;
      }

      const element =
        document.querySelector(
          `[data-message-id="${message.id}"]`
        );

      if (element) {
        element.remove();
      }
    }
  );


  socket.on(
    "typing",
    data => {

      if (!data) {
        return;
      }

      console.log(
        "Typing:",
        data
      );
    }
  );


  socket.on(
    "connect_error",
    error => {
      console.error(
        "Socket error:",
        error.message
      );
    }
  );
}


// ======================================================
// TYPING
// ======================================================

function setupTyping() {
  const input =
    $("messageInput");

  if (!input) {
    return;
  }

  input.oninput = () => {

    if (
      novaAISelected ||
      !socket ||
      !selected
    ) {
      return;
    }

    socket.emit(
      "typing",
      {
        to: selected.id,
        isTyping: true
      }
    );

    clearTimeout(
      typingTimer
    );

    typingTimer =
      setTimeout(
        () => {

          socket.emit(
            "typing",
            {
              to: selected.id,
              isTyping: false
            }
          );

        },
        700
      );
  };
}


// ======================================================
// VOICE BUTTON
// ======================================================

function setupVoiceButton() {
  const composer =
    $("composer");

  if (!composer) {
    return;
  }

  if ($("novaVoiceBtn")) {
    return;
  }

  const button =
    document.createElement("button");

  button.id =
    "novaVoiceBtn";

  button.type =
    "button";

  button.className =
    "nova-speech-btn";

  button.textContent =
    "🎙️";

  button.title =
    "ارسال پیام صوتی";

  composer.insertBefore(
    button,
    $("sendBtn")
  );

  button.onclick = async () => {

    if (novaAISelected) {
      alert(
        "پیام صوتی برای Nova AI فعلاً فعال نیست."
      );

      return;
    }

    if (recordingVoice) {
      stopVoiceRecording(button);
    } else {
      startVoiceRecording(button);
    }
  };
}


// ======================================================
// START VOICE
// ======================================================

async function startVoiceRecording(button) {
  if (!selected) {
    alert(
      "ابتدا یک چت را انتخاب کن."
    );

    return;
  }

  try {
    const stream =
      await navigator.mediaDevices.getUserMedia(
        {
          audio: true
        }
      );

    mediaRecorder =
      new MediaRecorder(stream);

    audioChunks = [];

    mediaRecorder.ondataavailable =
      event => {

        if (event.data.size > 0) {
          audioChunks.push(
            event.data
          );
        }
      };


    mediaRecorder.onstop =
      async () => {

        const blob =
          new Blob(
            audioChunks,
            {
              type: "audio/webm"
            }
          );

        await sendVoice(blob);

        stream
          .getTracks()
          .forEach(track => {
            track.stop();
          });
      };


    mediaRecorder.start();

    recordingVoice = true;

    button.textContent =
      "⏹️";

    button.title =
      "توقف ضبط";

  } catch (error) {

    console.error(
      "VOICE START ERROR:",
      error
    );

    alert(
      "دسترسی میکروفون داده نشد."
    );
  }
}


// ======================================================
// STOP VOICE
// ======================================================

function stopVoiceRecording(button) {
  if (mediaRecorder) {
    mediaRecorder.stop();
  }

  recordingVoice = false;

  button.textContent =
    "🎙️";

  button.title =
    "ارسال پیام صوتی";
}


// ======================================================
// SEND VOICE
// ======================================================

async function sendVoice(blob) {
  if (!selected) {
    return;
  }

  try {

    const reader =
      new FileReader();

    reader.onloadend =
      async () => {

        try {

          await api(
            "/api/voice",
            {
              method: "POST",

              body: JSON.stringify({
                receiverId:
                  selected.id,

                audio:
                  reader.result,

                mimeType:
                  "audio/webm"
              })
            }
          );

        } catch (e) {

          console.error(
            "VOICE SEND ERROR:",
            e
          );

          alert(
            "ارسال پیام صوتی انجام نشد."
          );
        }
      };

    reader.readAsDataURL(blob);

  } catch (e) {

    console.error(
      "VOICE ERROR:",
      e
    );
  }
}


// ======================================================
// HELPERS
// ======================================================

function normalizeText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .trim();
}


function escapeHtml(value) {
  return String(value ?? "")
    .replace(
      /[&<>"']/g,
      char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
      })[char]
    );
}


function escapeAttribute(value) {
  return String(value ?? "")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}


// ======================================================
// START TYPING
// ======================================================

document.addEventListener("DOMContentLoaded", () => {
  setupTyping();
  setupComposer();
});


// ======================================================
// NOVA READY
// ======================================================

console.log(
  "Nova Messenger loaded"
);

console.log(
  "Nova AI chat enabled"
);

console.log(
  "Message delete enabled"
);