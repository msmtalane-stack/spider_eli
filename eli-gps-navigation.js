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
  function distanceToPolylineMeters(position, coordinates) {
    if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
    const lat0 = Number(position.latitude) * Math.PI / 180;
    const scaleX = 6371000 * Math.cos(lat0) * Math.PI / 180;
    const scaleY = 6371000 * Math.PI / 180;
    const px = Number(position.longitude) * scaleX;
    const py = Number(position.latitude) * scaleY;
    let minimum = Infinity;
    for (let i = 1; i < coordinates.length; i++) {
      const a = coordinates[i - 1], b = coordinates[i];
      if (!Array.isArray(a) || !Array.isArray(b)) continue;
      const ax = Number(a[0]) * scaleX, ay = Number(a[1]) * scaleY;
      const bx = Number(b[0]) * scaleX, by = Number(b[1]) * scaleY;
      if (![ax, ay, bx, by].every(Number.isFinite)) continue;
      const dx = bx - ax, dy = by - ay;
      const lengthSquared = dx * dx + dy * dy;
      const t = lengthSquared ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared)) : 0;
      const distance = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      minimum = Math.min(minimum, distance);
    }
    return Number.isFinite(minimum) ? minimum : null;
  }
  function assessRouteDeviation(position, coordinates, minimumThresholdMeters) {
    const distanceMeters = distanceToPolylineMeters(position, coordinates);
    if (distanceMeters == null) return { distanceMeters: null, offRoute: false, thresholdMeters: null };
    const accuracy = Number(position.accuracy || 0);
    const thresholdMeters = Math.max(Number(minimumThresholdMeters) || 60, accuracy * 2.5);
    return { distanceMeters, offRoute: distanceMeters > thresholdMeters, thresholdMeters };
  }
  function describePosition(position) {
    const parts = ["دقت تقریبی " + Math.round(position.accuracy) + " متر"];
    if (position.heading != null) parts.push("جهت حرکت " + compassDirection(position.heading));
    else parts.push("جهت حرکت از GPS قابل تشخیص نیست؛ معمولاً هنگام حرکت ثبت می‌شود");
    if (position.speed != null) parts.push("سرعت حدود " + (position.speed * 3.6).toFixed(1) + " کیلومتر بر ساعت");
    if (position.altitude != null) parts.push("ارتفاع حدود " + Math.round(position.altitude) + " متر");
    return parts.join("، ");
  }
  root.ELIGPSNavigation = Object.freeze({ normalizePosition, isFresh, distanceMeters, bearingDegrees, compassDirection, distanceToPolylineMeters, assessRouteDeviation, describePosition });
})(typeof window !== "undefined" ? window : globalThis);
