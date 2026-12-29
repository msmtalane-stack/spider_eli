(function (root) {
  "use strict";
  const digitMap = "۰۱۲۳۴۵۶۷۸۹";
  const arabicDigitMap = "٠١٢٣٤٥٦٧٨٩";
  function normalize(value) {
    const original = String(value == null ? "" : value).normalize("NFC");
    // Preserve case-sensitive operation names used by explicit mission syntax.
    const technicalTokens = Array.from(original.matchAll(/(?:camera\.live|location\.gps|echo\.acoustic|connectivity\.wifi|connectivity\.bluetooth)\.[A-Za-z][A-Za-z0-9]*/g), match => match[0]);
    let text = original
      .normalize("NFC")
      .toLocaleLowerCase("fa")
      .replace(/[يى]/g, "ی")
      .replace(/ك/g, "ک")
      .replace(/[۰-۹]/g, digit => String(digitMap.indexOf(digit)))
      .replace(/[٠-٩]/g, digit => String(arabicDigitMap.indexOf(digit)))
      .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
      .replace(/[\u200c\u200d\u200e\u200f\uFEFF]/g, "")
      .replace(/[؟?!.،,؛;]+$/g, "")
      .replace(/[؟?،؛,]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    // Common speech-to-text variants. Keep technical identifiers (dots, pipes,
    // colons and hyphens) intact so mission syntax remains parseable.
    text = text
      .replace(/\bوایفای\b/g, "وای فای")
      .replace(/وایفای/g, "وای فای")
      .replace(/جیپیاس/g, "جی پی اس")
      .replace(/جی\s+پی\s+اس/g, "جی پی اس")
      .replace(/لوکیشن/g, "موقعیت مکانی")
      .replace(/ماموریت/g, "مأموریت")
      .replace(/مأموریتهام/g, "مأموریت هام")
      .replace(/مأموریتهایم/g, "مأموریت هایم")
      .replace(/تایید/g, "تأیید")
      .replace(/ایلی(?=\s|$|،)/g, "الی")
      .replace(/\s+/g, " ")
      .trim();

    // Convert common conversational Persian into the same canonical command
    // grammar used by every ELI module. These are syntax aliases only; they
    // never choose or execute an action on their own.
    text = text
      .replace(/^(?:لطفا|لطفاً|خواهشا|خواهشاً)\s+/g, "")
      .replace(/^(?:من\s+)?(?:می\s*خوام|می\s*خواهم)\s+(?:که\s+)?(?:برم|بروم)\s+(?:به\s+|داخل\s+|توی\s+|تو\s+)?(.+)$/g, "برو داخل $1")
      .replace(/^(?:من\s+)?(?:می\s*خوام|می\s*خواهم)\s+(.+?)\s+(?:رو|را)\s+(?:باز کنم|اجرا کنم|راه بندازم)$/g, "برنامه $1 رو باز کن")
      .replace(/^وارد\s+(.+?)\s+(?:شو|بشو)$/g, "برو داخل $1")
      .replace(/^برو\s+(?:توی|تو)\s+(.+)$/g, "برو داخل $1")
      .replace(/^(.+?)\s+(?:رو|را)\s+(?:اجرا کن|راه بنداز|بیار بالا)$/g, "برنامه $1 رو باز کن")
      .replace(/^برنامه\s+(.+?)\s+(?:را|رو)\s+(?:اجرا کن|بیار بالا)$/g, "برنامه $1 رو باز کن")
      .replace(/\s+/g, " ")
      .trim();
    let tokenIndex = 0;
    text = text.replace(/(?:camera\.live|location\.gps|echo\.acoustic|connectivity\.wifi|connectivity\.bluetooth)\.[a-z][a-z0-9]*/g,
      token => technicalTokens[tokenIndex++] || token);
    return text;
  }
  root.ELICommandNormalizer = Object.freeze({ normalize });
})(typeof window !== "undefined" ? window : globalThis);
