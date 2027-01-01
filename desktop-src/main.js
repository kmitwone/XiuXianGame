const { app, BrowserWindow, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const https = require("https");

// 2D canvas 游戏无需硬件加速；禁用后可规避部分机型的 GPU 兼容问题
app.commandLine.appendSwitch("disable-gpu");
app.commandLine.appendSwitch("no-sandbox");
app.disableHardwareAcceleration();

function createWindow(){
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    title: "元素仙途 · 格物宗",
    icon: path.join(__dirname, "icon.ico"),
    backgroundColor: "#0d0f14",
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true }
  });
  win.loadFile(path.join(__dirname, "index.html"));
}

/* ================= 自动更新（双模式双源） =================
   主源：Cloudflare Pages（version.json + app-update.zip 轻量包，国内可达）
   兜底：GitHub Releases（全量包）
   mode = "app"  ：仅更新 resources/app（约 200KB，秒下）
   mode = "full" ：全量包（Electron 升级时才用） */

const CF_MANIFEST = "https://xiuxian-game-15b.pages.dev/version.json";
const GH_API = "https://api.github.com/repos/kmitwone/XiuXianGame/releases/latest";
const UPDATER_PS1 = [
  "param([string]$ZipPath, [string]$DestPath)",
  "$ErrorActionPreference = 'SilentlyContinue'",
  "$exe = Join-Path $PSScriptRoot 'XiuXianGame.exe'",
  "for ($i = 0; $i -lt 30; $i++) {",
  "  $p = Get-Process -Name 'XiuXianGame' -ErrorAction SilentlyContinue",
  "  if (-not $p) { break }",
  "  Start-Sleep -Milliseconds 500",
  "}",
  "New-Item -ItemType Directory -Force -Path $DestPath | Out-Null",
  "Expand-Archive -Path $ZipPath -DestinationPath $DestPath -Force",
  "Start-Sleep -Milliseconds 800",
  "Start-Process -FilePath $exe",
  "Remove-Item -Path $ZipPath -Force",
  "Remove-Item -Path (Join-Path $PSScriptRoot '_update.ps1') -Force",
  ""
].join("\r\n");

function isNewer(remote, local){
  const r = remote.split(".").map(Number);
  const l = local.split(".").map(Number);
  for (let i = 0; i < 3; i++){
    if ((r[i] || 0) > (l[i] || 0)) return true;
    if ((r[i] || 0) < (l[i] || 0)) return false;
  }
  return false;
}

function getJSON(url, cb){
  const req = https.get(url, {
    headers: { "User-Agent": "XiuXianGame-App", "Accept": "application/json" }
  }, res => {
    let data = "";
    res.on("data", c => data += c);
    res.on("end", () => {
      try { cb(JSON.parse(data)); } catch (e) { cb(null); }
    });
  });
  req.on("error", () => cb(null));
  req.setTimeout(12000, () => { req.destroy(); cb(null); });
}

function checkUpdate(){
  // 主源：Cloudflare 清单 {version, zip, mode}
  getJSON(CF_MANIFEST, m => {
    if (m && m.version && m.zip && isNewer(String(m.version), app.getVersion())){
      const zipURL = /^https?:/i.test(m.zip) ? m.zip : CF_MANIFEST.replace(/\/version\.json$/, "") + m.zip;
      promptUpdate(String(m.version), zipURL, m.mode === "full" ? "full" : "app");
      return;
    }
    // 兜底：GitHub Releases（全量包）
    getJSON(GH_API, rel => {
      if (!rel || !rel.tag_name) return;
      const tag = rel.tag_name.replace(/^v/, "");
      if (!isNewer(tag, app.getVersion())) return;
      const asset = (rel.assets || []).find(a => /desktop-win64\.zip$/i.test(a.name));
      if (asset) promptUpdate(tag, asset.browser_download_url, "full");
    });
  });
}

function promptUpdate(ver, url, mode){
  const light = mode === "app";
  dialog.showMessageBox({
    type: "info",
    title: "发现新版本",
    message: "新版本 v" + ver + " 已发布！当前版本 v" + app.getVersion(),
    detail: light
      ? "点击「立即更新」下载轻量更新包（约 0.2 MB，数秒完成），存档不受影响。"
      : "点击「立即更新」将自动下载完整更新包（约 150 MB）并完成安装，游戏存档不受影响。",
    buttons: ["立即更新", "下次再说"],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  }).then(({ response }) => {
    if (response === 0) downloadUpdate(ver, url, mode);
  });
}

function downloadUpdate(ver, url, mode){
  const root = path.join(__dirname, "..", "..");
  const dest = mode === "app" ? __dirname : root;   // app 模式覆盖 resources/app；full 模式覆盖根目录
  const zipPath = path.join(root, "_update.zip");
  const file = fs.createWriteStream(zipPath);
  let redirects = 0;
  const get = u => {
    https.get(u, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects < 5){
        redirects++;
        get(res.headers.location);
        return;
      }
      if (res.statusCode !== 200){
        file.close();
        fs.unlink(zipPath, () => {});
        dialog.showMessageBox({ type: "warning", title: "更新失败", message: "下载失败（HTTP " + res.statusCode + "），请稍后到 Release 页手动下载。", buttons: ["好"], noLink: true });
        return;
      }
      res.pipe(file);
      file.on("finish", () => {
        file.close(() => {
          fs.writeFileSync(path.join(root, "_update.ps1"), UPDATER_PS1);
          dialog.showMessageBox({
            type: "info", title: "更新就绪",
            message: "v" + ver + " 更新包已下载完成。",
            detail: "点击「重启更新」完成安装并重新启动游戏。",
            buttons: ["重启更新", "稍后手动更新"],
            defaultId: 0, cancelId: 1, noLink: true
          }).then(({ response }) => {
            if (response === 0){
              const { spawn } = require("child_process");
              spawn("powershell.exe",
                ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(root, "_update.ps1"),
                 "-ZipPath", zipPath, "-DestPath", dest],
                { detached: true, stdio: "ignore", windowsHide: true }
              ).unref();
              app.quit();
            }
          });
        });
      });
    }).on("error", () => {
      file.close();
      fs.unlink(zipPath, () => {});
    });
  };
  get(url);
}

app.whenReady().then(() => {
  createWindow();
  setTimeout(checkUpdate, 3000);
});
app.on("window-all-closed", () => app.quit());
