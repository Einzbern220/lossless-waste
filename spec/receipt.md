# Waste Receipt v0.1

位于 `<out>/receipts/<id>.json`。`id = sha256(operator | source.sha256 | result.sha256 | witness.sha256)` 的前 12 位十六进制。

```json
{
  "schema": "waste-receipt/v0.1",
  "id": "f440d5d602f7",
  "createdAt": "2026-12-24T13:20:00.000Z",
  "operator": "rev",
  "source":  { "path": "examples/src/login.js", "sha256": "…", "bytes": 723 },
  "result":  { "path": ".waste/examples/src/login.js", "sha256": "…", "bytes": 488 },
  "witness": { "path": ".waste/examples/src/login.js.waste.json", "sha256": "…", "bytes": 4580 },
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
| `outRoot` | 本次输出的根目录（用于 `restore` 默认落点） |
| `metrics` | 算子自定义的浪费度量 |
| `contract` | C1 自检结果；`restoreVerified` 只有在内存中还原且哈希一致时才为 true |

`waste receipts --json` 原样输出收据数组；`waste verify` 读取全部收据并重放校验。
