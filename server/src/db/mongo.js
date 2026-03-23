const mongoose = require('mongoose');
const config = require('../config');

let isConnected = false;

/**
 * Connect to MongoDB with retry logic.
 * Mongoose handles reconnection automatically after first connect.
 */
async function connectMongo() {
  if (isConnected) return;

  mongoose.connection.on('connected', () => {
    console.log('[MongoDB] Connected');
    isConnected = true;
  });

  mongoose.connection.on('error', (err) => {
    console.error('[MongoDB] Error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[MongoDB] Disconnected');
    isConnected = false;
  });

  await mongoose.connect(config.mongo.uri, config.mongo.options);
}

async function disconnectMongo() {
  await mongoose.disconnect();
}

module.exports = { connectMongo, disconnectMongo };
