"use strict";
var G = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // ../../home/user/jffl-app/src/v2/glass.ts
  var glass_exports = {};
  __export(glass_exports, {
    bendAt: () => bendAt,
    lensImage: () => lensImage,
    lensMap: () => lensMap
  });
  var REFRACTIVE_INDEX = 1.5;
  function bendAt(depth, { rim, thickness }) {
    if (depth >= rim) return 0;
    const t = Math.max(depth, 0.5) / rim;
    const rise = 1 - (1 - t) ** 4;
    const height = rise ** 0.25;
    const slope = (1 - t) ** 3 / rise ** 0.75 * (thickness / rim);
    const tilt = Math.atan(slope);
    return Math.tan(tilt - Math.asin(Math.sin(tilt) / REFRACTIVE_INDEX)) * height * thickness;
  }
  function lensMap(lens) {
    const { width, height } = lens;
    const radius = Math.min(width, height) / 2;
    let reach = 0;
    for (let depth = 0; depth < lens.rim; depth += 0.5) reach = Math.max(reach, bendAt(depth, lens));
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dx = px - Math.min(Math.max(px, radius), width - radius);
      const dy = py - Math.min(Math.max(py, radius), height - radius);
      const distance = Math.hypot(dx, dy);
      const bend = distance && reach ? bendAt(Math.max(0, radius - distance), lens) / reach : 0;
      const at = (y * width + x) * 4;
      pixels[at] = 127.5 - (distance ? dx / distance : 0) * bend * 127.5;
      pixels[at + 1] = 127.5 - (distance ? dy / distance : 0) * bend * 127.5;
      pixels[at + 2] = 128;
      pixels[at + 3] = 255;
    }
    return { pixels, reach };
  }
  function lensImage(lens) {
    const canvas = document.createElement("canvas");
    canvas.width = lens.width;
    canvas.height = lens.height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    const { pixels, reach } = lensMap(lens);
    context.putImageData(new ImageData(pixels, lens.width, lens.height), 0, 0);
    return { href: canvas.toDataURL("image/png"), reach };
  }
  return __toCommonJS(glass_exports);
})();
