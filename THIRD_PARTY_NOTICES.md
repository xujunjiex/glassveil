# Third-party notices

GlassVeil 的原创应用代码以 MIT 许可发布（见 [LICENSE](./LICENSE)）。仓库里随附或改写的第三方组件、素材仍遵守各自的许可；本文件列出它们的来源与条款。仓库**不包含任何角色模型或场景模型**，你自行加入的模型的许可由你负责核对。

## three.js r184

- 文件：`vendor/three.core.min.js`、`vendor/three.module.min.js`、`vendor/DRACOLoader.js`
- 来源：<https://github.com/mrdoob/three.js>
- 许可：MIT
- 版本：r184（`three.core.min.js` 文件头标明 `const t="184"`）

```
MIT License

Copyright © 2010-2026 Three.js Authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## @pixiv/three-vrm v3.7.0

- 文件：`vendor/vrm-runtime.min.js`（同时打入 GLTFLoader）
- 来源：<https://github.com/pixiv/three-vrm>
- 许可：MIT
- 版本：three-vrm 3.7.0（bundled license header）
- 另含 three.js 的 `GLTFLoader`（MIT，条款同上）。

```
MIT License

Copyright © 2019-2026 pixiv Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Draco 3D Data Compression

- 文件：`vendor/draco/draco_wasm_wrapper.js`、`vendor/draco/draco_decoder.wasm`（另有上游 `README.md` 与完整 `LICENSE`）
- 来源：<https://github.com/google/draco>，经 three.js r184 的 glTF 版本解码器取得
- 许可：Apache License 2.0（完整条款见 `vendor/draco/LICENSE`）
- 用途：解码 glTF 的 `KHR_draco_mesh_compression` 几何压缩。模型文件仍由使用者提供。

## RainEffect（雨滴纹理与算法参考）

- 文件：`assets/rain/drop-alpha.png`、`assets/rain/drop-color.png`
- 算法参考与移植来源：Lucas Bebber / Codrops 的 [RainEffect](https://github.com/codrops/RainEffect)
- 许可说明（原文）：*"Integrate or build upon it for free in your personal or commercial projects. Don't republish, redistribute or sell 'as-is'."*
- 条款页：<https://tympanus.net/codrops/licensing/>
- 使用方式：作为 GlassVeil 玻璃雨滴渲染管线的一部分被集成；未以「as-is」形式单独再发布。
- 署名：Rain effect by Lucas Bebber for Codrops.

## 概念与原创演示

- 画面气质与「伸手擦开雨夜玻璃」的原始交互参照：[@meoh-game](https://github.com/meoh-game) 的 *Through the Glass* / `glass-touch.vercel.app`。
- GlassVeil 是独立的互动玻璃工程，与原作者无关联，也不包含其演示站的原始角色模型或商业字体。原版参考项目只留在本地 `.ref/`，不随本仓库分发。

## 未包含的模型

- 原演示中使用的「大肥鱼 打工版」VRM 内嵌许可明确标记 `allowRedistribution = false`；本仓库**不分发**该文件、其贴图或其它 VRM。示例截图中的角色仅用于说明「自备 VRM」的效果，并保留作者署名。
- 如需在公开项目中使用任何第三方模型，请先取得作者许可或确认模型许可允许再分发。VRM 许可参考：<https://vrm.dev/licenses/1.0/>。
