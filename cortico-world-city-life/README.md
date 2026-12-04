# 城市生活 · Coopanion World 扩展

给你的 Coopanion 桌宠一套**会自己过日子**的城市生活系统：真实 POI 地图、按天气和记忆生成的每日剧本、同城偶遇、钱包消费，以及可以截图的「本周回顾」卡片。

- 纯原生 Coopanion 扩展（Cortico `world` v6），装进 Coopanion 就能用，**不需要 AstrBot、不需要 Python**
- 免费、开源（MIT），**不需要任何 API Key**
- 内置通用示例城市「星月市」与默认身份「小伴」，不含个人位置或账号信息

## 功能

| 模块 | 说明 |
|---|---|
| 🗺️ 城市地图 | 高德风格 2D 地图，缩放 / 拖拽 / 点图设点；输入任意地标可免 Key 自动抓图建城 |
| 📅 每日剧本 | 按天气、最近三天去过的地方、常去记忆做约束采样，每天 2-3 次外出都带理由 |
| 🌧️ 天气改排 | 下雨自动改室内，气温异常优先室内 |
| 🎭 同城偶遇 | 两个伙伴之间的相遇与关系记忆 |
| 💰 钱包礼物 | 零花钱、消费记账、礼物赠送 |
| 🖼️ ComfyUI 配图 | 可选，本地跑图；不开也能正常用 |
| 📊 本周回顾 | 一键生成一周卡片：去过几处、花销、碰面、新地方，可截图分享 |

## 安装

1. 下载本仓库最新的 `cortico-world-city-life-v*.zip`（或 `npm install` 安装后从扩展目录取）
2. 解压到固定目录，例如 `D:\CoopanionPlugins\cortico-world-city-life`
3. 打开 Coopanion → **扩展** → 从本地路径安装，填入该目录
4. 重启 Coopanion
5. 打开 **World 总览** → 找到「城市生活」→ **激活 World**

### 装完显示「未激活 / 已停用」

Coopanion 有两个开关，容易混：

| 位置 | 管什么 |
|---|---|
| **扩展列表**的电源键 | 这个**包**是否加载 |
| **World 总览**的「激活 World」 | 这个 **World** 是否真正在跑 |

正确顺序：扩展列表确认包已启用 → World 总览点「激活 World」。仍然失败时，总览会直接给出原因（数据目录不可写、城市名空、ComfyUI 地址不合法）。

## 开发

```bash
npm run check   # 编码自检：所有文本必须是 UTF-8（无 BOM）
npm run build   # 重新打包 WebUI（需要 esbuild）
npm test        # 单元测试
```

## 更新记录

见 [CHANGELOG.md](CHANGELOG.md)。

## 许可

[MIT](LICENSE)
