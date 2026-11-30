/**
 * Vercel serverless entry for the OSHEQ API.
 * Every request (including preflight) is handled by the same Express app.
 */
process.env.VERCEL = process.env.VERCEL || '1';
module.exports = require('../index.js');
