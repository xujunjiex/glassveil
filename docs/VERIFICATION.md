# 验证记录

日期：2026-12-27（Asia/Shanghai）

## 环境

- Windows，Google Chrome（Playwright `channel: 'chrome'`，`headless: true`）
- ANGLE / Direct3D 11，WebGL 2.0
- 实际渲染设备：`ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 (0x00002882) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- 未使用 SwiftShader / 软件渲染；未使用系统键鼠注入
- 自动测试：`node --test tests/glass-settings.test.mjs tests/character-policy.test.mjs`（12 项参数 / 接触阈值 / 角色互动策略断言）
- 测试文件：内部 `_runlogs/glassveil/verify-feiyu-app.mjs`、`verify-feiyu-missing.mjs`、`verify-fix.mjs`、`verify-character-fix.mjs`、`capture-clip-before-after.mjs` 与 `capture-expression-sheet.mjs`；角色模型为本地 `assets/character/feiyuke.vrm`（不随仓库分发）

## 当前结果

| 场景 | 断言 | 结果 |
| --- | --- | --- |
| 主应用初始加载 | `window.__wp.ready === true`；肥鱼 VRM 就绪；署名 `Model: 大肥鱼 打工版 · 木子恶魔` 可见；控制台可见；0 console error / 0 page error / 0 失败请求 | PASS |
| 控制台状态 | 14 行控件（含「鼠标擦除范围」）；11 个按钮；场景 / 角色文件输入存在；表达式列表由角色加载后生成 | PASS |
| 控制台收起 / 重新打开 | 点 `×` 后 `#ui.hidden=true`、右上角「控制台」按钮出现；再点后恢复 | PASS |
| 场景文件导入 | 用可见文件选择器载入 Suzanne `.glb`：`hasExternalModel=true`，1 mesh / 968 triangles；「恢复默认场景」后 `meshCount=0` | PASS |
| 角色文件重新导入 | 用「选择 VRM 角色文件」重新载入 `feiyuke.vrm`；角色重新就绪；表情列表 / 署名保留 | PASS |
| 手动表情 | 控制台选 `happy` → 播放后 `activeExpr=happy`、`exprWeights.happy=1`；清除按钮调用成功 | PASS |
| 暂停 / 继续 | 按钮切换为「继续画面」，再次点击恢复 | PASS |
| `?ui=0` | 初始隐藏控制台，同时「控制台」按钮可见，可重新打开 | PASS |
| 缺失角色模型（本地） | 以 `?character=./assets/character/does-not-exist.vrm` 启动：`wp.ready=true`、肥鱼为空、玻璃 / 控制台照常；无 page error、无致命遮罩；仅出现预期的 404 资源错误与提示 | PASS |
| 公开 Pages 无模型（上一轮，13 行版本） | `https://xujunjiex.github.io/glassveil/`（仓库不含 VRM）：`wp.ready=true`、控制台可见、13 行控件、状态提示角色未加载；0 page error、仅一次预期的角色模型 404 | PASS |

硬件的实际渲染器由页面内 `WEBGL_debug_renderer_info` 读取，确认为 NVIDIA GeForce RTX 4060；不是软件渲染。

`?ui=0` 只验证了初始隐藏与「控制台」按钮可见；收起 / 重新打开是在默认页验证的。截图 `docs/preview.jpg` 使用本地肥鱼 VRM，展示控制台与肥鱼角色；本轮已更新为含「鼠标擦除范围」滑块的版本。

## 本轮角色修复验证（顶部鼠标穿模 / 擦玻璃表情轮换）

脚本：`_runlogs/glassveil/verify-character-fix.mjs`、`capture-clip-before-after.mjs`、`capture-expression-sheet.mjs`，1440×900，headless Chrome；同样的 GPU 参数与合成 DOM PointerEvent 输入，无宿主键鼠。

- 自动测试：`node --test tests/glass-settings.test.mjs tests/character-policy.test.mjs` → **12/12 PASS**（其中 `character-policy` 6 项覆盖互动池、表情序列 / 时序、顶部护脸、左右镜像与低目标不误伤）。
- 行为实测环境：headless Chrome GPU = `ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 (0x00002882) Direct3D11 vs_5_0 ps_5_0, D3D11)`；0 console error / 0 page error。

### 1. 顶部鼠标不再把手臂拉进脸 / 头发

