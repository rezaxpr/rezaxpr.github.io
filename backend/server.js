// ============================================================
// NOVA MESSENGER SERVER
// ============================================================
// Phone + OTP
// Contacts
// Messages
// Voice Messages
// Socket.IO
// Nova AI - Local Ollama / llama.cpp
// ============================================================

const express = require("express");
const http = require("http");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const Database = require("better-sqlite3");
const { Server } = require("socket.io");

// ============================================================
// APP
// ============================================================

const app = express();
const server = http.createServer(app);

const PORT = Number(process.env.PORT) || 3001;

// ============================================================
// SECURITY
// ============================================================

const JWT_SECRET =
  process.env.JWT_SECRET ||
  "NOVA_CHANGE_THIS_SECRET_2026";

// ============================================================
// NOVA SMS
// ============================================================

const NOVA_SMS_URL =
  process.env.NOVA_SMS_URL ||
  "http://localhost:4000";

// ============================================================
// LOCAL OLLAMA
// ============================================================

const OLLAMA_URL = process.env.OLLAMA_URL || "http://127.0.0.1:11434";

const OLLAMA_MODEL = process.env.OLLAMA_MODEL || "gemma3:4b";

const OLLAMA_MAX_TOKENS = Number(process.env.OLLAMA_MAX_TOKENS) || 4096;

// ============================================================
// PATHS
// ============================================================

const SERVICE_DIR = __dirname;

const DB_FILE =
  path.join(SERVICE_DIR, "nova.db");

const SMS_KEY_FILE =
  path.join(
    SERVICE_DIR,
    "nova-sms api key.txt"
  );

const UPLOAD_DIR =
  path.join(
    SERVICE_DIR,
    "uploads"
  );

// ============================================================
// UPLOAD DIRECTORY
// ============================================================

if (!fs.existsSync(UPLOAD_DIR)) {
  fs.mkdirSync(UPLOAD_DIR, {
    recursive: true
  });
}

// ============================================================
// READ TEXT FILE
// ============================================================

function readTextFile(file) {
  try {
    if (!fs.existsSync(file)) {
      return "";
    }

    return fs
      .readFileSync(file, "utf8")
      .trim();

  } catch (error) {
    console.error(
      "FILE READ ERROR:",
      error.message
    );

    return "";
  }
}

// ============================================================
// SMS API KEY
// ============================================================

const NOVA_SMS_API_KEY =
  process.env.NOVA_SMS_API_KEY ||
  readTextFile(SMS_KEY_FILE);

// ============================================================
// MIDDLEWARE
// ============================================================

app.use(
  cors({
    origin: true,
    credentials: true
  })
);

app.use(
  express.json({
    limit: "20mb"
  })
);

app.use(
  express.urlencoded({
    extended: true,
    limit: "20mb"
  })
);

// ============================================================
// SOCKET.IO
// ============================================================

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: [
      "GET",
      "POST",
      "PUT",
      "DELETE"
    ]
  }
});

// ============================================================
// DATABASE
// ============================================================

const db =
  new Database(DB_FILE);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

// ============================================================
// USERS TABLE
// ============================================================

db.prepare(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT UNIQUE NOT NULL,
    display_name TEXT,
    avatar TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`).run();

// ============================================================
// MESSAGES TABLE
// ============================================================

db.prepare(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    receiver_id INTEGER NOT NULL,
    body TEXT,
    message_type TEXT DEFAULT 'text',
    media_url TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,

    FOREIGN KEY(sender_id)
      REFERENCES users(id)
      ON DELETE CASCADE,

    FOREIGN KEY(receiver_id)
      REFERENCES users(id)
      ON DELETE CASCADE
  )
`).run();

// ============================================================
// INDEXES
// ============================================================

db.prepare(`
  CREATE INDEX IF NOT EXISTS idx_messages_users
  ON messages(sender_id, receiver_id)
`).run();

db.prepare(`
  CREATE INDEX IF NOT EXISTS idx_messages_created
  ON messages(created_at)
`).run();

db.prepare(`
  CREATE INDEX IF NOT EXISTS idx_users_phone
  ON users(phone)
`).run();

// ============================================================
// ============================================================
// NOVA PAY - DEMO DATABASE
// ============================================================

db.prepare(`
  CREATE TABLE IF NOT EXISTS demo_wallets (
    user_id INTEGER PRIMARY KEY,
    balance INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )
`).run();

db.prepare(`
  CREATE TABLE IF NOT EXISTS demo_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL,
    receiver_id INTEGER NOT NULL,
    amount INTEGER NOT NULL CHECK(amount > 0),
    description TEXT DEFAULT '',
    idempotency_key TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(sender_id, idempotency_key),
    FOREIGN KEY(sender_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY(receiver_id) REFERENCES users(id) ON DELETE CASCADE
  )
`).run();

db.prepare(`
  CREATE INDEX IF NOT EXISTS idx_demo_transactions_sender
  ON demo_transactions(sender_id, created_at)
`).run();

db.prepare(`
  CREATE INDEX IF NOT EXISTS idx_demo_transactions_receiver
  ON demo_transactions(receiver_id, created_at)
`).run();

// PHONE NORMALIZER
// ============================================================

function normalizePhone(phone) {
  if (!phone) {
    return null;
  }

  let value = String(phone)
    .trim()
    .replace(/[\s\-().]/g, "");

  if (value.startsWith("0098")) {
    value = "+" + value.substring(2);
  } else if (value.startsWith("98")) {
    value = "+" + value;
  } else if (value.startsWith("09")) {
    value =
      "+98" +
      value.substring(1);
  }

  return value;
}

// ============================================================
// IRAN PHONE VALIDATION
// ============================================================

function isValidIranPhone(phone) {
  return /^\+989\d{9}$/.test(phone);
}

// ============================================================
// USER BY ID
// ============================================================

function getUserById(id) {
  return db.prepare(`
    SELECT
      id,
      phone,
      display_name,
      avatar,
      created_at
    FROM users
    WHERE id = ?
  `).get(id);
}

