(function (root) {
  "use strict";
  const digitMap = "۰۱۲۳۴۵۶۷۸۹";
  const arabicDigitMap = "٠١٢٣٤٥٦٧٨٩";
  function normalize(value) {
    let text = String(value == null ? "" : value)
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
      .replace(/تایید/g, "تأیید")
      .replace(/ایلی(?=\s|$|،)/g, "الی")
      .replace(/\s+/g, " ")
      .trim();
    return text;
  }
  root.ELICommandNormalizer = Object.freeze({ normalize });
})(typeof window !== "undefined" ? window : globalThis);
