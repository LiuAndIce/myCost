# 部署说明

线上拓扑：`浏览器 / Android → Cloudflare → Nginx:443 → 127.0.0.1:18766 → mycost-api`。

- 静态发布目录：`/var/www/mycost/current`
- 服务端源码：`/opt/mycost/server.cjs`
- SQLite 数据库：`/var/lib/mycost/ledger.sqlite`
- 本机备份：`/var/lib/mycost/backups/`，由 `/etc/cron.d/mycost-backup` 每日保留最近 7 份
- Nginx：`/etc/nginx/conf.d/yueji-mycost.conf`
- 容器：`mycost-api`，Node 22 固定镜像，非 root，监听回环地址

## 更新

先在独立目录构建并运行检查，然后复制到新的发布目录，再原子切换 `/var/www/mycost/current`。数据库迁移必须向后兼容，切换前先运行备份：

```bash
docker exec -i mycost-api node < /opt/mycost/backup.cjs
nginx -t && systemctl reload nginx
```

线上配置不放入 Git。服务端接口只允许正式 HTTPS Origin，所有用户账本按服务端会话隔离。

v1.2.0 的静态发布目录为 `/var/www/mycost/releases/1.2.0-1993abf`，`current` 指向它。服务端脚本位于 `/opt/mycost/server.cjs`，前一版备份为 `/opt/mycost/server.cjs.bak-20261211-v1.2.0`。本次数据库结构未变。

v1.2.0 增加可选模型服务配置 `CLASSIFY_API_URL`、`CLASSIFY_API_KEY`、`CLASSIFY_MODEL`，只通过容器环境注入，不能写入静态目录、仓库、发布包或日志。三项均有效时接口才会启用；调用额度不足时页面仍可保留规则分类。目前本机通义密钥返回 `429 limit_requests`，线上没有注入模型密钥，按钮显示未配置。额度恢复或更换可用密钥后，先用虚构交易验证服务商返回正常，再通过容器环境注入并重建容器。

## 回退

保留上一版发布目录。回退前备份数据库，切换 `current` 到上一版并执行 `nginx -t && systemctl reload nginx`。不要删除数据库、备份、证书或发布签名密钥。

## 安全边界

不要开放 `18766` 到公网；不要把 `/var/lib/mycost`、`/etc/mycost-signing` 或 `.env` 复制进仓库；不要使用临时调试账号作为真实账号。
