const express = require("express");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const app = express();

const PORT = process.env.PORT || 4000;

// ================================
// CONFIG
// ================================

const SERVICE_DIR = __dirname;

const NOVA_API_KEY_FILE = path.join(
  SERVICE_DIR,
  "api key.txt"
);

const MOBILE_API_KEY_FILE = path.join(
  SERVICE_DIR,
  "Api Key Mobile.txt"
);

const DATA_DIR = path.join(
  SERVICE_DIR,
  "data"
);

const OTP_FILE = path.join(
  DATA_DIR,
  "otps.json"
);

const HTTP_SMS_FROM = "+989148813378";

const HTTP_SMS_URL =
  "https://api.httpsms.com/v1/messages/send";

// ================================
// DIRECTORIES
// ================================

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, {
    recursive: true
  });
}

// ================================
// LOAD API KEYS
// ================================

let NOVA_API_KEY = "";
let HTTP_SMS_API_KEY = "";

try {
  NOVA_API_KEY = fs
    .readFileSync(
      NOVA_API_KEY_FILE,
      "utf8"
    )
    .trim();

  HTTP_SMS_API_KEY = fs
    .readFileSync(
      MOBILE_API_KEY_FILE,
      "utf8"
    )
    .trim();

} catch (error) {
  console.error(
    "API KEY FILE ERROR:",
    error.message
  );

  process.exit(1);
}

if (!NOVA_API_KEY) {
  console.error(
    "ERROR: api key.txt is empty."
  );

  process.exit(1);
}

if (!HTTP_SMS_API_KEY) {
  console.error(
    "ERROR: Api Key Mobile.txt is empty."
  );

  process.exit(1);
}

// ================================
// EXPRESS
// ================================

app.use(
  express.json({
    limit: "1mb"
  })
);

app.use(
  express.urlencoded({
    extended: true,
    limit: "1mb"
  })
);

// ================================
// OTP STORAGE
// ================================

function loadOTPs() {
  try {
    if (!fs.existsSync(OTP_FILE)) {
      return {};
    }

    return JSON.parse(
      fs.readFileSync(
        OTP_FILE,
        "utf8"
      ) || "{}"
    );

  } catch (error) {
    console.error(
      "OTP LOAD ERROR:",
      error.message
    );

    return {};
  }
}

function saveOTPs(data) {
  fs.writeFileSync(
    OTP_FILE,
    JSON.stringify(
      data,
      null,
      2
    ),
    "utf8"
  );
}

let otpStore = loadOTPs();

// ================================
// PHONE
// ================================

function normalizePhone(phone) {
  let value = String(phone || "")
    .trim()
    .replace(/\s+/g, "")
    .replace(/-/g, "");

  if (value.startsWith("0098")) {
    value =
      "+" +
      value.slice(2);
  }

  if (value.startsWith("98")) {
    value =
      "+" +
      value;
  }

  if (value.startsWith("09")) {
    value =
      "+98" +
      value.slice(1);
  }

  return value;
}

function isValidIranPhone(phone) {
  return /^\+989\d{9}$/.test(phone);
}

// ================================
// OTP
// ================================

function generateOTP() {
  return crypto
    .randomInt(
      100000,
      1000000
    )
    .toString();
}

function hashOTP(code) {
  return crypto
    .createHash("sha256")
    .update(code)
    .digest("hex");
}

function compareHash(a, b) {
  try {
    const bufferA =
      Buffer.from(a, "hex");

    const bufferB =
      Buffer.from(b, "hex");

    if (
      bufferA.length !==
      bufferB.length
    ) {
      return false;
    }

    return crypto.timingSafeEqual(
      bufferA,
      bufferB
    );

  } catch {
    return false;
  }
}

// ================================
// NOVA API KEY
// ================================

function requireApiKey(
  req,
  res,
  next
) {
  const key =
    req.headers["x-api-key"] ||
    req.headers.authorization?.replace(
      /^Bearer\s+/i,
      ""
    );

  if (!key) {
    return res.status(401).json({
      ok: false,
      error: "API key required"
    });
  }

  if (key !== NOVA_API_KEY) {
    return res.status(401).json({
      ok: false,
      error: "Invalid API key"
    });
  }

  next();
}

// ================================
// RATE LIMIT
// ================================

function canRequestOTP(phone) {
  const record =
    otpStore[phone];

  if (!record) {
    return true;
  }

  return (
    Date.now() -
      record.lastSent >=
    60 * 1000
  );
}

// ================================
// httpSMS
// ================================

