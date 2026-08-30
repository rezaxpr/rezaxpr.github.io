# Nova Messenger

Nova is a real-time desktop messenger for Windows and macOS.

## Stack
- Electron desktop app
- Vanilla HTML/CSS/JS frontend
- Node.js + Express backend
- Socket.IO real-time messaging
- SQLite database
- JWT authentication
- bcrypt password hashing

## Requirements
Node.js 20+ and npm.

## Run locally

```bash
npm install
npm run dev
```

The API runs on `http://localhost:3000` and Electron opens the Nova desktop app.

## Build Windows

```bash
npm install
npm run build:win
```

Installers are created in `dist/`.

## Build macOS

Run on a Mac:

```bash
npm install
npm run build:mac
```

The DMG/ZIP will be in `dist/`.

## Production server

Set `NOVA_API_URL` before launching the desktop app if the API is hosted elsewhere:

Windows PowerShell:
```powershell
$env:NOVA_API_URL="https://your-server.example.com"
npm start
```

macOS/Linux:
```bash
NOVA_API_URL=https://your-server.example.com npm start
```

## Important
This starter is a real working messenger foundation, but for public production deployment you should add HTTPS, rate limiting, email verification/password reset, object storage for files, backups, abuse controls, and a proper production database such as PostgreSQL.