// ============================================================
// PUBLIC USER
// ============================================================

function publicUser(user) {
  if (!user) {
    return null;
  }

  return {
    id: user.id,
    phone: user.phone,

    displayName:
      user.display_name ||
      user.phone,

    avatar:
      user.avatar ||
      null,

    createdAt:
      user.created_at
  };
}

// ============================================================
// JWT
// ============================================================

function generateToken(user) {
  return jwt.sign(
    {
      id: user.id,
      phone: user.phone
    },
    JWT_SECRET,
    {
      expiresIn: "30d"
    }
  );
}

// ============================================================
// AUTH
// ============================================================

function auth(req, res, next) {
  try {
    const header =
      req.headers.authorization || "";

    if (!header.startsWith("Bearer ")) {
      return res.status(401).json({
        ok: false,
        error: "Authentication required"
      });
    }

    const token =
      header.substring(7);

    const decoded =
      jwt.verify(
        token,
        JWT_SECRET
      );

    const user =
      getUserById(decoded.id);

    if (!user) {
      return res.status(401).json({
        ok: false,
        error: "User not found"
      });
    }

    req.user = user;

    next();

  } catch (error) {
    return res.status(401).json({
      ok: false,
      error: "Invalid or expired token"
    });
  }
}

// ============================================================
// OTP RATE LIMIT
// ============================================================

const otpRequests = new Map();

function canRequestOTP(phone) {
  const previous =
    otpRequests.get(phone);

  if (!previous) {
    return true;
  }

  return (
    Date.now() - previous >=
    60000
  );
}

function markOTPRequest(phone) {
  otpRequests.set(
    phone,
    Date.now()
  );
}

// ============================================================
// CLEAN OTP LIMITS
// ============================================================

setInterval(() => {
  const now = Date.now();

  for (
    const [phone, time]
    of otpRequests
  ) {
    if (
      now - time >
      10 * 60 * 1000
    ) {
      otpRequests.delete(phone);
    }
  }
}, 5 * 60 * 1000);

// ============================================================
// NOVA SMS REQUEST
// ============================================================

async function novaSmsRequest(
  endpoint,
  body
) {
  if (!NOVA_SMS_API_KEY) {
    throw new Error(
      "NOVA_SMS_API_KEY is not configured"
    );
  }

  const response =
    await fetch(
      `${NOVA_SMS_URL}${endpoint}`,
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",

          "x-api-key":
            NOVA_SMS_API_KEY
        },

        body:
          JSON.stringify(body)
      }
    );

  let data;

  try {
    data =
      await response.json();
  } catch {
    data = {
      ok: false,
      error:
        "Invalid response from SMS service"
    };
  }

  if (!response.ok) {
    throw new Error(
      data?.error ||
      data?.message ||
      `SMS HTTP ${response.status}`
    );
  }

  return data;
}

// ============================================================
// QWEN REQUEST
// ============================================================

async function ollamaRequest(messages) {
  const url =
    `${OLLAMA_URL}/v1/chat/completions`;

  const requestBody = {
    model: OLLAMA_MODEL,

    messages,

    max_tokens:
      OLLAMA_MAX_TOKENS,

    temperature: 0.2,

    top_p: 0.9,

    stream: false,

    chat_template_kwargs: {
      enable_thinking: false
    }
  };

  console.log("");
  console.log("QWEN REQUEST");
  console.log("URL:", url);
  console.log("MODEL:", OLLAMA_MODEL);
  console.log(
    "MAX TOKENS:",
    OLLAMA_MAX_TOKENS
  );
  console.log(
    "MESSAGES:",
    messages.length
  );

  const response =
    await fetch(
      url,
      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json"
        },

        body:
          JSON.stringify(
            requestBody
          )
      }
    );

  let data = null;

  try {
    data =
      await response.json();
  } catch {
    throw new Error(
      `Ollama returned invalid JSON (HTTP ${response.status})`
    );
  }

  if (!response.ok) {
    throw new Error(
      data?.error?.message ||
      data?.error ||
      `Ollama HTTP ${response.status}`
    );
  }

  return data;
}

// ============================================================
// CLEAN QWEN RESPONSE
// ============================================================

function cleanOllamaAnswer(text) {
  if (
    typeof text !== "string"
  ) {
    return "";
  }

  let answer = text;

  // Remove Qwen thinking
  answer = answer.replace(
    /<think>[\s\S]*?<\/think>/gi,
    ""
  );

  // Remove llama.cpp special tokens
  answer = answer.replace(
    /<\|im_start\|>/gi,
    ""
  );

  answer = answer.replace(
    /<\|im_end\|>/gi,
    ""
  );

  answer = answer.replace(
    /<\|endoftext\|>/gi,
    ""
  );

  return answer.trim();
}

// ============================================================
// CHECK IF AI JUST ECHOED USER
// ============================================================

