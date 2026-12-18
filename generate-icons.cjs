const fs = require("node:fs");
const { chromium } = require("playwright-core");
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage();
    const svg = fs.readFileSync("src-tauri/logo.svg", "utf8");
    const sizes = [16, 24, 32, 48, 64, 128, 256];
    const frames = [];
    for (const n of [...sizes, 512]) {
      const data = await page.evaluate(
        async ({ n, svg }) => {
          const image = new Image();
          image.src =
            "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = canvas.height = n;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(image, 0, 0, n, n);
          return canvas.toDataURL().split(",")[1];
        },
        { n, svg },
      );
      const png = Buffer.from(data, "base64");
      if (n === 512) {
        fs.mkdirSync("android/src/main/res/drawable-nodpi", {
          recursive: true,
        });
        fs.writeFileSync("android/src/main/res/drawable-nodpi/kavir.png", png);
      } else {
        if (n === 128) fs.writeFileSync("src/kavir.png", png);
        frames.push(png);
      }
    }
    const head = Buffer.alloc(6 + 16 * sizes.length);
    head.writeUInt16LE(1, 2);
    head.writeUInt16LE(sizes.length, 4);
    let offset = head.length;
    frames.forEach((frame, i) => {
      const start = 6 + i * 16;
      head[start] = head[start + 1] = sizes[i] % 256;
      head.writeUInt16LE(1, start + 4);
      head.writeUInt16LE(32, start + 6);
      head.writeUInt32LE(frame.length, start + 8);
      head.writeUInt32LE(offset, start + 12);
      offset += frame.length;
    });
    fs.writeFileSync("src/kavir.ico", Buffer.concat([head, ...frames]));
  } finally {
    await browser.close();
  }
})();
