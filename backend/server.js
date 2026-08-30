const express = require("express");
const http = require("http");
const cors = require("cors");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Server } = require("socket.io");
const path = require("path");
const fs = require("fs");
const Database = require("better-sqlite3");

// ==========================================
// CONFIG
// ==========================================

const PORT = process.env.PORT || 3000;

const JWT_SECRET =
  process.env.JWT_SECRET ||
  "nova-super-secret-key-change-this";

const app = express();

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*"
  }
});

// ==========================================
// OPENAI API KEY
// ==========================================

const backendDir = __dirname;

const apiKeyFile =
  path.join(backendDir, "api key.txt");

let OPENAI_API_KEY = "";

try {
  if (fs.existsSync(apiKeyFile)) {
    OPENAI_API_KEY =
      fs.readFileSync(apiKeyFile, "utf8").trim();
  }
} catch (error) {
  console.error(
    "OPENAI API KEY FILE ERROR:",
    error
  );
}

if (OPENAI_API_KEY) {
  console.log("OpenAI API: CONNECTED");
} else {
  console.log("OpenAI API: NOT CONNECTED");
  console.log(
    "Create backend/api key.txt and put your OpenAI API key inside."
  );
}

// ==========================================
// MIDDLEWARE
// ==========================================

app.use(
  cors({
    origin: "*"
  })
);

app.use(
  express.json({
    limit: "25mb"
  })
);

app.use(
  express.urlencoded({
    extended: true,
    limit: "25mb"
  })
);

// ==========================================
// DIRECTORIES
// ==========================================

const uploadsDir =
  path.join(
    backendDir,
    "uploads"
  );

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(
    uploadsDir,
    {
      recursive: true
    }
  );
}

app.use(
  "/uploads",
  express.static(
    uploadsDir
  )
);

// ==========================================
// DATABASE
// ==========================================

const dbPath =
  path.join(
    backendDir,
    "nova.db"
  );

const db =
  new Database(
    dbPath
  );

db.pragma(
  "journal_mode = WAL"
);

// ==========================================
// DATABASE TABLES
// ==========================================

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  display_name TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id INTEGER NOT NULL,
  receiver_id INTEGER NOT NULL,
  body TEXT,
  message_type TEXT DEFAULT 'text',
  media_url TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
