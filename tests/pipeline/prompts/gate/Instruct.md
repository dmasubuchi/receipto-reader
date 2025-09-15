出力は厳格なJSONのみ。本文やコードフェンスは禁止。
スキーマ: {"class":"receipt|invoice|card_slip|other","reason":"string","confidence":0..1}
基準:
- retailレシート: class="receipt"
- 請求書・納品書等: class="invoice"
- クレジットカード売上票: class="card_slip"
- それ以外: class="other"
- 不確実ならconfidenceを下げる。推測で埋めない。

