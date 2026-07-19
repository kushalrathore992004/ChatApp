const mongoose = require('mongoose');

/**
 * Connects to MongoDB Atlas using the connection string in the environment.
 * Exits the process if the connection fails, since the app cannot function
 * without a database connection.
 */
const connectDB = async () => {
  try {
    const uri = process.env.MONGODB_URI;

    if (!uri) {
      throw new Error('MONGODB_URI is not defined in environment variables');
    }

    const conn = await mongoose.connect(uri, {
      // Modern mongoose (>=6) does not need useNewUrlParser / useUnifiedTopology
      // but they are harmless if a user is on an older driver.
      serverSelectionTimeoutMS: 15000
    });

    console.log(`MongoDB connected: ${conn.connection.host}`);

    mongoose.connection.on('error', (err) => {
      console.error(`MongoDB connection error: ${err.message}`);
    });

    mongoose.connection.on('disconnected', () => {
      console.warn('MongoDB disconnected. Attempting to continue running...');
    });

    return conn;
  } catch (error) {
    console.error(`Failed to connect to MongoDB: ${error.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
