/* Self-contained, zero-dependency Code 128B SVG encoder for crisp thermal & A4 labels */
(() => {
  // Standard Code 128 module width patterns (indices 0..106)
  const PATTERNS = [
    "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
    "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
    "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
    "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
    "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
    "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
    "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
    "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
    "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
    "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
    "114131","311141","411131","211412","211214","211232","2331112"
  ];

  const START_B = 104;
  const STOP = 106;

  function encode(text) {
    const clean = String(text ?? "").trim();
    if (!clean) return [];
    const codes = [START_B];
    let checksum = START_B;
    for (let i = 0; i < clean.length; i++) {
      const ascii = clean.charCodeAt(i);
      // Code 128B supports printable ASCII 32..126
      const val = ascii >= 32 && ascii <= 126 ? ascii - 32 : 0;
      codes.push(val);
      checksum += val * (i + 1);
    }
    codes.push(checksum % 103);
    codes.push(STOP);
    return codes;
  }

  function svg(text, opts = {}) {
    const codes = encode(text);
    if (!codes.length) return "";
    const height = Number(opts.height) || 42;
    const quiet = Number(opts.quiet ?? 8);
    const barWidth = Number(opts.moduleWidth) || 1.6;
    const showText = opts.showText !== false;

    let x = quiet;
    const rects = [];
    for (const code of codes) {
      const pat = PATTERNS[code];
      for (let i = 0; i < pat.length; i++) {
        const w = Number(pat[i]) * barWidth;
        if (i % 2 === 0) {
          rects.push(`<rect x="${x.toFixed(2)}" y="0" width="${w.toFixed(2)}" height="${height}" fill="#000"/>`);
        }
        x += w;
      }
    }
    const totalW = (x + quiet).toFixed(2);
    const fontH = showText ? 13 : 0;
    const totalH = height + fontH;
    const escText = String(text).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");
    const label = showText
      ? `<text x="${(Number(totalW) / 2).toFixed(2)}" y="${height + 11}" text-anchor="middle" font-family="monospace" font-size="10" fill="#000" letter-spacing="1">${escText}</text>`
      : "";

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalW} ${totalH}" width="100%" height="${totalH}" role="img" aria-label="Barcode ${escText}" preserveAspectRatio="xMidYMid meet" style="display:block;max-width:100%">${rects.join("")}${label}</svg>`;
  }

  window.CODE128 = { encode, svg };
})();
