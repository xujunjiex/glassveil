# 验证记录

日期：2026-12-27（Asia/Shanghai）

## 环境

- Windows，Google Chrome（Playwright `channel: 'chrome'`，`headless: true`）
- ANGLE / Direct3D 11，WebGL 2.0
- 实际渲染设备：`ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 (0x00002882) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- 未使用 SwiftShader / 软件渲染；未使用系统键鼠注入
- 测试文件：内部 `_runlogs/glassveil/verify-feiyu-app.mjs` 与 `verify-feiyu-missing.mjs`；角色模型为本地 `assets/character/feiyuke.vrm`（不随仓库分发）

## 当前结果

| 场景 | 断言 | 结果 |
| --- | --- | --- |
| 主应用初始加载 | `window.__wp.ready === true`；肥鱼 VRM 就绪；署名 `Model: 大肥鱼 打工版 · 木子恶魔` 可见；控制台可见；0 console error / 0 page error / 0 失败请求 | PASS |
| 控制台状态 | 13 行控件；11 个按钮；场景 / 角色文件输入存在；表达式列表由角色加载后生成 | PASS |
| 控制台收起 / 重新打开 | 点 `×` 后 `#ui.hidden=true`、右上角「控制台」按钮出现；再点后恢复 | PASS |
| 场景文件导入 | 用可见文件选择器载入 Suzanne `.glb`：`hasExternalModel=true`，1 mesh / 968 triangles；「恢复默认场景」后 `meshCount=0` | PASS |
| 角色文件重新导入 | 用「选择 VRM 角色文件」重新载入 `feiyuke.vrm`；角色重新就绪；表情列表 / 署名保留 | PASS |
| 手动表情 | 控制台选 `happy` → 播放后 `activeExpr=happy`、`exprWeights.happy=1`；清除按钮调用成功 | PASS |
| 暂停 / 继续 | 按钮切换为「继续画面」，再次点击恢复 | PASS |
| `?ui=0` | 初始隐藏控制台，同时「控制台」按钮可见，可重新打开 | PASS |
| 缺失角色模型（本地） | 以 `?character=./assets/character/does-not-exist.vrm` 启动：`wp.ready=true`、肥鱼为空、玻璃 / 控制台照常；无 page error、无致命遮罩；仅出现预期的 404 资源错误与提示 | PASS |
| 公开 Pages 无模型 | `https://xujunjiex.github.io/glassveil/`（仓库不含 VRM）：`wp.ready=true`、控制台可见、13 行控件、状态提示角色未加载；0 page error、仅一次预期的角色模型 404 | PASS |

硬件的实际渲染器由页面内 `WEBGL_debug_renderer_info` 读取，确认为 NVIDIA GeForce RTX 4060；不是软件渲染。

`?ui=0` 只验证了初始隐藏与「控制台」按钮可见；收起 / 重新打开是在默认页验证的。截图 `docs/preview.jpg` 使用本地肥鱼 VRM，展示控制台与肥鱼角色。

## 角色防穿模（内部诊断，保留上一轮结果）

当前 `wallpaper-feiyu.js` 的角色骨骼 / 碰撞逻辑沿用上一轮验证过的版本，本批只改了 UI 与入口。上一轮在同一模型上测得：

| 项目 | 测法 | 结果 |
| --- | --- | --- |
| 头发 × 肩袖 | 为头发 Spring 增加肩 / 上臂 / 前臂 6 个球（r=0.075 / 0.075 / 0.065） | `hairArmColliders = 6`；左右低头与 dislike 全身体 6 角度检查 |
| 待机插兜 / 手臂穿身 | 手位在兜口，`IDLE_HAND_TILT = 0.30 rad` 手腕内扣 | 手臂-躯干三角面相交数 338（原版压力基准 333；过度内收实验版 425） |
| 手 × 工牌 | `HAND_Z = -0.230`、`PRESS_Z = -0.178`；胸口 4 个指针点 | 手-工牌三角面相交数由 58 降为 0（4 点均 0） |
| 袖口 × 手 | 腕部拧转分给前臂，手最终世界朝向不变 | 胸口按住 518→324；侧下 379→224；待机 / 脸部约 195 |

三角面相交计数是内部碰撞诊断，不是页面对外的功能接口。肩口（上臂袖片与躯干原本是分件）的模型自带少量重叠仍在，未改衣服网格 / 权重。

## 截图

- `docs/preview.jpg`：GlassVeil 主应用 + 完整控制台 + 本地肥鱼角色（控制台文件导入、表情、暂停均已在截图同一版本中测试）
- `docs/glass-only.jpg`：无角色时的玻璃 / 雨滴 / 擦雾（旧版保留图；当前版本可用 `?ui=0` 得到同样干净画面）

截图中的 VRM 仅用于验证与演示，**未提交到仓库**；保留了模型作者要求的署名。

## 未覆盖

- Wallpaper Engine 客户端本体中的加载、属性面板与 FPS 同步（旧壁纸打包已移到 `wallpaper` 分支）
- 移动端触屏与低端 GPU 降级路径
- Meshopt / KTX2 等未内置解码器的 glTF 变体
- 除 Chrome + RTX 4060 之外的浏览器与显卡
- 任意自备 VRM 的表情名称、骨骼与朝向差异；不同模型的头发长度、袖型和工牌悬挂方式会让穿模结果变化
- 模型自身表情自定义（手动表情下拉已列出模型提供的表情）
