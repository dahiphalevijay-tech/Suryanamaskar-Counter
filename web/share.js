// Draws the shareable summary card (1080 x 1920, the size WhatsApp status and other stories use) and shares it.

const font = (px, weight = 700) => `${weight} ${px}px system-ui, "Noto Sans Devanagari", sans-serif`;
function fit(c, text, maxW, px, weight = 700) {
  let s = px;
  do { c.font = font(s, weight); s -= 2; } while (c.measureText(text).width > maxW && s > 22);
}

// d: { app, date, count, label, stats: [{value, label}], streakText }.  photo: the sunrise picture, if loaded.
export function drawShareCard(canvas, d, photo) {
  const c = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  const INK = '#4A1B0C', SEA_TOP = 1120;
  // sky behind everything, in case the photo is missing
  const sky = c.createLinearGradient(0, 0, 0, SEA_TOP);
  sky.addColorStop(0, '#F7A8A0'); sky.addColorStop(0.6, '#FFC98A'); sky.addColorStop(1, '#FFE29A');
  c.fillStyle = sky; c.fillRect(0, 0, W, SEA_TOP + 40);
  if (photo && photo.complete && photo.naturalWidth) {
    c.drawImage(photo, 0, 0, W, SEA_TOP);
  }
  // warm the photo into the sunrise colours towards the bottom
  const warm = c.createLinearGradient(0, SEA_TOP - 90, 0, SEA_TOP);
  warm.addColorStop(0, 'rgba(255,201,138,0)'); warm.addColorStop(1, 'rgba(255,226,154,.85)');
  c.fillStyle = warm; c.fillRect(0, SEA_TOP - 90, W, 90);
  c.fillStyle = '#FFE29A'; c.fillRect(0, SEA_TOP - 4, W, 6);
  // a soft shade behind the title
  const top = c.createLinearGradient(0, 0, 0, 220);
  top.addColorStop(0, 'rgba(74,27,12,.40)'); top.addColorStop(1, 'rgba(74,27,12,0)');
  c.fillStyle = top; c.fillRect(0, 0, W, 220);

  // the sea: everything below the horizon
  const sea = c.createLinearGradient(0, SEA_TOP, 0, H);
  sea.addColorStop(0, '#3FB6B0'); sea.addColorStop(0.35, '#1D8A8C'); sea.addColorStop(1, '#0E5A5C');
  c.fillStyle = sea; c.fillRect(0, SEA_TOP, W, H - SEA_TOP);
  // the sun rising out of the sea, behind the number
  const sunY = SEA_TOP;
  const glow = c.createRadialGradient(W / 2, sunY, 40, W / 2, sunY, 330);
  glow.addColorStop(0, 'rgba(255,246,201,.55)'); glow.addColorStop(1, 'rgba(255,246,201,0)');
  c.fillStyle = glow; c.fillRect(0, SEA_TOP, W, 330);
  // shimmer lines on the water
  c.strokeStyle = 'rgba(255,255,255,.55)'; c.lineCap = 'round';
  [[300, 1158, 8], [220, 1194, 6], [140, 1226, 5]].forEach(([w, y, lw]) => { c.lineWidth = lw; c.beginPath(); c.moveTo(W / 2 - w, y); c.lineTo(W / 2 + w, y); c.stroke(); });
  c.lineWidth = 4; c.strokeStyle = 'rgba(255,255,255,.25)';
  [[110, 1200], [W - 110, 1200]].forEach(([x, y]) => { c.beginPath(); c.moveTo(x - 60, y); c.lineTo(x + 60, y); c.stroke(); });

  // title and date
  c.fillStyle = '#FFFFFF';
  c.textAlign = 'left'; c.font = font(54, 800); c.fillText('\u{1F305} ' + d.app, 60, 112);
  c.textAlign = 'right'; c.font = font(38, 600); c.fillText(d.date, W - 64, 108);

  // the count, in sun gold
  c.textAlign = 'center';
  const num = c.createLinearGradient(0, 1250, 0, 1500);
  num.addColorStop(0, '#FFF6C9'); num.addColorStop(1, '#FFC94A');
  c.fillStyle = num; c.font = font(280, 800); c.fillText(String(d.count), W / 2, 1500);
  c.fillStyle = '#FFFFFF'; fit(c, d.label, W - 160, 60); c.fillText(d.label, W / 2, 1580);

  // stats in soft white tiles
  const stats = d.stats.slice(0, 3);
  const n = Math.max(1, stats.length), gap = 24, pad = 60;
  const tw = (W - pad * 2 - gap * (n - 1)) / n;
  stats.forEach((st, i) => {
    const x = pad + i * (tw + gap);
    c.fillStyle = 'rgba(255,255,255,.16)'; c.beginPath(); c.roundRect(x, 1622, tw, 150, 28); c.fill();
    c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 2; c.stroke();
    c.fillStyle = '#FFFFFF'; fit(c, st.value, tw - 40, 60); c.fillText(st.value, x + tw / 2, 1694);
    c.fillStyle = '#CDEEEB'; fit(c, st.label, tw - 30, 32, 500); c.fillText(st.label, x + tw / 2, 1740);
  });

  if (d.streakText) {
    c.font = font(42, 800);
    const w = Math.max(360, c.measureText(d.streakText).width + 110);
    const pill = c.createLinearGradient(0, 1806, 0, 1890);
    pill.addColorStop(0, '#FFE29A'); pill.addColorStop(1, '#FFC94A');
    c.fillStyle = pill; c.beginPath(); c.roundRect((W - w) / 2, 1806, w, 84, 42); c.fill();
    c.fillStyle = INK; c.fillText(d.streakText, W / 2, 1863);
  }
}

// Hands the card to the phone's share sheet (WhatsApp status, Instagram and so on).
export async function shareCard(canvas, text) {
  const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  try {
    if (window.AndroidBridge && window.AndroidBridge.shareImage) {
      window.AndroidBridge.shareImage(dataUrl.split(',')[1], text);
      return 'app';
    }
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
    const file = new File([blob], 'suryanamaskar.jpg', { type: 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], text });
      return 'web';
    }
    const a = document.createElement('a');
    a.href = dataUrl; a.download = 'suryanamaskar.jpg';
    document.body.append(a); a.click(); a.remove();
    return 'download';
  } catch (e) {
    console.error(e);
    return 'failed';
  }
}
