import mongoose from 'mongoose';

/**
 * Connects to MongoDB database using Mongoose.
 * Validates connection string, logs status, and attaches connection event listeners.
 */
export async function connectDB() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    console.error('FATAL ERROR: MONGODB_URI is not defined in environment variables.');
    console.error('Please configure MONGODB_URI in backend/.env or your environment.');
    process.exit(1);
  }

  const timeoutMs = Math.max(5000, parseInt(process.env.MONGODB_CONNECT_TIMEOUT_MS || '15000', 10) || 15000);

  try {
    const conn = await mongoose.connect(uri, {
      serverSelectionTimeoutMS: timeoutMs,
      socketTimeoutMS: 45000,
      maxPoolSize: 10
    });

    console.log(`[MongoDB] Successfully connected to database: ${conn.connection.name} @ ${conn.connection.host}:${conn.connection.port || 'atlas'}`);

    // Event listeners
    mongoose.connection.on('error', (err) => {
      console.error('[MongoDB] Connection error:', err.message);
    });

    mongoose.connection.on('disconnected', () => {
      console.warn('[MongoDB] Connection lost. Attempting reconnect...');
    });

    return conn;
  } catch (error) {
    console.error('[MongoDB] Connection failed:');
    console.error(String(error?.message || error).replace(/mongodb(\+srv)?:\/\/[^@\s]+@/gi, 'mongodb$1://***:***@'));
    console.error('Ensure MongoDB is running locally or verify your MongoDB Atlas SRV URI & IP allowlist.');
    process.exit(1);
  }
}

/**
 * Gracefully closes MongoDB connection.
 */
export async function disconnectDB() {
  try {
    await mongoose.connection.close();
    console.log('[MongoDB] Connection closed through graceful app termination.');
  } catch (error) {
    console.error('[MongoDB] Error during database disconnect:', error.message);
  }
}
