# GlassVeil · 雾幕玻璃

> 擦开雨雾，换上你的场景。

可换景的互动雨夜玻璃壁纸：真实滑落雨滴、可擦凝露、硬件景深、雨声白噪，以及一块能拖入 glTF / GLB 的 3D 舞台。

**GlassVeil** is a tactile rain-glass wallpaper: wipe the mist, trace the raindrops, and drop in any glTF/GLB scene. Optional VRM characters are supported.

**Glass**（玻璃）+ **Veil**（薄雾 / 幕布）——一层能被擦开、也能换景的雨夜幕布。

[在线预览](https://xujunjiex.github.io/glassveil/) · [30 秒上手](#30-秒上手) · [导入标准 3D 模型](#导入标准-3d-模型) · [Wallpaper Engine](#wallpaper-engine) · [许可与署名](#许可与署名)

![GlassVeil 预览](./docs/preview.jpg)

*演示搭配了自备 VRM 角色。角色模型不随仓库分发，示例仍按作者要求保留「大肥鱼 打工版 · 木子恶魔」署名。*

## 特性

- **会回应的玻璃**：按住并慢慢划过玻璃，凝露被擦开、雨滴被带走；配置 VRM 角色后，停留会留下掌温与掌印，雾气再缓慢回凝。
- **真实雨滴物理**：移植 Codrops RainEffect 的滑动 / 融合 / 尾迹水珠，配合 HDR 半浮点、4x MSAA、硬件深度纹理与景深。
- **标准 3D 舞台**：`glb` / `gltf` 插拔；支持 `KHR_draco_mesh_compression`、自动落地、统一灯光、PMREM 环境反射；桌面上把模型拖进页面即可即时预览并输出推荐配置。
- **可选 VRM 角色**：用官方 `@pixiv/three-vrm` 渲染；按住玻璃 0.55 秒角色会靠近，慢拖可与擦雾联动，表情、眨眼、眼球与头部跟随都会生效。控制器还对长发、袖口、工牌与待机插兜做了防穿模修正。**仓库不附带任何角色模型**，由你自备。
- **壁纸级运行**：无构建步骤、纯静态；适配 Wallpaper Engine Web 项目、属性面板、全局 FPS 与暂停。
- **克制的界面**：默认只有画面；`?ui=1` 才出现调参浮窗。

## 30 秒上手

需要能跑 ES Module 的现代浏览器（Chrome / Edge / Firefox / Safari）和 WebGL 2。

```bash
git clone https://github.com/xujunjiex/glassveil.git
cd glassveil
python -m http.server 8000
# 打开 http://127.0.0.1:8000/
```

必须通过 HTTP 或 Wallpaper Engine 的 Web 运行时打开，`file://` 会因 ES Module / `fetch` 限制而失败。

常用地址：

| 地址 | 作用 |
| --- | --- |
| `/` | 玻璃 + 雨（默认不加载角色） |
| `/wallpaper.html` | 兼容旧链接，自动跳转到 `/` 并保留参数 |
| `/?ui=1` | 显示调参 / 拖拽换景浮窗 |
| `/?stage=./assets/stage/your-scene.glb` | 临时指定 3D 场景 |
| `/?character=./assets/character/your-avatar.vrm` | 临时指定 VRM 角色 |

默认无角色、无场景时的玻璃状态：

![玻璃交互](./docs/glass-only.jpg)

## 玻璃交互

- **按住并擦**：在画面上按下并滑动；雾气沿真实雨滴路径被划开，雨滴同步被推走。
- **停留**：在同一个位置按住，保留掌印 / 掌温记忆，之后慢慢回凝。
- **角色**（已配置 VRM 时）：按住约 0.55 秒，角色靠近玻璃并切换到放松 / 开心表情；缓慢移动时手掌会跟随；4 秒内连续点按头部 3 次会触发嫌弃 / 避让。
- **调参**：`?ui=1` 可调雨滴密度、雨速、景深、雾量、视差、雨声、FPS 上限、自定义场景路径，并可一键「清空雾气」或「重置雨滴」。面板参数只作用于当前会话。

运行时调试入口：

```js
window.__wp.ready;                         // 是否已就绪
window.__wp.rainGlass.getInfo();           // 雨滴 / 擦雾统计与管线信息
window.__wp.stage.getDebugState();         // hasExternalModel / meshCount / triangleCount
window.__wp.feiyu?.getDebugState();        // 角色状态、表情、靠近 / 手掌强度
window.__wp.setPaused(true);               // 手动暂停
```

## 导入标准 3D 模型

### 场景：glTF 2.0 `.glb` / `.gltf`

**方式 A：长期使用** — 把场景放到 `assets/stage/`，编辑根目录 `stage-config.json`：

```json
{
  "stage": {
    "modelUrl": "./assets/stage/your-scene.glb",
    "position": [0, 0, -0.8],
    "rotation": [0, 0, 0],
    "scale": [1, 1, 1],
    "autoGround": true,
    "castShadow": true,
    "receiveShadow": true,
    "envMapUrl": null,
    "envIntensity": 0.65
  }
}
```

- `.gltf` 的外置 `.bin` / 贴图要放在同目录（或直接使用 `.glb`）。
- 支持 Draco 压缩几何；**未内置 Meshopt、KTX2 / Basis 与其它进阶解码器**，遇到这类模型请先用 Blender / glTF-Transform 之类工具转成标准 glTF 2.0 或 Draco 再导入。
- 镜头默认按「玻璃后的人像」取景（`camera.viewH / viewY`）；导入大场景时可能需要同时调整 `stage.position / scale` 或 `camera.viewH`。
- 加载失败会在控制台给出原因，并保留占位弧幕，不会让玻璃与雨滴停掉。

**方式 B：即时预览** — 打开页面后直接拖入 `.glb`（`.gltf` 连同依赖一起拖入）。页面会立即换景，并在控制台输出归一化后的 `stage-config.json` 建议参数，照抄到配置即可长期使用。

**方式 C：临时** — `?stage=./assets/stage/your-scene.glb`。

### 角色：可选 VRM

仓库**不包含**角色模型。将你有权使用的 `.vrm` 放到 `assets/character/`，然后编辑 `stage-config.json`：

```json
{
  "character": {
    "modelUrl": "./assets/character/your-avatar.vrm",
    "credit": "Model: <模型名> · <作者>"
  }
}
```

- 也可以在地址栏临时测试：`?character=./assets/character/your-avatar.vrm`。
- 按住交互 / 表情等功能要求模型自身提供对应的 VRM 表情；没有的表情会被跳过。
- **请遵守模型自己的许可**。`assets/character/` 下的模型文件已被 `.gitignore` 忽略，避免把有再分发限制的 VRM 误提交。公开演示、截图和再分发前，请核对 VRM meta 里的 `allowRedistribution`、`creditNotation`、`commercialUsage` 等标记，并保留作者要求的署名。
- 示例：`credit` 不填时左下角不显示署名；如模型许可要求署名，请务必填写。

## Wallpaper Engine

1. 把整个 `glassveil/` 目录复制到 Wallpaper Engine 的 `projects/myprojects/`，例如 `.../projects/myprojects/GlassVeil/`。
2. 重启 Wallpaper Engine，在「已安装 / Installed」中选择 **GlassVeil · 雾幕玻璃雨夜**；也可在创建壁纸时选择 Web 项目并指向本目录的 `project.json`。
3. 在属性面板中可调：

| 属性 | 说明 | 默认 |
| --- | --- | --- |
| `rain_density` | 雨滴密度 | 0.65 |
| `rain_speed` | 雨滴速度 | 1.0 |
| `dof_strength` | 背景景深虚化 | 0.35 |
| `base_fog` | 玻璃薄雾 | 0.55 |
| `breath_mist` | 角色呼气哈气雾量 | 0.55 |
| `parallax` | 视差强度 | 1.0 |
| `audio_enabled` | 雨声开关 | 关 |
| `audio_volume` | 雨声音量 | 0.45 |
| `show_credit` | 显示模型署名 | 开 |
| `custom_model` | 自定义 `.glb` / `.gltf` 场景路径 | 空 |

`project.json` 的入口文件是 `index.html`。如需给壁纸加自己的 VRM 角色，编辑目录里的 `stage-config.json`（Wallpaper Engine 属性面板没有暴露角色路径）。

## 文件分工

| 文件 | 作用 |
| --- | --- |
| `index.html` | 独立壁纸页面；默认纯净，`?ui=1` 才显示浮窗 |
| `wallpaper.js` | 入口：读配置、相机视差、属性监听、暂停、FPS 上限、渲染循环 |
| `stage-loader.js` | `GLTFLoader` + Draco、灯光、PMREM 环境、拖拽预览 |
| `rain-glass.js` | HDR 场景缓冲、景深、凝露 / 擦雾、雨滴合成 |
| `codrops-rain.js` | Codrops RainEffect 的雨滴物理移植与雨痕遮罩 |
| `wallpaper-feiyu.js` | 可选 VRM 角色控制、交互表情、掌印 / 呼气数据与雨声白噪 |
| `stage-config.json` | 场景、灯光、相机、玻璃、音频与可选角色的默认配置 |
| `project.json` | Wallpaper Engine Web 壁纸配置与用户属性 |
| `vendor/` | three.js r184、`@pixiv/three-vrm` 3.7.0 运行包、DRACOLoader 与解码器 |
| `assets/rain/` | 雨滴纹理（来自 RainEffect） |
| `assets/stage/` | 放入你自己的 `.glb` / `.gltf` 场景 |
| `assets/character/` | 放入你自己的 `.vrm` 角色（已被 git 忽略） |

## 许可与署名

- 本仓库的原创壁纸代码以 **[MIT](./LICENSE)** 发布。
- 第三方组件与素材：
  - [three.js](https://github.com/mrdoob/three.js) r184 — MIT
  - [@pixiv/three-vrm](https://github.com/pixiv/three-vrm) 3.7.0 — MIT
  - [Draco](https://github.com/google/draco) 解码器 — Apache License 2.0
  - [RainEffect](https://github.com/codrops/RainEffect)（Lucas Bebber / Codrops）— 允许集成到项目中，不得原样再发布；本仓库仅把雨滴纹理和算法作为 GlassVeil 管线的一部分使用
  - 条款与完整许可见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)
- 画面气质与「伸手擦开雨夜玻璃」的原始交互参照：[@meoh-game](https://github.com/meoh-game) 的 *Through the Glass*。GlassVeil 是独立的壁纸模式工程，与原作者无关联。
- **不分发角色模型**：示例中的「大肥鱼 打工版」VRM 内嵌 `allowRedistribution = false`，本仓库不包含该文件或其贴图；截图已保留作者署名。请勿把无再分发许可的模型、贴图或商业字体提交到本仓库。

## 开发与验证

- 纯静态、无构建依赖；改完 JS 后可直接刷新页面。
- 语法 / 配置静态检查：

```bash
node --check wallpaper.js
node --check wallpaper-feiyu.js
node --check stage-loader.js
node --check rain-glass.js
node --check codrops-rain.js
python -m json.tool project.json > /dev/null
python -m json.tool stage-config.json > /dev/null
```

- 2026-12-27 本地实测（headless Chrome，ANGLE / D3D11，**NVIDIA GeForce RTX 4060**）：默认无角色、`?ui=1`、`?stage=Draco GLB`、桌面拖拽 GLB、可选 VRM（按住 2.6 秒触发 `Taffy smiles`）、失效 VRM 回退全部通过；默认页与 VRM 页均为 0 console error / 0 page error / 0 失败请求。另做了角色防穿模检查（头发碰撞体、工牌/手、待机插兜手臂），详见 [docs/VERIFICATION.md](./docs/VERIFICATION.md)。
