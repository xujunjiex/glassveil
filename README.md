# GlassVeil · 雾幕玻璃

> 可触摸的互动雨夜玻璃 · 肥鱼 VRM · 完整控制台

**GlassVeil** 是一个纯静态的互动雨夜玻璃项目：擦开凝露、划过雨滴、导入 glTF/GLB 场景，并在完整的交互控制台里与肥鱼 VRM 角色互动。

**Glass**（玻璃）+ **Veil**（薄雾 / 幕布）——一层能被擦开、也能换景的雨夜幕布。

[在线预览](https://xujunjiex.github.io/glassveil/) · [快速开始](#快速开始) · [完整交互控制台](#完整交互控制台) · [导入模型](#导入模型) · [许可与署名](#许可与署名)

![GlassVeil 控制台预览](./docs/preview.jpg)

*截图使用本地自备的「大肥鱼 打工版」VRM；模型不随仓库分发，画面按作者要求保留署名。*

## 当前仓库是什么

- 当前 `main` 是 **GlassVeil 互动应用**：我们优化过的玻璃 / 雨渲染、肥鱼角色、模型导入和完整控制台。
- 原始的参考项目（含原版角色与玩法）在本地 `.ref/`，**不提交**，也不参与运行。
- 之前的 Wallpaper Engine 打包版本保留在 `wallpaper` 分支，作为后续壁纸计划；当前 `main` 不再以它作为入口。
- 玻璃、雨滴、控制台和角色代码均来自当前项目自己的工作分支，运行时不依赖 `.ref/`。

## 特性

- **会有回应的玻璃**：按住并慢慢划过玻璃，凝露被擦开、雨滴被带走；停留会留下掌温与缓慢回凝的雾；鼠标擦除范围可在控制台单独调（10–90 mm，默认 28 mm）。
- **可读的雨夜背景**：默认舞台是项目自写的程序化雨夜淋浴间（釉面砖、雨窗、淋浴杆 / 花洒、置物槽与暖灯）。擦开凝露后能读出背景细节；运行时不使用原版参考项目的背景代码或贴图。
- **优化过的雨夜玻璃**：移植 Codrops RainEffect 的滑动 / 融合 / 尾迹水珠，配合 HDR 半浮点、4x MSAA、硬件深度纹理与景深；雾、擦痕、呼气与雨滴共同作用。
- **真实几何接触**：肥鱼 VRM 的可见蒙皮几何会每帧写入世界 Z 接触遮罩；手掌、手指贴近玻璃时按真实轮廓擦除雾气并烘干接触区水珠，与鼠标擦除是两条独立通道；不再用单个屏幕掌心圆近似。
- **肥鱼 VRM 角色**：按住玻璃约 0.55 秒，肥鱼会靠近；表情、眨眼、眼球与头部跟随、举手贴玻璃、接触擦雾和呼气都会生效。擦玻璃时三种轻松表情（`happy` / `Taffy smiles` / `relaxed`）按节奏轮换；手臂优先，身体不再跟着鼠标跑——只有手臂确实够不到时，身体才以很慢的速度做最小横向补位；上方够不到时也不拖动身体。控制器还包含头发 / 手臂碰撞、袖口与工牌避让等防穿模处理。
- **完整交互控制台**：默认展开、可收起；雨量 / 雨速 / 景深 / 雾量 / 鼠标擦除范围 / 视差 / 音频 / FPS，场景与角色导入，表情播放，暂停，恢复默认场景，清空雾气与重置雨滴。
- **标准 3D 舞台导入**：`glb` / `gltf` 插拔；支持 `KHR_draco_mesh_compression`；文件选择、拖拽或配置路径三种方式。
- **纯静态**：不需要构建步骤；Chrome / Edge / Firefox / Safari（需要 WebGL 2）。

## 快速开始

需要能运行 ES Module 的现代浏览器和 WebGL 2。**必须通过 HTTP 打开**，`file://` 会因模块与 `fetch` 限制失败。

```bash
git clone https://github.com/xujunjiex/glassveil.git
cd glassveil

# 模型不随仓库分发。要复现肥鱼角色，把你有权使用的 feiyuke.vrm 放到这里：
# assets/character/feiyuke.vrm

python -m http.server 8000
# 打开 http://127.0.0.1:8000/
```

> 如果本地 Python 的静态服务器把 `.wasm` 作为错误 MIME 返回，请换成会正确设置 MIME 的静态服务器；Draco 压缩场景需要 `.wasm` 正确加载。

常用地址：

| 地址 | 作用 |
| --- | --- |
| `/` | GlassVeil 互动应用，完整控制台默认展开 |
| `/?ui=0` | 初始隐藏控制台（右上角「控制台」按钮可重新打开） |
| `/?stage=./assets/stage/your-scene.glb` | 临时指定 3D 场景 |
| `/?character=./assets/character/your-avatar.vrm` | 临时指定 VRM 角色 |

## 完整交互控制台

控制台默认显示在右上角，可用 `×` 收起，再点右上角「控制台」打开。`?ui=0` 可以让它初始隐藏。

控制台包含：

- **玻璃与雨**：雨滴密度、雨滴速度、背景景深、玻璃薄雾、鼠标擦除范围（10–90 mm，默认 28 mm）、呼气雾量、视差强度、雨声音量 / 开关、FPS 上限。
- **场景导入**：选择 `.glb` / `.gltf` 文件临时预览；拖拽到页面；或输入长期场景路径后点「应用场景路径」。
- **角色导入**：选择 `.vrm` 文件临时加载；角色署名输入框；`显示模型署名` 开关。
- **角色交互**：角色加载后，可在「手动表情」里选表情并播放 / 清除。
- **快捷操作**：暂停 / 继续画面、恢复默认场景、清空雾气、重置雨滴、恢复初始参数。
- **状态提示**：模型加载结果、场景统计与错误信息会显示在控制台底部。

控制台文档里的“临时”导入只作用于当前会话；长期使用请把模型放入 `assets/` 并写入 `stage-config.json`。

## 玻璃与角色交互

- **按住并擦**：在画面上按下并滑动；雾气沿真实雨滴路径被划开，雨滴同步被推走。
- **鼠标擦除范围**：控制台滑块从 10 mm 到 90 mm，默认 28 mm；数值显示为毫米，并即时作用于擦雾与雨滴带离半径。
- **停留**：在同一个位置按住，保留掌印 / 掌温记忆，之后雾气慢慢回凝。
- **鼠标与角色是两套擦除通道**：鼠标线段擦除和角色几何接触可以同时工作，也可以各自独立触发。角色接触来自 VRM 可见网格逐像素写入的接触遮罩；关闭鼠标擦除后，手 / 手指贴近玻璃仍会按真实轮廓擦雾。接触区内的雨滴水珠也会被同步烘干。
- **肥鱼**：按住约 0.55 秒会靠近玻璃；手臂先伸向鼠标，只有横向够不到时才让身体以 0.15 m/s 慢速补位，身体不再随鼠标平移或上下漂移；接触擦雾与呼气会清除、增厚雾气；按头部的交互会触发嫌弃 / 避让，表情、眨眼和注视持续工作。肥鱼是短臂角色，鼠标移到头顶上方时手会停在脸侧最高可达的贴玻璃位置，也不会拖动身体到头顶。
- **擦玻璃表情轮换**：按住并擦 / 停留时按 1.35 秒轮换 `happy → Taffy smiles → relaxed → happy`；`think` / `daze` / `dislike` 只在待机和戳头时出现，不再用在擦玻璃；`surprise` / `surprised`（震惊 / 星星眼相关）与 `❤️`（爱心眼）不自动触发，仍可从「手动表情」里显式播放。
- **表情**：在控制台里用「手动表情」播放角色自带的表情；示例模型里可用 `happy`、`Taffy smiles`、`dislike`、`daze`、`think` 等。
- **暂停**：控制台里的「暂停画面」会暂停渲染和音频，再点「继续画面」恢复。

运行时调试入口：

```js
window.__wp.ready;                         // 是否已就绪
window.__wp.rainGlass.getInfo();           // 雨滴 / 擦雾统计与管线信息
window.__wp.stage.getDebugState();         // hasExternalModel / meshCount / triangleCount
window.__wp.feiyu?.getDebugState();        // 角色状态、表情、靠近 / 手掌强度
window.__wp.setPaused(true);               // 手动暂停
```

## 导入模型

### 场景：glTF 2.0 `.glb` / `.gltf`

**方式 A：控制台文件选择** — 点「选择场景文件（.glb / .gltf）」，可一次选择 `.gltf` 及其 `.bin` / 贴图。模型会立即替换舞台并临时归一化；控制台会输出建议的 `stage-config.json` 参数。

**方式 B：拖拽** — 打开页面后直接把 `.glb`（或 `.gltf` 与依赖文件）拖进页面；效果与文件选择相同。

**方式 C：长期配置** — 把场景放到 `assets/stage/`，编辑根目录 `stage-config.json`：

```json
{
  "stage": {
    "modelUrl": "./assets/stage/your-scene.glb",
    "position": [0, 0, -0.8],
    "rotation": [0, 0, 0],
    "scale": [1, 1, 1],
    "autoGround": true,
    "castShadow": true,
    "receiveShadow": true
  }
}
```

- `.gltf` 的外置 `.bin` / 贴图要放在同目录，或直接使用 `.glb`。
- 支持 Draco 压缩几何；**未内置 Meshopt、KTX2 / Basis 等进阶解码器**，遇到这类模型请先用工具转成标准 glTF 2.0 或 Draco。
- 镜头按“玻璃后的人像”取景（`camera.viewH / viewY`）；导入大场景时可按需调整 `stage.position / scale`。
- 加载失败会在控制台给出原因，并保留自写的程序化雨夜淋浴间背景，不会让玻璃与雨滴停掉。

**方式 D：临时地址** — `?stage=./assets/stage/your-scene.glb`。

### 角色：肥鱼 VRM / 自定义 VRM

仓库**不包含**角色模型。当前 `stage-config.json` 指向：

```json
{
  "character": {
    "modelUrl": "./assets/character/feiyuke.vrm",
    "credit": "Model: 大肥鱼 打工版 · 木子恶魔"
  }
}
```

- 要复现肥鱼，把模型放到 `assets/character/feiyuke.vrm`；也可以点控制台的「选择 VRM 角色文件」临时加载，或使用 `?character=...`。
- 本仓库不提交 `feiyuke.vrm`：模型内嵌许可为 `allowRedistribution = false`。截图中的角色只用于展示，署名保留在左下角。
- 请遵守模型自己的许可。`assets/character/` 下的模型已被 `.gitignore` 忽略；公开演示、截图与再分发前，请核对 VRM meta 的 `allowRedistribution`、`creditNotation`、`commercialUsage` 等标记。
- 按住交互 / 表情功能要求模型自带对应 VRM 表情；缺少的表情会跳过。

## 文件分工

| 文件 | 作用 |
| --- | --- |
| `index.html` | GlassVeil 入口页面与完整控制台骨架 |
| `wallpaper.js` | 应用入口：配置、相机、控制台、场景 / 角色导入、暂停、FPS、渲染循环 |
| `wallpaper-feiyu.js` | 肥鱼 VRM 接入、IK、表情、眨眼、注视、SpringBone 与防穿模 |
| `stage-loader.js` | `GLTFLoader` + Draco、灯光、PMREM 环境、自写程序化雨夜背景、文件选择与拖拽预览 |
| `rain-glass.js` | HDR 场景缓冲、景深、凝露 / 擦雾、角色几何接触遮罩、雨滴合成 |
| `codrops-rain.js` | Codrops RainEffect 的雨滴物理移植与雨痕遮罩 |
| `glass-settings.js` | 鼠标擦除范围与角色接触阈值等共享参数（浏览器模块与 Node 单测共用） |
| `character-policy.js` | 擦玻璃表情轮换、短臂护脸与手臂够不到时的最小身体补位等纯函数 |
| `tests/` | `node --test` 参数 / 接触阈值 / 角色互动策略单测 |
| `stage-config.json` | 场景、灯光、相机、玻璃、音频与角色默认配置 |
| `vendor/` | three.js r184、`@pixiv/three-vrm` 3.7.0 运行包、DRACOLoader 与解码器 |
| `assets/rain/` | 雨滴纹理（来自 RainEffect） |
| `assets/stage/` | 你自己的 `.glb` / `.gltf` 场景 |
| `assets/character/` | 你自己的 `.vrm` 角色（已被 git 忽略） |
| `.ref/` | 原版参考项目；只在本地保留，已被 git 忽略 |

`wallpaper.html`、`project.json` 等 Wallpaper Engine 打包文件不在当前 `main`，请到 `wallpaper` 分支查看。

## 许可与署名

- 本仓库的原创应用代码以 **[MIT](./LICENSE)** 发布。
- 第三方组件与素材：
  - [three.js](https://github.com/mrdoob/three.js) r184 — MIT
  - [@pixiv/three-vrm](https://github.com/pixiv/three-vrm) 3.7.0 — MIT
  - [Draco](https://github.com/google/draco) 解码器 — Apache License 2.0
  - [RainEffect](https://github.com/codrops/RainEffect)（Lucas Bebber / Codrops）— 允许集成到项目中，不得原样再发布；本仓库仅把雨滴纹理和算法作为 GlassVeil 管线的一部分使用
  - 条款与完整许可见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)
- 画面气质与「伸手擦开雨夜玻璃」的原始交互参照：[@meoh-game](https://github.com/meoh-game) 的 *Through the Glass*。原版参考项目只在本地 `.ref/`，不随本仓库分发；GlassVeil 与原作者无关联。
- **不分发角色模型**：示例中的「大肥鱼 打工版」VRM 内嵌 `allowRedistribution = false`，本仓库不包含该文件或其贴图；截图已保留作者署名。请勿把无再分发许可的模型、贴图或商业字体提交到本仓库。

## 开发与验证

- 纯静态、无构建依赖；改完 JS 后刷新页面即可。
- 语法 / 配置检查：

```bash
node --check wallpaper.js
node --check wallpaper-feiyu.js
node --check stage-loader.js
node --check rain-glass.js
node --check codrops-rain.js
node --check glass-settings.js
node --check character-policy.js
python -m json.tool stage-config.json
node --test tests/glass-settings.test.mjs tests/character-policy.test.mjs
```

- 2026-12-27 本地实测（headless Chrome，**ANGLE / Direct3D 11，NVIDIA GeForce RTX 4060**，带本地 `assets/character/feiyuke.vrm`）：GlassVeil 主应用加载成功；肥鱼 VRM 就绪且署名显示；控制台默认可见，14 行控件（含新增「鼠标擦除范围」）/ 文件选择 / 表情 / 暂停 / 收起 / 重新打开全部可用；场景文件选择成功载入 Suzanne（1 mesh / 968 triangles）并可恢复默认场景；角色文件重新导入成功；`?ui=0` 初始隐藏并可重新打开；0 console error / 0 page error / 0 失败请求。
- 2026-12-27 上一轮修复实测（同一 headless Chrome / NVIDIA RTX 4060，`_runlogs/glassveil/verify-fix.mjs`）：鼠标擦除滑块默认 28 mm，改为 50 mm 后 `config` / `rainGlass.params` / 实际传给 `setStroke` 的半径均为 `0.05`；禁用鼠标擦除后，按住玻璃可生成独立的角色几何接触遮罩（720×450 中 3247 个强接触像素，手 / 指轮廓 BBox `[99,127]–[228,276]`）。验证图见 [docs/verify-fix-sheet.jpg](./docs/verify-fix-sheet.jpg)。
- 2026-12-27 角色防穿模 / 手臂连续 / 身体补位 / 表情收紧实测（`_runlogs/glassveil/verify-character-fix.mjs`、`verify-arm-follow.mjs`、`trace-arm-jitter.mjs`、`capture-clip-before-after.mjs` 与 `capture-expression-sheet.mjs`）：顶部中央鼠标的手骨离身体中心从 0.079 m 推到约 0.153 m、z 从 −0.133 m 收到约 −0.023 m，手臂保持在脸外侧；顶部 / 顶部偏左单帧最大跳变从 0.195 / 0.188 m 降到约 0.009 / 0.005 m；顶部与手臂可达的胸口位置身体 X 基本为 0（胸口 ≤ 0.02 m），左侧够不到时身体从 0.55 s 的约 −0.04 m 慢慢补到约 −0.25 m；擦玻璃自动轮换 3 种表情全部命中，`think` / `daze` / `dislike` / `surprise` / `surprised` / `❤️` 在擦玻璃中自动出现 0 次；单元测试 18/18 通过。图见 [docs/verify-arm-motion-sheet.jpg](./docs/verify-arm-motion-sheet.jpg)、[docs/verify-clipping-sheet.jpg](./docs/verify-clipping-sheet.jpg) 与 [docs/verify-expression-sheet.jpg](./docs/verify-expression-sheet.jpg)，完整断言见 [docs/VERIFICATION.md](./docs/VERIFICATION.md)。
- 公开仓库**不提交 VRM**：不带本地模型打开 GitHub Pages 时，玻璃、雨与控制台仍就绪，控制台显示「角色未加载」并产生一次预期的模型 404；放入 `assets/character/feiyuke.vrm` 后即可显示肥鱼。详细断言与未覆盖项见 [docs/VERIFICATION.md](./docs/VERIFICATION.md)。

![背景 / 鼠标擦除范围 / 角色几何接触验证图](./docs/verify-fix-sheet.jpg)