- 复现：鼠标（合成 pointerdown）放在画面顶部中央 `(720, 80)`，按住 1.4 s，隐藏雾与 UI，读取露出骨骼的头/手世界坐标。
- 根因：肥鱼是短臂大头的 chibi 体型。旧版只防“脸高度”的面部遮挡，鼠标到头顶上方时 `faceShield` 失效；IK 在目标超过手臂长度后沿肩→手方向硬拉，手停在 `x≈0.079, z≈−0.133`（头部/头发之后），前臂穿过脸和头发。
- 修复：`character-policy.js#guardArmTarget` 将脸/头顶防护延伸到头顶以上，并按玻璃面 z 和手臂真实长度计算可达高度；够不到的顶部目标会停在脸侧的可达贴玻璃高度。`wallpaper-feiyu.js#poseArm` 使用该结果，不再把目标放在脸中央。
- 测量（手骨相对身体中心）：

| | 手骨 X 距中心 | 手骨 Z | 外侧判定 |
| --- | --- | --- | --- |
| 修复前 | 0.079 m | −0.133 m | 在脸/头发之后，穿模 |
| 修复后 | 0.153 m | −0.024 m | 脸外侧、靠近玻璃 |
| 断言 | `>= 0.12 m` | `>= −0.06 m` | PASS |

- 同位置前后截图：`docs/verify-clipping-sheet.jpg`。另行检查顶部左侧、顶部右侧、脸中心、上中四个位置：手骨都在脸外侧、z 在约 −0.02 m（该组为内部 probe 结果，未纳入自动断言）。
- 取舍：肥鱼短臂够不到头顶正上方，手会停在脸侧最高可达处；这比为了追鼠标而穿进头发更合理。

### 2. 擦玻璃恢复多种互动表情

- 修复前：按住擦玻璃 8.3 s 自动序列只出现 `neutral → happy → Taffy smiles`（activePool 里也没有 `relaxed`）。
- 修复后：`character-policy.js` 的互动池恢复为 `neutral / blink / happy / Taffy smiles / relaxed / dislike / daze / think`；`surprise` / `surprised`（震惊 / 星星眼相关）与 `❤️`（爱心眼）留在 `reservedPool`，仍可手动播放。
- 自动序列实测（8.3 s，按住 + 缓慢往复擦）：`happy → Taffy smiles → relaxed → think → daze → dislike → happy`，6 个目标表情全部命中，`surprise` / `surprised` / `❤️` 0 次自动出现；每 1.35 s 切换一次。手动覆盖仍优先于自动序列（`applyExpressions` 先处理 overrides）。
- 手动保留验证：调用 `playExpression('❤️')`、`playExpression('surprise')`、`playExpression('surprised')` 后 `activeExpr` 分别是 `❤️` / `surprise` / `surprised`，即星星眼 / 爱心相关表达式只从自动序列排除，仍可显式播放。
- 截图：`docs/verify-expression-sheet.jpg`（六种表情的头部裁剪；均为自动轮换时抓帧，不是手动逐个摆拍）。

本轮未覆盖：
- 跨左右手切换时的瞬态姿势未做逐帧穿模检测；顶部鼠标的可达高度取舍见本节第 1 部分。
- 自动表情轮换是固定时间序列（1.35 s/个），不是随机权重。
- 未重新测试移动端触屏 / 其他浏览器 / 低端 GPU / 本轮推送后的线上 Pages。

## 上一轮修复验证（3496db9：背景 / 真实几何接触 / 鼠标擦除范围）

脚本：`_runlogs/glassveil/verify-fix.mjs`，1440×900，headless Chrome；与上面同一套 GPU 参数。页面内用合成 DOM PointerEvent 完成按压 / 拖动，没有使用宿主鼠标或键盘；验证完成会关闭浏览器并确认无 headless 残留。

| 项目 | 断言 | 结果 |
| --- | --- | --- |
| 滑块默认值 | `#ui-strokeRadius`：`value=0.028`、`min=0.01`、`max=0.09`、`step=0.001`、`out=28 mm` | PASS |
| 滑块联动 | 通过 DOM `input` 改为 0.05：输出 `50 mm`；`wp.config.glass.strokeRadius`、`rainGlass.getInfo().params.strokeRadius`、每帧实际传给 `setStroke` 的 radius 均为 `0.05` | PASS |
| 鼠标擦除宽度可视化 | `baseFog=1`、隐藏角色 / 接触遮罩，四档 12 / 28 / 50 / 80 mm 的横擦痕宽度递增、内缘清晰，见 `docs/verify-fix-sheet.jpg` 右上 | PASS |
| 真实几何接触独立于鼠标 | 先将 `setStroke` 强制 inactive，再合成 pointerdown；`state=press`、`handAmt≈1.0`、`bz≈-0.178`；720×450 接触靶中 3247 个强接触像素，BBox `[99,127]–[228,276]`；`contactAttached=true`；无鼠标擦除仍产生遮罩 | PASS |
| 接触关闭 A/B | 冻结角色姿势后仅移除 contactSource 并回雾：手部附近的擦雾 / 水珠烘干消失，接触区水珠重新出现；见 `docs/verify-fix-sheet.jpg` 右下 | PASS |
| 背景细节 | 隐藏角色、`baseFog=0` 时可见自写釉面砖墙、雨窗、淋浴杆 / 花洒、置物槽与暖灯；无参考项目背景代码或素材 | PASS |
| 渲染 / 控制台 | GPU=`ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 ... D3D11)`；0 console error、0 page error；控制台状态读取正常 | PASS |
| 旧功能回归 | 重跑 `verify-feiyu-app.mjs`：`pass=true`；默认控制台可见；场景导入 Suzanne（1 mesh / 968 triangles）并可恢复；角色文件重载就绪；表情 happy=1；暂停 / 继续；`?ui=0`；0 errors / 0 page errors / 0 failed requests | PASS |

