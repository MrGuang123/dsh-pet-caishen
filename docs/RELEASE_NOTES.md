# 阿财 0.3.1

兼容 DSH `0.4.x` 版本线的维护更新，保留 `0.3.0` 的 3D 角色、动画与原生悬浮窗体验。

- `engines.dsh` 放宽为 `>=0.2.1-rc.5 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-0 <0.5.0-0`，覆盖 `0.2.1-rc.5` 起的 `0.2.x`、`0.3.x` 与整个 `0.4.x` 版本线（含预发布），已核对至 DSH `0.4.0-rc.1`。
- DSH `0.4.0-rc.1` 宿主与客户端契约保持兼容，运行代码无需逻辑改动；新增 `origin: "rewind"` 主会话保留回归测试和 `0.4.x` 兼容范围守卫。
- 随版本同步重建 `native/Acai.app`（协议 5、macOS 13+、Apple Silicon／Intel 通用程序、ad-hoc 签名）及摘要清单。

将下面的地址粘贴到 DSH「插件 → 添加插件」，启用后完全退出并重新打开 DSH。

```text
git+https://github.com/MrGuang123/dsh-pet-caishen.git#v0.3.1
```

也可以下载本页的 `dsh-pet-caishen-0.3.1.tgz`，在「添加插件」填写绝对路径。包的 SHA-256 见附件 `SHA256SUMS`。

已完成离线检查、打包、干净安装检查，以及隔离 DSH `0.4.0-rc.1` `web` profile 的 CLI 安装、`--dump-config` 与 `dsh web` 桥接 HTTP 200 验证。日常桌面安装的真实任务与返回聊天流程、浏览器 UI 交互、原生悬浮窗人工复验、Intel 实机和多屏实机仍待验证。[验证记录](https://github.com/MrGuang123/dsh-pet-caishen/blob/v0.3.1/docs/VALIDATION.md)
