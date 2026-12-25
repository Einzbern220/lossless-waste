# Waste Receipt v0.1

位于 `<out>/receipts/<id>.json`。`id = sha256(operator | source.sha256 | result.sha256 | witness.sha256)` 的前 12 位十六进制。

```json
{
  "schema": "waste-receipt/v0.1",
  "id": "3fde73261751",
  "createdAt": "2026-12-25T07:03:48.585Z",
  "operator": "rev",
  "source":  { "path": "examples/src/login.js", "sha256": "…", "bytes": 723 },
  "result":  { "path": ".waste/examples/src/login.js", "sha256": "…", "bytes": 488 },
  "witness": { "path": ".waste/examples/src/login.js.waste.json", "sha256": "…", "bytes": 6568 },
  "outRoot": ".waste",
  "metrics": {
    "legibility": { "before": 89, "after": 11, "formula": "legibility/v0.1" },
    "commentsRemoved": 4,
    "renamedBindings": 12,
    "renameOps": 25,
    "skippedBindings": 1,
    "notes": ["renames skipped (1): named export (API preserved)"]
  },
  "contract": {
    "reversible": true,
    "restoreVerified": true,
    "netWasteVerified": true,
    "legibilityDropped": true,
    "witnessCarries": "only the bytes removed or replaced"
  }
}
```

字段说明：

| 字段 | 含义 |
| --- | --- |
| `operator` | `rev` / `rot` / 未来算子 |
| `source` | 输入（cwd 相对路径、sha256、字节数） |
| `result` | 劣化产物 |
| `witness` | 还原账本；`sha256` 由收据钉住，篡改 witness 会被 `verify` 发现 |
| `outRoot` | 产出时的输出根目录；用于在文件被整体搬移后，把相对路径重新落到当前 `--out` 根上 |
| `metrics` | 算子自定义的浪费度量 |
| `contract` | C1 自检结果；`restoreVerified` 只有在内存中还原且哈希一致时才为 true；`netWasteVerified` 是产物 + witness 总字节是否大于输入的记录；`legibilityDropped` 只在可读性确实下降时为 true（无变化的文件会记录 false） |

`contract` 里的布尔值是记录而非阻断开关：操作是否成功由 C1 自检决定；C2 的度量与结论如实写进收据，由 `receipts` / 页面展示。

`waste receipts --json` 原样输出收据数组；`waste verify` 读取全部收据并重放校验。
