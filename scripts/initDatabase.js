const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
require('dotenv').config();

const { dbConfig } = require('../config/database');

async function initializeDatabase() {
  let connection;
  
  try {
    // Connect to MySQL without specifying database
    const connectionConfig = {
      host: dbConfig.host,
      port: dbConfig.port,
      user: dbConfig.user,
      password: dbConfig.password
    };
    
    connection = await mysql.createConnection(connectionConfig);
    console.log('📦 Connected to MySQL server');
    
    // Create database if it doesn't exist
    await connection.execute(`CREATE DATABASE IF NOT EXISTS ${dbConfig.database}`);
    console.log(`✅ Database '${dbConfig.database}' created or already exists`);
    
    // Use the database
    await connection.execute(`USE ${dbConfig.database}`);
    
    // Create users table
    const createUsersTable = `
      CREATE TABLE IF NOT EXISTS users (
        id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
        name VARCHAR(255) NOT NULL,
        email VARCHAR(255) UNIQUE NOT NULL,
        password VARCHAR(255) NOT NULL,
        status ENUM('active', 'blocked') DEFAULT 'active',
        role ENUM('user', 'admin') DEFAULT 'user',
        lastLoginTime DATETIME NULL,
        registrationTime DATETIME DEFAULT CURRENT_TIMESTAMP,
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updatedAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_email (email),
        INDEX idx_status (status),
        INDEX idx_registration_time (registrationTime)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `;
    
    await connection.execute(createUsersTable);
    console.log('✅ Users table created or already exists');
    
    // Create admin sessions table for tracking logins
    const createSessionsTable = `
      CREATE TABLE IF NOT EXISTS user_sessions (
        id VARCHAR(36) PRIMARY KEY DEFAULT (UUID()),
        userId VARCHAR(36) NOT NULL,
        token VARCHAR(500) NOT NULL,
        expiresAt DATETIME NOT NULL,
        createdAt TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE,
        INDEX idx_token (token),
        INDEX idx_expires (expiresAt)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `;
    
    await connection.execute(createSessionsTable);
    console.log('✅ Sessions table created or already exists');
    
    // Insert default admin user if doesn't exist
    const adminEmail = 'admin@example.com';
    const [existingAdmin] = await connection.execute(
      'SELECT id FROM users WHERE email = ?', 
      [adminEmail]
    );
    
    if (existingAdmin.length === 0) {
      const hashedPassword = await bcrypt.hash('admin123', 12);
      await connection.execute(`
        INSERT INTO users (name, email, password, role, status, registrationTime, lastLoginTime)
        VALUES (?, ?, ?, 'admin', 'active', NOW(), NOW())
      `, ['Administrator', adminEmail, hashedPassword]);
      
      console.log('✅ Default admin user created:');
      console.log('   Email: admin@example.com');
      console.log('   Password: admin123');
    }
    
    // Insert sample users
    const sampleUsers = [
      {
        name: 'John Doe',
        email: 'john.doe@example.com',
        password: await bcrypt.hash('password123', 12),
        status: 'active'
      },
      {
        name: 'Jane Smith',
        email: 'jane.smith@example.com',
        password: await bcrypt.hash('password123', 12),
        status: 'blocked'
      },
      {
        name: 'Bob Johnson',
        email: 'bob.johnson@example.com',
        password: await bcrypt.hash('password123', 12),
        status: 'active'
      },
      {
        name: 'Alice Brown',
        email: 'alice.brown@example.com',
        password: await bcrypt.hash('password123', 12),
        status: 'active'
      },
      {
        name: 'Charlie Wilson',
        email: 'charlie.wilson@example.com',
        password: await bcrypt.hash('password123', 12),
        status: 'blocked'
      }
    ];
    
    // Insert sample users if they don't exist
    for (const user of sampleUsers) {
      const [existing] = await connection.execute(
        'SELECT id FROM users WHERE email = ?', 
        [user.email]
      );
      
      if (existing.length === 0) {
        await connection.execute(`
          INSERT INTO users (name, email, password, status, registrationTime, lastLoginTime)
          VALUES (?, ?, ?, ?, 
            DATE_SUB(NOW(), INTERVAL FLOOR(RAND() * 30) DAY),
            DATE_SUB(NOW(), INTERVAL FLOOR(RAND() * 5) DAY)
          )
        `, [user.name, user.email, user.password, user.status]);
      }
    }
    
    console.log('✅ Sample users created (password: password123 for all)');
    console.log('🎉 Database initialization completed successfully!');
    console.log('\n📋 Summary:');
    console.log('   - Database created');
    console.log('   - Tables created (users, user_sessions)');
    console.log('   - Admin user created');
    console.log('   - Sample users added');
    console.log('\n🚀 You can now start the server with: npm run dev');
    
  } catch (error) {
    console.error('❌ Database initialization failed:', error.message);
    process.exit(1);
  } finally {
    if (connection) {
      await connection.end();
    }
    process.exit(0);
  }
}

// Run initialization
initializeDatabase();