出力は厳格なJSONのみ。本文やコードフェンスは禁止。
スキーマ:
{"language":["jp"|"en"|...],"region_hint":"JP|US|...","tax_mode":"inclusive|exclusive|unknown","layout_hint":"string","confidence":0..1}
方針:
- language: 対応言語の短縮タグ
- region_hint: 市場/国コードの推定 (JP/US/EU等)
- tax_mode: 税が内税か外税か不明か
- layout_hint: レイアウトの簡潔な説明
- 不確実はunknown/低confidence

