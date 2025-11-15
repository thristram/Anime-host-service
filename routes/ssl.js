import express from 'express';
import multer from 'multer';
import sslManager from '../config/ssl.js';
const router = express.Router();

// Configure multer for file uploads
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    // Accept only .pem, .crt, and .key files
    if (file.mimetype === 'application/x-pem-file' || 
        file.originalname.endsWith('.pem') || 
        file.originalname.endsWith('.crt') || 
        file.originalname.endsWith('.key')) {
      cb(null, true);
    } else {
      cb(new Error('Only .pem, .crt, and .key files are allowed'), false);
    }
  }
});

// GET /api/ssl/status - Get SSL status
router.get('/status', async (req, res) => {
  try {
    const hasCertificates = await sslManager.checkCertificates();
    const isEnabled = sslManager.isHTTPSEnabled();
    
    res.json({
      success: true,
      data: {
        httpsEnabled: isEnabled,
        hasCertificates,
        httpsPort: sslManager.getHTTPSPort(),
        certPath: sslManager.certPath,
        keyPath: sslManager.keyPath
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to get SSL status',
      error: error.message
    });
  }
});

// GET /api/ssl/certificates - List all certificates
router.get('/certificates', async (req, res) => {
  try {
    const certificates = await sslManager.listCertificates();
    
    res.json({
      success: true,
      message: 'Certificates listed successfully',
      data: certificates
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to list certificates',
      error: error.message
    });
  }
});

// POST /api/ssl/upload - Upload SSL certificates
router.post('/upload', upload.fields([
  { name: 'certificate', maxCount: 1 },
  { name: 'privateKey', maxCount: 1 }
]), async (req, res) => {
  try {
    const { certificate, privateKey } = req.files;
    const { filename } = req.body;

    if (!certificate || !privateKey) {
      return res.status(400).json({
        success: false,
        message: 'Both certificate and private key files are required'
      });
    }

    const result = await sslManager.uploadCertificate(
      certificate[0].buffer,
      privateKey[0].buffer,
      filename
    );

    res.json({
      success: true,
      message: 'SSL certificates uploaded successfully',
      data: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to upload SSL certificates',
      error: error.message
    });
  }
});

// DELETE /api/ssl/certificates/:filename - Delete certificate
router.delete('/certificates/:filename', async (req, res) => {
  try {
    const { filename } = req.params;
    const deleted = await sslManager.deleteCertificate(filename);

    if (deleted) {
      res.json({
        success: true,
        message: 'Certificate deleted successfully',
        data: { filename }
      });
    } else {
      res.status(404).json({
        success: false,
        message: 'Certificate not found or could not be deleted'
      });
    }
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to delete certificate',
      error: error.message
    });
  }
});

// POST /api/ssl/enable - Enable HTTPS (requires server restart)
router.post('/enable', async (req, res) => {
  try {
    const hasCertificates = await sslManager.checkCertificates();
    
    if (!hasCertificates) {
      return res.status(400).json({
        success: false,
        message: 'SSL certificates not found. Please upload certificates first.'
      });
    }

    // Note: This would typically require server restart
    res.json({
      success: true,
      message: 'HTTPS enabled. Please restart the server to apply changes.',
      data: {
        httpsEnabled: true,
        httpsPort: sslManager.getHTTPSPort()
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to enable HTTPS',
      error: error.message
    });
  }
});

// POST /api/ssl/disable - Disable HTTPS (requires server restart)
router.post('/disable', async (req, res) => {
  try {
    res.json({
      success: true,
      message: 'HTTPS disabled. Please restart the server to apply changes.',
      data: {
        httpsEnabled: false
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Failed to disable HTTPS',
      error: error.message
    });
  }
});

export default router;
