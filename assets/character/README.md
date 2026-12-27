# 角色模型（本地自备）

GlassVeil 里展示的是**大肥鱼 打工版（木子恶魔）**VRM 角色。模型内嵌许可为 `allowRedistribution = false`，因此仓库**不提交模型文件**；要让默认的肥鱼角色出现，需要你把 `feiyuke.vrm` 放到本目录：

```text
assets/character/feiyuke.vrm
```

根目录 `stage-config.json` 已经指向这个路径：

```json
"character": {
  "modelUrl": "./assets/character/feiyuke.vrm",
  "credit": "Model: 大肥鱼 打工版 · 木子恶魔"
}
```

然后刷新页面，或打开控制台的「选择 VRM 角色文件」直接临时加载任意 `.vrm`。
按住玻璃约 0.55 秒，角色会靠近；擦雾、雨滴、表情与署名控制都在 GlassVeil 控制台里。

> `.gitignore` 会忽略本目录里的模型文件。发布或公开演示前，请依照模型内嵌的 VRM meta / 作者要求保留署名并确认使用权限。
