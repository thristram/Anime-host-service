#!/usr/bin/env node

import fs from 'fs-extra';
import path from 'path';

/**
 * Setup script for Anime Host Service
 * Creates necessary directories and files
 */

async function setup() {
  console.log('🚀 Setting up Anime Host Service...\n');

  try {
    // Create necessary directories
    const directories = [
      'uploads',
      'uploads/avatars',
      'uploads/videos',
      'uploads/thumbnails',
      'certs',
      'logs'
    ];

    for (const dir of directories) {
      await fs.ensureDir(dir);
      console.log(`📁 Created directory: ${dir}`);
    }

    // Create .env file if it doesn't exist
    const envPath = '.env';
    const envExamplePath = '.env.example';
    
    if (!await fs.pathExists(envPath)) {
      if (await fs.pathExists(envExamplePath)) {
        await fs.copy(envExamplePath, envPath);
        console.log('📄 Created .env file from .env.example');
      } else {
        // Create basic .env file
        const envContent = `# Server Configuration
PORT=3008
NODE_ENV=development

# MongoDB Configuration
MONGODB_URI=mongodb://localhost:27017/animehost

# HTTPS Configuration (optional)
HTTPS_ENABLED=false
HTTPS_PORT=3443
SSL_CERT_PATH=./certs/cert.pem
SSL_KEY_PATH=./certs/private-key.pem

# JWT Secret (change in production)
JWT_SECRET=your-super-secret-jwt-key-change-in-production

# CORS Configuration
CORS_ORIGIN=*
`;
        await fs.writeFile(envPath, envContent);
        console.log('📄 Created .env file with default configuration');
      }
    } else {
      console.log('📄 .env file already exists');
    }

    // Create a sample SSL certificate directory with README
    const certsReadme = `# SSL Certificates Directory

This directory is used to store SSL certificates for HTTPS support.

## File Structure
- \`cert.pem\` - SSL certificate file
- \`private-key.pem\` - Private key file

## How to Use
1. Place your SSL certificate and private key files in this directory
2. Update the paths in your .env file:
   - SSL_CERT_PATH=./certs/cert.pem
   - SSL_KEY_PATH=./certs/private-key.pem
3. Set HTTPS_ENABLED=true in your .env file
4. Restart the server

## Security Note
Never commit SSL certificates to version control. This directory is already included in .gitignore.
`;

    await fs.writeFile('certs/README.md', certsReadme);
    console.log('📄 Created SSL certificates README');

    console.log('\n✅ Setup completed successfully!');
    console.log('\n📋 Next steps:');
    console.log('1. Install dependencies: npm install');
    console.log('2. Configure your .env file');
    console.log('3. Start MongoDB (if not already running)');
    console.log('4. Run the server: npm run dev');
    console.log('\n🌐 Server will be available at:');
    console.log('   HTTP:  http://localhost:3008');
    console.log('   HTTPS: https://localhost:3443 (if enabled)');

  } catch (error) {
    console.error('❌ Setup failed:', error.message);
    process.exit(1);
  }
}

// Run setup if this script is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  setup();
}

export default setup;