function normalizeForCompare(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function looksLikeEcho(
  userMessage,
  answer
) {
  const user =
    normalizeForCompare(
      userMessage
    );

  const result =
    normalizeForCompare(
      answer
    );

  if (!user || !result) {
    return false;
  }

  if (result === user) {
    return true;
  }

  if (
    result.length < 250 &&
    (
      result.includes(user) ||
      user.includes(result)
    )
  ) {
    return true;
  }

  return false;
}

// ============================================================
// ROOT
// ============================================================

app.get("/", (req, res) => {
  res.json({
    ok: true,

    service:
      "Nova Messenger API",

    version:
      "5.1.0",

    authentication:
      "Phone + OTP",

    ai:
      "Local Ollama",

    qwen:
      OLLAMA_URL,

    model:
      OLLAMA_MODEL,

    openai:
      "REMOVED",

    time:
      new Date().toISOString()
  });
});

// ============================================================
// HEALTH
// ============================================================

app.get(
  "/api/health",
  async (req, res) => {
    let qwenStatus =
      "offline";

    try {
      const response =
        await fetch(
          `${OLLAMA_URL}/health`
        );

      if (response.ok) {
        qwenStatus =
          "connected";
      }

    } catch {
      qwenStatus =
        "offline";
    }

    res.json({
      ok: true,

      database:
        "connected",

      smsGateway:
        NOVA_SMS_API_KEY
          ? "configured"
          : "not configured",

      novaAI:
        qwenStatus,

      aiProvider:
        "ollama",

      aiModel:
        OLLAMA_MODEL,

      aiURL:
        OLLAMA_URL,

      openai:
        "removed",

      time:
        new Date().toISOString()
    });
  }
);

// ============================================================
// OTP SEND
// ============================================================

app.post(
  "/api/otp/send",
  async (req, res) => {
    try {
      const phone =
        normalizePhone(
          req.body.phone
        );

      if (!phone) {
        return res.status(400).json({
          ok: false,
          error:
            "Phone number is required"
        });
      }

      if (
        !isValidIranPhone(phone)
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Invalid Iranian phone number"
        });
      }

      if (
        !canRequestOTP(phone)
      ) {
        return res.status(429).json({
          ok: false,
          error:
            "Please wait 60 seconds before requesting another OTP"
        });
      }

      markOTPRequest(phone);

      console.log(
        "NOVA OTP SEND:",
        phone
      );

      const result =
        await novaSmsRequest(
          "/api/otp/send",
          {
            phone
          }
        );

      return res.json({
        ok: true,
        phone,
        message: "OTP sent",
        gateway: result
      });

    } catch (error) {
      console.error(
        "OTP SEND ERROR:",
        error.message
      );

      return res.status(500).json({
        ok: false,
        error:
          "Could not send OTP"
      });
    }
  }
);

// ============================================================
// OTP VERIFY
// ============================================================

app.post(
  "/api/otp/verify",
  async (req, res) => {
    try {
      const phone =
        normalizePhone(
          req.body.phone
        );

      const code =
        String(
          req.body.code || ""
        ).trim();

      const displayName =
        String(
          req.body.displayName ||
          ""
        ).trim();

      if (
        !phone ||
        !isValidIranPhone(phone)
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Invalid phone number"
        });
      }

      if (
        !/^\d{6}$/.test(code)
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "OTP must contain 6 digits"
        });
      }

      const result =
        await novaSmsRequest(
          "/api/otp/verify",
          {
            phone,
            code
          }
        );

      if (
        !result ||
        result.ok !== true
      ) {
        return res.status(401).json({
          ok: false,
          error:
            "Invalid or expired OTP"
        });
      }

      let user =
        db.prepare(`
          SELECT *
          FROM users
          WHERE phone = ?
        `).get(phone);

      if (!user) {
        const info =
          db.prepare(`
            INSERT INTO users
            (
              phone,
              display_name
            )
            VALUES
            (?, ?)
          `).run(
            phone,
            displayName ||
              "Nova User"
          );

        user =
          getUserById(
            info.lastInsertRowid
          );

        console.log(
          "NEW USER:",
          phone
        );

      } else if (displayName) {
        db.prepare(`
          UPDATE users
          SET display_name = ?
          WHERE id = ?
        `).run(
          displayName,
          user.id
        );

        user =
          getUserById(
            user.id
          );
      }

      const token =
        generateToken(user);

      res.json({
        ok: true,
        token,
        user:
          publicUser(user)
      });

    } catch (error) {
      console.error(
        "OTP VERIFY ERROR:",
        error.message
      );

      res.status(401).json({
        ok: false,
        error:
          "Invalid or expired OTP"
      });
    }
  }
);

// ============================================================
// ME
// ============================================================

app.get(
  "/api/me",
  auth,
  (req, res) => {
    res.json({
      ok: true,
      user:
        publicUser(
          req.user
        )
    });
  }
);

// ============================================================
// PROFILE
// ============================================================

app.put(
  "/api/profile",
  auth,
  (req, res) => {
    try {
      const displayName =
        String(
          req.body.displayName ||
          ""
        ).trim();

      const avatar =
        req.body.avatar
          ? String(
              req.body.avatar
            )
          : null;

      if (
        displayName.length >
        100
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Display name is too long"
        });
      }

      db.prepare(`
        UPDATE users
        SET
          display_name = ?,
          avatar = ?
        WHERE id = ?
      `).run(
        displayName ||
          "Nova User",

        avatar,

        req.user.id
      );

      const user =
        getUserById(
          req.user.id
        );

      res.json({
        ok: true,
        user:
          publicUser(user)
      });

    } catch (error) {
      console.error(
        "PROFILE ERROR:",
        error.message
      );

      res.status(500).json({
        ok: false,
        error:
          "Could not update profile"
      });
    }
  }
);

// ============================================================
// USERS
// ============================================================

app.get(
  "/api/users",
  auth,
  (req, res) => {
    try {
      const search =
        String(
          req.query.search ||
          ""
        ).trim();

      let users;

      if (search) {
        const pattern =
          `%${search}%`;

        users =
          db.prepare(`
            SELECT
              id,
              phone,
              display_name,
              avatar,
              created_at
            FROM users
            WHERE id != ?
            AND (
              phone LIKE ?
              OR display_name LIKE ?
            )
            ORDER BY
              display_name COLLATE NOCASE
          `).all(
            req.user.id,
            pattern,
            pattern
          );

      } else {
        users =
          db.prepare(`
            SELECT
              id,
              phone,
              display_name,
              avatar,
              created_at
            FROM users
            WHERE id != ?
            ORDER BY
              display_name COLLATE NOCASE
          `).all(
            req.user.id
          );
      }

      res.json({
        ok: true,
        users:
          users.map(
            publicUser
          )
      });

    } catch (error) {
      console.error(
        "USERS ERROR:",
        error.message
      );

      res.status(500).json({
        ok: false,
        error:
          "Could not load users"
      });
    }
  }
);

// ============================================================
// CONTACTS MATCH
// ============================================================

