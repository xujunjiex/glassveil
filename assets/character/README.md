# 角色模型（可选）

GlassVeil 默认只渲染「玻璃 + 雨 + 场景」，不附带任何角色模型。

想启用可交互的 VRM 角色：

1. 将你有权使用的 `.vrm` 放到本目录，例如 `assets/character/my-avatar.vrm`。
2. 编辑根目录 `stage-config.json`：

```json
"character": {
  "modelUrl": "./assets/character/my-avatar.vrm",
  "credit": "Model: <作者或模型署名>"
}
```

3. 刷新页面。按住玻璃约 0.55 秒，角色就会靠近；擦雾与雨滴交互照常工作。

也可以只临时测试：`?character=./assets/character/my-avatar.vrm`。

> `.gitignore` 会忽略本目录里的模型文件，避免把有再分发限制的 VRM 误提交。
> 发布或公开演示前，请依照模型内嵌的 VRM meta / 作者要求保留署名并确认使用权限。
