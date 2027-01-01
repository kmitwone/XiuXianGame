# Cloudflare Pages 部署包

部署到 Cloudflare Pages 的静态站点，包含三个文件：

- `index.html` —— 游戏本体（在线玩入口）
- `version.json` —— 桌面版自动更新清单（主源）
- `app-update.zip` —— 桌面版轻量更新包（仅 resources/app，约 150KB）

## wrangler 部署

```
wrangler pages deploy pages-deploy --project-name xiuxian-game
```

发新版时：更新 index.html / version.json 的 version / 重打 app-update.zip 后重新 deploy 即可。