async function sendSMS(
  phone,
  code
) {
  const message =
    `Nova Messenger verification code: ${code}`;

  console.log("");
  console.log(
    "================================"
  );

  console.log(
    "httpSMS SEND"
  );

  console.log(
    "From:",
    HTTP_SMS_FROM
  );

  console.log(
    "To:",
    phone
  );

  try {
    const response =
      await fetch(
        HTTP_SMS_URL,
        {
          method: "POST",

          headers: {
            "Content-Type":
              "application/json",

            "x-api-key":
              HTTP_SMS_API_KEY
          },

          body:
            JSON.stringify({
              content:
                message,

              from:
                HTTP_SMS_FROM,

              to:
                phone
            })
        }
      );

    const text =
      await response.text();

    let data;

    try {
      data =
        JSON.parse(text);
    } catch {
      data =
        text;
    }

    console.log(
      "httpSMS STATUS:",
      response.status
    );

    if (!response.ok) {
      console.error(
        "httpSMS ERROR:",
        data
      );

      return {
        success: false,
        error: data
      };
    }

    console.log(
      "httpSMS SUCCESS"
    );

    return {
      success: true,
      data: data
    };

  } catch (error) {
    console.error(
      "httpSMS CONNECTION ERROR:",
      error.message
    );

    return {
      success: false,
      error: error.message
    };
  }
}

// ================================
// HOME
// ================================

app.get(
  "/",
  (req, res) => {
    res.json({
      name:
        "Nova SMS Service",

      status:
        "online",

      smsGateway:
        "httpSMS",

      sender:
        HTTP_SMS_FROM
    });
  }
);

// ================================
// HEALTH
// ================================

app.get(
  "/api/health",
  (req, res) => {
    res.json({
      ok: true,

      service:
        "Nova SMS Service",

      time:
        new Date().toISOString(),

      smsGateway:
        "httpSMS",

      sender:
        HTTP_SMS_FROM
    });
  }
);

// ================================
// SEND OTP
// ================================

app.post(
  "/api/otp/send",
  requireApiKey,
  async (req, res) => {
    try {
      const phone =
        normalizePhone(
          req.body.phone
        );

      console.log(
        "OTP REQUEST:",
        phone
      );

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
            "Please wait 60 seconds"
        });
      }

      const code =
        generateOTP();

      const now =
        Date.now();

      otpStore[phone] = {
        codeHash:
          hashOTP(code),

        createdAt:
          now,

        expiresAt:
          now +
          2 * 60 * 1000,

        lastSent:
          now,

        attempts:
          0
      };

      saveOTPs(
        otpStore
      );

      const result =
        await sendSMS(
          phone,
          code
        );

      if (!result.success) {
        delete otpStore[phone];

        saveOTPs(
          otpStore
        );

        return res.status(502).json({
          ok: false,

          error:
            "SMS provider failed",

          details:
            result.error
        });
      }

      return res.json({
        ok: true,

        message:
          "OTP generated and sent",

        phone:
          phone
      });

    } catch (error) {
      console.error(
        "SEND OTP ERROR:",
        error
      );

      return res.status(500).json({
        ok: false,

        error:
          "Could not send OTP"
      });
    }
  }
);

// ================================
// VERIFY OTP
// ================================

app.post(
  "/api/otp/verify",
  requireApiKey,
  (req, res) => {
    try {
      const phone =
        normalizePhone(
          req.body.phone
        );

      const code =
        String(
          req.body.code || ""
        ).trim();

      if (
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

      const record =
        otpStore[phone];

      if (!record) {
        return res.status(400).json({
          ok: false,
          error:
            "OTP not found or expired"
        });
      }

      if (
        record.expiresAt <
        Date.now()
      ) {
        delete otpStore[phone];

        saveOTPs(
          otpStore
        );

        return res.status(400).json({
          ok: false,
          error:
            "OTP expired"
        });
      }

      if (
        record.attempts >= 5
      ) {
        delete otpStore[phone];

        saveOTPs(
          otpStore
        );

        return res.status(429).json({
          ok: false,
          error:
            "Too many attempts"
        });
      }

      record.attempts += 1;

      const valid =
        compareHash(
          hashOTP(code),
          record.codeHash
        );

      if (!valid) {
        saveOTPs(
          otpStore
        );

        return res.status(401).json({
          ok: false,

          error:
            "Invalid OTP",

          attemptsLeft:
            5 -
            record.attempts
        });
      }

      delete otpStore[phone];

      saveOTPs(
        otpStore
      );

      return res.json({
        ok: true,

        verified:
          true,

        phone:
          phone
      });

    } catch (error) {
      console.error(
        "VERIFY OTP ERROR:",
        error
      );

      return res.status(500).json({
        ok: false,

        error:
          "Could not verify OTP"
      });
    }
  }
);

// ================================
// START SERVER
// ================================

app.listen(
  PORT,
  () => {
    console.log("");
    console.log(
      "======================================"
    );
    console.log(
      "        NOVA SMS SERVICE"
    );
    console.log(
      "======================================"
    );
    console.log(
      `Server: http://localhost:${PORT}`
    );
    console.log(
      "OTP: ENABLED"
    );
    console.log(
      "Nova API Key: LOADED"
    );
    console.log(
      "httpSMS API Key: LOADED"
    );
    console.log(
      "SMS Gateway: httpSMS"
    );
    console.log(
      `SMS Sender: ${HTTP_SMS_FROM}`
    );
    console.log(
      "======================================"
    );
  }
);