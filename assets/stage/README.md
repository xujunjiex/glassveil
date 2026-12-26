# 标准 3D 场景

GlassVeil 接受 `.glb` 与 `.gltf`（glTF 2.0）场景。含外部 `.bin` / 贴图的 `.gltf` 需把依赖文件放在同目录（或使用 `.glb` 打包）。

- **长期使用**：把场景放在本目录，并在根目录 `stage-config.json` 里设置 `stage.modelUrl`。
- **即时预览**：打开页面后把 `.glb` / `.gltf` 直接拖进去，控制台会给出建议的 `stage-config.json` 参数。
- **临时指定**：`?stage=./assets/stage/your-scene.glb`。

只添加你有权公开分发的场景；模型自身的许可不会因为放进本仓库而改变。建议把 `.glb` 的可读预览图同时放进 `docs/`。
