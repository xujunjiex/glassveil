# 验证记录

日期：2026-12-27（Asia/Shanghai）

## 环境

- Windows，Google Chrome（Playwright `channel: 'chrome'`，`headless: true`）
- ANGLE / Direct3D 11，WebGL 2.0
- 实际渲染设备：`ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 (0x00002882) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- 未使用 SwiftShader / 软件渲染
- 被驱动的页面在独立无头浏览器实例中运行；未使用系统键鼠注入

## 通过项

| 场景 | 断言 | 结果 |
| --- | --- | --- |
| 默认页（无角色、无场景） | `window.__wp.ready === true`；标题 `GlassVeil · 雾幕玻璃雨夜`；0 console error / 0 page error / 0 failed request；`CodropsRainEffect`，4x MSAA，HDR；约 231 个活动雨滴 | PASS |
| 玻璃擦雾 | 指针按下并拖动后 `getInfo().wipeCount` 由 0 变为 1 | PASS |
| 调参面板 `?ui=1` | 面板可见；标题 `GlassVeil Lab`；11 行控件；具备「清空雾气」「重置雨滴」 | PASS |
| `?stage=./__test/suzanne.glb` | Draco 压缩 glTF 加载成功：`hasExternalModel=true`，1 mesh / 968 triangles | PASS |
| 桌面拖拽 `.glb` | 页面内合成 drop 事件加载成功；`modelUrl` 为 `blob:`，按包围盒给出归一化建议 | PASS |
| 可选 VRM 角色 | 使用本地测试模型（不随仓库分发）；角色就绪；署名显示为 `Model: 大肥鱼 打工版 · 木子恶魔`；按住 2.6 秒后 `activeExpr = "Taffy smiles"`、`palmStrength = 1`；擦雾 `wipeCount` 增加 | PASS |
| 失效 VRM 路径 | 角色加载失败时 `wp.ready` 仍为 `true`、无角色、无致命遮罩，玻璃壁纸继续运行 | PASS |

## 可选 VRM 防穿模检查（内部诊断）

以下数字来自 `_runlogs/glassveil/` 的内部脚本，测的是同一份 `wallpaper-feiyu.js` + 本地测试模型（模型不随仓库分发）。同一轮也用全身体 6 角度（正面 / 左前 / 右前 / 左侧 / 右侧 / 背面）截了头顶低头、dislike、待机插兜和抬手贴窗的前后对比图；那批图不随公开仓库发布。

| 项目 | 改动 / 测法 | 结果 |
| --- | --- | --- |
| 头发 × 肩袖 | 复用现有球体碰撞体，为头发 Spring 增加肩 / 上臂 / 前臂 6 个球（r=0.075 / 0.075 / 0.065） | `hairArmColliders = 6`；左右低头与 dislike 全身体 6 角度检查 |
| 待机插兜 / 手臂穿身 | 手位保持在兜口，`IDLE_HAND_TILT = 0.30 rad` 手腕内扣；不再把手与上臂整体往躯干里收 | 手臂-躯干三角面相交数 338（原版压力基准 333；某个过度内收的实验版 425） |
| 手 × 工牌 | `HAND_Z = -0.230`、`PRESS_Z = -0.178`；胸口 4 个指针点（700/820 × 700/720）按住 1.7s | 手-工牌三角面相交数由 58 降为 0（4 点均 0） |
| 袖口 × 手 | 把掌心朝向所需的腕部拧转分给前臂，手最终世界朝向不变 | 胸口按住 518→324；侧下 379→224；待机/脸部约 195（原模型袖口包覆手腕） |

三角面相交计数是内部碰撞诊断，不是页面对外的功能接口。

## 截图

- `docs/preview.jpg`：可选 VRM 角色 + 雨夜玻璃交互（hold 后继续擦雾）
- `docs/glass-only.jpg`：无角色时的默认玻璃 / 雨滴 / 擦雾

截图中的 VRM 仅用于验证与演示，**未提交到仓库**；保留了模型作者要求的署名。

## 未覆盖

- Wallpaper Engine 客户端本体中的加载、属性面板与 FPS 同步
- 移动端触屏与低端 GPU 降级路径
- Meshopt / KTX2 等未内置解码器的 glTF 变体
- 除 Chrome + RTX 4060 之外的浏览器与显卡
- 任意自备 VRM 的表情名称、骨骼与朝向差异；不同模型的头发长度、袖型和工牌悬挂方式会让穿模结果变化
- 角色上衣在肩口（上臂袖片与躯干原本是分件）的少量模型自带重叠：抬手贴窗时没有做衣服网格 / 权重级修复
