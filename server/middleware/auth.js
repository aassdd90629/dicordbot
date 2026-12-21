const crypto = require('node:crypto');
const { defaultLogger } = require('../../utils/logger');

/**
 * 以定時雜湊比對兩個字串，避免時序攻擊並兼容不同長度輸入。
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function safeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') {
        return false;
    }

    const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
    const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
    return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * 依序從 x-api-secret header、Authorization Bearer 或 JSON body.secret 取得密鑰。
 * @param {import('express').Request} req
 * @returns {string}
 */
function extractSecret(req) {
    const headerSecret = req.get('x-api-secret');
    if (headerSecret) {
        return headerSecret.trim();
    }

    const authHeader = req.get('authorization');
    if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
        return authHeader.slice(7).trim();
    }

    if (req.body && typeof req.body.secret === 'string') {
        return req.body.secret.trim();
    }

    return '';
}

/**
 * 驗證 GAS / 外部呼叫端提供的 API_SECRET。
 */
function verifyApiSecret(req, res, next) {
    const expectedSecret = process.env.API_SECRET;
    if (!expectedSecret) {
        defaultLogger.error('http:auth', '伺服器未設定 API_SECRET 環境變數，已拒絕請求。', {
            path: req.originalUrl,
        });
        return res.status(500).json({ ok: false, error: 'Server API_SECRET is not configured' });
    }

    const providedSecret = extractSecret(req);
    if (!providedSecret || !safeEqual(providedSecret, expectedSecret)) {
        defaultLogger.warn('http:auth', 'API_SECRET 驗證失敗，已拒絕未授權請求。', {
            path: req.originalUrl,
            hasSecret: Boolean(providedSecret),
            ip: req.ip,
        });
        return res.status(401).json({ ok: false, error: 'Unauthorized' });
    }

    return next();
}

module.exports = { safeEqual, extractSecret, verifyApiSecret };
