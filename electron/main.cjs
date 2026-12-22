const { app, BrowserWindow, session } = require("electron");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const LIVE_URL = "https://book-voice-reader.vercel.app";
const OUT_DIR = path.join(__dirname, "..", "out");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function startLocalFallbackServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      let filePath = path.join(OUT_DIR, urlPath === "/" ? "index.html" : urlPath);

      if (!filePath.startsWith(OUT_DIR)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }

      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(OUT_DIR, "index.html");
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      });
      fs.createReadStream(filePath).pipe(res);
    });

    server.on("error", () => {
      server.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        resolve({ server, port: addr.port });
      });
    });

    server.listen(3000, "localhost", () => {
      resolve({ server, port: 3000 });
    });
  });
}

let serverRef = null;

async function createWindow() {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
    callback(true);
  });

  const win = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 380,
    minHeight: 600,
    title: "BookVoice",
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Allow Google OAuth sign-in popup windows
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://accounts.google.com")) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
        },
      };
    }
    return { action: "deny" };
  });

  // Load live Vercel URL for automatic updates (cached offline via Service Worker);
  // fall back to bundled local static server if offline on first launch.
  try {
    await win.loadURL(LIVE_URL);
  } catch {
    const { server, port } = await startLocalFallbackServer();
    serverRef = server;
    await win.loadURL(`http://localhost:${port}`);
  }
}

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (serverRef) serverRef.close();
  if (process.platform !== "darwin") app.quit();
});