app.post(
  "/api/contacts/match",
  auth,
  (req, res) => {
    try {
      const contacts =
        Array.isArray(
          req.body.contacts
        )
          ? req.body.contacts
          : [];

      if (
        contacts.length > 5000
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Too many contacts"
        });
      }

      const unique =
        new Map();

      for (
        const contact
        of contacts
      ) {
        const rawPhone =
          typeof contact === "string"
            ? contact
            : contact?.phone;

        const phone =
          normalizePhone(
            rawPhone
          );

        if (
          phone &&
          isValidIranPhone(phone)
        ) {
          if (
            !unique.has(phone)
          ) {
            unique.set(
              phone,

              typeof contact ===
              "object"
                ? String(
                    contact.name ||
                    ""
                  ).trim()
                : ""
            );
          }
        }
      }

      const phones =
        [...unique.keys()];

      if (
        phones.length === 0
      ) {
        return res.json({
          ok: true,
          contacts: []
        });
      }

      const placeholders =
        phones
          .map(() => "?")
          .join(",");

      const users =
        db.prepare(`
          SELECT
            id,
            phone,
            display_name,
            avatar,
            created_at
          FROM users
          WHERE phone IN (${placeholders})
          AND id != ?
        `).all(
          ...phones,
          req.user.id
        );

      const result =
        users.map(user => ({
          ...publicUser(user),

          contactName:
            unique.get(
              user.phone
            ) || null
        }));

      res.json({
        ok: true,
        contacts: result
      });

    } catch (error) {
      console.error(
        "CONTACT ERROR:",
        error.message
      );

      res.status(500).json({
        ok: false,
        error:
          "Could not match contacts"
      });
    }
  }
);

// ============================================================
// GET MESSAGES
// ============================================================

app.get(
  "/api/messages/:userId",
  auth,
  (req, res) => {
    try {
      const userId =
        Number(
          req.params.userId
        );

      if (
        !Number.isInteger(userId)
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Invalid user ID"
        });
      }

      const otherUser =
        getUserById(userId);

      if (!otherUser) {
        return res.status(404).json({
          ok: false,
          error:
            "User not found"
        });
      }

      const messages =
        db.prepare(`
          SELECT
            id,
            sender_id,
            receiver_id,
            body,
            message_type,
            media_url,
            created_at
          FROM messages
          WHERE
          (
            sender_id = ?
            AND receiver_id = ?
          )
          OR
          (
            sender_id = ?
            AND receiver_id = ?
          )
          ORDER BY id ASC
        `).all(
          req.user.id,
          userId,
          userId,
          req.user.id
        );

      res.json({
        ok: true,
        messages
      });

    } catch (error) {
      console.error(
        "GET MESSAGES ERROR:",
        error.message
      );

      res.status(500).json({
        ok: false,
        error:
          "Could not load messages"
      });
    }
  }
);

// ============================================================
// SEND TEXT MESSAGE
// ============================================================

app.post(
  "/api/messages",
  auth,
  (req, res) => {
    try {
      const receiverId =
        Number(
          req.body.receiverId
        );

      const body =
        String(
          req.body.body ||
          ""
        ).trim();

      if (
        !Number.isInteger(
          receiverId
        )
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Invalid receiver"
        });
      }

      if (
        receiverId ===
        req.user.id
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "You cannot message yourself"
        });
      }

      if (!body) {
        return res.status(400).json({
          ok: false,
          error:
            "Message is empty"
        });
      }

      if (
        body.length > 10000
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Message is too long"
        });
      }

      const receiver =
        getUserById(
          receiverId
        );

      if (!receiver) {
        return res.status(404).json({
          ok: false,
          error:
            "Receiver not found"
        });
      }

      const info =
        db.prepare(`
          INSERT INTO messages
          (
            sender_id,
            receiver_id,
            body,
            message_type
          )
          VALUES
          (?, ?, ?, 'text')
        `).run(
          req.user.id,
          receiverId,
          body
        );

      const message =
        db.prepare(`
          SELECT *
          FROM messages
          WHERE id = ?
        `).get(
          info.lastInsertRowid
        );

      emitToUser(
        receiverId,
        "message:new",
        message
      );

      emitToUser(
        req.user.id,
        "message:sent",
        message
      );

      res.json({
        ok: true,
        message
      });

    } catch (error) {
      console.error(
        "SEND MESSAGE ERROR:",
        error.message
      );

      res.status(500).json({
        ok: false,
        error:
          "Could not send message"
      });
    }
  }
);

// ============================================================
// DELETE MESSAGE
// ============================================================

app.delete(
  "/api/messages/:messageId",
  auth,
  (req, res) => {
    try {
      const messageId =
        Number(
          req.params.messageId
        );

      if (
        !Number.isInteger(
          messageId
        )
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Invalid message ID"
        });
      }

      const message =
        db.prepare(`
          SELECT *
          FROM messages
          WHERE id = ?
        `).get(messageId);

      if (!message) {
        return res.status(404).json({
          ok: false,
          error:
            "Message not found"
        });
      }

      if (
        message.sender_id !==
        req.user.id
      ) {
        return res.status(403).json({
          ok: false,
          error:
            "You can only delete your own messages"
        });
      }

      db.prepare(`
        DELETE FROM messages
        WHERE id = ?
      `).run(messageId);

      emitToUser(
        message.sender_id,
        "message:deleted",
        {
          id: messageId
        }
      );

      emitToUser(
        message.receiver_id,
        "message:deleted",
        {
          id: messageId
        }
      );

      res.json({
        ok: true,
        message:
          "Message deleted"
      });

    } catch (error) {
      console.error(
        "DELETE MESSAGE ERROR:",
        error.message
      );

      res.status(500).json({
        ok: false,
        error:
          "Could not delete message"
      });
    }
  }
);

// ============================================================
// VOICE MESSAGE
// ============================================================

