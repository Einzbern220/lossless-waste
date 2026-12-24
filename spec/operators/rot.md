# Operator: `rot` — One-Pass Image Decay

**轴：保真度 / 存储。** 把图片做一次确定性劣化，同时把原件完整记进 witness；总占用 = 劣化图 + 账本 > 原图，且肉眼变差。

## 变换

`--quality` 默认 30（1..100），按扩展名：

- `.jpg/.jpeg` → `sharp().jpeg({ quality, mozjpeg: true })`
- `.png` → `sharp().png({ palette: true, quality, compressionLevel: 9, effort: 10 })`
- `.webp` → `sharp().webp({ quality })`

解码失败或非图片文件会报错跳过。输出写到 `--out` 根目录（默认 `.waste/`），原图不动。

## witness

`rot` 是不可逆变换，witness 直接携带原件：

```json
{
  "operator": "rot",
  "encoding": "base64",
  "originalBase64": "…",
  "params": { "quality": 30 },
  "source": "examples/assets/plate.jpg",
  "result": ".waste/examples/assets/plate.jpg",
  "sourceSha256": "…",
  "resultSha256": "…"
}
```

witness 比原图更大（base64 + JSON 税）——这正是 C2 的“总账为正”：省下的 16 KiB 体积，被 27 KiB 的账本连本带利收走，还搭上了画质。

## 还原与验证

`restore` 读出 `originalBase64`，与 `sourceSha256` 比对后写出（默认 `.waste/restored/<source>`）。`verify` 走同一路径并核对收据里的 witness 哈希，因此删改 witness 或劣化图都会被检测到。

## 限制 / 下一版

- 当前是**单次**劣化；不会累计“代次”。多次运行 `rot` 会把上一次的输入当作新原件（旧收据进 archive）。
- 计划：`--in-place` + 代次计数 + 以 git 历史为 witness 的“复利劣化”（每次提交退休一点点），以及沿 `quality` 曲线衰减的 SSIM 记录。
