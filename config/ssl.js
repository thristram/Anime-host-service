import fs from 'fs-extra';
import path from 'path';
import dotenv from 'dotenv';
dotenv.config();

class SSLManager {
  constructor() {
    this.certPath = process.env.SSL_CERT_PATH || './certs/cert.pem';
    this.keyPath = process.env.SSL_KEY_PATH || './certs/private-key.pem';
    this.certsDir = path.dirname(this.certPath);
  }

  async ensureCertsDirectory() {
    try {
      await fs.ensureDir(this.certsDir);
      console.log(`📁 SSL certificates directory ensured: ${this.certsDir}`);
    } catch (error) {
      console.error('❌ Failed to create certificates directory:', error.message);
      throw error;
    }
  }

  async checkCertificates() {
    try {
      const certExists = await fs.pathExists(this.certPath);
      const keyExists = await fs.pathExists(this.keyPath);

      if (!certExists || !keyExists) {
        console.warn('⚠️  SSL certificates not found. HTTPS will be disabled.');
        console.log(`📋 Expected certificate: ${this.certPath}`);
        console.log(`📋 Expected private key: ${this.keyPath}`);
        return false;
      }

      console.log('✅ SSL certificates found');
      return true;
    } catch (error) {
      console.error('❌ Error checking SSL certificates:', error.message);
      return false;
    }
  }

  async loadCertificates() {
    try {
      const hasCertificates = await this.checkCertificates();
      
      if (!hasCertificates) {
        return null;
      }

      const options = {
        key: await fs.readFile(this.keyPath, 'utf8'),
        cert: await fs.readFile(this.certPath, 'utf8')
      };

      console.log('🔐 SSL certificates loaded successfully');
      return options;
    } catch (error) {
      console.error('❌ Failed to load SSL certificates:', error.message);
      return null;
    }
  }

  async uploadCertificate(certBuffer, keyBuffer, filename = null) {
    try {
      await this.ensureCertsDirectory();

      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const certFileName = filename ? `${filename}-cert.pem` : `cert-${timestamp}.pem`;
      const keyFileName = filename ? `${filename}-key.pem` : `key-${timestamp}.pem`;

      const certFilePath = path.join(this.certsDir, certFileName);
      const keyFilePath = path.join(this.certsDir, keyFileName);

      await fs.writeFile(certFilePath, certBuffer);
      await fs.writeFile(keyFilePath, keyBuffer);

      console.log(`📤 SSL certificates uploaded successfully:`);
      console.log(`   Certificate: ${certFilePath}`);
      console.log(`   Private Key: ${keyFilePath}`);

      return {
        certPath: certFilePath,
        keyPath: keyFilePath,
        certFileName,
        keyFileName
      };
    } catch (error) {
      console.error('❌ Failed to upload SSL certificates:', error.message);
      throw error;
    }
  }

  async listCertificates() {
    try {
      const files = await fs.readdir(this.certsDir);
      const certFiles = files.filter(file => file.endsWith('.pem') || file.endsWith('.crt') || file.endsWith('.key'));
      
      return certFiles.map(file => ({
        name: file,
        path: path.join(this.certsDir, file),
        size: fs.statSync(path.join(this.certsDir, file)).size
      }));
    } catch (error) {
      console.error('❌ Failed to list certificates:', error.message);
      return [];
    }
  }

  async deleteCertificate(filename) {
    try {
      const filePath = path.join(this.certsDir, filename);
      await fs.remove(filePath);
      console.log(`🗑️  Certificate deleted: ${filename}`);
      return true;
    } catch (error) {
      console.error('❌ Failed to delete certificate:', error.message);
      return false;
    }
  }

  isHTTPSEnabled() {
    return process.env.HTTPS_ENABLED === 'true';
  }

  getHTTPSPort() {
    return parseInt(process.env.HTTPS_PORT) || 3443;
  }
}

export default new SSLManager();