app.post(
  "/api/voice",
  auth,
  (req, res) => {
    try {
      const receiverId =
        Number(
          req.body.receiverId
        );

      const audio =
        typeof req.body.audio ===
        "string"
          ? req.body.audio
          : "";

      if (
        !Number.isInteger(
          receiverId
        )
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Invalid receiver"
        });
      }

      if (
        receiverId ===
        req.user.id
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "You cannot send voice to yourself"
        });
      }

      const receiver =
        getUserById(
          receiverId
        );

      if (!receiver) {
        return res.status(404).json({
          ok: false,
          error:
            "Receiver not found"
        });
      }

      if (!audio) {
        return res.status(400).json({
          ok: false,
          error:
            "Audio is required"
        });
      }

      const match =
        audio.match(
          /^data:audio\/([a-zA-Z0-9.+-]+);base64,([\s\S]+)$/
        );

      if (!match) {
        return res.status(400).json({
          ok: false,
          error:
            "Invalid audio data"
        });
      }

      let extension =
        match[1].toLowerCase();

      if (
        extension === "x-m4a"
      ) {
        extension = "m4a";
      }

      if (
        extension === "mpeg"
      ) {
        extension = "mp3";
      }

      extension =
        extension.replace(
          /[^a-z0-9]/g,
          ""
        );

      if (!extension) {
        extension = "webm";
      }

      const base64Data =
        match[2].replace(
          /\s/g,
          ""
        );

      let buffer;

      try {
        buffer =
          Buffer.from(
            base64Data,
            "base64"
          );
      } catch {
        return res.status(400).json({
          ok: false,
          error:
            "Invalid base64 audio"
        });
      }

      if (
        !buffer ||
        buffer.length === 0
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Empty audio file"
        });
      }

      if (
        buffer.length >
        10 * 1024 * 1024
      ) {
        return res.status(413).json({
          ok: false,
          error:
            "Audio file is too large"
        });
      }

      const filename =
        `voice-${Date.now()}-${crypto
          .randomBytes(8)
          .toString("hex")}.${extension}`;

      const filepath =
        path.join(
          UPLOAD_DIR,
          filename
        );

      fs.writeFileSync(
        filepath,
        buffer
      );

      const mediaUrl =
        `/uploads/${filename}`;

      const info =
        db.prepare(`
          INSERT INTO messages
          (
            sender_id,
            receiver_id,
            body,
            message_type,
            media_url
          )
          VALUES
          (?, ?, ?, 'voice', ?)
        `).run(
          req.user.id,
          receiverId,
          "Voice message",
          mediaUrl
        );

      const message =
        db.prepare(`
          SELECT *
          FROM messages
          WHERE id = ?
        `).get(
          info.lastInsertRowid
        );

      emitToUser(
        receiverId,
        "message:new",
        message
      );

      emitToUser(
        req.user.id,
        "message:sent",
        message
      );

      console.log(
        "VOICE MESSAGE:",
        req.user.phone,
        "->",
        receiver.phone
      );

      return res.json({
        ok: true,
        message
      });

    } catch (error) {
      console.error(
        "VOICE ERROR:",
        error
      );

      return res.status(500).json({
        ok: false,
        error:
          "Could not upload voice"
      });
    }
  }
);

// ============================================================
// STATIC VOICE FILES
// ============================================================

app.use(
  "/uploads",
  express.static(
    UPLOAD_DIR
  )
);

// ============================================================
// NOVA AI
// ============================================================

