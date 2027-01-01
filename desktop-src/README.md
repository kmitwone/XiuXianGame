# 桌面版源文件

Windows 便携版（Electron）的构建源。`desktop/` 目录为构建产物（不入库，分发走 GitHub Release 附件）。

## 重建步骤

1. 下载 Electron win32-x64 预编译包并解压到 `desktop/`：
   `gh release download vX.Y.Z -R electron/electron -p "electron-vX.Y.Z-win32-x64.zip"`
2. 把本目录三个文件（main.js / package.json / icon.ico）拷入 `desktop/resources/app/`，游戏 `index.html` 同放该目录。
3. exe 重命名：`Electron.exe -> XiuXianGame.exe`。
4. 写入图标与版本信息（rcedit）：
   `rcedit-x64.exe XiuXianGame.exe --set-icon icon.ico --set-file-version 0.4.0 --set-product-version 0.4.0 --set-version-string "ProductName" "元素仙途"`
5. 打包平铺 zip：`tar -a -c -f XiuXianGame-vX.Y.Z-desktop-win64.zip -C desktop .`

## 自动更新机制

main.js 启动 3 秒后请求 GitHub latest release，版本更高时提示下载
`XiuXianGame-vX.Y.Z-desktop-win64.zip`（平铺结构）到 exe 旁，
写出 `_update.ps1`（等待进程退出 → Expand-Archive 覆盖 → 重启 → 自删）。
