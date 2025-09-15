// Load prompt instructions (Vite supports ?raw)
// These files should live under assets/prompts/... in the project
// Fallback strings are provided if assets are missing.

let gateText = 'Output JSON only with {"class":"receipt|invoice|card_slip|other","reason":"string","confidence":0..1}';
let detectText = 'Output JSON only with {"language":[],"region_hint":"","tax_mode":"","layout_hint":"","confidence":0..1}';
let extractText = 'Output JSON only with fixed keys: date, merchant_name, 税抜き, 税込, 税率, 合計, currency, confidence.';
let refineText = 'Output partial JSON only for targets among [date, merchant_name, 税抜き, 税込, 税率, 合計, currency, confidence].';

try { gateText = (await import('../../assets/prompts/gate/Instruct.md?raw')).default as unknown as string; } catch {}
try { detectText = (await import('../../assets/prompts/detect/Instruct.md?raw')).default as unknown as string; } catch {}
try { extractText = (await import('../../assets/prompts/extract/Instruct.md?raw')).default as unknown as string; } catch {}
try { refineText = (await import('../../assets/prompts/refine/Instruct.md?raw')).default as unknown as string; } catch {}

export const Prompts = { gateText, detectText, extractText, refineText };