app.post(
  "/api/ai",
  auth,
  async (req, res) => {
    try {
      const userMessage =
        String(
          req.body.message ||
          req.body.body ||
          ""
        ).trim();

      if (!userMessage) {
        return res.status(400).json({
          ok: false,
          error:
            "Message is empty"
        });
      }

      if (
        userMessage.length >
        20000
      ) {
        return res.status(400).json({
          ok: false,
          error:
            "Message is too long"
        });
      }

      console.log("");
      console.log(
        "========================================"
      );
      console.log(
        "NOVA AI"
      );
      console.log(
        "User:",
        req.user.phone
      );
      console.log(
        "Message:",
        userMessage
      );
      console.log(
        "========================================"
      );

      // ========================================================
      // NOVA AI SYSTEM PROMPT
      // ========================================================

      const systemPrompt = `
تو Nova AI هستی؛ دستیار هوش مصنوعی پیام‌رسان Nova.

قانون اصلی:
درخواست کاربر را انجام بده، نه اینکه آن را تکرار یا بازنویسی کنی.

زبان:
1. همیشه به زبان آخرین پیام کاربر پاسخ بده.
2. اگر کاربر فارسی نوشت، فارسی جواب بده.
3. اگر کاربر انگلیسی نوشت، انگلیسی جواب بده.
4. اگر کاربر عربی نوشت، عربی جواب بده.
5. فارسی و عربی را اشتباه نگیر.
6. برای کاربر فارسی‌زبان از کلماتی مثل «مرحبا» استفاده نکن.
7. اگر کاربر گفت «فارسی حرف بزن»، فارسی پاسخ بده.

قوانین انجام درخواست:
1. دقیقاً همان کاری را انجام بده که کاربر درخواست کرده است.
2. اگر کاربر گفت «بساز»، واقعاً آن چیز را بساز.
3. اگر کاربر گفت «بنویس»، نتیجه واقعی را بنویس.
4. اگر کاربر گفت «کد بده»، کد واقعی و قابل اجرا بده.
5. درخواست کاربر را تکرار نکن.
6. نگو «می‌توانم برایت بسازم»؛ خودت آن را بساز.
7. اگر درخواست برنامه‌نویسی است، کد واقعی تولید کن.
8. اگر زبان برنامه‌نویسی مشخص شده، همان زبان را استفاده کن.
9. کد را داخل code block مناسب قرار بده.
10. کد ناقص یا pseudocode نده.
11. اگر برنامه به کتابخانه نیاز دارد، دستور نصب آن را هم بده.
12. پاسخ را مستقیم و عملی نگه دار.

مثال بسیار مهم:

کاربر:
برام یه بازی مار با کد پایتون بساز

پاسخ غلط:
یک بازی کامل Snake با Python بساز.

پاسخ غلط:
حتماً، می‌توانم یک بازی Snake برایت بسازم.

پاسخ درست:
کد واقعی و کامل بازی Snake با Python را تولید کن.

اگر کاربر درخواست ساخت یک برنامه یا بازی کرد، باید خود برنامه یا کد آن را تولید کنی.

اگر کاربر گفت:
بساز

به درخواست قبلی توجه کن و همان کار را ادامه بده.

اگر کاربر گفت:
کاملش کن

نسخه کامل درخواست قبلی را تولید کن.

اگر کاربر گفت:
کد کامل بده

کد کامل و قابل اجرا بده.

اگر کاربر گفت:
سلام

پاسخ طبیعی بده:
سلام! 👋 چطور می‌تونم کمکت کنم؟

اگر کاربر پرسید:
تو کی هستی؟

بگو:
من Nova AI هستم، دستیار هوش مصنوعی پیام‌رسان Nova.

درباره Qwen یا llama.cpp صحبت نکن مگر اینکه کاربر مستقیماً درباره فناوری پشت Nova AI سؤال کند.

قانون نهایی:
هرگز درخواست کاربر را به عنوان پاسخ تکرار نکن.
اگر کاربر چیزی خواست، آن را انجام بده.
اگر کد خواست، کد واقعی بنویس.
اگر برنامه خواست، برنامه را تولید کن.

پاسخ‌ها طبیعی، دقیق، مفید و مستقیم باشند.
`.trim();

      // ========================================================
      // BUILD MESSAGES
      // ========================================================

      const messages = [
        {
          role: "system",
          content:
            systemPrompt
        }
      ];

      // ========================================================
      // HISTORY
      // ========================================================

      if (
        Array.isArray(
          req.body.history
        )
      ) {
        let history =
          req.body.history
            .filter(item => {
              return (
                item &&
                (
                  item.role === "user" ||
                  item.role === "assistant"
                ) &&
                typeof item.content ===
                  "string"
              );
            })
            .map(item => ({
              role: item.role,
              content:
                item.content.trim()
            }))
            .filter(item => {
              return (
                item.content.length > 0
              );
            });

        // برای Qwen 0.6B تاریخچه کمتر بهتر است
        history =
          history.slice(-6);

        // جلوگیری از ارسال دوباره پیام فعلی
        if (
          history.length > 0
        ) {
          const last =
            history[
              history.length - 1
            ];

          if (
            last.role === "user" &&
            last.content ===
              userMessage
          ) {
            history.pop();
          }
        }

        messages.push(
          ...history
        );
      }

      // ========================================================
      // CURRENT USER MESSAGE
      // ========================================================

      messages.push({
        role: "user",
        content:
          userMessage
      });

      // ========================================================
      // DEBUG
      // ========================================================

      console.log(
        "MESSAGES TO QWEN:"
      );

      messages.forEach(
        (message, index) => {
          console.log(
            `[${index}] ${message.role}:`,
            message.content.substring(
              0,
              300
            )
          );
        }
      );

      // ========================================================
      // FIRST QWEN REQUEST
      // ========================================================

      let data =
        await ollamaRequest(
          messages
        );

      // ========================================================
      // EXTRACT ANSWER
      // ========================================================

      let answer =
        data
          ?.choices?.[0]
          ?.message?.content ||
        "";

      if (
        !answer &&
        data?.choices?.[0]?.text
      ) {
        answer =
          data.choices[0].text;
      }

      answer =
        cleanOllamaAnswer(
          answer
        );

      // ========================================================
      // ECHO PROTECTION
      // ========================================================

      if (
        looksLikeEcho(
          userMessage,
          answer
        )
      ) {
        console.log(
          "QWEN ECHO DETECTED - RETRYING"
        );

        const retryMessages = [
          {
            role: "system",
            content: `
پاسخ قبلی اشتباه بود.

تو فقط درخواست کاربر را تکرار کردی.
این کار ممنوع است.

اکنون درخواست کاربر را واقعاً انجام بده.

اگر کاربر درخواست کد یا برنامه کرده:
کد واقعی و کامل تولید کن.

اگر کاربر درخواست ساخت بازی کرده:
کد واقعی بازی را تولید کن.

اگر کاربر سؤال پرسیده:
پاسخ واقعی سؤال را بده.
به زبان کاربر پاسخ بده.
 کاربر سوال بانکی خواست جواب بده مثلا قفت شبا چیه بگو به کاربر چیه
 درخواست کاربر را تکرار نکن.
توضیح نده که چه چیزی باید ساخته شود.
خود نتیجه را تولید کن.
            `.trim()
          },
          {
            role: "user",
            content:
              userMessage
          }
        ];

        data =
          await ollamaRequest(
            retryMessages
          );

        answer =
          data
            ?.choices?.[0]
            ?.message?.content ||
          "";

        if (
          !answer &&
          data?.choices?.[0]?.text
        ) {
          answer =
            data.choices[0].text;
        }

        answer =
          cleanOllamaAnswer(
            answer
          );
      }

      // ========================================================
      // EMPTY
      // ========================================================

      if (!answer) {
        console.error(
          "QWEN EMPTY RESPONSE:"
        );

        console.error(
          JSON.stringify(
            data,
            null,
            2
          )
        );

        return res.status(502).json({
          ok: false,
          error:
            "Nova AI did not return a response"
        });
      }

      // ========================================================
      // ANSWER LOG
      // ========================================================

      console.log("");
      console.log(
        "NOVA AI ANSWER:"
      );
      console.log(answer);

      console.log(
        "========================================"
      );

      // ========================================================
      // RESPONSE
      // ========================================================

      return res.json({
        ok: true,

        answer,

        model:
          data?.model ||
          OLLAMA_MODEL,

        provider:
          "ollama"
      });

    } catch (error) {
      console.error("");
      console.error(
        "========================================"
      );
      console.error(
        "NOVA AI ERROR"
      );
      console.error(
        error
      );
      console.error(
        "========================================"
      );

      return res.status(503).json({
        ok: false,

        error:
          "Nova AI is temporarily unavailable",

        details:
          error.message
      });
    }
  }
);

// ============================================================
// ONLINE USERS
// ============================================================

