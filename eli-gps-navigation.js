(function (root) {
  "use strict";
  function normalizePosition(position, now) {
    const coords = position && position.coords ? position.coords : position || {};
    const latitude = Number(coords.latitude);
    const longitude = Number(coords.longitude);
    const accuracy = Number(coords.accuracy);
    const timestamp = Number(position && position.timestamp || coords.timestamp || Date.now());
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
        !Number.isFinite(accuracy) || accuracy < 0 || !Number.isFinite(timestamp) || timestamp <= 0) {
      throw new Error("مختصات GPS معتبر نیست؛ دوباره موقعیت را دریافت کن.");
    }
    const headingValue = coords.heading == null ? null : Number(coords.heading);
    const speedValue = coords.speed == null ? null : Number(coords.speed);
    const altitudeValue = coords.altitude == null ? null : Number(coords.altitude);
    const heading = Number.isFinite(headingValue) && headingValue >= 0 ? ((headingValue % 360) + 360) % 360 : null;
    const speed = Number.isFinite(speedValue) && speedValue >= 0 ? speedValue : null;
    const altitude = Number.isFinite(altitudeValue) ? altitudeValue : null;
    const ageMs = Math.max(0, Number(now || Date.now()) - timestamp);
    const quality = accuracy <= 15 ? "high" : accuracy <= 50 ? "usable" : accuracy <= 250 ? "low" : "poor";
    return { latitude, longitude, accuracy, altitude, heading, speed, timestamp, ageMs, quality };
  }
  function isFresh(position, maxAgeMs, now) {
    if (!position || !Number.isFinite(position.timestamp)) return false;
    const age = Number(now || Date.now()) - position.timestamp;
    return age >= -30000 && age <= (Number(maxAgeMs) || 60000);
  }
  function distanceMeters(a, b) {
    const rad = value => value * Math.PI / 180;
    const lat1 = rad(Number(a.latitude)), lat2 = rad(Number(b.latitude));
    const dLat = lat2 - lat1, dLon = rad(Number(b.longitude) - Number(a.longitude));
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  }
  function bearingDegrees(a, b) {
    const rad = value => value * Math.PI / 180;
    const lat1 = rad(Number(a.latitude)), lat2 = rad(Number(b.latitude));
    const dLon = rad(Number(b.longitude) - Number(a.longitude));
    const y = Math.sin(dLon) * Math.cos(lat2);
    const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  }
  function compassDirection(degrees) {
    const directions = ["شمال", "شمال شرق", "شرق", "جنوب شرق", "جنوب", "جنوب غرب", "غرب", "شمال غرب"];
    return directions[Math.round((((Number(degrees) % 360) + 360) % 360) / 45) % 8];
  }
  function describePosition(position) {
    const parts = ["دقت تقریبی " + Math.round(position.accuracy) + " متر"];
    if (position.heading != null) parts.push("جهت حرکت " + compassDirection(position.heading));
    else parts.push("جهت حرکت از GPS قابل تشخیص نیست؛ معمولاً هنگام حرکت ثبت می‌شود");
    if (position.speed != null) parts.push("سرعت حدود " + (position.speed * 3.6).toFixed(1) + " کیلومتر بر ساعت");
    if (position.altitude != null) parts.push("ارتفاع حدود " + Math.round(position.altitude) + " متر");
    return parts.join("، ");
  }
  root.ELIGPSNavigation = Object.freeze({ normalizePosition, isFresh, distanceMeters, bearingDegrees, compassDirection, describePosition });
})(typeof window !== "undefined" ? window : globalThis);
