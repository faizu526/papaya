/* qrcode-mini.js — minimal QR Code generator (byte mode, ECC level M, auto-version)
 * Based on the QR Code specification (ISO/IEC 18004). Self-contained, no deps, ~6KB.
 * API: window.QRMini.toCanvas(canvas, text, { size, dark, light, margin })
 * License: MIT. Written for Papaya Vault.
 */
(function (global) {
  "use strict";

  // Galois field GF(256) with primitive polynomial 0x11D
  var EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () {
    var x = 1;
    for (var i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11D; }
    for (var j = 255; j < 512; j++) EXP[j] = EXP[j - 255];
  })();

  function rsGenPoly(deg) {
    var p = new Uint8Array(deg + 1); p[0] = 1;
    for (var i = 0; i < deg; i++) {
      var np = new Uint8Array(p.length + 1);
      for (var j = 0; j < p.length; j++) {
        np[j] ^= gfMul(p[j], EXP[i]);
        np[j + 1] ^= p[j];
      }
      p = np;
    }
    return p.slice(0, deg + 1);
  }
  function gfMul(a, b) { return (a === 0 || b === 0) ? 0 : EXP[(LOG[a] + LOG[b]) % 255]; }
  function rsRemainder(data, generator) {
    var remainder = new Uint8Array(generator.length - 1);
    for (var i = 0; i < data.length; i++) {
      var factor = data[i] ^ remainder[0];
      for (var j = 0; j < remainder.length - 1; j++) remainder[j] = remainder[j + 1];
      remainder[remainder.length - 1] = 0;
      for (var k = 0; k < remainder.length; k++) remainder[k] ^= gfMul(generator[k + 1], factor);
    }
    return remainder;
  }

  // Version info: data codewords and EC codewords per block for ECC level M (we support versions 1-10)
  // Format: [ totalCodewords, ecCodewordsPerBlock, [blocks,dataCwPerBlock], [blocks2,dataCwPerBlock2] ]
  var ECC_M = {
    1:  [26, 10, [1,16]],
    2:  [44, 16, [1,28]],
    3:  [70, 26, [1,44]],
    4:  [100,18, [2,32]],
    5:  [134,24, [2,43]],
    6:  [172,16, [4,27]],
    7:  [196,18, [4,31]],
    8:  [242,22, [2,38],[2,39]],
    9:  [292,22, [3,36],[2,37]],
    10: [346,26, [4,43],[1,44]]
  };

  function pickVersion(dataLen) {
    // byte mode: header = 4 bits (mode) + N bits (char count) + 8*len bits + terminator
    for (var v = 1; v <= 10; v++) {
      var ccBits = v < 10 ? 8 : 16;
      var totalBits = 4 + ccBits + dataLen * 8;
      var capacityCw = (function(V){
        var info = ECC_M[V]; var dataCw = 0;
        for (var i = 2; i < info.length; i++) dataCw += info[i][0] * info[i][1];
        return dataCw;
      })(v);
      if (totalBits <= capacityCw * 8) return v;
    }
    throw new Error("Payload too large for mini QR (max version 10)");
  }

  function encode(text) {
    var bytes = new TextEncoder().encode(text);
    var version = pickVersion(bytes.length);
    var info = ECC_M[version];
    var ccBits = version < 10 ? 8 : 16;
    // Build bitstream
    var bits = [];
    function pushBits(val, n) { for (var i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); }
    pushBits(0b0100, 4);              // byte mode
    pushBits(bytes.length, ccBits);   // char count
    for (var i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

    // Data capacity in codewords
    var dataCw = 0;
    for (var k = 2; k < info.length; k++) dataCw += info[k][0] * info[k][1];
    var capBits = dataCw * 8;
    // Terminator up to 4 zeros
    var term = Math.min(4, capBits - bits.length);
    for (var t = 0; t < term; t++) bits.push(0);
    // Pad to byte
    while (bits.length % 8 !== 0) bits.push(0);
    // Pad with 0xEC, 0x11 alternately
    var padBytes = [0xEC, 0x11], p = 0;
    while (bits.length < capBits) {
      var pb = padBytes[p++ & 1];
      for (var bb = 7; bb >= 0; bb--) bits.push((pb >>> bb) & 1);
    }

    // Convert to codewords
    var allData = new Uint8Array(dataCw);
    for (var cw = 0; cw < dataCw; cw++) {
      var b = 0;
      for (var bi = 0; bi < 8; bi++) b = (b << 1) | bits[cw * 8 + bi];
      allData[cw] = b;
    }

    // Split into blocks per info spec, compute ECC
    var ecPer = info[1];
    var blocks = [];
    var dataBlocks = [];
    var ecBlocks = [];
    var genPoly = rsGenPoly(ecPer);
    var cursor = 0;
    for (var g = 2; g < info.length; g++) {
      var nBlocks = info[g][0], blkData = info[g][1];
      for (var bk = 0; bk < nBlocks; bk++) {
        var dataBlk = allData.slice(cursor, cursor + blkData); cursor += blkData;
        dataBlocks.push(dataBlk);
        ecBlocks.push(rsRemainder(dataBlk, genPoly));
      }
    }
    // Interleave
    var maxData = 0;
    for (var d = 0; d < dataBlocks.length; d++) if (dataBlocks[d].length > maxData) maxData = dataBlocks[d].length;
    var out = [];
    for (var di = 0; di < maxData; di++) {
      for (var b2 = 0; b2 < dataBlocks.length; b2++) {
        if (di < dataBlocks[b2].length) out.push(dataBlocks[b2][di]);
      }
    }
    for (var ei = 0; ei < ecPer; ei++) {
      for (var b3 = 0; b3 < ecBlocks.length; b3++) {
        out.push(ecBlocks[b3][ei]);
      }
    }

    return { version: version, codewords: out };
  }

  // Module placement
  function buildMatrix(version, codewords, maskPattern) {
    var size = 17 + version * 4;
    var modules = []; var reserved = [];
    for (var r = 0; r < size; r++) {
      modules.push(new Uint8Array(size));
      reserved.push(new Uint8Array(size));
    }
    function setFunc(x, y, v) { modules[y][x] = v; reserved[y][x] = 1; }

    // Finder patterns
    function finder(cx, cy) {
      for (var dy = -1; dy <= 7; dy++) {
        for (var dx = -1; dx <= 7; dx++) {
          var xx = cx + dx, yy = cy + dy;
          if (xx < 0 || yy < 0 || xx >= size || yy >= size) continue;
          var d = Math.max(Math.abs(dx - 3), Math.abs(dy - 3));
          setFunc(xx, yy, (d !== 2 && d !== 4) ? 1 : 0);
        }
      }
    }
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);

    // Timing patterns
    for (var i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0 ? 1 : 0);
      setFunc(i, 6, i % 2 === 0 ? 1 : 0);
    }

    // Alignment patterns (only for v>=2)
    var alignPos = [];
    if (version >= 2) {
      // simplified: for v2..10 the second coordinate is size-7
      var mid = version === 1 ? [] : [6, size - 7];
      alignPos = mid;
    }
    for (var ay = 0; ay < alignPos.length; ay++) {
      for (var ax = 0; ax < alignPos.length; ax++) {
        var cx = alignPos[ax], cy = alignPos[ay];
        if (reserved[cy][cx]) continue;
        for (var dy2 = -2; dy2 <= 2; dy2++) {
          for (var dx2 = -2; dx2 <= 2; dx2++) {
            var d2 = Math.max(Math.abs(dx2), Math.abs(dy2));
            setFunc(cx + dx2, cy + dy2, (d2 !== 1) ? 1 : 0);
          }
        }
      }
    }

    // Dark module + format info area reservation
    setFunc(8, size - 8, 1);
    for (var f = 0; f < 9; f++) { if (!reserved[8][f]) reserved[8][f] = 1; if (!reserved[f][8]) reserved[f][8] = 1; }
    for (var f2 = size - 8; f2 < size; f2++) { reserved[8][f2] = 1; reserved[f2][8] = 1; }

    // Place codeword bits (zig-zag, right-to-left, upward then downward)
    var bitStream = [];
    for (var cw2 = 0; cw2 < codewords.length; cw2++) {
      for (var bb2 = 7; bb2 >= 0; bb2--) bitStream.push((codewords[cw2] >>> bb2) & 1);
    }
    var bitIdx = 0;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j2 = 0; j2 < 2; j2++) {
          var xcol = right - j2;
          var upward = ((right + 1) & 2) === 0;
          var yrow = upward ? size - 1 - vert : vert;
          if (reserved[yrow][xcol]) continue;
          var bit = bitIdx < bitStream.length ? bitStream[bitIdx++] : 0;
          // Mask
          var maskBit;
          switch (maskPattern) {
            case 0: maskBit = (yrow + xcol) % 2 === 0; break;
            case 1: maskBit = yrow % 2 === 0; break;
            case 2: maskBit = xcol % 3 === 0; break;
            case 3: maskBit = (yrow + xcol) % 3 === 0; break;
            case 4: maskBit = (Math.floor(yrow / 2) + Math.floor(xcol / 3)) % 2 === 0; break;
            case 5: maskBit = (yrow * xcol) % 2 + (yrow * xcol) % 3 === 0; break;
            case 6: maskBit = ((yrow * xcol) % 2 + (yrow * xcol) % 3) % 2 === 0; break;
            case 7: maskBit = ((yrow + xcol) % 2 + (yrow * xcol) % 3) % 2 === 0; break;
          }
          modules[yrow][xcol] = bit ^ (maskBit ? 1 : 0);
        }
      }
    }

    // Format info (ECC level M = 00, mask = maskPattern) with BCH(15,5)
    var fmtData = (0b00 << 3) | maskPattern;
    var fmtBch = fmtData << 10;
    for (var fb = 14; fb >= 10; fb--) {
      if ((fmtBch >>> fb) & 1) fmtBch ^= 0b10100110111 << (fb - 10);
    }
    var fmtBits = ((fmtData << 10) | fmtBch) ^ 0b101010000010010;
    for (var fi = 0; fi < 15; fi++) {
      var bit = (fmtBits >>> fi) & 1;
      // Around upper-left finder
      if (fi < 6) modules[fi][8] = bit;
      else if (fi < 8) modules[fi + 1][8] = bit;
      else if (fi < 9) modules[8][7] = bit;
      else modules[8][14 - fi] = bit;
      // Around other finders
      if (fi < 8) modules[8][size - 1 - fi] = bit;
      else modules[size - 15 + fi][8] = bit;
    }
    modules[size - 8][8] = 1;

    return { modules: modules, size: size };
  }

  function penaltyScore(modules, size) {
    // Simplified penalty: runs of >=5
    var p = 0;
    for (var y = 0; y < size; y++) {
      var run = 1;
      for (var x = 1; x < size; x++) {
        if (modules[y][x] === modules[y][x - 1]) { run++; if (run === 5) p += 3; else if (run > 5) p++; }
        else run = 1;
      }
    }
    for (var x2 = 0; x2 < size; x2++) {
      var run2 = 1;
      for (var y2 = 1; y2 < size; y2++) {
        if (modules[y2][x2] === modules[y2 - 1][x2]) { run2++; if (run2 === 5) p += 3; else if (run2 > 5) p++; }
        else run2 = 1;
      }
    }
    return p;
  }

  function generate(text) {
    var enc = encode(text);
    var best = null; var bestPenalty = Infinity;
    for (var mask = 0; mask < 8; mask++) {
      var m = buildMatrix(enc.version, enc.codewords, mask);
      var p = penaltyScore(m.modules, m.size);
      if (p < bestPenalty) { bestPenalty = p; best = m; }
    }
    return best;
  }

  function toCanvas(canvas, text, opts) {
    opts = opts || {};
    var dark = opts.dark || "#000000";
    var light = opts.light || "#ffffff";
    var margin = opts.margin != null ? opts.margin : 2;
    var qr = generate(String(text));
    var size = qr.size;
    var pixelSize = Math.floor((opts.size || canvas.width || 220) / (size + margin * 2));
    if (pixelSize < 2) pixelSize = 2;
    var total = pixelSize * (size + margin * 2);
    canvas.width = total; canvas.height = total;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = light; ctx.fillRect(0, 0, total, total);
    ctx.fillStyle = dark;
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        if (qr.modules[y][x]) {
          ctx.fillRect((x + margin) * pixelSize, (y + margin) * pixelSize, pixelSize, pixelSize);
        }
      }
    }
    return canvas;
  }

  global.QRMini = { toCanvas: toCanvas, generate: generate };
})(typeof window !== "undefined" ? window : this);
