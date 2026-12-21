const zlib = require('node:zlib');

// 預先建立 CRC32 查表供 PNG chunk 校驗使用
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC_TABLE[i] = c >>> 0;
}

function crc32(buffer) {
    let crc = 0xffffffff;
    for (let i = 0; i < buffer.length; i++) {
        crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);

    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);

    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

/**
 * 將 RGBA 像素緩衝區編碼為標準 PNG Buffer。
 * @param {number} width
 * @param {number} height
 * @param {Buffer} rgba
 * @returns {Buffer}
 */
function encodePng(width, height, rgba) {
    const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0);
    ihdr.writeUInt32BE(height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // color type RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const stride = width * 4;
    const raw = Buffer.alloc((stride + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (stride + 1)] = 0; // filter type: None
        rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
    }

    const compressed = zlib.deflateSync(raw);

    return Buffer.concat([
        signature,
        makeChunk('IHDR', ihdr),
        makeChunk('IDAT', compressed),
        makeChunk('IEND', Buffer.alloc(0)),
    ]);
}

const STATUS_COLORS = {
    online: [35, 165, 90],    // 翠綠
    starting: [240, 178, 50], // 琥珀黃
    stopping: [240, 178, 50],
    error: [242, 63, 67],     // 警示紅
    stopped: [128, 132, 142], // 灰
};

/**
 * 繪製系統匣／應用程式狀態圖示 PNG（圓角藍紫色底 + 右下角狀態圓點）。
 * @param {'online' | 'starting' | 'stopping' | 'error' | 'stopped'} status
 * @param {number} [size]
 * @returns {Buffer}
 */
function createStatusIconPng(status = 'stopped', size = 32) {
    const rgba = Buffer.alloc(size * size * 4);
    const dotColor = STATUS_COLORS[status] || STATUS_COLORS.stopped;
    const bgColor = status === 'online' ? [88, 101, 242] : [49, 51, 56];

    const center = (size - 1) / 2;
    const outerRadius = size * 0.44;
    const dotCx = size * 0.72;
    const dotCy = size * 0.72;
    const dotRadius = size * 0.22;
    const dotBorder = size * 0.28;

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            const idx = (y * size + x) * 4;

            const dx = x - center;
            const dy = y - center;
            const dist = Math.hypot(dx, dy);

            const dDot = Math.hypot(x - dotCx, y - dotCy);

            if (dDot <= dotRadius) {
                rgba[idx] = dotColor[0];
                rgba[idx + 1] = dotColor[1];
                rgba[idx + 2] = dotColor[2];
                rgba[idx + 3] = 255;
            } else if (dDot <= dotBorder) {
                rgba[idx] = 17;
                rgba[idx + 1] = 19;
                rgba[idx + 2] = 24;
                rgba[idx + 3] = 255;
            } else if (dist <= outerRadius) {
                // 簡易機器人眼睛亮點
                const leftEye = Math.hypot(x - size * 0.37, y - size * 0.46) <= size * 0.085;
                const rightEye = Math.hypot(x - size * 0.63, y - size * 0.46) <= size * 0.085;
                if (leftEye || rightEye) {
                    rgba[idx] = 255;
                    rgba[idx + 1] = 255;
                    rgba[idx + 2] = 255;
                    rgba[idx + 3] = 255;
                } else {
                    rgba[idx] = bgColor[0];
                    rgba[idx + 1] = bgColor[1];
                    rgba[idx + 2] = bgColor[2];
                    rgba[idx + 3] = 255;
                }
            }
        }
    }

    return encodePng(size, size, rgba);
}

module.exports = { createStatusIconPng, encodePng };
