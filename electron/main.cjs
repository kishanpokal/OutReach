const { app, BrowserWindow, clipboard, ipcMain, safeStorage, shell } = require("electron");
const { spawn } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const SIDECAR_HOST = "127.0.0.1";
const SIDECAR_PORT = 8765;
const SESSION_TOKEN = crypto.randomBytes(32).toString("hex");

let mainWindow = null;
let sidecarProcess = null;

function getSecretsFilePath() {
  return path.join(app.getPath("userData"), "keychain-secrets.json");
}

function readEncryptedSecretsStore() {
  const filePath = getSecretsFilePath();
  if (!fs.existsSync(filePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return {};
  }
}

function writeEncryptedSecretsStore(store) {
  const filePath = getSecretsFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(store, null, 2), "utf-8");
}

function decryptAllSecrets() {
  const store = readEncryptedSecretsStore();
  const result = {};
  for (const [k, encoded] of Object.entries(store)) {
    if (!encoded) continue;
    try {
      const buf = Buffer.from(encoded, "base64");
      result[k] = safeStorage.isEncryptionAvailable()
        ? safeStorage.decryptString(buf)
        : buf.toString("utf-8");
    } catch {
      // Ignore entries from different OS user context
    }
  }
  return result;
}

function saveSecretToKeychain(key, value) {
  const store = readEncryptedSecretsStore();
  if (!value) {
    delete store[key];
  } else {
    const encrypted = safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(value)
      : Buffer.from(value, "utf-8");
    store[key] = encrypted.toString("base64");
  }
  writeEncryptedSecretsStore(store);
}

function resolveSidecarCommand() {
  if (app.isPackaged) {
    const binName = process.platform === "win32" ? "outreach-engine.exe" : "outreach-engine";
    const binPath = path.join(process.resourcesPath, "sidecar", binName);
    return { command: binPath, args: [], cwd: path.dirname(binPath) };
  }

  const rootDir = path.resolve(__dirname, "..");
  const venvPy =
    process.platform === "win32"
      ? path.join(rootDir, "backend", ".venv", "Scripts", "python.exe")
      : path.join(rootDir, "backend", ".venv", "bin", "python");
  const pythonExec = fs.existsSync(venvPy) ? venvPy : "python";
  return {
    command: pythonExec,
    args: [
      "-m",
      "uvicorn",
      "app.main:app",
      "--app-dir",
      path.join(rootDir, "backend"),
      "--host",
      SIDECAR_HOST,
      "--port",
      String(SIDECAR_PORT),
    ],
    cwd: rootDir,
  };
}

async function waitForSidecarReady(retries = 40) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`http://${SIDECAR_HOST}:${SIDECAR_PORT}/api/health`);
      if (res.ok) return true;
    } catch {
      // sidecar still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function syncKeychainSecretsToSidecar() {
  const secrets = decryptAllSecrets();
  if (Object.keys(secrets).length === 0) return;
  try {
    await fetch(`http://${SIDECAR_HOST}:${SIDECAR_PORT}/api/secrets/sync`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SESSION_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ secrets }),
    });
  } catch {
    // non-fatal during startup
  }
}

function startSidecar() {
  const { command, args, cwd } = resolveSidecarCommand();
  const dataDir = path.join(app.getPath("userData"), "sidecar-data");
  fs.mkdirSync(dataDir, { recursive: true });

  sidecarProcess = spawn(command, args, {
    cwd,
    env: {
      ...process.env,
      OUTREACHFORGE_TOKEN: SESSION_TOKEN,
      OUTREACHFORGE_PORT: String(SIDECAR_PORT),
      OUTREACHFORGE_DATA_DIR: dataDir,
      OUTREACHFORGE_DB_PATH: path.join(dataDir, "outreachforge.db"),
      OUTREACHFORGE_REQUIRE_AUTH: "1",
    },
    stdio: "pipe",
  });

  sidecarProcess.stdout?.on("data", (chunk) => {
    process.stdout.write(`[sidecar] ${chunk}`);
  });
  sidecarProcess.stderr?.on("data", (chunk) => {
    process.stderr.write(`[sidecar] ${chunk}`);
  });
}

function stopSidecar() {
  if (sidecarProcess && !sidecarProcess.killed) {
    sidecarProcess.kill();
    sidecarProcess = null;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: "#0b0d11",
    title: "OutreachForge Desktop",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, "..", "frontend", "dist", "index.html"));
  }
}

function setupAutoUpdater() {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require("electron-updater");
    autoUpdater.checkForUpdatesAndNotify();
  } catch {
    // electron-updater optional when unpacked
  }
}

// Register IPC Handlers
ipcMain.handle("session:getConfig", () => ({
  apiBaseUrl: `http://${SIDECAR_HOST}:${SIDECAR_PORT}`,
  wsBaseUrl: `ws://${SIDECAR_HOST}:${SIDECAR_PORT}`,
  token: SESSION_TOKEN,
  platform: process.platform,
  isElectron: true,
}));

ipcMain.handle("clipboard:writeText", (_event, text) => {
  clipboard.writeText(String(text || ""));
  return true;
});

ipcMain.handle("shell:openExternal", async (_event, rawUrl) => {
  const url = String(rawUrl || "").trim();
  if (!/^https?:\/\//i.test(url)) return false;
  await shell.openExternal(url);
  return true;
});

ipcMain.handle("secrets:save", (_event, { key, value }) => {
  saveSecretToKeychain(String(key), value ? String(value) : null);
  return true;
});

ipcMain.handle("secrets:listKeys", () => Object.keys(readEncryptedSecretsStore()));

app.whenReady().then(async () => {
  startSidecar();
  // Give the PyInstaller sidecar a brief head start, then show UI immediately
  const ready = await waitForSidecarReady(24);
  if (ready) {
    await syncKeychainSecretsToSidecar();
  } else {
    waitForSidecarReady(60).then((ok) => {
      if (ok) syncKeychainSecretsToSidecar();
    });
  }
  createWindow();
  setupAutoUpdater();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("before-quit", () => {
  stopSidecar();
});

app.on("window-all-closed", () => {
  stopSidecar();
  if (process.platform !== "darwin") app.quit();
});
