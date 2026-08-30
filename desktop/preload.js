const { contextBridge } = require("electron");
contextBridge.exposeInMainWorld("nova", { platform: process.platform });