const onlineUsers =
  new Map();

// userId => Set(socketId)

// ============================================================
// ADD SOCKET
// ============================================================

function addSocket(
  userId,
  socketId
) {
  if (
    !onlineUsers.has(userId)
  ) {
    onlineUsers.set(
      userId,
      new Set()
    );
  }

  onlineUsers
    .get(userId)
    .add(socketId);
}

// ============================================================
// REMOVE SOCKET
// ============================================================

function removeSocket(
  userId,
  socketId
) {
  const sockets =
    onlineUsers.get(
      userId
    );

  if (!sockets) {
    return;
  }

  sockets.delete(
    socketId
  );

  if (
    sockets.size === 0
  ) {
    onlineUsers.delete(
      userId
    );
  }
}

// ============================================================
// EMIT USER
// ============================================================

function emitToUser(
  userId,
  event,
  data
) {
  const sockets =
    onlineUsers.get(
      userId
    );

  if (!sockets) {
    return;
  }

  for (
    const socketId
    of sockets
  ) {
    io
      .to(socketId)
      .emit(
        event,
        data
      );
  }
}

// ============================================================
// SOCKET AUTH
// ============================================================

io.use(
  (socket, next) => {
    try {
      const token =
        socket
          .handshake
          ?.auth
          ?.token;

      if (!token) {
        return next(
          new Error(
            "Authentication required"
          )
        );
      }

      const decoded =
        jwt.verify(
          token,
          JWT_SECRET
        );

      const user =
        getUserById(
          decoded.id
        );

      if (!user) {
        return next(
          new Error(
            "User not found"
          )
        );
      }

      socket.user =
        user;

      next();

    } catch {
      next(
        new Error(
          "Invalid token"
        )
      );
    }
  }
);

// ============================================================
// SOCKET CONNECTION
// ============================================================

io.on(
  "connection",
  socket => {
    const user =
      socket.user;

    addSocket(
      user.id,
      socket.id
    );

    console.log(
      "SOCKET CONNECT:",
      user.phone
    );

    io.emit(
      "presence",
      {
        userId:
          user.id,

        online:
          true
      }
    );

    socket.emit(
      "online:users",
      [
        ...onlineUsers.keys()
      ]
    );

    // ========================================================
    // TYPING
    // ========================================================

    socket.on(
      "typing",
      data => {
        try {
          const receiverId =
            Number(
              data?.receiverId
            );

          if (
            !Number.isInteger(
              receiverId
            )
          ) {
            return;
          }

          emitToUser(
            receiverId,

            "typing",

            {
              userId:
                user.id,

              typing:
                Boolean(
                  data?.typing
                )
            }
          );

        } catch {
          // ignore
        }
      }
    );

    // ========================================================
    // DISCONNECT
    // ========================================================

    socket.on(
      "disconnect",
      () => {
        removeSocket(
          user.id,
          socket.id
        );

        console.log(
          "SOCKET DISCONNECT:",
          user.phone
        );

        if (
          !onlineUsers.has(
            user.id
          )
        ) {
          io.emit(
            "presence",
            {
              userId:
                user.id,

              online:
                false
            }
          );
        }
      }
    );
  }
);

// ============================================================
// ============================================================
// NOVA PAY - DEMO WALLET API
// ============================================================

const NOVA_DEMO_STARTING_CREDITS = 100000;
const NOVA_DEMO_MAX_TRANSFER = 5000000;

function ensureNovaDemoWallet(userId) {
  db.prepare(`
    INSERT OR IGNORE INTO demo_wallets (user_id, balance)
    VALUES (?, ?)
  `).run(userId, NOVA_DEMO_STARTING_CREDITS);

  return db.prepare(`
    SELECT user_id, balance, created_at, updated_at
    FROM demo_wallets WHERE user_id = ?
  `).get(userId);
}

// دریافت موجودی
app.get('/api/pay/demo/wallet', auth, (req, res) => {
  try {
    const wallet = ensureNovaDemoWallet(req.user.id);

    return res.json({
      ok: true,
      mode: 'DEMO_ONLY',
      currency: 'NOVA_DEMO_CREDIT',
      currencyName: 'اعتبار آزمایشی Nova',
      balance: wallet.balance,
      notice: 'این اعتبار مجازی است و ارزش پول واقعی ندارد.'
    });
  } catch (error) {
    console.error('NOVA DEMO WALLET ERROR:', error);
    return res.status(500).json({
      ok: false,
      error: 'دریافت کیف پول انجام نشد.'
    });
  }
});