上一轮未覆盖：
- 移动端触屏 / 其他浏览器 / 低端 GPU；上一轮未重新访问公开 GitHub Pages（更早一轮结果仍列在上表）。
- 角色材质层面的接触着色（皮肤压扁 / 湿润高光 / 写实手臂）。当前肥鱼保持官方 MToon 渲染，接触遮罩只驱动擦雾和接触区水珠烘干；手 / 臂的贴合姿态仍由现有 IK 提供。
- 接触阈值是玻璃 Z 的几何距离判定，不是物理引擎的碰撞求解；角色网格不产生碰撞反作用力。
- 接触区水珠烘干只在接触存在时生效；离开后的自然回湿 / 回雾速度沿用现有雾层参数，未单独做长时间统计。

## 角色防穿模（内部诊断，保留上一轮结果）

角色骨骼层级与碰撞体逻辑沿用上一轮验证过的版本；接触遮罩来自上一轮，本轮新增不改骨架层级、只约束目标位置的短臂/脸部安全 IK 边界。上一轮在同一模型上测得：

| 项目 | 测法 | 结果 |
| --- | --- | --- |
| 头发 × 肩袖 | 为头发 Spring 增加肩 / 上臂 / 前臂 6 个球（r=0.075 / 0.075 / 0.065） | `hairArmColliders = 6`；左右低头与 dislike 全身体 6 角度检查 |
| 待机插兜 / 手臂穿身 | 手位在兜口，`IDLE_HAND_TILT = 0.30 rad` 手腕内扣 | 手臂-躯干三角面相交数 338（原版压力基准 333；过度内收实验版 425） |
| 手 × 工牌 | `HAND_Z = -0.230`、`PRESS_Z = -0.178`；胸口 4 个指针点 | 手-工牌三角面相交数由 58 降为 0（4 点均 0） |
| 袖口 × 手 | 腕部拧转分给前臂，手最终世界朝向不变 | 胸口按住 518→324；侧下 379→224；待机 / 脸部约 195 |

三角面相交计数是内部碰撞诊断，不是页面对外的功能接口。肩口（上臂袖片与躯干原本是分件）的模型自带少量重叠仍在，未改衣服网格 / 权重。

## 截图

- `docs/preview.jpg`：GlassVeil 主应用 + 完整控制台 + 本地肥鱼角色；右上控制台包含「鼠标擦除范围」滑块
- `docs/verify-fix-sheet.jpg`：上一轮 2×2 证据：自写背景、鼠标擦除范围四档、角色几何接触开启 / 关闭同姿势对照
- `docs/verify-clipping-sheet.jpg`：顶部鼠标穿模的修复前 / 修复后同位置对照（HEAD `3496db9` 与工作版本）
- `docs/verify-expression-sheet.jpg`：自动擦玻璃表情轮换的六种表情实拍裁剪
- `docs/glass-only.jpg`：无角色时的玻璃 / 雨滴 / 擦雾（旧版保留图；当前版本可用 `?ui=0` 得到同样干净画面）

截图中的 VRM 仅用于验证与演示，**未提交到仓库**；保留了模型作者要求的署名。

## 未覆盖

- Wallpaper Engine 客户端本体中的加载、属性面板与 FPS 同步（旧壁纸打包已移到 `wallpaper` 分支）
- 移动端触屏与低端 GPU 降级路径
- Meshopt / KTX2 等未内置解码器的 glTF 变体
- 除 Chrome + RTX 4060 之外的浏览器与显卡
- 任意自备 VRM 的表情名称、骨骼与朝向差异；不同模型的头发长度、袖型和工牌悬挂方式会让穿模结果变化
- 模型自身表情自定义（手动表情下拉已列出模型提供的表情）
