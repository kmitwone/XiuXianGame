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

/* ================= 自动更新 =================
   流程：启动 3s 后请求 GitHub latest release
   → 比较版本 → 提示用户 → 下载 desktop zip 到 exe 旁
   → 写出 ASCII 更新脚本 _update.ps1 → 确认后退出并由脚本解压覆盖、重启 */

const REPO_API = "https://api.github.com/repos/kmitwone/XiuXianGame/releases/latest";
const UPDATER_PS1 = [
  "param([string]$ZipPath)",
  "$ErrorActionPreference = 'SilentlyContinue'",
  "$root = $PSScriptRoot",
  "$exe = Join-Path $root 'XiuXianGame.exe'",
  "for ($i = 0; $i -lt 30; $i++) {",
  "  $p = Get-Process -Name 'XiuXianGame' -ErrorAction SilentlyContinue",
  "  if (-not $p) { break }",
  "  Start-Sleep -Milliseconds 500",
  "}",
  "Expand-Archive -Path $ZipPath -DestinationPath $root -Force",
  "Start-Sleep -Milliseconds 800",
  "Start-Process -FilePath $exe",
  "Remove-Item -Path $ZipPath -Force",
  "Remove-Item -Path (Join-Path $root '_update.ps1') -Force",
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

function checkUpdate(){
  const req = https.get(REPO_API, {
    headers: { "User-Agent": "XiuXianGame-App", "Accept": "application/vnd.github+json" }
  }, res => {
    let data = "";
    res.on("data", c => data += c);
    res.on("end", () => {
      try {
        const rel = JSON.parse(data);
        const tag = (rel.tag_name || "").replace(/^v/, "");
        if (!tag || !isNewer(tag, app.getVersion())) return;
        const asset = (rel.assets || []).find(a => /desktop-win64\.zip$/i.test(a.name));
        if (!asset) return;
        promptUpdate(tag, asset.browser_download_url);
      } catch (e) { /* 静默 */ }
    });
  });
  req.on("error", () => {});
  req.setTimeout(12000, () => req.destroy());
}

function promptUpdate(ver, url){
  dialog.showMessageBox({
    type: "info",
    title: "发现新版本",
    message: "新版本 v" + ver + " 已发布！当前版本 v" + app.getVersion(),
    detail: "点击「立即更新」将自动下载更新包（约 150 MB）并完成安装，游戏存档不受影响。",
    buttons: ["立即更新", "下次再说"],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  }).then(({ response }) => {
    if (response === 0) downloadUpdate(ver, url);
  });
}

function downloadUpdate(ver, url){
  const root = path.join(__dirname, "..", "..");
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
                ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(root, "_update.ps1"), "-ZipPath", zipPath],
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