// انتقال اعتبار بین کاربران Nova
app.post('/api/pay/demo/transfer', auth, (req, res) => {
  try {
    const amount = Number(req.body?.amount);
    const receiverPhone = normalizePhone(req.body?.receiverPhone);
    const idempotencyKey = String(req.body?.idempotencyKey || '').trim();
    const description = String(req.body?.description || '').trim().slice(0, 160);

    if (!Number.isSafeInteger(amount) || amount < 1 || amount > NOVA_DEMO_MAX_TRANSFER) {
      return res.status(400).json({
        ok: false,
        error: 'مبلغ انتقال نامعتبر است.'
      });
    }

    if (!idempotencyKey || idempotencyKey.length > 100) {
      return res.status(400).json({
        ok: false,
        error: 'شناسه یکتای انتقال نامعتبر است.'
      });
    }

    if (!receiverPhone) {
      return res.status(400).json({
        ok: false,
        error: 'شماره تلفن مقصد را وارد کنید.'
      });
    }

    const receiver = db.prepare(`
      SELECT id, phone, display_name
      FROM users
      WHERE phone = ?
    `).get(receiverPhone);

    if (!receiver) {
      return res.status(404).json({
        ok: false,
        error: 'کاربر مقصد در Nova پیدا نشد.'
      });
    }

    if (receiver.id === req.user.id) {
      return res.status(400).json({
        ok: false,
        error: 'نمی‌توانید به خودتان انتقال دهید.'
      });
    }

    ensureNovaDemoWallet(req.user.id);
    ensureNovaDemoWallet(receiver.id);

    const performTransfer = db.transaction(() => {
      const previous = db.prepare(`
        SELECT *
        FROM demo_transactions
        WHERE sender_id = ?
          AND idempotency_key = ?
      `).get(req.user.id, idempotencyKey);

      if (previous) {
        return {
          transaction: previous,
          duplicate: true
        };
      }

      const debit = db.prepare(`
        UPDATE demo_wallets
        SET balance = balance - ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
          AND balance >= ?
      `).run(amount, req.user.id, amount);

      if (debit.changes !== 1) {
        const error = new Error('INSUFFICIENT_DEMO_BALANCE');
        error.code = 'INSUFFICIENT_DEMO_BALANCE';
        throw error;
      }

      db.prepare(`
        UPDATE demo_wallets
        SET balance = balance + ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ?
      `).run(amount, receiver.id);

      const inserted = db.prepare(`
        INSERT INTO demo_transactions
          (sender_id, receiver_id, amount, description, idempotency_key)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        req.user.id,
        receiver.id,
        amount,
        description,
        idempotencyKey
      );

      const transaction = db.prepare(`
        SELECT id, sender_id, receiver_id,
               amount, description, created_at
        FROM demo_transactions
        WHERE id = ?
      `).get(inserted.lastInsertRowid);

      return {
        transaction,
        duplicate: false
      };
    });

    const result = performTransfer();
    const wallet = ensureNovaDemoWallet(req.user.id);

    return res.status(result.duplicate ? 200 : 201).json({
      ok: true,
      mode: 'DEMO_ONLY',
      alreadyProcessed: result.duplicate,
      transaction: {
        id: result.transaction.id,
        senderId: result.transaction.sender_id,
        receiverId: result.transaction.receiver_id,
        amount: result.transaction.amount,
        description: result.transaction.description,
        createdAt: result.transaction.created_at
      },
      balance: wallet.balance,
      notice: 'فقط اعتبار آزمایشی منتقل شد؛ هیچ پول واقعی جابه‌جا نشد.'
    });

  } catch (error) {
    if (error.code === 'INSUFFICIENT_DEMO_BALANCE') {
      return res.status(400).json({
        ok: false,
        error: 'موجودی اعتبار آزمایشی کافی نیست.'
      });
    }

    console.error('NOVA DEMO TRANSFER ERROR:', error);

    return res.status(500).json({
      ok: false,
      error: 'انتقال آزمایشی انجام نشد.'
    });
  }
});

// تاریخچه انتقال‌ها
app.get('/api/pay/demo/history', auth, (req, res) => {
  try {
    ensureNovaDemoWallet(req.user.id);

    const transactions = db.prepare(`
      SELECT
        t.id,
        t.sender_id AS senderId,
        t.receiver_id AS receiverId,
        t.amount,
        t.description,
        t.created_at AS createdAt,
        s.display_name AS senderName,
        s.phone AS senderPhone,
        r.display_name AS receiverName,
        r.phone AS receiverPhone
      FROM demo_transactions t
      JOIN users s ON s.id = t.sender_id
      JOIN users r ON r.id = t.receiver_id
      WHERE t.sender_id = ? OR t.receiver_id = ?
      ORDER BY t.id DESC
      LIMIT 100
    `).all(req.user.id, req.user.id);

    return res.json({
      ok: true,
      mode: 'DEMO_ONLY',
      transactions: transactions.map(item => ({
        ...item,
        direction: item.senderId === req.user.id ? 'sent' : 'received'
      }))
    });

  } catch (error) {
    console.error('NOVA DEMO HISTORY ERROR:', error);

    return res.status(500).json({
      ok: false,
      error: 'دریافت تاریخچه انجام نشد.'
    });
  }
});

// 404
// ============================================================

app.use(
  (req, res) => {
    res.status(404).json({
      ok: false,
      error:
        "Route not found"
    });
  }
);

// ============================================================
// GLOBAL ERROR
// ============================================================

app.use(
  (
    error,
    req,
    res,
    next
  ) => {
    console.error(
      "GLOBAL ERROR:",
      error
    );

    res.status(500).json({
      ok: false,
      error:
        "Internal server error"
    });
  }
);

// ============================================================
// START
// ============================================================

server.listen(
  PORT,
  () => {
    console.log("");

    console.log(
      "========================================"
    );

    console.log(
      "       NOVA MESSENGER SERVER"
    );

    console.log(
      "========================================"
    );

    console.log(
      `Server: http://localhost:${PORT}`
    );

    console.log(
      `SMS Gateway: ${NOVA_SMS_URL}`
    );

    console.log(
      "Authentication: Phone + OTP"
    );

    console.log(
      "Contacts: ENABLED"
    );

    console.log(
      "Messages: ENABLED"
    );

    console.log(
      "Voice Messages: ENABLED"
    );

    console.log(
      "Nova AI: LOCAL OLLAMA"
    );

    console.log(
      `Qwen URL: ${OLLAMA_URL}`
    );

    console.log(
      `Qwen Model: ${OLLAMA_MODEL}`
    );

    console.log(
      `Qwen Max Tokens: ${OLLAMA_MAX_TOKENS}`
    );

    console.log(
      `SMS API Key: ${
        NOVA_SMS_API_KEY
          ? "CONFIGURED"
          : "NOT CONFIGURED"
      }`
    );

    console.log(
      `Database: ${DB_FILE}`
    );

    console.log(
      `Voice folder: ${UPLOAD_DIR}`
    );

    console.log(
      "OpenAI: REMOVED"
    );

    console.log(
      "========================================"
    );

    console.log("");
  }
);

// ============================================================
// SHUTDOWN
// ============================================================

function shutdown() {
  console.log("");

  console.log(
    "Shutting down Nova server..."
  );

  try {
    db.close();
  } catch {
    // ignore
  }

  server.close(
    () => {
      process.exit(0);
    }
  );
}

process.on(
  "SIGINT",
  shutdown
);

process.on(
  "SIGTERM",
  shutdown
);