`);

// ==========================================
// HELPERS
// ==========================================

function createToken(user) {
  return jwt.sign(
    {
      id: user.id,
      username: user.username
    },
    JWT_SECRET,
    {
      expiresIn: "30d"
    }
  );
}

function getUserById(id) {
  return db
    .prepare(`
      SELECT
        id,
        username,
        display_name,
        created_at
      FROM users
      WHERE id = ?
    `)
    .get(id);
}

function authMiddleware(
  req,
  res,
  next
) {
  try {
    const header =
      req.headers.authorization;

    if (!header) {
      return res.status(401).json({
        error:
          "Authentication required"
      });
    }

    const parts =
      header.split(" ");

    if (
      parts.length !== 2 ||
      parts[0] !== "Bearer"
    ) {
      return res.status(401).json({
        error:
          "Invalid authorization header"
      });
    }

    const decoded =
      jwt.verify(
        parts[1],
        JWT_SECRET
      );

    const user =
      getUserById(
        decoded.id
      );

    if (!user) {
      return res.status(401).json({
        error:
          "User not found"
      });
    }

    req.user = user;

    next();

  } catch (error) {
    return res.status(401).json({
      error:
        "Invalid or expired token"
    });
  }
}

// ==========================================
// HEALTH
// ==========================================

app.get(
  "/",
  (req, res) => {
    res.json({
      name:
        "Nova Messenger API",
      status:
        "online",
      version:
        "1.0.0",
      openai:
        Boolean(OPENAI_API_KEY)
    });
  }
);

app.get(
  "/api/health",
  (req, res) => {
    res.json({
      ok: true,
      server:
        "Nova Messenger",
      time:
        new Date().toISOString(),
      openai:
        Boolean(OPENAI_API_KEY)
    });
  }
);

// ==========================================
// REGISTER
// ==========================================

app.post(
  "/api/register",
  async (req, res) => {

    try {

      const username =
        String(
          req.body.username || ""
        )
        .trim()
        .toLowerCase();

      const password =
        String(
          req.body.password || ""
        );

      const displayName =
        String(
          req.body.displayName || ""
        ).trim();

      if (!username) {
        return res.status(400).json({
          error:
            "Username is required"
        });
      }

      if (!password) {
        return res.status(400).json({
          error:
            "Password is required"
        });
      }

      if (username.length < 3) {
        return res.status(400).json({
          error:
            "Username must be at least 3 characters"
        });
      }

      if (password.length < 6) {
        return res.status(400).json({
          error:
            "Password must be at least 6 characters"
        });
      }

      const existing =
        db
          .prepare(`
            SELECT id
            FROM users
            WHERE username = ?
          `)
          .get(username);

      if (existing) {
        return res.status(409).json({
          error:
            "Username is already in use"
        });
      }

      const hash =
        await bcrypt.hash(
          password,
          10
        );

      const result =
        db
          .prepare(`
            INSERT INTO users
            (
              username,
              password,
              display_name
            )
            VALUES
            (
              ?,
              ?,
              ?
            )
          `)
          .run(
            username,
            hash,
            displayName ||
              username
          );

      const user =
        getUserById(
          result.lastInsertRowid
        );

      const token =
        createToken(
          user
        );

      res.json({
        token,
        user
      });

    } catch (error) {

      console.error(
        "REGISTER ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Registration failed"
      });
    }
  }
);

// ==========================================
// LOGIN
// ==========================================

app.post(
  "/api/login",
  async (req, res) => {

    try {

      const username =
        String(
          req.body.username || ""
        )
        .trim()
        .toLowerCase();

      const password =
        String(
          req.body.password || ""
        );

      if (
        !username ||
        !password
      ) {
        return res.status(400).json({
          error:
            "Username and password are required"
        });
      }

      const userRow =
        db
          .prepare(`
            SELECT
              id,
              username,
              password,
              display_name,
              created_at
            FROM users
            WHERE username = ?
          `)
          .get(username);

      if (!userRow) {
        return res.status(401).json({
          error:
            "Username or password is incorrect"
        });
      }

      if (
        !userRow.password ||
        typeof userRow.password !==
          "string"
      ) {
        console.error(
          "LOGIN ERROR: password field is missing for user",
          username
        );

        return res.status(500).json({
          error:
            "User password data is invalid"
        });
      }

      const valid =
        await bcrypt.compare(
          password,
          userRow.password
        );

      if (!valid) {
        return res.status(401).json({
          error:
            "Username or password is incorrect"
        });
      }

      const user =
        getUserById(
          userRow.id
        );

      const token =
        createToken(
          user
        );

      res.json({
        token,
        user
      });

    } catch (error) {

      console.error(
        "LOGIN ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Login failed"
      });
    }
  }
);

// ==========================================
// CURRENT USER
// ==========================================

app.get(
  "/api/me",
  authMiddleware,
  (req, res) => {

    res.json({
      user:
        req.user
    });

  }
);

// ==========================================
// USERS
// ==========================================

app.get(
  "/api/users",
  authMiddleware,
  (req, res) => {

    try {

      const query =
        String(
          req.query.q || ""
        )
        .trim()
        .toLowerCase();

      let users;

      if (query) {

        users =
          db
            .prepare(`
              SELECT
                id,
                username,
                display_name,
                created_at
              FROM users
              WHERE
                id != ?
                AND
                (
                  LOWER(username) LIKE ?
                  OR
                  LOWER(display_name) LIKE ?
                )
              ORDER BY username ASC
              LIMIT 100
            `)
            .all(
              req.user.id,
              `%${query}%`,
              `%${query}%`
            );

      } else {

        users =
          db
            .prepare(`
              SELECT
                id,
                username,
                display_name,
                created_at
              FROM users
              WHERE id != ?
              ORDER BY username ASC
              LIMIT 100
            `)
            .all(
              req.user.id
            );

      }

      res.json({
        users
      });

    } catch (error) {

      console.error(
        "USERS ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not load users"
      });
    }
  }
);

// ==========================================
// GET MESSAGES
// ==========================================

app.get(
  "/api/messages/:userId",
  authMiddleware,
  (req, res) => {

    try {

      const otherUserId =
        Number(
          req.params.userId
        );

      if (
        !Number.isInteger(
          otherUserId
        )
      ) {
        return res.status(400).json({
          error:
            "Invalid user id"
        });
      }

      const messages =
        db
          .prepare(`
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
                AND
                receiver_id = ?
              )
              OR
              (
                sender_id = ?
                AND
                receiver_id = ?
              )
            ORDER BY id ASC
            LIMIT 500
          `)
          .all(
            req.user.id,
            otherUserId,
            otherUserId,
            req.user.id
          );

      res.json({
        messages
      });

    } catch (error) {

      console.error(
        "MESSAGES ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not load messages"
      });
    }
  }
);

// ==========================================
// SEND TEXT MESSAGE
// ==========================================

app.post(
  "/api/messages",
  authMiddleware,
  (req, res) => {

    try {

      const receiverId =
        Number(
          req.body.receiverId
        );

      const body =
        String(
          req.body.body || ""
        ).trim();

      if (
        !Number.isInteger(
          receiverId
        )
      ) {
        return res.status(400).json({
          error:
            "Invalid receiver"
        });
      }

      if (!body) {
        return res.status(400).json({
          error:
            "Message cannot be empty"
        });
      }

      const receiver =
        getUserById(
          receiverId
        );

      if (!receiver) {
        return res.status(404).json({
          error:
            "Receiver not found"
        });
      }

      const result =
        db
          .prepare(`
            INSERT INTO messages
            (
              sender_id,
              receiver_id,
              body,
              message_type
            )
            VALUES
            (
              ?,
              ?,
              ?,
              'text'
            )
          `)
          .run(
            req.user.id,
            receiverId,
            body
          );

      const message =
        db
          .prepare(`
            SELECT
              id,
              sender_id,
              receiver_id,
              body,
              message_type,
              media_url,
              created_at
            FROM messages
            WHERE id = ?
          `)
          .get(
            result.lastInsertRowid
          );

      sendMessageToUsers(
        message
      );

      res.json({
        ok: true,
        message
      });

    } catch (error) {

      console.error(
        "SEND MESSAGE ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not send message"
      });
    }
  }
);

// ==========================================
// VOICE MESSAGE
// ==========================================

app.post(
  "/api/voice",
  authMiddleware,
  (req, res) => {

    try {

      const receiverId =
        Number(
          req.body.receiverId
        );

      const audio =
        String(
          req.body.audio || ""
        );

      const mimeType =
        String(
          req.body.mimeType ||
          "audio/webm"
        );

      if (
        !Number.isInteger(
          receiverId
        )
      ) {
        return res.status(400).json({
          error:
            "Invalid receiver"
        });
      }

      if (!audio) {
        return res.status(400).json({
          error:
            "Audio data is required"
        });
      }

      const receiver =
        getUserById(
          receiverId
        );

      if (!receiver) {
        return res.status(404).json({
          error:
            "Receiver not found"
        });
      }

      const match =
        audio.match(
          /^data:audio\/[^;]+;base64,(.+)$/
        );

      if (!match) {
        return res.status(400).json({
          error:
            "Invalid audio data"
        });
      }

      const buffer =
        Buffer.from(
          match[1],
          "base64"
        );

      if (
        buffer.length >
        20 * 1024 * 1024
      ) {
        return res.status(400).json({
          error:
            "Voice message is too large"
        });
      }

      const extension =
        mimeType.includes("ogg")
          ? "ogg"
          : "webm";

      const filename =
        `voice_${Date.now()}_${Math.random()
          .toString(36)
          .slice(2)}.${extension}`;

      const filepath =
        path.join(
          uploadsDir,
          filename
        );

      fs.writeFileSync(
        filepath,
        buffer
      );

      const mediaUrl =
        `/uploads/${filename}`;

      const result =
        db
          .prepare(`
            INSERT INTO messages
            (
              sender_id,
              receiver_id,
              body,
              message_type,
              media_url
            )
            VALUES
            (
              ?,
              ?,
              '',
              'voice',
              ?
            )
          `)
          .run(
            req.user.id,
            receiverId,
            mediaUrl
          );

      const message =
        db
          .prepare(`
            SELECT
              id,
              sender_id,
              receiver_id,
              body,
              message_type,
              media_url,
              created_at
            FROM messages
            WHERE id = ?
          `)
          .get(
            result.lastInsertRowid
          );

      sendMessageToUsers(
        message
      );

      res.json({
        ok: true,
        message
      });

    } catch (error) {

      console.error(
        "VOICE ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Could not send voice message"
      });
    }
  }
);

// ==========================================
// NOVA AI
// ==========================================

app.post(
  "/api/ai",
  authMiddleware,
  async (req, res) => {

    try {

      const question =
        String(
          req.body.message || ""
        ).trim();

      if (!question) {
        return res.status(400).json({
          error:
            "Message is required"
        });
      }

      if (!OPENAI_API_KEY) {
        return res.status(503).json({
          error:
            "OpenAI API key is not configured"
        });
      }

      const response =
        await fetch(
          "https://api.openai.com/v1/responses",
          {
            method:
              "POST",

            headers: {
              "Content-Type":
                "application/json",

              "Authorization":
                `Bearer ${OPENAI_API_KEY}`
            },

            body:
              JSON.stringify({
                model:
                  "gpt-5-mini",

                instructions:
                  "You are Nova AI, the AI assistant inside Nova Messenger. Answer clearly and helpfully. If the user writes Persian, answer in Persian.",

                input:
                  question
              })
          }
        );

      const data =
        await response.json();

      if (!response.ok) {

        console.error(
          "OPENAI ERROR:",
          data
        );

        return res.status(
          response.status
        ).json({
          error:
            data.error?.message ||
            "OpenAI request failed"
        });
      }

      let answer = "";

      if (
        typeof data.output_text ===
        "string"
      ) {
        answer =
          data.output_text;
      } else if (
        Array.isArray(data.output)
      ) {

        for (
          const item of data.output
        ) {

          if (
            Array.isArray(
              item.content
            )
          ) {

            for (
              const content
              of item.content
            ) {

              if (
                content.type ===
                  "output_text"
              ) {

                answer +=
                  content.text || "";
              }
            }
          }
        }
      }

      answer =
        answer.trim();

      if (!answer) {
        answer =
          "متأسفم، پاسخی دریافت نشد.";
      }

      res.json({
        ok: true,
        answer
      });

    } catch (error) {

      console.error(
        "NOVA AI ERROR:",
        error
      );

      res.status(500).json({
        error:
          "Nova AI request failed"
      });
    }
  }
);

// ==========================================
// SOCKET.IO
// ==========================================

const onlineUsers =
  new Map();

io.use(
  (socket, next) => {

    try {

      const socketToken =
        socket.handshake.auth &&
        socket.handshake.auth.token;

      if (!socketToken) {
        return next(
          new Error(
            "Authentication required"
          )
        );
      }

      const decoded =
        jwt.verify(
          socketToken,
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

    } catch (error) {

      next(
        new Error(
          "Invalid token"
        )
      );
    }
  }
);

io.on(
  "connection",
  socket => {

    const userId =
      socket.user.id;

    onlineUsers.set(
      userId,
      socket.id
    );

    console.log(
      `Nova user online: ${socket.user.username}`
    );

    socket.emit(
      "online",
      {
        ok: true
      }
    );

    socket.on(
      "typing",
      data => {

        if (!data)
          return;

        const to =
          Number(
            data.to
          );

        if (
          !Number.isInteger(to)
        )
          return;

        const targetSocket =
          onlineUsers.get(
            to
          );

        if (!targetSocket)
          return;

        io.to(
          targetSocket
        ).emit(
          "typing",
          {
            from:
              userId,

            isTyping:
              Boolean(
                data.isTyping
              )
          }
        );
      }
    );

    socket.on(
      "disconnect",
      () => {

        if (
          onlineUsers.get(
            userId
          ) === socket.id
        ) {

          onlineUsers.delete(
            userId
          );
        }

        console.log(
          `Nova user offline: ${socket.user.username}`
        );
      }
    );
  }
);

// ==========================================
// SEND SOCKET MESSAGE
// ==========================================

function sendMessageToUsers(
  message
) {

  const senderSocket =
    onlineUsers.get(
      message.sender_id
    );

  const receiverSocket =
    onlineUsers.get(
      message.receiver_id
    );

  if (senderSocket) {

    io.to(
      senderSocket
    ).emit(
      "message:sent",
      message
    );
  }

  if (
    receiverSocket &&
    receiverSocket !==
      senderSocket
  ) {

    io.to(
      receiverSocket
    ).emit(
      "message:new",
      message
    );
  }
}

// ==========================================
// ERROR HANDLER
// ==========================================

app.use(
  (err, req, res, next) => {

    console.error(
      "SERVER ERROR:",
      err
    );

    res.status(500).json({
      error:
        "Internal server error"
    });
  }
);

// ==========================================
// START SERVER
// ==========================================

server.listen(
  PORT,
  () => {

    console.log("");

    console.log(
      "======================================"
    );

    console.log(
      "       NOVA MESSENGER SERVER"
    );

    console.log(
      "======================================"
    );

    console.log(
      `Server: http://localhost:${PORT}`
    );

    console.log(
      `Database: ${dbPath}`
    );

    console.log(
      `Uploads: ${uploadsDir}`
    );

    console.log(
      `OpenAI API: ${
        OPENAI_API_KEY
          ? "CONNECTED"
          : "NOT CONNECTED"
      }`
    );

    console.log(
      "Socket.IO: ENABLED"
    );

    console.log(
      "Voice: ENABLED"
    );

    console.log(
      "Nova AI: ENABLED"
    );

    console.log(
      "======================================"
    );

    console.log("");
  }
);